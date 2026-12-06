// api/_cpay.mjs — Özel (form) siparişlerde tasarım onayından sonra ödeme.
// POST /api/track?cpay=set     (yalnızca admin)  { orderId, product, cargo, note }  → kesin fiyat + müşteriye "ödeme bekleniyor" e-postası
// POST /api/track?cpay=clear   (yalnızca admin)  { orderId }                         → ödeme isteğini kaldırır
// POST /api/track?cpay=choose  (sipariş sahibi)  { orderId, method:'havale'|'card', addrId, payerName } → adres + ödeme yöntemi
// Tutarın tek kaynağı custom_payments/{orderId} kaydıdır (yalnızca sunucu yazar). Kart ödemesi mevcut /api/paytr-token ve
// /api/nestpay-start uçlarıyla yapılır; prepareGroup bu kayıttaki tutarı doğrular.
import crypto from 'node:crypto';
import { fb } from './_fb.mjs';
import { bodyOf } from './_http.mjs';
import { loadPaySettings, GROUP_RE, r2 } from './_pay.mjs';

const ADMIN_EMAILS = ['retropatchyama@gmail.com', 'admin@retropatch.com'];
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const tl = v => '₺' + r2(v).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ID_RE = /^[A-Za-z0-9]{10,40}$/;
const fail = (res, s, m) => res.status(s).json({ error: m });

async function who(req) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  if (!m) return null;
  try { return await fb().auth.verifyIdToken(m[1]); } catch (e) { return null; }
}

async function sendMail(to, subject, html) {
  const key = process.env.RESEND_API_KEY, from = process.env.EMAIL_FROM || process.env.FROM_EMAIL || 'RetroPatch <onboarding@resend.dev>';
  if (!key || !to) return false;
  try {
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(8000), body: JSON.stringify({ from, to, subject, html }) });
    return r.ok;
  } catch (e) { return false; }
}

