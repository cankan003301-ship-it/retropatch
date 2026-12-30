// api/_account.mjs — Hesabım işlemleri (endpoint değildir; track.mjs üzerinden çağrılır)
//  POST /api/track?review=1  { orderId, productId, rating, text, photos[] }  → doğrulanmış alıcı yorumu (onay bekler)
//  POST /api/track?acct=del  { confirm: 'SİL' }                               → hesabı ve kişisel verileri siler
//  Authorization: Bearer <Firebase ID token>
import { fb } from './_fb.mjs';
import { bodyOf, authUid, sendErr } from './_http.mjs';

const SHIPPED = ['Kargoya Verildi', 'Dağıtımda', 'Teslim Edildi'];
const tsMs = t => { try { return t && t.toDate ? t.toDate().getTime() : (t && t._seconds ? t._seconds * 1000 : 0); } catch { return 0; } };
// Teslim edildi ya da kargoya verileli 3 gün oldu → değerlendirilebilir (Hesabım'daki rpCanReview ile aynı kural)
export function canReview(o) {
  if (!o || ['iptal', 'iade'].includes(o.status)) return false;
  const c = o.cargo || {};
  if (o.status === 'tamamlandı' || c.status === 'Teslim Edildi') return true;
  const shipped = SHIPPED.includes(c.status) || o.status === 'kargoda';
  const at = tsMs(c.shippedAt) || tsMs(c.updatedAt) || tsMs(o.updatedAt);
  return shipped && (!at || Date.now() - at > 3 * 864e5);
}
// Yorumda tam ad görünmesin: "Müfide K."
function shortName(n, email) {
  const p = String(n || '').trim().split(/\s+/).filter(Boolean);
  if (!p.length) return (String(email || '').split('@')[0] || 'Üye').slice(0, 2) + '***';
  return p.length === 1 ? p[0] : p[0] + ' ' + p[p.length - 1].charAt(0).toLocaleUpperCase('tr') + '.';
}

async function mail(subject, html) {
  const key = process.env.RESEND_API_KEY, to = process.env.ADMIN_EMAIL, from = process.env.FROM_EMAIL || process.env.EMAIL_FROM;
  if (!key || !to || !from) return;
  try {
    await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, html }), signal: AbortSignal.timeout(8000) });
  } catch (e) {}
}

export async function reviewSubmit(req, res) {
  try {
    const uid = await authUid(req);
    const { db, auth, FieldValue } = fb();
    const b = bodyOf(req);
    const orderId = String(b.orderId || ''), productId = String(b.productId || '');
    const rating = parseInt(b.rating, 10), text = String(b.text || '').trim().slice(0, 1000);
    const photos = (Array.isArray(b.photos) ? b.photos : []).map(String)
      .filter(u => /^https:\/\/ik\.imagekit\.io\/[\w\-./%?=&]+$/.test(u)).slice(0, 3);
    if (!/^[A-Za-z0-9]{6,40}$/.test(orderId) || !/^[A-Za-z0-9]{6,40}$/.test(productId)) return res.status(400).json({ error: 'Geçersiz istek' });
    if (!(rating >= 1 && rating <= 5)) return res.status(400).json({ error: 'Lütfen puan seçin' });
    if (text.length < 10) return res.status(400).json({ error: 'Yorum en az 10 karakter olmalı' });

    const user = await auth.getUser(uid);
    const os = await db.collection('orders').doc(orderId).get();
    const o = os.exists ? os.data() : null;
    const mine = o && (o.userId === uid || (user.email && String(o.userEmail || o.email || '').toLowerCase() === user.email.toLowerCase()));
    if (!mine) return res.status(404).json({ error: 'Sipariş bulunamadı' });
    if (!canReview(o)) return res.status(400).json({ error: 'Sipariş teslim edildikten sonra değerlendirebilirsiniz' });
    if (!(o.items || []).some(i => i.id === productId)) return res.status(400).json({ error: 'Bu ürün siparişte yok' });

    const key = orderId + '_' + productId;
    const ref = db.collection('products').doc(productId).collection('reviews').doc(key);
    if ((await ref.get()).exists) return res.status(409).json({ error: 'Bu ürünü zaten değerlendirdiniz' });
    await ref.set({
      userId: uid, userName: shortName(user.displayName, user.email), userEmail: user.email || '',
      productId, rating, text, photos, helpful: 0, approved: false, verified: true,
      orderId, orderCode: o.orderCode || '', createdAt: FieldValue.serverTimestamp()
    });
    await db.collection('users').doc(uid).set({ reviewed: { [key]: rating } }, { merge: true });
    return res.status(200).json({ ok: true });
  } catch (e) { return sendErr(res, e); }
}

