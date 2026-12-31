// api/_catalog.mjs — Ürün kataloğu önbelleği (okuma tasarrufu)
// Ziyaretçiler ürünleri Firestore'dan tek tek okumak yerine bu listeyi alır:
//   GET  /api/track?catalog=1            → { builtAt, products:[...], reviews:{ [productId]: [{rating,text,userName,createdAt}] } }
//   POST /api/track?catalog=rebuild      → (admin) listeyi hemen yeniden kurar
// Liste tek bir dokümanda (cache/catalog) saklanır; 1 saatten eskiyse ilk istekte kendiliğinden yenilenir.
// CDN de 2 dakika saklar: günde en fazla birkaç yüz okuma + saatte bir yeniden kurulum (~ürün sayısı kadar okuma).
import { fb } from './_fb.mjs';

const ADMIN_EMAILS = ['retropatchyama@gmail.com', 'admin@retropatch.com'];
const MAX_AGE = 3600e3;
const DROP = new Set(['descOld', 'imageOrig']);   // sitede kullanılmayan, yer kaplayan alanlar

let mem = null;   // { builtAt, json } — Firestore okunamazsa son bilinen liste

// Firestore Timestamp → { __ts: ms } (istemci geri çevirir)
function ser(v) {
  if (v && typeof v.toMillis === 'function') return { __ts: v.toMillis() };
  if (Array.isArray(v)) return v.map(ser);
  if (v && typeof v === 'object') { const o = {}; for (const k in v) o[k] = ser(v[k]); return o; }
  return v;
}
const ms = v => (v && typeof v.toMillis === 'function') ? v.toMillis() : (Number(v) || 0);

async function build(db) {
  const ps = await db.collection('products').get();
  const products = ps.docs.map(d => { const o = { id: d.id }; const x = d.data() || {}; for (const k in x) if (!DROP.has(k)) o[k] = ser(x[k]); return o; });
  // Onaylı yorumlar: tek sorguda bütün ürünlerin yorumları (ürün başına en yeni 5)
  const reviews = {};
  try {
    const rs = await db.collectionGroup('reviews').get();
    rs.forEach(r => {
      const x = r.data() || {}; if (x.approved !== true) return;
      const pid = r.ref.parent.parent && r.ref.parent.parent.id; if (!pid) return;
      (reviews[pid] = reviews[pid] || []).push({ id: r.id, rating: Number(x.rating) || 0, text: String(x.text || '').slice(0, 600), userName: x.userName || '', createdAt: ser(x.createdAt) || null, _t: ms(x.createdAt) });
    });
    for (const k in reviews) reviews[k] = reviews[k].sort((a, b) => b._t - a._t).slice(0, 5).map(({ _t, ...r }) => r);
  } catch (e) { console.error('[catalog] reviews', e.message); }
  const builtAt = Date.now();
  const json = JSON.stringify({ builtAt, products, reviews });
  if (json.length < 950000) await db.collection('cache').doc('catalog').set({ builtAt, json });
  else console.error('[catalog] liste çok büyük, saklanmadı:', json.length);
  mem = { builtAt, json };
  return mem;
}

export async function getCatalog(db, force) {
  if (!force && mem && Date.now() - mem.builtAt < 120e3) return mem;   // aynı sunucu örneği: 2 dk
  if (!force) {
    try {
      const d = (await db.collection('cache').doc('catalog').get()).data();
      if (d && d.json && Date.now() - (d.builtAt || 0) < MAX_AGE) { mem = { builtAt: d.builtAt, json: d.json }; return mem; }
    } catch (e) { if (mem) return mem; throw e; }
  }
  try { return await build(db); } catch (e) { if (mem) return mem; throw e; }
}

export async function catalogApi(req, res) {
  const { db, auth } = fb();
  if (req.method === 'POST') {
    const m = String(req.headers.authorization || '').match(/^Bearer (.+)$/);
    if (!m) return res.status(401).json({ error: 'Oturum gerekli' });
    let u; try { u = await auth.verifyIdToken(m[1]); } catch (e) { return res.status(401).json({ error: 'Oturum doğrulanamadı' }); }
    if (!ADMIN_EMAILS.includes(u.email)) return res.status(403).json({ error: 'Yetkisiz' });
    try { const c = await getCatalog(db, true); return res.json({ ok: true, builtAt: c.builtAt, bytes: c.json.length }); }
    catch (e) { return res.status(503).json({ error: 'Liste yenilenemedi: ' + e.message }); }
  }
  try {
    const c = await getCatalog(db, false);
    res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=3600');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.status(200).send(c.json);
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(503).json({ error: 'Ürünler şu an yüklenemedi' });
  }
}
