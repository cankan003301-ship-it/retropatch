// api/_ozel.mjs — WhatsApp'tan gönderilen "Özel Sipariş Formu" (ozel.html, üyeliksiz)
// POST /api/track?ozel=1  → özel sipariş (orderSource:'form') panele düşer
// GET  /api/track?bankinfo=1 → havale bilgileri (sitede zaten herkese açık gösterilen IBAN)
import { fb } from './_fb.mjs';
import { clientIp, bodyOf } from './_http.mjs';

const hits = new Map();
function limited(ip) {
  const now = Date.now(), arr = (hits.get(ip) || []).filter(t => now - t < 10 * 60000);
  arr.push(now); hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > 5;
}
const str = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0009\u000b-\u001f<>]/g, ' ').trim().slice(0, n);
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pick = (v, list, def) => list.includes(v) ? v : def;

async function adminMail(subject, html) {
  const key = process.env.RESEND_API_KEY, to = process.env.ADMIN_EMAIL, from = process.env.FROM_EMAIL || process.env.EMAIL_FROM;
  if (!key || !to || !from) return;
  try {
    await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, html }), signal: AbortSignal.timeout(8000) });
  } catch (e) {}
}

export async function bankInfo(req, res) {
  try {
    const b = (await fb().db.collection('settings').doc('bank').get()).data() || {};
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.status(200).json({ adi: b.adi || '', hesapSahibi: b.hesapSahibi || '', iban: b.iban || '', sube: b.sube || '' });
  } catch (e) { return res.status(200).json({}); }
}

export async function ozelApi(req, res) {
  try {
    if (limited(clientIp(req))) return res.status(429).json({ error: 'Çok fazla deneme, biraz sonra tekrar deneyin' });
    const b = bodyOf(req);
    const name = str(b.name, 80), phone = str(b.phone, 20), address = str(b.address, 300), district = str(b.district, 60), city = str(b.city, 40);
    if (!name || phone.replace(/\D/g, '').length < 10 || !address || !district || !city) return res.status(400).json({ error: 'Ad, telefon ve adres gerekli' });
    const images = (Array.isArray(b.images) ? b.images : []).map(String).filter(u => /^https:\/\/ik\.imagekit\.io\/[\w\-./%?=&]+$/.test(u)).slice(0, 4);
    const note = str(b.note, 1500);
    if (!images.length && !note) return res.status(400).json({ error: 'Görsel veya not gerekli' });
    const type = pick(str(b.type, 40), ['Nakış Yama / Arma', 'Şapka', 'Tişört', 'Sweatshirt', 'Çanta', 'Ceket / Mont', 'Diğer'], 'Nakış Yama / Arma');
    const size = pick(str(b.size, 40), ['Siz önerin', "Küçük (5 cm'e kadar)", 'Orta (5–10 cm)', 'Büyük (10–15 cm)', 'X-Büyük (15 cm üstü)'], 'Siz önerin');
    const back = pick(str(b.back, 30), ['Siz önerin', 'Ütüyle Yapışan', 'Cırt Cırt', 'Düz'], 'Siz önerin');
    const qty = Math.max(1, Math.min(10000, parseInt(b.qty, 10) || 1));
    let email = str(b.email, 120).toLowerCase(); if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) email = '';
    const key = str(b.k, 20).replace(/[^A-Za-z0-9-]/g, '');

    const { db, FieldValue } = fb();
    const ref = db.collection('orders').doc(), orderCode = 'RP-' + ref.id.slice(-6).toUpperCase();
    await ref.set({
      orderCode, name, phone, email, type, size, back, qty: String(qty),
      notes: note, designType: '', colors: 1,
      designFile: images.length ? 'WhatsApp formundan görsel' : null, designFileUrl: images[0] || null, refImages: images,
      address: { name, phone, address, district, city, zip: '' },
      userId: 'guest', userName: name, userEmail: email,
      items: [{ name: `${type} · ${size} · ${back}`, backType: back, qty, price: 0, backExtra: 0 }],
      status: 'yeni', orderSource: 'form', viaWaForm: true, ...(key ? { waKey: key } : {}),
      createdAt: FieldValue.serverTimestamp()
    });
    adminMail(`🧵 Yeni özel sipariş ${orderCode} (WhatsApp formu)`,
      `<div style="font-family:Arial,sans-serif;font-size:14px"><p><b>${esc(orderCode)}</b> — WhatsApp'tan gönderdiğiniz özel sipariş formu dolduruldu.</p>
      <p>${esc(name)} · ${esc(phone)}<br>${esc([address, district, city].join(', '))}</p>
      <p>${esc(type)} · ${esc(size)} · ${esc(back)} · ${qty} adet</p>${note ? `<p>Not: ${esc(note)}</p>` : ''}
      ${images.map(u => `<a href="${esc(u)}"><img src="${esc(u)}?tr=w-240" style="max-width:240px;margin:4px;border:1px solid #ccc"></a>`).join('')}
      <p>Admin → Siparişler → Özel siparişler'de görebilirsiniz.</p></div>`);
    return res.status(200).json({ orderCode });
  } catch (e) { console.error('[ozel]', e); return res.status(500).json({ error: 'Sunucu hatası' }); }
}
