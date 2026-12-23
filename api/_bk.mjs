// api/_bk.mjs — Basit Kargo entegrasyonu (https://basitkargo.com/api)
// POST /api/track?bk=create  (admin) { orderId, handlerCode? }  → Basit Kargo'da gönderi açar (handlerCode verilirse barkod da alır)
// POST /api/track?bk=sync    (admin)                           → açık Basit Kargo gönderilerinin durumunu API'den çeker
// POST /api/track?bk=hook&s=SECRET  (Basit Kargo webhook)       → gövdedeki id ile siparişi API'den YENİDEN okur (webhook imzasız olduğu için
//                                                                 gövdeye güvenilmez), durumu siparişe işler
// Ortam: BASITKARGO_TOKEN (Basit Kargo panel > Ayarlar > API), BASITKARGO_HOOK_SECRET (webhook adresindeki s=)
import crypto from 'node:crypto';
import { fb } from './_fb.mjs';
import { bodyOf } from './_http.mjs';

const ADMIN_EMAILS = ['retropatchyama@gmail.com', 'admin@retropatch.com'];
const API = 'https://basitkargo.com/api';
const fail = (res, s, m) => res.status(s).json({ error: m });
const same = (a, b) => { const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || '')); return x.length === y.length && crypto.timingSafeEqual(x, y); };

// Basit Kargo taşıyıcı kodu → sitedeki kargo firması anahtarı / adı
const CARRIER = { MNG: ['mng', 'DHL eCommerce'], PTT: ['ptt', 'PTT Kargo'], YURTICI: ['yurtici', 'Yurtiçi Kargo'], ARAS: ['aras', 'Aras Kargo'], SURAT: ['surat', 'Sürat Kargo'],
  HEPSIJET: ['hepsijet', 'HepsiJET'], KOLAYGELSIN: ['kolaygelsin', 'Kolay Gelsin'], BIRGUNDEKARGO: ['birgundekargo', 'Bir Günde Kargo'] };
export const TRACK_URL = { mng: 'https://kargotakip.dhlecommerce.com.tr?takipNo={kod}', ptt: 'https://gonderitakip.ptt.gov.tr/Track/Verify?q={kod}', yurtici: 'https://www.yurticikargo.com/tr/online-islemler/gonderi-sorgula?code={kod}',
  aras: 'https://kargotakip.araskargo.com.tr/mainpage.aspx?code={kod}', surat: 'https://www.suratkargo.com.tr/KargoTakip/?kargotakipno={kod}', hepsijet: 'https://www.hepsijet.com/gonderi-takibi/{kod}' };
const MAP = { SHIPPED: 'Kargoya Verildi', OUT_FOR_DELIVERY: 'Dağıtımda', DELIVERED: 'Teslim Edildi', COMPLETED: 'Teslim Edildi' };   // Basit Kargo teslim edileni COMPLETED olarak da döndürüyor
const ALERT = ['NEEDS_SUPPORT', 'DELAYED', 'RETURNING', 'RETURNED', 'LOST'];
const TR = { NEW: 'Oluşturuldu', READY_TO_SHIP: 'Kargoya hazır', SHIPPED: 'Kargoya verildi', OUT_FOR_DELIVERY: 'Dağıtımda', DELIVERED: 'Teslim edildi', COMPLETED: 'Teslim edildi', NEEDS_SUPPORT: 'Destek gerekiyor', DELAYED: 'Gecikti', RETURNING: 'İade yolunda', RETURNED: 'İade edildi', LOST: 'Kayıp' };
const RANK = { 'Hazırlanıyor': 0, 'Kargoya Verildi': 1, 'Dağıtımda': 2, 'Teslim Edildi': 3 };

async function bk(path, method = 'GET', body, extraHeaders) {
  const t = process.env.BASITKARGO_TOKEN; if (!t) throw Object.assign(new Error('BASITKARGO_TOKEN tanımlı değil (Vercel)'), { code: 503 });
  const r = await fetch(API + path, { method, headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json', Accept: 'application/json', ...(extraHeaders || {}) },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000) });
  const txt = await r.text(); let j = null; try { j = txt ? JSON.parse(txt) : null; } catch (e) {}
  if (!r.ok) {
    const det = j ? [j.message, j.error, j.detail, j.title, Array.isArray(j.errors) ? j.errors.map(e => (e.field ? e.field + ': ' : '') + (e.message || e.defaultMessage || e)).join('; ') : (j.errors && typeof j.errors === 'object' ? JSON.stringify(j.errors) : '')].filter(Boolean).join(' · ') : txt.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    throw Object.assign(new Error('Basit Kargo (' + method + ' ' + path.replace(/\/\d+/g, '/…') + '): HTTP ' + r.status + (det ? ' — ' + det.slice(0, 300) : '')), { code: 502, detail: txt.slice(0, 600) });
  }
  return j || {};
}
async function who(req) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || ''); if (!m) return null;
  try { return await fb().auth.verifyIdToken(m[1]); } catch (e) { return null; }
}