function dueMail(o, cp) {
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"></head><body style="margin:0;background:#0a0a0a;font-family:Arial,sans-serif">
<div style="max-width:560px;margin:0 auto;background:#111;border:1px solid #2a2a2a">
  <div style="padding:26px 32px;border-bottom:2px solid #c8a96e;text-align:center;font-size:26px;font-weight:900;letter-spacing:4px;color:#c8a96e">RETRO<span style="color:#e8e8e8">PATCH</span></div>
  <div style="padding:28px 32px;color:#ccc;font-size:14px;line-height:1.7">
    <div style="font-size:20px;font-weight:700;color:#e8e8e8;margin-bottom:6px">Tasarımınız onaylandı, sıra ödemede 💳</div>
    Merhaba <b style="color:#e8e8e8">${esc(o.userName || o.name || 'değerli müşterimiz')}</b>, <b style="color:#c8a96e">${esc(o.orderCode || '')}</b> siparişiniz için tasarımı onayladığınız için teşekkürler. Ödemeniz alındığında üretime başlıyoruz.
    <table style="width:100%;border-collapse:collapse;margin:18px 0;background:#1a1a1a;border:1px solid #2a2a2a">
      <tr><td style="padding:10px 14px;color:#888;font-size:12px;border-bottom:1px solid #2a2a2a">Ürün</td><td style="padding:10px 14px;text-align:right;border-bottom:1px solid #2a2a2a">${tl(cp.product)}</td></tr>
      <tr><td style="padding:10px 14px;color:#888;font-size:12px;border-bottom:1px solid #2a2a2a">Kargo</td><td style="padding:10px 14px;text-align:right;border-bottom:1px solid #2a2a2a">${cp.cargo > 0 ? tl(cp.cargo) : 'Ücretsiz'}</td></tr>
      <tr><td style="padding:12px 14px;color:#e8e8e8;font-weight:700">Toplam</td><td style="padding:12px 14px;text-align:right;color:#c8a96e;font-size:20px;font-weight:700">${tl(cp.total)}</td></tr>
    </table>
    ${cp.note ? `<div style="background:#1a1a1a;border:1px solid #2a2a2a;padding:12px 16px;font-size:13px;margin-bottom:18px">${esc(cp.note)}</div>` : ''}
    <div style="text-align:center"><a href="https://www.retropatch.com.tr/hesap.html#orders" style="display:inline-block;background:#c8a96e;color:#000;padding:13px 30px;font-weight:700;letter-spacing:2px;text-decoration:none;font-size:13px">ÖDEMEYİ YAP</a></div>
    <p style="font-size:12px;color:#777;margin-top:16px;text-align:center">Hesabım &gt; Siparişlerim sayfasından adresinizi seçip kartla ya da havale/EFT ile ödeyebilirsiniz.</p>
  </div></div></body></html>`;
}

export async function cpayApi(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const act = String(req.query.cpay || '');
    const u = await who(req);
    if (!u) return fail(res, 401, 'Giriş gerekli');
    const { db, FieldValue } = fb();
    const b = bodyOf(req), orderId = String(b.orderId || '');
    if (!ID_RE.test(orderId)) return fail(res, 400, 'Geçersiz sipariş');
    const ref = db.collection('orders').doc(orderId), cref = db.collection('custom_payments').doc(orderId);
    const snap = await ref.get();
    if (!snap.exists) return fail(res, 404, 'Sipariş bulunamadı');
    const o = snap.data(), now = new Date(), paid = o.payment && o.payment.status === 'paid';

    // ───── admin: kesin fiyat ─────
    if (act === 'set' || act === 'clear') {
      if (!ADMIN_EMAILS.includes(u.email)) return fail(res, 403, 'Yetkisiz');
      if (o.orderSource !== 'form') return fail(res, 400, 'Bu yalnızca özel siparişler içindir');
      if (paid) return fail(res, 409, 'Bu sipariş zaten ödendi');
      if (act === 'clear') {
        const upd = { cpay: FieldValue.delete() };
        if (o.payment && o.payment.status !== 'paid') { upd.payment = FieldValue.delete(); upd.payGroup = FieldValue.delete(); upd.total = FieldValue.delete(); upd.subtotal = FieldValue.delete(); upd.cargoPrice = FieldValue.delete(); }
        await ref.update(upd); await cref.delete().catch(() => {});
        return res.status(200).json({ ok: true });
      }
      if (!o.proof || o.proof.status !== 'approved') return fail(res, 409, 'Önce müşteri tasarımı onaylamalı');
      if (!o.userId || o.userId === 'guest') return fail(res, 400, 'Müşteri üye değil; ödeme isteği yalnızca üyelere gönderilir');
      const product = r2(b.product), cargo = r2(b.cargo || 0), total = r2(product + cargo);
      if (!(product > 0) || !(cargo >= 0) || !(total > 0) || total > 100000) return fail(res, 400, 'Tutar geçersiz');
      const note = String(b.note || '').trim().slice(0, 300);
      const cp = { orderId, orderCode: o.orderCode || '', userId: o.userId, product, cargo, total, note, by: u.email, updatedAt: now };
      await cref.set(cp);
      const upd = { cpay: { status: 'awaiting', product, cargo, total, note, at: now }, production: 'odeme', productionAt: now };
      if (o.payment && ['awaiting_transfer', 'awaiting_card'].includes(o.payment.status)) { upd.total = total; upd.subtotal = product; upd.cargoPrice = cargo; }   // yöntem seçilmişse tutar da güncellensin
      await ref.update(upd);
      const mailed = await sendMail(o.userEmail || o.email, `💳 ${o.orderCode || 'Siparişiniz'} için ödeme adımı`, dueMail(o, cp));
      return res.status(200).json({ ok: true, total, mailed });
    }

    // ───── müşteri: adres + yöntem ─────
    if (act === 'choose') {
      const ids = [...new Set([orderId, ...(Array.isArray(b.orderIds) ? b.orderIds.map(String) : [])])].filter(x => ID_RE.test(x)).slice(0, 4);
      const method = b.method;
      if (!['havale', 'card'].includes(method)) return fail(res, 400, 'Geçersiz ödeme yöntemi');
      const mail = String(u.email || '').toLowerCase();
      const docs = [];
      for (const id of ids) {
        const s2 = id === orderId ? snap : await db.collection('orders').doc(id).get();
        if (!s2.exists) return fail(res, 404, 'Sipariş bulunamadı');
        const od = s2.data(), pd = od.payment && od.payment.status === 'paid';
        if (!(od.userId === u.uid || (mail && [od.userEmail, od.email].some(x => String(x || '').toLowerCase() === mail)))) return fail(res, 403, 'Bu sipariş size ait değil');
        if (od.orderSource !== 'form' || !od.cpay || od.cpay.status !== 'awaiting') return fail(res, 409, 'Bu sipariş için ödeme isteği yok (' + (od.orderCode || id) + ')');
        if (pd) return fail(res, 409, 'Bu sipariş zaten ödendi (' + (od.orderCode || id) + ')');
        if (docs.length && od.userId !== docs[0].od.userId) return fail(res, 403, 'Siparişler aynı üyeye ait olmalı');
        const cs = await db.collection('custom_payments').doc(id).get();
        if (!cs.exists || cs.data().userId !== od.userId) return fail(res, 409, 'Ödeme isteği bulunamadı');
        docs.push({ id, ref: s2.ref, od, cp: cs.data() });
      }
      const uid = docs[0].od.userId;
      const as = await db.collection('users').doc(uid).collection('addresses').doc(String(b.addrId || '_')).get();
      if (!as.exists) return fail(res, 400, 'Lütfen kayıtlı bir teslimat adresi seçin');
      const a = as.data();
      const address = { name: a.name || '', phone: a.phone || '', address: a.line || '', district: a.district || '', city: a.city || '', zip: a.zip || '',
        neighbourhood: a.neighbourhood || '', street: a.street || '', doorNo: a.doorNo || '', addrDesc: a.desc || '' };
      let group = '', provider = '';
      if (method === 'card') {
        const ps = await loadPaySettings(db); provider = ps.provider;
        if (!ps.pub.cardEnabled) return fail(res, 400, 'Kartla ödeme şu an kapalı; havale/EFT ile ödeyebilirsiniz');
        group = 'PG' + crypto.randomBytes(12).toString('hex');
      }
      const batch = docs.length > 1 ? 'PB' + crypto.randomBytes(8).toString('hex') : '';
      const pn = String(b.payerName || '').trim().slice(0, 80);
      const wb = db.batch();
      for (const d of docs) {
        const upd = { address, total: d.cp.total, subtotal: d.cp.product, cargoPrice: d.cp.cargo, 'cpay.method': method, 'cpay.chosenAt': now, payBatch: batch || FieldValue.delete() };
        if (method === 'havale') upd.payment = { method: 'havale', status: 'awaiting_transfer', ...(pn ? { payerName: pn } : {}) };
        else { upd.payment = { method: 'card', status: 'awaiting_card' }; upd.payGroup = group; }
        wb.update(d.ref, upd);
      }
      await wb.commit();
      const sum = Math.round(docs.reduce((t, d) => t + Number(d.cp.total), 0) * 100) / 100;
      return res.status(200).json({ ok: true, method, group, provider, total: sum, count: docs.length });
    }
    return fail(res, 400, 'Geçersiz işlem');
  } catch (e) {
    console.error('[cpay]', e);
    res.status(500).json({ error: 'Sunucu hatası' });
  }
}
