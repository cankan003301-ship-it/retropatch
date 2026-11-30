// api/_stockalert.mjs — "Stoka girince haber ver" (endpoint değildir; track.mjs ve cron-cleanup üzerinden)
//  POST /api/track?alert=1      { productId, email }        → kayıt (herkese açık)
//  POST /api/track?alertSend=1  { productId }  + admin token → ürün stoktaysa bekleyenlere e-posta
//  cron-cleanup (her gece)       alertSweep()                → kaçan olursa toplu gönderim
import { fb } from './_fb.mjs';
import { bodyOf, authUid, sendErr } from './_http.mjs';
import { BASE, productPath, esc, img } from './_seo.mjs';

const ADMINS = ['retropatchyama@gmail.com', 'admin@retropatch.com'];
const okEmail = e => /^[^\s@<>"']{1,64}@[^\s@<>"']{1,190}\.[a-z]{2,}$/i.test(e);
const inStock = p => p && p.status !== 'Tükendi' && p.active !== false && p.hidden !== true;

export async function alertAdd(req, res) {
  try {
    const { db, FieldValue } = fb();
    const b = bodyOf(req);
    const pid = String(b.productId || ''), email = String(b.email || '').trim().toLowerCase();
    if (!/^[A-Za-z0-9]{6,40}$/.test(pid)) return res.status(400).json({ error: 'Geçersiz ürün' });
    if (!okEmail(email)) return res.status(400).json({ error: 'Geçerli bir e-posta yazın' });
    const ps = await db.collection('products').doc(pid).get();
    if (!ps.exists) return res.status(404).json({ error: 'Ürün bulunamadı' });
    const key = pid + '_' + Buffer.from(email).toString('base64url').slice(0, 60);
    const ref = db.collection('stock_alerts').doc(key);
    const ex = await ref.get();
    if (ex.exists && !ex.data().sent) return res.status(200).json({ ok: true, already: true });
    await ref.set({ productId: pid, productName: ps.data().name || '', email, sent: false, createdAt: FieldValue.serverTimestamp() });
    return res.status(200).json({ ok: true });
  } catch (e) { return sendErr(res, e); }
}

async function mailTo(to, subject, html) {
  const key = process.env.RESEND_API_KEY, from = process.env.FROM_EMAIL || process.env.EMAIL_FROM;
  if (!key || !from) throw new Error('E-posta ayarı yok');
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject, html }), signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error('Resend ' + r.status);
}

function alertHtml(p, id) {
  const url = BASE + productPath({ ...p, id });
  return `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;background:#111;color:#e8e8e8;padding:24px;border-radius:12px">
  <div style="font-size:22px;letter-spacing:2px;color:#c8a96e;font-weight:bold">RETROPATCH</div>
  <h2 style="margin:18px 0 6px;font-size:20px">Beklediğiniz ürün stokta! 🎉</h2>
  <p style="color:#aaa;margin:0 0 16px">Haber vermemizi istediğiniz ürün tekrar satışta. Stoklar sınırlı olabilir.</p>
  ${p.image ? `<img src="${esc(img(p.image, 600))}" alt="" style="width:100%;border-radius:10px;display:block">` : ''}
  <div style="font-size:18px;margin:14px 0 4px">${esc(p.name || '')}</div>
  ${p.price ? `<div style="font-size:22px;color:#c8a96e;font-weight:bold">₺${esc(p.price)}</div>` : ''}
  <a href="${esc(url)}" style="display:inline-block;margin-top:16px;background:#c8a96e;color:#111;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:999px">ÜRÜNE GİT →</a>
  <p style="color:#777;font-size:11px;margin-top:22px">Bu e-postayı retropatch.com.tr'de "Stoka girince haber ver" dediğiniz için aldınız. Tek seferlik bir bildirimdir.</p></div>`;
}

// Bir ürün için bekleyen bildirimleri gönderir (ürün stoktaysa)
export async function sendForProduct(pid) {
  const { db, FieldValue } = fb();
  const ps = await db.collection('products').doc(pid).get();
  if (!ps.exists || !inStock(ps.data())) return { sent: 0, skipped: 'stokta değil' };
  const p = ps.data();
  const q = await db.collection('stock_alerts').where('productId', '==', pid).get();
  let sent = 0;
  for (const d of q.docs) {
    const a = d.data(); if (a.sent) continue;
    try { await mailTo(a.email, 'Stokta: ' + (p.name || 'beklediğiniz ürün'), alertHtml(p, pid)); await d.ref.update({ sent: true, sentAt: FieldValue.serverTimestamp() }); sent++; }
    catch (e) { console.error('[stockalert]', e.message); }
  }
  return { sent };
}

export async function alertSend(req, res) {
  try {
    const uid = await authUid(req);
    const { auth } = fb();
    const u = await auth.getUser(uid);
    const admins = ADMINS.concat(String(process.env.ADMIN_EMAIL || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean));
    if (!u.email || !admins.includes(u.email.toLowerCase())) return res.status(403).json({ error: 'Yetkisiz' });
    const pid = String(bodyOf(req).productId || '');
    if (!/^[A-Za-z0-9]{6,40}$/.test(pid)) return res.status(400).json({ error: 'Geçersiz ürün' });
    return res.status(200).json({ ok: true, ...(await sendForProduct(pid)) });
  } catch (e) { return sendErr(res, e); }
}

// Gece taraması: bekleyen bildirimi olan ve artık stokta olan tüm ürünler
export async function alertSweep() {
  const { db } = fb();
  const q = await db.collection('stock_alerts').where('sent', '==', false).limit(500).get();
  const pids = [...new Set(q.docs.map(d => d.data().productId))];
  let sent = 0;
  for (const pid of pids) { try { sent += (await sendForProduct(pid)).sent || 0; } catch (e) {} }
  return { pending: q.size, sent };
}
