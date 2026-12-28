// api/_waorder.mjs — Katalog modu: müşteri "WhatsApp'tan sipariş ver"e basınca sipariş siteye "onay bekliyor" olarak düşer.
// POST /api/track?waorder=1  { items:[{id,qty,price,size,back}], name, phone, email, address, district, city, codes:[] }
// Authorization: Bearer <idToken> (isteğe bağlı — üyeyse sipariş hesabına bağlanır)
import { fb } from './_fb.mjs';
import { clientIp, bodyOf } from './_http.mjs';

const hits = new Map();
function limited(ip) {
  const now = Date.now(), arr = (hits.get(ip) || []).filter(t => now - t < 10 * 60000);
  arr.push(now); hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > 6;   // 10 dakikada en fazla 6 sipariş / IP
}
const str = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, n);
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function adminMail(subject, html) {
  const key = process.env.RESEND_API_KEY, to = process.env.ADMIN_EMAIL, from = process.env.FROM_EMAIL || process.env.EMAIL_FROM;
  if (!key || !to || !from) return;
  try {
    await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, html }), signal: AbortSignal.timeout(8000) });
  } catch (e) {}
}

export async function waOrderApi(req, res) {
  try {
    if (limited(clientIp(req))) return res.status(429).json({ error: 'Çok fazla deneme' });
    const b = bodyOf(req);
    const raw = Array.isArray(b.items) ? b.items.slice(0, 30) : [];
    if (!raw.length) return res.status(400).json({ error: 'Sepet boş' });
    const { db, auth, FieldValue } = fb();

    // Üye mi? (token geçersizse misafir sayılır)
    let uid = '', email = str(b.email, 120).toLowerCase();
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
    if (m) { try { const t = await auth.verifyIdToken(m[1]); uid = t.uid; if (!email && t.email) email = t.email; } catch (e) {} }
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) email = '';
    if (b.form && !uid) return res.status(401).json({ error: 'Sipariş için üye girişi gerekir' });

    // Ürünleri veritabanından doğrula; fiyat ürün fiyatının altına inemez (arka yüzey farkı için en fazla 2 katı)
    const ids = [...new Set(raw.map(i => String(i && i.id || '')).filter(id => /^[A-Za-z0-9]{6,40}$/.test(id)))];
    const snaps = ids.length ? await db.getAll(...ids.map(id => db.collection('products').doc(id))) : [];
    const P = Object.fromEntries(snaps.filter(s => s.exists).map(s => [s.id, s.data()]));
    const items = [];
    for (const i of raw) {
      const p = P[String(i && i.id || '')]; if (!p || p.hidden === true || p.active === false) continue;
      const base = Number(p.price) || 0, cp = Number(i.price) || 0;
      const price = Math.round((cp >= base && cp <= base * 2 ? cp : base) * 100) / 100;
      const qty = Math.max(1, Math.min(999, parseInt(i.qty, 10) || 1));
      items.push({ id: String(i.id), name: str(p.name, 160), price, qty, image: str(p.image, 400), cat: str(p.cat, 80),
        size: str(i.size || p.size, 40), backType: str(i.back, 40) });
    }
    if (!items.length) return res.status(400).json({ error: 'Ürün bulunamadı' });

    const sub = Math.round(items.reduce((t, i) => t + i.price * i.qty, 0) * 100) / 100;
    const codes = (Array.isArray(b.codes) ? b.codes : []).map(c => str(c, 30).toUpperCase()).filter(Boolean).slice(0, 3);
    const name = str(b.name, 80), phone = str(b.phone, 25), viaForm = !!b.form;
    const ref = db.collection('orders').doc(), orderCode = 'RP-' + ref.id.slice(-6).toUpperCase();
    const order = {
      userId: uid || 'whatsapp', userName: name || 'WhatsApp müşterisi', userEmail: email,
      items,
      address: { name, phone, address: str(b.address, 300), district: str(b.district, 60), city: str(b.city, 40), zip: '' },
      cargo: { company: '', companyName: '', price: 0, trackingCode: '', status: 'Hazırlanıyor' },
      payment: { method: 'whatsapp', status: 'awaiting_wa' },
      subtotal: sub, cargoPrice: 0, discount: 0, total: sub,
      coupon: codes.join(', '),
      status: 'yeni', orderSource: 'whatsapp', waPending: true, waFromSite: true, orderCode,
      adminNote: (viaForm ? 'Siteden sipariş formu — müşteriye WhatsApp\'tan yazın, onay bekliyor' : 'Siteden WhatsApp siparişi — onay bekliyor') + (codes.length ? ' · Kod: ' + codes.join(', ') : ''),
      createdAt: FieldValue.serverTimestamp()
    };
    await ref.set(order);

    const rows = items.map(i => `<tr><td style="padding:4px 8px">${esc(i.name)}${i.backType ? ' (' + esc(i.backType) + ')' : ''}</td><td style="padding:4px 8px">× ${i.qty}</td><td style="padding:4px 8px;text-align:right">₺${(i.price * i.qty).toLocaleString('tr-TR')}</td></tr>`).join('');
    adminMail(viaForm ? `🛒 Yeni sipariş ${orderCode} — müşteriye WhatsApp'tan yazın` : `📲 Yeni WhatsApp siparişi ${orderCode} — onay bekliyor`,
      `<div style="font-family:Arial,sans-serif;font-size:14px"><p><b>${esc(orderCode)}</b> ${viaForm ? 'sipariş formundan geldi ve panele "onay bekliyor" olarak düştü. Müşteriye WhatsApp\'tan yazın.' : 'siteden WhatsApp\'a yönlendirildi ve panele "onay bekliyor" olarak düştü.'}</p>
      <p>${esc(name || '—')} · ${esc(phone || '—')}${uid ? ' · üye' : ''}</p>${b.address ? '<p>' + esc([b.address, b.district, b.city].filter(Boolean).join(', ')) + '</p>' : ''}<table style="border-collapse:collapse">${rows}</table>
      <p>Ara toplam: <b>₺${sub.toLocaleString('tr-TR')}</b> (kargo hariç)${codes.length ? ' · Kod: ' + esc(codes.join(', ')) : ''}</p>
      <p>Müşteriyle anlaşınca Admin → Siparişler'den <b>Onayla</b>; vazgeçerse <b>Sil</b>. 3 gün onaylanmazsa otomatik iptal olur.</p></div>`);

    return res.status(200).json({ orderCode });
  } catch (e) { console.error('[waorder]', e); return res.status(500).json({ error: 'Sunucu hatası' }); }
}

// Günlük cron: 3 günden uzun onaylanmayan WhatsApp siparişlerini iptal et
export async function waOrderCron(db) {
  const q = await db.collection('orders').where('waPending', '==', true).get();
  const cut = Date.now() - 3 * 864e5; let n = 0;
  for (const d of q.docs) {
    const t = d.data().createdAt;
    if (t && t.toDate && t.toDate().getTime() < cut && d.data().status === 'yeni') {
      await d.ref.update({ status: 'iptal', waPending: false, 'payment.status': 'abandoned', adminNote: (d.data().adminNote || '') + ' · 3 gün onaylanmadı, otomatik iptal' });
      n++;
    }
  }
  return n;
}
