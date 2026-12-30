// api/sitemap.mjs — /sitemap.xml: sabit sayfalar + Firestore'daki tüm ürün sayfaları
// vercel.json: { "source": "/sitemap.xml", "destination": "/api/sitemap" }
import { BASE, productPath, catPath, esc, img, allProducts } from './_seo.mjs';

const STATIC = [
  ['/', 'weekly', '1.0'],
  ['/urunler.html', 'daily', '0.9'],
  ['/dijital-dosyalar.html', 'weekly', '0.8'],
  ['/arma-dene.html', 'weekly', '0.8'],
  ['/sapka.html', 'weekly', '0.7'],
  ['/canta-anahtarlik.html', 'weekly', '0.7'],
  ['/tisort-sweatshirt.html', 'weekly', '0.7'],
  ['/rehber.html', 'monthly', '0.8'],
  ['/hakkimizda.html', 'monthly', '0.5'],
  ['/ozel-nakis-arma.html', 'monthly', '0.8'],
  ['/kisiye-ozel-yama.html', 'monthly', '0.8'],
  ['/logolu-arma.html', 'monthly', '0.8'],
  ['/cirtli-arma.html', 'monthly', '0.8'],
  ['/utuyle-yapisan-arma.html', 'monthly', '0.8'],
  ['/nakis-arma-fiyatlari.html', 'weekly', '0.8'],
  ['/toplu-arma-uretimi.html', 'monthly', '0.8'],
  ['/nakis-yama-nasil-yapilir.html', 'monthly', '0.7'],
  ['/takip.html', 'monthly', '0.3'],
  ['/yasal.html', 'yearly', '0.2'],
];

// ── Google Merchant Center / Meta (Facebook-Instagram) ürün listesi ──
//  /merchant.xml  →  /api/sitemap?feed=google   (vercel.json rewrite)
const BACK_TXT = 'Arka yüzey seçenekleri: düz (dikilerek), ütüyle yapışan veya cırt cırtlı.';
function feedItem(p) {
  const price = Number(p.price) || 0, old = Number(p.oldPrice) || 0;
  const out = p.status === 'Tükendi';
  const size = String(p.size || '').replace(/(\s*cm)+\s*$/i, '').trim();
  const sizeTxt = size ? (/\d\s*[x×]\s*\d/i.test(size) ? size + ' cm' : size) : '';
  const name = String(p.name || '').replace(/(\s*cm)+\s*$/i, ' cm').trim();
  const title = name + (sizeTxt && !name.includes(size) ? ' ' + sizeTxt : '');
  const d0 = String(p.desc || '').trim(), rich = /Arka yüzey/i.test(d0);
  const desc = (rich ? [d0, 'Türkiye\'de üretilir; 1–2 iş gününde kargoda.']
    : [d0 || (p.name + ' — makine nakışı patch / arma.'), sizeTxt ? 'Ölçü: ' + sizeTxt + '.' : '', BACK_TXT, 'Kenarları overlok, kumaş zemin. Türkiye\'de üretilir; 1–2 iş gününde kargoda.']).filter(Boolean).join(' ').replace(/\s*\n+\s*/g, ' ');
  const t = (k, v) => v === '' || v == null ? '' : `<g:${k}>${esc(v)}</g:${k}>`;
  return `<item>
${t('id', p.id)}
<title>${esc(title.slice(0, 150))}</title>
<description>${esc(desc.slice(0, 4900))}</description>
<link>${esc(BASE + productPath(p))}</link>
${t('image_link', /ik\.imagekit\.io/.test(p.image) && !/[?&]tr=/.test(p.image) ? p.image + (p.image.includes('?') ? '&' : '?') + 'tr=w-1200,q-85,f-jpg' : p.image)}
${t('availability', out ? 'out_of_stock' : 'in_stock')}
${t('price', (old > price ? old : price).toFixed(2) + ' TRY')}
${old > price ? t('sale_price', price.toFixed(2) + ' TRY') : ''}
${t('brand', 'RetroPatch')}
${t('condition', 'new')}
${t('identifier_exists', 'no')}
${t('product_type', ['Nakış Yama', p.cat].filter(Boolean).join(' > '))}
${sizeTxt ? t('size', sizeTxt) : ''}
${t('material', 'Nakış ipliği, kumaş')}
</item>`;
}

export default async function handler(req, res) {
  if (req.query && req.query.feed) {
    let list = [];
    try { list = await allProducts(); } catch (e) { console.error('[feed]', e); }
    list = list.filter(p => p.active !== false && p.hidden !== true && Number(p.price) > 0 && p.image && /^https?:/.test(p.image));
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', `public, s-maxage=${list.length ? 3600 : 60}, stale-while-revalidate=86400`);
    return res.status(200).end(`<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">
<channel>
<title>RetroPatch — Nakış Patch ve Arma</title>
<link>${BASE}/</link>
<description>Makine nakışı patch, arma ve yama. Hazır ürünler ve kişiye özel üretim.</description>
${list.map(feedItem).join('\n')}
</channel>
</rss>
`);
  }
  let products = [];
  try { products = await allProducts(); }
  catch (e) { console.error('[sitemap]', e); }   // ürünler okunamazsa en azından sabit sayfaları ver

  const day = d => (d && d.toDate ? d.toDate() : new Date()).toISOString().slice(0, 10);
  const urls = [
    ...STATIC.map(([p, f, pr]) => `<url><loc>${BASE}${p}</loc><changefreq>${f}</changefreq><priority>${pr}</priority></url>`),
    ...[...new Set(products.filter(p => p.active !== false && p.hidden !== true && p.cat).map(p => p.cat))].map(c => `<url><loc>${esc(BASE + catPath(c))}</loc><changefreq>weekly</changefreq><priority>0.85</priority></url>`),
    ...products.filter(p => p.active !== false && p.hidden !== true).map(p => `<url><loc>${esc(BASE + productPath(p))}</loc>${p.createdAt ? `<lastmod>${day(p.createdAt)}</lastmod>` : ''}<changefreq>weekly</changefreq><priority>0.8</priority>`
      + (p.image ? `<image:image><image:loc>${esc(img(p.image, 1200))}</image:loc></image:image>` : '') + '</url>'),
  ];

  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', `public, s-maxage=${products.length ? 3600 : 60}, stale-while-revalidate=86400`);
  res.status(200).end(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urls.join('\n')}
</urlset>
`);
}