// Basit Kargo sipariş kaydını sitedeki siparişe işle
async function apply(db, FieldValue, ref, o, bko) {
  const st = String(bko.status || ''), si = bko.shipmentInfo || {}, h = si.handler || bko.handler || {}, hc = String(h.code || '').replace(/^SELF_/, '');
  const [ck, cn] = CARRIER[hc] || [String(hc || 'basitkargo').toLowerCase(), h.name || 'Basit Kargo'];
  const track = String(si.handlerShipmentCode || bko.handlerShipmentCode || '').trim();
  const cur = (o.cargo && o.cargo.status) || 'Hazırlanıyor', to = MAP[st] || '', alert = ALERT.includes(st);
  const upd = { 'cargo.bkStatus': st, 'cargo.dhlStatus': TR[st] || st, 'cargo.dhlAt': FieldValue.serverTimestamp(), 'cargo.dhlAlert': alert };
  if (bko.barcode) upd['cargo.bkBarcode'] = String(bko.barcode);
  if (hc) { upd['cargo.company'] = ck; upd['cargo.companyName'] = cn; }
  if (track) { upd['cargo.trackingCode'] = track; if (TRACK_URL[ck]) upd['cargo.trackUrl'] = TRACK_URL[ck].replace('{kod}', encodeURIComponent(track)); }
  const up = to && (RANK[to] || 0) > (RANK[cur] || 0) && !['iptal', 'iade'].includes(o.status);
  if (up) { upd['cargo.status'] = to; upd.status = to === 'Teslim Edildi' ? 'tamamlandı' : 'kargoda'; upd['cargo.autoStatus'] = true;
    if (to === 'Teslim Edildi') upd['cargo.deliveredAt'] = FieldValue.serverTimestamp(); else if (!(o.cargo && o.cargo.shippedAt)) upd['cargo.shippedAt'] = FieldValue.serverTimestamp(); }
  await ref.update(upd);
  let mailed = null;
  const secret = process.env.CARGO_INBOX_SECRET;
  if (up && o.userEmail && secret) {
    const a = o.address || {}, base = { orderCode: o.orderCode || ref.id, customerName: o.userName || a.name || 'Müşteri', customerEmail: o.userEmail, customerPhone: '',
      items: (o.items || []).map(i => ({ name: i.name, qty: i.qty || 1, price: (i.price || 0) * (i.qty || 1) })), total: o.total || 0, whatsapp: '905375295290' };
    const send = (type, data) => fetch('https://www.retropatch.com.tr/api/send-email', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-cargo-secret': secret },
      body: JSON.stringify({ type, data }), signal: AbortSignal.timeout(8000) }).then(r => r.ok).catch(() => false);
    const code = track || (o.cargo && o.cargo.trackingCode) || '';
    if (to === 'Teslim Edildi') mailed = await send('order_completed', base);
    else if ((RANK[cur] || 0) < 1 && code) mailed = await send('cargo_updated', { ...base, cargoCompany: cn, trackingCode: code, trackingUrl: TRACK_URL[ck] ? TRACK_URL[ck].replace('{kod}', encodeURIComponent(code)) : '' });
  }
  return { orderCode: o.orderCode || ref.id, bk: st, to: up ? to : null, from: cur, alert, mailed };
}
async function findOrder(db, bkId) {
  const m = await db.collection('bk_map').doc(String(bkId)).get();
  if (m.exists) { const r = db.collection('orders').doc(m.data().orderId), s = await r.get(); if (s.exists) return s; }
  const q = await db.collection('orders').where('cargo.bkId', '==', String(bkId)).limit(1).get();
  return q.empty ? null : q.docs[0];
}