export async function accountDelete(req, res) {
  try {
    const uid = await authUid(req);
    const { db, auth, FieldValue } = fb();
    if (String(bodyOf(req).confirm || '') !== 'SİL') return res.status(400).json({ error: 'Onay metni hatalı' });
    const user = await auth.getUser(uid).catch(() => null);
    const email = (user && user.email) || '';
    const uref = db.collection('users').doc(uid);
    // users/{uid} altındaki tüm alt koleksiyonlar (adresler, favoriler…) + belge
    for (const col of await uref.listCollections()) {
      const s = await col.get();
      for (let i = 0; i < s.docs.length; i += 400) {
        const batch = db.batch(); s.docs.slice(i, i + 400).forEach(d => batch.delete(d.ref)); await batch.commit();
      }
    }
    await uref.delete().catch(() => {});
    await db.collection('abandoned_carts').doc(uid).delete().catch(() => {});
    // Yorumlarda ad/e-posta anonimleşir (yorum metni kalır)
    try {
      const rs = await db.collectionGroup('reviews').where('userId', '==', uid).get();
      for (const d of rs.docs) await d.ref.update({ userName: 'Silinmiş üye', userEmail: '' });
    } catch (e) { console.error('[acct] reviews anon', e.message); }
    // Siparişler yasal saklama süresince kalır, yalnızca işaretlenir
    try {
      const os = await db.collection('orders').where('userId', '==', uid).get();
      for (const d of os.docs) await d.ref.update({ accountDeleted: true, accountDeletedAt: FieldValue.serverTimestamp() });
    } catch (e) {}
    await db.collection('account_deletions').add({ uid, email, at: FieldValue.serverTimestamp() });
    await auth.deleteUser(uid).catch(e => { if (e.code !== 'auth/user-not-found') throw e; });
    await mail('Hesap silindi: ' + (email || uid), `<p>Bir müşteri Hesabım sayfasından hesabını sildi.</p><p><b>E-posta:</b> ${email.replace(/[<>&]/g, '') || '—'}<br><b>UID:</b> ${uid}</p><p>Adresler, favoriler ve üyelik bilgileri silindi; siparişler yasal saklama süresi boyunca duruyor (accountDeleted işaretli).</p>`);
    return res.status(200).json({ ok: true });
  } catch (e) { return sendErr(res, e); }
}

// POST /api/track?galup=1  { photos[] (≤5, ImageKit), caption }  → üye, "Müşterilerimizden" bölümü için fotoğraf yükler (admin onayı bekler)
export async function galleryUpload(req, res) {
  try {
    const uid = await authUid(req);
    const { db, FieldValue } = fb();
    const b = bodyOf(req);
    const photos = (Array.isArray(b.photos) ? b.photos : []).map(String).filter(u => /^https:\/\/ik\.imagekit\.io\/[\w\-./%]+$/.test(u));
    const site = (await db.collection('settings').doc('site').get()).data() || {}, max = Math.max(1, Math.min(20, Number(site.galMax) || 5));
    if (site.galUpload === false) return res.status(403).json({ error: 'Fotoğraf paylaşımı şu an kapalı' });
    photos.splice(max);
    if (!photos.length) return res.status(400).json({ error: 'En az bir fotoğraf ekleyin' });
    if (!b.consent) return res.status(400).json({ error: 'Paylaşım iznini onaylayın' });
    const caption = String(b.caption || '').replace(/[<>]/g, '').trim().slice(0, 80);
    const pend = await db.collection('gallery').where('userId', '==', uid).where('pending', '==', true).get();
    if (pend.size + photos.length > max) return res.status(429).json({ error: 'Onay bekleyen en fazla ' + max + ' fotoğrafınız olabilir' });
    const u = (await db.collection('users').doc(uid).get()).data() || {};
    const nm = String(u.name || u.displayName || '').trim().split(/\s+/), who = nm[0] ? nm[0] + (nm[1] ? ' ' + nm[1][0] + '.' : '') : 'Müşterimiz';
    const batch = db.batch(), now = Date.now();
    photos.forEach((url, k) => batch.set(db.collection('gallery').doc(), { url, caption: caption ? who + ' · ' + caption : who, userId: uid, source: 'member', pending: true, active: false, consent: true, order: now + k, createdAt: FieldValue.serverTimestamp() }));
    await batch.commit();
    try {
      const key = process.env.RESEND_API_KEY, to = process.env.ADMIN_EMAIL;
      if (key && to) await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(6000),
        body: JSON.stringify({ from: process.env.FROM_EMAIL || 'onboarding@resend.dev', to, subject: '📸 Yeni müşteri fotoğrafı onay bekliyor (' + photos.length + ')',
          html: '<div style="font-family:Arial,sans-serif;font-size:14px">' + photos.map(p => '<img src="' + p + '" style="width:140px;height:140px;object-fit:cover;margin:4px">').join('') + '<p>' + who + (caption ? ' · ' + caption : '') + '</p><a href="https://www.retropatch.com.tr/admin.html">Admin → Medya → Galeri</a></div>' }) });
    } catch (e) {}
    res.status(200).json({ ok: true, n: photos.length });
  } catch (e) { return sendErr(res, e, '[galup]'); }
}
