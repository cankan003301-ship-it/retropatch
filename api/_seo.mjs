// api/_seo.mjs — ürün sayfaları ve site haritası için ortak yardımcılar (endpoint değildir)
import { fb } from './_fb.mjs';

export const BASE = 'https://www.retropatch.com.tr';

const TR = { ç: 'c', ğ: 'g', ı: 'i', i: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };

// "Attack On Titan Keşif Birliği" -> "attack-on-titan-kesif-birligi"
// Aynı fonksiyon urunler.html ve kategori sayfalarında (rpSlug) da var; ikisi aynı kalmalı.
export function slugify(s) {
  return String(s || '')
    .toLocaleLowerCase('tr')
    .replace(/[çğıiöşüâîû]/g, c => TR[c] || c)
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'urun';
}

export const productPath = p => `/urun/${slugify(p.name)}-${p.id}`;
export const catPath = c => `/kategori/${slugify(c)}`;

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ImageKit adreslerine boyut/format dönüşümü ekler
export function img(url, w) {
  if (!url) return '';
  if (!/ik\.imagekit\.io/.test(url)) return url;
  return url + (url.includes('?') ? '&' : '?') + `tr=w-${w},q-80,f-auto`;
}

// Sıcak fonksiyon örneklerinde Firestore okumalarını azaltmak için kısa önbellek
let cache = { at: 0, list: null };
export async function allProducts() {
  if (cache.list && Date.now() - cache.at < 5 * 60 * 1000) return cache.list;
  // Firestore anlık hata verirse: bir kez daha dene, yine olmazsa eldeki eski listeyi ver (Google 5xx görmesin)
  // Önce katalog önbelleği (tek doküman okuması); olmazsa doğrudan Firestore
  try {
    const { getCatalog } = await import('./_catalog.mjs');
    const c = JSON.parse((await getCatalog(fb().db, false)).json);
    const rv = v => (v && typeof v === 'object') ? (typeof v.__ts === 'number' && Object.keys(v).length === 1 ? { _seconds: Math.floor(v.__ts / 1000), toDate: () => new Date(v.__ts), toMillis: () => v.__ts } : Array.isArray(v) ? v.map(rv) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, rv(x)]))) : v;
    const list = c.products.map(rv).filter(p => p.name);
    if (list.length) { cache = { at: Date.now(), list }; return list; }
  } catch (e) { console.error('[seo] catalog', e.message); }
  let snap;
  for (let i = 0; i < 2; i++) {
    try { snap = await fb().db.collection('products').get(); break; }
    catch (e) {
      console.error('[seo] products', i, e.message);
      if (i === 1) { if (cache.list) return cache.list; throw e; }
      await new Promise(r => setTimeout(r, 400));
    }
  }
  const list = snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(p => p.name);
  cache = { at: Date.now(), list };
  return list;
}