export async function bkApi(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const act = String(req.query.bk || ''), b = bodyOf(req), { db, FieldValue } = fb();

    if (act === 'hook') {
      const hs = process.env.BASITKARGO_HOOK_SECRET;
      const ah = String(req.headers.authorization || '').replace(/^(Bearer|Basic|Token)\s+/i, '').trim(), xk = String(req.headers['x-api-key'] || req.headers['x-webhook-secret'] || '');
      if (!hs || !(same(req.query.s, hs) || same(ah, hs) || same(xk, hs))) return fail(res, 401, 'Yetkisiz');
      const id = String(b.id || b.orderId || '').trim();
      if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return res.status(200).json({ ok: true, skipped: 'id yok' });
      const snap = await findOrder(db, id);
      if (!snap) return res.status(200).json({ ok: true, skipped: 'sipariş bulunamadı' });
      const bko = await bk('/v2/order/' + encodeURIComponent(id));   // gövdeye değil, API'nin kendisine güven
      return res.status(200).json({ ok: true, out: await apply(db, FieldValue, snap.ref, snap.data(), bko) });
    }

    // Webhook kurulamazsa: Gmail betiği saatte bir bununla durumları çeker
    if (act === 'poll') {
      const cs = process.env.CARGO_INBOX_SECRET;
      if (!cs || !same(req.headers['x-cargo-secret'], cs)) return fail(res, 401, 'Yetkisiz');
      const n = await bkSyncCron(db, FieldValue);
      let drafts = null; try { drafts = await bkAutoDraft(db, FieldValue); } catch (e) { drafts = { error: e.message }; }
      return res.status(200).json({ ok: true, n, drafts });
    }

    const u = await who(req);
    if (!u || !ADMIN_EMAILS.includes(u.email)) return fail(res, 403, 'Yetkisiz');

    if (act === 'create') {
      const orderId = String(b.orderId || '');
      if (!/^[A-Za-z0-9]{10,40}$/.test(orderId)) return fail(res, 400, 'Geçersiz sipariş');
      const ref = db.collection('orders').doc(orderId), s = await ref.get();
      if (!s.exists) return fail(res, 404, 'Sipariş yok');
      const r = await createBk(db, FieldValue, ref, s.data(), { handlerCode: b.handlerCode, kg: b.kg, h: b.h, w: b.w, d: b.d });
      return res.status(200).json(r);
    }

    if (act === 'sync') {
      const q = await db.collection('orders').where('cargo.company', 'in', ['basitkargo', 'mng', 'ptt', 'yurtici', 'aras', 'surat', 'hepsijet', 'kolaygelsin', 'birgundekargo']).get();
      const list = q.docs.filter(d => { const o = d.data(); return o.cargo && o.cargo.bkId && o.cargo.status !== 'Teslim Edildi' && !['iptal', 'iade', 'tamamlandı'].includes(o.status); }).slice(0, 40);
      const out = [];
      for (const d of list) { try { out.push(await apply(db, FieldValue, d.ref, d.data(), await bk('/v2/order/' + encodeURIComponent(d.data().cargo.bkId)))); } catch (e) { out.push({ orderCode: d.data().orderCode, error: e.message }); } }
      let drafts = null; try { drafts = await bkAutoDraft(db, FieldValue); } catch (e) { drafts = { error: e.message }; }
      return res.status(200).json({ ok: true, n: out.length, out, drafts });
    }
    return fail(res, 400, 'Geçersiz işlem');
  } catch (e) { console.error('[bk]', e.message, e.detail || ''); res.status(e.code && e.code < 600 ? e.code : 500).json({ error: e.message || 'Sunucu hatası' }); }
}


