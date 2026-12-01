// Vercel Cron (her Pazartesi 09:00 TR): geçen haftanın sipariş özetini yöneticiye e-postalar.
// Ortam değişkenleri: CRON_SECRET, RESEND_API_KEY, EMAIL_FROM (veya FROM_EMAIL), ADMIN_EMAIL (özetin gideceği adres), SITE_URL
import { fb } from './_fb.mjs';
import { cronAuthorized } from './cron-cleanup.mjs';

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const tl = n => '₺' + Number(n || 0).toLocaleString('tr-TR', { maximumFractionDigits: 0 });

export default async function handler(req, res) {
  if (!process.env.CRON_SECRET) return res.status(500).json({ error: 'CRON_SECRET tanımlı değil' });
  if (!cronAuthorized(req)) {
    // Admin panelindeki "Şimdi gönder" düğmesi: Firebase ID token + admin e-postası
    let ok = false;
    try {
      const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
      if (m) { const u = await fb().auth.verifyIdToken(m[1]); ok = ['retropatchyama@gmail.com', 'admin@retropatch.com'].concat(String(process.env.ADMIN_EMAIL || '').toLowerCase().split(',').map(x => x.trim())).includes(String(u.email || '').toLowerCase()); }
    } catch (e) {}
    if (!ok) return res.status(401).json({ error: 'Yetkisiz' });
  }
  const key = process.env.RESEND_API_KEY, from = process.env.EMAIL_FROM || process.env.FROM_EMAIL;
  const to = process.env.ADMIN_EMAIL;
  if (!key || !from || !to) return res.status(500).json({ error: 'RESEND_API_KEY / EMAIL_FROM / ADMIN_EMAIL tanımlı değil' });
  const site = (process.env.SITE_URL || 'https://www.retropatch.com.tr').replace(/\/+$/, '');
  try {
    const { db } = fb();
    const now = Date.now(), week = 7 * 24 * 3600 * 1000;
    const since = new Date(now - week), prev = new Date(now - 2 * week);
    const load = async col => (await db.collection(col).where('createdAt', '>=', prev).get()).docs.map(d => d.data());
    const [phys, dig] = await Promise.all([load('orders'), load('digital_orders')]);
    const ts = o => (o.createdAt && o.createdAt.toDate ? o.createdAt.toDate().getTime() : 0);
    const valid = o => o.status !== 'iptal' && o.status !== 'cancelled' && !(o.payment && o.payment.status === 'awaiting_card');
    const thisW = a => a.filter(o => ts(o) >= since.getTime() && valid(o));
    const lastW = a => a.filter(o => ts(o) < since.getTime() && valid(o));
    const sum = a => a.reduce((t, o) => t + (Number(o.total) || 0), 0);
    const p1 = thisW(phys), p0 = lastW(phys), d1 = thisW(dig).filter(o => o.status === 'onaylandı'), d0 = lastW(dig).filter(o => o.status === 'onaylandı');
    const cnt = {};
    [...p1, ...d1].forEach(o => (o.items || []).forEach(i => { const n = i.name || '—'; cnt[n] = (cnt[n] || 0) + (Number(i.qty) || 1); }));
    const top = Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const pending = phys.filter(o => (o.status === 'yeni' || !o.status) && valid(o)).length;
    const delta = (a, b) => b ? ((a - b) / b * 100 >= 0 ? '▲ ' : '▼ ') + Math.abs(Math.round((a - b) / b * 100)) + '%' : (a ? '▲ yeni' : '—');
    const total1 = sum(p1) + sum(d1), total0 = sum(p0) + sum(d0);
    // ── Genişletilmiş özet (v6.5): yapılacaklar + uyarılar ──
    const safe = async (fn, def) => { try { return await fn(); } catch (e) { console.warn('[weekly]', e.message); return def; } };
    const tsOf = t => (t && t.toDate ? t.toDate().getTime() : 0);
    const avg = p1.length ? sum(p1) / p1.length : 0;
    // havale bekleyen (24 saatten eski)
    const havale = await safe(async () => (await db.collection('orders').where('status', '==', 'yeni').get()).docs.map(d => d.data())
      .filter(o => o.payment && o.payment.method === 'havale' && o.payment.status === 'awaiting_transfer' && now - ts(o) > 864e5), []);
    // terk edilen sepetler
    const carts = await safe(async () => (await db.collection('abandoned_carts').get()).docs.map(d => d.data()), []);
    const cartsW = carts.filter(c => now - tsOf(c.updatedAt) < week);
    // onay bekleyen yorumlar
    const revPend = await safe(async () => (await db.collectionGroup('reviews').where('approved', '==', false).get()).size, null);
    // ürünler: tükenmiş, hiç satmamış
    const prods = await safe(async () => (await db.collection('products').get()).docs.map(d => ({ id: d.id, ...d.data() })), []);
    const live = prods.filter(p => p.active !== false && p.hidden !== true);
    const outP = live.filter(p => p.status === 'Tükendi');
    const noSale = live.filter(p => p.status !== 'Tükendi' && !(Number(p.sales) > 0));
    // stok bildirimi bekleyenler (ürüne göre)
    const alerts = await safe(async () => (await db.collection('stock_alerts').where('sent', '==', false).get()).docs.map(d => d.data()), []);
    const aCnt = {}; alerts.forEach(a => { const n = a.productName || a.productId; aCnt[n] = (aCnt[n] || 0) + 1; });
    const aTop = Object.entries(aCnt).sort((a, b) => b[1] - a[1]).slice(0, 5);
    // site hataları (son 7 gün)
    const errs = await safe(async () => (await db.collection('site_errors').get()).docs.map(d => d.data()).filter(e => now - tsOf(e.lastAt) < week).sort((a, b) => (b.count || 0) - (a.count || 0)), []);
    const dels = await safe(async () => (await db.collection('account_deletions').where('at', '>=', since).get()).size, 0);
    // otomatik kampanya var mı
    const camps = await safe(async () => (await db.collection('coupons').get()).docs.map(d => d.data()).filter(c => c.auto === true && c.active !== false), []);
    const todo = [];
    if (pending) todo.push(`<b>${pending}</b> yeni sipariş işlem bekliyor`);
    if (havale.length) todo.push(`<b>${havale.length}</b> havale siparişinde 24 saati geçti, ödeme gelmedi: ${havale.slice(0, 5).map(o => esc(o.orderCode || '')).join(', ')}`);
    if (revPend) todo.push(`<b>${revPend}</b> yorum onay bekliyor (Admin → Yorumlar)`);
    if (aTop.length) todo.push(`Stoka alırsanız haber bekleyen müşteri var: ${aTop.map(([n, c]) => esc(n) + ' (' + c + ' kişi)').join(', ')}`);
    if (errs.length) todo.push(`<b>${errs.length}</b> farklı site hatası kaydedildi (Admin → Site Hataları)`);
    if (!camps.length) todo.push('Hiç otomatik kampanya yok — "3 al 2 öde" gibi bir kampanya sepet tutarını artırır');
    if (outP.length) todo.push(`<b>${outP.length}</b> ürün tükendi: ${outP.slice(0, 6).map(p => esc(p.name)).join(', ')}${outP.length > 6 ? '…' : ''}`);
    const row = (k, v) => `<tr><td style="padding:8px 0;border-bottom:1px solid #eee">${k}</td><td style="text-align:right;border-bottom:1px solid #eee">${v}</td></tr>`;
    const extra = `
      ${todo.length ? `<h3 style="margin-top:22px;color:#b8934a">Bu hafta yapılacaklar</h3><ul style="padding-left:18px;line-height:1.6">${todo.map(t => `<li>${t}</li>`).join('')}</ul>` : '<p style="color:#2e7d32;margin-top:18px">✓ Bekleyen iş yok.</p>'}
      <h3 style="margin-top:22px">Mağaza durumu</h3>
      <table style="width:100%;border-collapse:collapse;font-size:14px">
        ${row('Ortalama sepet (bu hafta)', p1.length ? '<b>' + tl(avg) + '</b>' : '—')}
        ${row('Terk edilen sepet (7 gün)', `<b>${cartsW.length}</b> · ${tl(cartsW.reduce((t, c) => t + (Number(c.total) || 0), 0))}`)}
        ${row('Satıştaki ürün / tükenen', `<b>${live.length - outP.length}</b> / ${outP.length}`)}
        ${row('Hiç satmamış ürün', `<b>${noSale.length}</b>`)}
        ${row('Stok bildirimi bekleyen', `<b>${alerts.length}</b> kişi`)}
        ${dels ? row('Hesabını silen üye', `<b>${dels}</b>`) : ''}
      </table>
      ${errs.length ? `<h3 style="margin-top:22px">En sık site hataları</h3><ol style="font-size:12px;color:#555">${errs.slice(0, 3).map(e => `<li>${esc(String(e.msg || '').slice(0, 120))} <i>(${e.count || 1} kez · ${esc(String(e.page || '').replace(/^https?:\/\/[^/]+/, '').slice(0, 40))})</i></li>`).join('')}</ol>` : ''}`;
    const html = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#222">
      <h2 style="color:#b8934a">RetroPatch · Haftalık Özet</h2>
      <p style="color:#666">${esc(since.toLocaleDateString('tr-TR'))} – ${esc(new Date(now).toLocaleDateString('tr-TR'))}</p>
      <table style="width:100%;border-collapse:collapse;font-size:15px">
        <tr><td style="padding:8px 0;border-bottom:1px solid #eee">Fiziksel sipariş</td><td style="text-align:right"><b>${p1.length}</b> (${delta(p1.length, p0.length)})</td></tr>
        <tr><td style="padding:8px 0;border-bottom:1px solid #eee">Dijital dosya satışı</td><td style="text-align:right"><b>${d1.length}</b> (${delta(d1.length, d0.length)})</td></tr>
        <tr><td style="padding:8px 0;border-bottom:1px solid #eee">Toplam ciro</td><td style="text-align:right"><b>${tl(total1)}</b> (${delta(total1, total0)})</td></tr>
        <tr><td style="padding:8px 0;border-bottom:1px solid #eee">Bekleyen (yeni) sipariş</td><td style="text-align:right"><b>${pending}</b></td></tr>
      </table>
      <h3 style="margin-top:20px">En çok satanlar</h3>
      ${top.length ? '<ol>' + top.map(([n, q]) => `<li>${esc(n)} — ${q} adet</li>`).join('') + '</ol>' : '<p style="color:#888">Bu hafta satış yok.</p>'}
      ${extra}
      <p style="margin-top:22px"><a href="${site}/admin.html" style="background:#c8a96e;color:#000;padding:12px 22px;text-decoration:none;font-weight:bold">ADMİN PANELİ</a></p>
      <p style="font-size:11px;color:#888">Her Pazartesi 09:00'da otomatik gönderilir. İptal edilen ve kart ödemesi bekleyen siparişler sayılmaz.</p></div>`;
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject: 'RetroPatch haftalık özet: ' + p1.length + ' sipariş, ' + tl(total1), html })
    });
    if (!r.ok) { console.warn('[weekly]', r.status, await r.text().catch(() => '')); return res.status(502).json({ error: 'E-posta gönderilemedi' }); }
    res.status(200).json({ ok: true, orders: p1.length, digital: d1.length, revenue: total1, todo: todo.length });
  } catch (e) { console.error('[cron-weekly-summary]', e); res.status(500).json({ error: 'Sunucu hatası' }); }
}