// Basit Kargo'da gönderi aç (handlerCode boşsa taslak: bakiye düşmez). Hata: Error (code/http)
async function createBk(db, FieldValue, ref, o, opt = {}) {
  const orderId = ref.id, a = o.address || {};
  const err = (c, m) => Object.assign(new Error(m), { code: c });
  if (o.cargo && o.cargo.bkId) throw err(409, 'Bu sipariş zaten Basit Kargo\'da (' + (o.cargo.bkBarcode || o.cargo.bkId) + ')');
  if (['iptal', 'iade'].includes(o.status)) throw err(409, 'Sipariş iptal/iade');
  const p = o.payment || {};
  if (['awaiting_card', 'awaiting_transfer', 'failed'].includes(p.status)) throw err(409, 'Ödeme henüz alınmadı');
  const name = String(a.name || o.userName || o.name || '').trim(), phone = String(a.phone || o.phone || '').replace(/\D/g, '').replace(/^90/, '').replace(/^0/, '');
  const addr = String(a.address || [a.neighbourhood, a.street, a.doorNo].filter(Boolean).join(' ') || '').trim() + (a.addrDesc ? ' (' + a.addrDesc + ')' : '');
  if (!name || phone.length < 10 || !a.city || !a.district || addr.length < 5) throw err(400, 'Alıcı adı, telefon, il, ilçe ve adres eksiksiz olmalı');
  const cod = p.method === 'kapida' || p.status === 'on_delivery';
  const total = Math.round((Number(o.total) || 0) * 100) / 100;
  const body = {
    type: 'OUTGOING',
    content: { name: 'RetroPatch ' + (o.orderCode || orderId), code: String(o.orderCode || orderId),
      items: (o.items || []).slice(0, 30).map(i => ({ name: String(i.name || 'Nakış yama').slice(0, 120), code: String(i.id || '').slice(0, 40), quantity: Number(i.qty) || 1 })),
      packages: [{ height: Number(opt.h) || 3, width: Number(opt.w) || 15, depth: Number(opt.d) || 20, weight: Number(opt.kg) || 0.3 }] },
    client: { name, phone, ...(o.userEmail ? { email: o.userEmail } : {}), city: String(a.city), town: String(a.district), address: addr },
    orderTotal: total,
    ...(cod ? { orderPaymentType: 'COLLECT_ON_DELIVERY', collect: total, collectOnDeliveryType: p.codType === 'card' ? 'CREDIT_CARD' : 'CASH' }
            : { orderPaymentType: p.method === 'card' ? 'CREDIT_CARD' : p.method === 'havale' ? 'BANK_TRANSFER' : 'OTHER', orderPaymentStatus: 'PAID' })
  };
  const hcode = String(opt.handlerCode || '').toUpperCase();
  if (hcode && !/^(ECONOMIC|FAST|(SELF_)?(PTT|MNG|YURTICI|ARAS|SURAT|HEPSIJET|KOLAYGELSIN|BIRGUNDEKARGO))$/.test(hcode)) throw err(400, 'Geçersiz kargo firması');
  const r = hcode ? await bk('/v2/order/barcode', 'POST', { ...body, handlerCode: hcode }, { 'Idempotency-Key': 'rp-' + orderId })
                  : await bk('/v2/order', 'POST', body, { 'Idempotency-Key': 'rp-' + orderId + '-n' });
  if (!r.id) throw err(502, 'Basit Kargo yanıtında gönderi numarası yok');
  await db.collection('bk_map').doc(String(r.id)).set({ orderId, orderCode: o.orderCode || '', at: FieldValue.serverTimestamp() });
  await ref.update({ 'cargo.bkId': String(r.id), 'cargo.wantCompany': (o.cargo && o.cargo.company) || '', 'cargo.company': 'basitkargo', 'cargo.companyName': 'Basit Kargo', 'cargo.status': (o.cargo && o.cargo.status) || 'Hazırlanıyor', 'cargo.bkCreatedAt': FieldValue.serverTimestamp(), 'cargo.bkAutoFail': FieldValue.delete() });
  const fresh = (await ref.get()).data();
  const out = await apply(db, FieldValue, ref, fresh, r);
  return { ok: true, id: r.id, barcode: r.barcode || null, status: r.status, validationFailed: !!r.validationFailed, price: r.priceInfo || null, out };
}

// Kargoya hazır siparişler için otomatik taslak aç (bakiye düşmez; kodu panelden alırsınız)
export async function bkAutoDraft(db, FieldValue) {
  if (!process.env.BASITKARGO_TOKEN) return null;
  const cfg = (await db.collection('settings').doc('basitkargo').get()).data() || {};
  if (cfg.autoDraft === false) return { off: true };
  const q = await db.collection('orders').where('status', 'in', ['hazırlanıyor', 'üretimde']).get();
  const now = Date.now(), ms = t => (t && t.toDate ? t.toDate().getTime() : 0);
  const ready = q.docs.filter(d => {
    const o = d.data(), c = o.cargo || {}, p = o.payment || {};
    if (c.bkId || c.trackingCode || c.company === 'elden') return false;   // elden teslim: kargo yok
    if (c.bkAutoFail && now - ms(c.bkAutoFailAt) < 6 * 3600e3) return false;
    if (o.orderSource === 'form') return ['kalite', 'kargo'].includes(o.production) && (p.status === 'paid' || (o.cpay && o.cpay.status === 'paid'));
    return o.status === 'hazırlanıyor' && (p.status === 'paid' || p.method === 'kapida' || p.status === 'on_delivery' || (!p.status && p.method !== 'card'));
  }).slice(0, 10);
  const out = [];
  for (const d of ready) {
    try { const r = await createBk(db, FieldValue, d.ref, d.data(), {}); out.push({ orderCode: d.data().orderCode, id: r.id }); }
    catch (e) { await d.ref.update({ 'cargo.bkAutoFail': String(e.message).slice(0, 200), 'cargo.bkAutoFailAt': FieldValue.serverTimestamp() }).catch(() => {}); out.push({ orderCode: d.data().orderCode, error: e.message }); }
  }
  return out;
}

// Günlük cron'dan: webhook kaçarsa diye açık gönderileri senkronla
export async function bkSyncCron(db, FieldValue) {
  if (!process.env.BASITKARGO_TOKEN) return null;
  const q = await db.collection('orders').where('status', '==', 'kargoda').get();
  const list = [...q.docs, ...(await db.collection('orders').where('status', 'in', ['hazırlanıyor', 'üretimde']).get()).docs]
    .filter(d => { const o = d.data(); return o.cargo && o.cargo.bkId && o.cargo.status !== 'Teslim Edildi'; }).slice(0, 60);
  let n = 0; for (const d of list) { try { await apply(db, FieldValue, d.ref, d.data(), await bk('/v2/order/' + encodeURIComponent(d.data().cargo.bkId))); n++; } catch (e) {} }
  return n;
}
