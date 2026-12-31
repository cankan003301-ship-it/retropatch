// api/urun.mjs — /urun/<ad>-<id> adresindeki ürün sayfasını sunucuda üretir (arama motorları için)
// vercel.json: { "source": "/urun/:slug", "destination": "/api/urun?slug=:slug" }
import { BASE, productPath, catPath, slugify, esc, img, allProducts } from './_seo.mjs';
import { fb } from './_fb.mjs';
import { siteStatus, closedPage } from './_sitestatus.mjs';

const CAT_PAGES = [
  [['şapka', 'sapka', 'kep'], '/sapka.html'],
  [['tişört', 'tisort', 'sweatshirt'], '/tisort-sweatshirt.html'],
  [['çanta', 'canta', 'anahtarlık', 'anahtarlik'], '/canta-anahtarlik.html'],
];
function catHref(cat) {
  const c = String(cat || '').toLocaleLowerCase('tr');
  for (const [keys, href] of CAT_PAGES) if (keys.some(k => c.includes(k))) return href;
  return cat ? catPath(cat) : '/urunler.html';
}

const CSS = `:root{--bg:#0a0a0a;--bg2:#121212;--bg3:#1a1a1a;--border:#262626;--text:#e8e8e8;--muted:#9a9a9a;--accent:#c8a96e}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font-family:'Barlow',system-ui,sans-serif;line-height:1.6}
a{color:inherit}
.top{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:14px 24px;border-bottom:1px solid var(--border)}
.top img{height:34px;width:auto;display:block}
.top nav{display:flex;gap:20px;font-family:'Barlow Condensed',sans-serif;font-weight:600;letter-spacing:1.5px;font-size:14px}
.top nav a{text-decoration:none;color:var(--muted);white-space:nowrap}.top nav a:hover{color:var(--accent)}
main{max-width:1120px;margin:0 auto;padding:24px}
.crumb{font-size:13px;color:var(--muted);margin-bottom:20px}
.crumb a{text-decoration:none}.crumb a:hover{color:var(--accent)}
.prod{display:grid;grid-template-columns:1fr 1fr;gap:40px;align-items:start}
.pimg{background:var(--bg3);border:1px solid var(--border);border-radius:12px;overflow:hidden;aspect-ratio:1}
.pimg img{width:100%;height:100%;object-fit:cover;display:block}
.cat{font-family:'Barlow Condensed',sans-serif;letter-spacing:2px;text-transform:uppercase;color:var(--accent);font-size:13px}
h1{font-family:'Bebas Neue',sans-serif;font-weight:400;font-size:clamp(34px,5vw,52px);letter-spacing:1.5px;line-height:1.05;margin:6px 0 12px}
.price{font-family:'Bebas Neue',sans-serif;font-size:40px;color:var(--accent);letter-spacing:1px}
.badge{display:inline-block;margin-left:12px;padding:3px 10px;border:1px solid var(--border);border-radius:99px;font-size:12px;vertical-align:middle}
.badge.out{color:#e06c6c;border-color:#5a2a2a}
.desc{color:#cfcfcf;white-space:pre-line;margin:16px 0}
dl{display:grid;grid-template-columns:auto 1fr;gap:6px 18px;margin:18px 0;font-size:15px}
dt{color:var(--muted)}dd{margin:0}
.btns{display:flex;flex-wrap:wrap;gap:12px;margin-top:22px}
.btn{display:inline-flex;align-items:center;justify-content:center;padding:14px 22px;border-radius:10px;font-family:'Barlow Condensed',sans-serif;font-weight:700;letter-spacing:2px;font-size:15px;text-decoration:none}
.btn-p{background:var(--accent);color:#000}.btn-s{border:1px solid var(--border);color:var(--text)}
.btn-s:hover{border-color:var(--accent)}
.note{font-size:13px;color:var(--muted);margin-top:14px}
.ship{margin:12px 0 0;padding:9px 12px;border:1px solid rgba(46,204,113,.35);background:rgba(46,204,113,.06);font-size:13px;color:#cfe9d9}
h2{font-family:'Bebas Neue',sans-serif;font-weight:400;letter-spacing:2px;font-size:32px;margin:56px 0 18px}
.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:16px}
.card{text-decoration:none;background:var(--bg2);border:1px solid var(--border);border-radius:10px;overflow:hidden;display:block}
.card:hover{border-color:var(--accent)}
.card img{width:100%;aspect-ratio:1;object-fit:cover;display:block;background:var(--bg3)}
.card div{padding:10px 12px;font-size:14px}.card b{display:block;color:var(--accent);font-weight:600}
.rv{background:var(--bg2);border:1px solid var(--border);border-radius:12px;padding:14px 16px;margin-bottom:10px}
.rv-h{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;font-size:14px}.rv-s{color:var(--accent);margin-left:auto;letter-spacing:1px}
.rv-v{font-size:11px;color:#6fcf97;border:1px solid rgba(111,207,151,.4);border-radius:99px;padding:1px 8px}
.rv p{margin:8px 0 0;color:#cfcfcf;font-size:14px;white-space:pre-line}.rv-ph{display:flex;gap:8px;margin-top:10px}.rv-ph img{width:96px;height:96px;object-fit:cover;border-radius:8px;background:var(--bg3)}
footer{border-top:1px solid var(--border);margin-top:64px;padding:24px;text-align:center;font-size:13px;color:var(--muted)}
footer a{margin:0 8px;text-decoration:none}footer a:hover{color:var(--accent)}
@media (max-width:760px){.prod{grid-template-columns:1fr;gap:20px}.grid{grid-template-columns:repeat(2,1fr)}.top{padding:12px 16px}.top nav{gap:12px;font-size:13px}main{padding:16px}.top img{height:28px;width:auto}}
@media (max-width:420px){.hide-s{display:none}}`;

const AVAIL = { 'Tükendi': 'https://schema.org/OutOfStock', 'Son 3': 'https://schema.org/LimitedAvailability' };

function notFound(res) {
  res.status(404).setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=60');
  res.end(`<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="robots" content="noindex">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Ürün bulunamadı — RetroPatch</title>
<style>body{background:#0a0a0a;color:#e8e8e8;font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0;padding:16px;text-align:center}a{color:#c8a96e}</style><!-- Google tag (gtag.js) — izin modu: ziyaretçi çerez bildiriminde "Kabul" demeden analiz çerezi yazılmaz -->
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  (function(){var ok=null;try{ok=localStorage.getItem('rp_consent');}catch(e){}
    gtag('consent','default',{analytics_storage:ok==='granted'?'granted':'denied',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'});})();
  gtag('js', new Date());
  gtag('config', 'G-FYYNJKZTVL');
</script>
<script async src="https://www.googletagmanager.com/gtag/js?id=G-FYYNJKZTVL"></script>
</head>
<body><div><h1>Ürün bulunamadı</h1><p>Bu ürün kaldırılmış olabilir. <a href="/urunler.html">Tüm ürünlere göz atın</a>.</p></div></body></html>`);
}

// ── Kategori sayfası: /kategori/<slug>  (vercel.json → /api/urun?kat=<slug>) ──
const GA = `<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}(function(){var ok=null;try{ok=localStorage.getItem('rp_consent');}catch(e){}gtag('consent','default',{analytics_storage:ok==='granted'?'granted':'denied',ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'});})();gtag('js',new Date());gtag('config','G-FYYNJKZTVL');</script><script async src="https://www.googletagmanager.com/gtag/js?id=G-FYYNJKZTVL"></script>`;
async function renderCat(req, res) {
  const want = String(req.query.kat || '');
  let products;
  try { products = await allProducts(); }
  catch (e) { console.error('[kategori]', e); res.status(503).setHeader('Retry-After', '60'); return res.end('Geçici hata'); }
  const live = products.filter(p => p.active !== false && p.hidden !== true && p.cat);
  const cats = [...new Set(live.map(p => p.cat))];
  const cat = cats.find(c => slugify(c) === want);
  if (!cat) return notFound(res);
  const list = live.filter(p => p.cat === cat).sort((a, b) => (a.status === 'Tükendi') - (b.status === 'Tükendi') || (Number(b.sales) || 0) - (Number(a.sales) || 0));
  const prices = list.map(p => Number(p.price) || 0).filter(Boolean);
  const lo = prices.length ? Math.min(...prices) : 0, hi = prices.length ? Math.max(...prices) : 0;
  const url = BASE + catPath(cat);
  const name = /patch|yama|arma/i.test(cat) ? cat : cat + ' Patch';
  const title = `${name} Modelleri ve Fiyatları — RetroPatch`;
  const metaDesc = `${list.length} model ${name.toLocaleLowerCase('tr')}${lo ? (hi > lo ? `, ₺${lo}–₺${hi} arası fiyatlarla` : `, ₺${lo} fiyatla`) : ''}. Makine nakışı, ütüyle yapışan veya cırtlı arka yüzey seçeneği, 1–2 iş gününde kargo.`;
  const ld = [
    { '@context': 'https://schema.org', '@type': 'CollectionPage', name: title, url, description: metaDesc,
      mainEntity: { '@type': 'ItemList', numberOfItems: list.length, itemListElement: list.slice(0, 50).map((p, k) => ({ '@type': 'ListItem', position: k + 1, url: BASE + productPath(p), name: p.name })) } },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Ana Sayfa', item: BASE + '/' },
      { '@type': 'ListItem', position: 2, name: 'Ürünler', item: BASE + '/urunler.html' },
      { '@type': 'ListItem', position: 3, name: cat, item: url }] }
  ];
  const others = cats.filter(c => c !== cat).map(c => [c, live.filter(p => p.cat === c).length]).sort((a, b) => b[1] - a[1]);
  const html = `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(metaDesc)}">
<link rel="canonical" href="${esc(url)}">
<meta name="robots" content="index, follow, max-image-preview:large">
<meta property="og:type" content="website"><meta property="og:url" content="${esc(url)}"><meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(metaDesc)}"><meta property="og:image" content="${esc(img(list[0] && list[0].image, 1200) || BASE + '/og-image.jpg')}">
<meta property="og:locale" content="tr_TR"><meta property="og:site_name" content="RetroPatch">
<link rel="icon" href="/favicon.ico" sizes="any"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><meta name="theme-color" content="#0a0a0a">
<link rel="preconnect" href="https://ik.imagekit.io"><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Barlow:wght@400;500;600&family=Barlow+Condensed:wght@600;700&display=swap" rel="stylesheet">
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>
<style>
${CSS}
.intro{color:#cfcfcf;max-width:780px;margin:0 0 26px}.intro b{color:var(--text)}
.chips{display:flex;flex-wrap:wrap;gap:8px}.chips a{text-decoration:none;border:1px solid var(--border);border-radius:99px;padding:6px 14px;font-size:14px;color:var(--muted)}.chips a:hover{border-color:var(--accent);color:var(--accent)}
.card .out{color:#e06c6c;font-size:12px;font-weight:400}
.faq details{border-bottom:1px solid var(--border);padding:12px 0}.faq summary{cursor:pointer;font-weight:600}.faq p{color:#cfcfcf;margin:8px 0 0}
</style>
${GA}
</head>
<body>
<header class="top">
  <a href="/" aria-label="RetroPatch ana sayfa"><img src="/retro_logo.png" alt="RetroPatch" width="164" height="34"></a>
  <nav><a href="/urunler.html">ÜRÜNLER</a><a href="/#siparis" class="hide-s">ÖZEL SİPARİŞ</a><a href="/sepet.html">SEPET</a></nav>
</header>
<main>
  <nav class="crumb" aria-label="Sayfa yolu"><a href="/">Ana Sayfa</a> › <a href="/urunler.html">Ürünler</a> › <span>${esc(cat)}</span></nav>
  <h1>${esc(name)} Modelleri</h1>
  <p class="intro"><b>${list.length} model</b> ${esc(name.toLocaleLowerCase('tr'))}${lo ? (hi > lo ? `, <b>₺${esc(lo)}–₺${esc(hi)}</b> arası fiyatlarla` : `, <b>₺${esc(lo)}</b> fiyatla`) : ''}. Tüm ürünler Mersin'de kendi üretimimizdir, makine nakışıyla işlenir; kenarları overlok ile bitirilir. Sepete eklerken arka yüzeyi seçebilirsiniz: <b>düz</b> (dikilerek), <b>ütüyle yapışan</b> veya <b>cırt cırtlı</b>. Hazır ürünler 1–2 iş gününde kargoya verilir. Aradığınız model yoksa kendi tasarımınızla <a href="/#siparis" style="color:var(--accent)">özel sipariş</a> verebilirsiniz.</p>
  <div class="grid">${list.map(p => `
    <a class="card" href="${esc(productPath(p))}"><img src="${esc(img(p.image, 400))}" alt="${esc(p.name)} nakış patch" loading="lazy" decoding="async" width="400" height="400"><div>${esc(p.name)}${p.price ? `<b>₺${esc(p.price)}${p.status === 'Tükendi' ? ' <span class="out">· Tükendi</span>' : ''}</b>` : ''}</div></a>`).join('')}
  </div>
  <section class="faq"><h2>Sık Sorulanlar</h2>
    <details><summary>Patch nasıl uygulanır?</summary><p>Düz arka yüzeyli patch iğne iplikle veya dikiş makinesiyle dikilir. Ütüyle yapışan patch, üstüne ince bir bez konup 20–30 saniye ütüyle bastırılarak yapıştırılır. Cırt cırtlı patch, karşı parçası dikilen yüzeye takılıp çıkarılabilir.</p></details>
    <details><summary>Kaç günde kargoya verilir?</summary><p>Stoktaki ürünler 1–2 iş gününde kargoya verilir, kargo süresi 1–3 iş günüdür.</p></details>
    <details><summary>Farklı ölçü veya kendi logomla yaptırabilir miyim?</summary><p>Evet. <a href="/#siparis" style="color:var(--accent)">Özel sipariş</a> formundan tasarımınızı yükleyin; tek adetten toplu siparişe kadar üretiyoruz.</p></details>
  </section>
  ${others.length ? `<section><h2>Diğer Kategoriler</h2><div class="chips">${others.map(([c, n]) => `<a href="${esc(catHref(c))}">${esc(c)} (${n})</a>`).join('')}</div></section>` : ''}
</main>
<footer>
  <a href="/urunler.html">Tüm Ürünler</a><a href="/dijital-dosyalar.html">Dijital Dosyalar</a><a href="/yasal.html#sozlesme">Mesafeli Satış Sözleşmesi</a><a href="/yasal.html#iade">İade</a><a href="/yasal.html#kvkk">KVKK</a>
  <p>RetroPatch · Mersin</p>
</footer>
<script>fetch('/api/track?site=1').then(function(r){return r.json()}).then(function(s){if(s&&s.mode==='closed'&&s.page){document.open();document.write(s.page);document.close();}else if(s&&s.catalog&&s.mode==='open'){var c=document.createElement('div');c.setAttribute('role','status');c.style.cssText='background:#1f6f43;color:#fff;text-align:center;padding:10px 14px;font:600 14px/1.5 Arial,sans-serif';document.querySelectorAll('a').forEach(function(a){if(a.textContent==='SEPETE EKLE')a.textContent='LİSTEYE EKLE';else if(a.textContent==='SEPET')a.textContent='SİPARİŞ LİSTESİ';});c.textContent='📲 Siparişlerimizi WhatsApp üzerinden alıyoruz. Ürünleri listenize ekleyin, sipariş listesinde "WhatsApp\\'tan sipariş ver"e basın.';document.body.insertBefore(c,document.body.firstChild);}else if(s&&s.mode==='orders'){var d=document.createElement('div');d.setAttribute('role','status');d.style.cssText='background:#7a1d1d;color:#fff;text-align:center;padding:10px 14px;font:600 14px/1.5 Arial,sans-serif';d.textContent='🛑 Şu an sipariş almıyoruz.'+(s.message?' '+s.message:'');document.body.insertBefore(d,document.body.firstChild);}}).catch(function(){});</script>
</body>
</html>`;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=86400');
  res.status(200).end(html);
}

export default async function handler(req, res) {
  try {   // site tamamen kapalıysa bakım sayfası (arama motorları için 503 + Retry-After)
    const st = await siteStatus(fb().db);
    if (st.mode === 'closed') {
      res.status(503).setHeader('Retry-After', '3600'); res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.setHeader('Cache-Control', 'no-store');
      return res.end(closedPage(st));
    }
  } catch (e) {}
  if (req.query && req.query.kat) return renderCat(req, res);
  const slug = String(req.query.slug || '');
  const id = slug.slice(slug.lastIndexOf('-') + 1);
  if (!/^[A-Za-z0-9]{6,40}$/.test(id)) return notFound(res);

  let products;
  try { products = await allProducts(); }
  catch (e) { console.error('[urun]', e); res.status(503).setHeader('Retry-After', '60'); return res.end('Geçici hata'); }

  const p = products.find(x => x.id === id);
  if (!p || p.hidden === true || p.active === false) return notFound(res);

  // Ürün adı değiştiyse eski adres yeni adrese kalıcı yönlenir
  const path = productPath(p);
  if (`/urun/${slug}` !== path) { res.statusCode = 301; res.setHeader('Location', path); return res.end(); }

  const url = BASE + path;
  const price = parseFloat(p.price) || 0;
  const status = p.status || 'Stokta';
  const desc = String(p.desc || '').trim();
  const metaDesc = (desc ? desc.replace(/\s+/g, ' ').slice(0, 140) + ' · ' : `${p.name} — makine nakışı ile üretilmiş ${p.cat ? p.cat.toLocaleLowerCase('tr') + ' ' : ''}yama. `)
    + (price ? `₺${price}. ` : '') + 'Tek adetten sipariş, hızlı kargo.';
  const image = img(p.image, 1200) || `${BASE}/og-image.jpg`;
  const title = `${p.name}${/yama|patch/i.test(p.name) ? '' : ' Nakış Yama'} — RetroPatch`;
  const cHref = catHref(p.cat);

  // Onaylı yorumlar → sayfada görünür + Google için aggregateRating / review
  let revs = [];
  try {
    const rs = await fb().db.collection('products').doc(p.id).collection('reviews').where('approved', '==', true).limit(200).get();
    revs = rs.docs.map(d => d.data()).filter(r => r.rating >= 1 && r.rating <= 5)
      .sort((a, b) => ((b.createdAt && b.createdAt._seconds) || 0) - ((a.createdAt && a.createdAt._seconds) || 0));
  } catch (e) { console.error('[urun] reviews', e.message); }
  const avg = revs.length ? revs.reduce((t, r) => t + r.rating, 0) / revs.length : 0;
  // Kargo bilgisi (Admin → Kargo ayarları): ürün sayfasında teslim süresi + Google için shippingDetails
  let ship = globalThis.__RP_SHIP__ || null;   // son başarılı okuma (kota/geçici hata olursa bu kullanılır)
  try {
    const k = (await fb().db.collection('settings').doc('kargo').get()).data() || {};
    const ps = (Array.isArray(k.companies) ? k.companies : []).filter(c => c && c.active !== false && Number(c.price) > 0).map(c => Number(c.price));
    const days = parseInt(String(k.sure || ''), 10);
    ship = { sure: String(k.sure || '').trim(), days: days > 0 && days < 30 ? days : 3, min: ps.length ? Math.min(...ps) : 0, limit: Number(k.limit) > 0 ? Number(k.limit) : 0 };
    globalThis.__RP_SHIP__ = ship;
  } catch (e) {}
  const tlS = n => '₺' + Number(n).toLocaleString('tr-TR');
  const shipLine = ship ? `🚚 <b>${esc(ship.sure ? ship.sure.toLocaleLowerCase('tr') + ' içinde' : ship.days + ' iş günü içinde')} kargoda</b>${ship.min ? ` · Kargo ${esc(tlS(ship.min))}'den başlar` : ''}${ship.limit ? ` · ${esc(tlS(ship.limit))} ve üzeri ücretsiz` : ''}` : '';
  const rDate = r => { try { return r.createdAt && r.createdAt.toDate ? r.createdAt.toDate().toISOString().slice(0, 10) : undefined; } catch { return undefined; } };

  const related = products
    .filter(x => x.id !== p.id && x.cat === p.cat && x.hidden !== true && x.active !== false)
    .sort((a, b) => (b.sales || 0) - (a.sales || 0))
    .slice(0, 8);

  // Google "Ürün snippet'leri": Product için offers (fiyat) ZORUNLU. Fiyatı olmayan ürünlerde
  // Product şeması hiç yazılmaz (kritik hata verir); yalnızca BreadcrumbList kalır.
  const priceValidUntil = new Date(Date.now() + 365 * 864e5).toISOString().slice(0, 10);
  const productLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: p.name,
    description: desc || metaDesc,
    image: p.image ? [img(p.image, 1200)] : undefined,
    sku: p.id,
    category: p.cat || undefined,
    brand: { '@type': 'Brand', name: 'RetroPatch' },
    url,
    offers: {
      '@type': 'Offer',
      url,
      price: price.toFixed(2),
      priceCurrency: 'TRY',
      priceValidUntil,
      availability: AVAIL[status] || 'https://schema.org/InStock',
      itemCondition: 'https://schema.org/NewCondition',
      seller: { '@type': 'Organization', name: 'RetroPatch' },
      ...(ship && ship.min ? { shippingDetails: {
        '@type': 'OfferShippingDetails',
        shippingRate: { '@type': 'MonetaryAmount', value: (ship.limit && price >= ship.limit ? 0 : ship.min).toFixed(2), currency: 'TRY' },
        shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'TR' },
        deliveryTime: { '@type': 'ShippingDeliveryTime',
          handlingTime: { '@type': 'QuantitativeValue', minValue: 1, maxValue: ship.days, unitCode: 'DAY' },
          transitTime: { '@type': 'QuantitativeValue', minValue: 1, maxValue: 3, unitCode: 'DAY' } }
      } } : {}),
      hasMerchantReturnPolicy: { '@type': 'MerchantReturnPolicy', applicableCountry: 'TR', returnPolicyCategory: 'https://schema.org/MerchantReturnNotPermitted' },
    },
    ...(revs.length ? {
      aggregateRating: { '@type': 'AggregateRating', ratingValue: avg.toFixed(1), reviewCount: revs.length, bestRating: '5', worstRating: '1' },
      review: revs.slice(0, 5).map(r => ({
        '@type': 'Review', reviewRating: { '@type': 'Rating', ratingValue: r.rating, bestRating: '5' },
        author: { '@type': 'Person', name: r.userName || 'Üye' }, datePublished: rDate(r), reviewBody: String(r.text || '').slice(0, 500)
      }))
    } : {}),
  };
  const ld = [...(price > 0 ? [productLd] : []), {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Ana Sayfa', item: BASE + '/' },
      { '@type': 'ListItem', position: 2, name: p.cat || 'Ürünler', item: BASE + cHref },
      { '@type': 'ListItem', position: 3, name: p.name, item: url },
    ],
  }];
  const ldJson = JSON.stringify(ld).replace(/</g, '\\u003c');

  const specs = [
    p.cat && ['Kategori', p.cat],
    p.size && p.size.trim() !== 'cm' && ['Boyut', p.size],
    ['Stok', status],
  ].filter(Boolean);

  const shopHref = `/urunler.html#prod-${p.id}`;
  const wa = 'https://wa.me/905375295290?text=' + encodeURIComponent(`Merhaba, "${p.name}" ürünü hakkında bilgi almak istiyorum: ${url}`);

  const html = `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(metaDesc)}">
<link rel="canonical" href="${esc(url)}">
<meta name="robots" content="index, follow, max-image-preview:large">
<meta property="og:type" content="product">
<meta property="og:url" content="${esc(url)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(metaDesc)}">
<meta property="og:image" content="${esc(image)}">
<meta property="og:locale" content="tr_TR">
<meta property="og:site_name" content="RetroPatch">
${price ? `<meta property="product:price:amount" content="${price.toFixed(2)}">\n<meta property="product:price:currency" content="TRY">` : ''}
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(metaDesc)}">
<meta name="twitter:image" content="${esc(image)}">
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="48x48" href="/favicon-48.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="theme-color" content="#0a0a0a">
<link rel="preconnect" href="https://ik.imagekit.io">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Barlow:wght@400;500;600&family=Barlow+Condensed:wght@600;700&display=swap" rel="stylesheet">
<script type="application/ld+json">${ldJson}</script>
<style>
${CSS}
</style>
</head>
<body>
<header class="top">
  <a href="/" aria-label="RetroPatch ana sayfa"><img src="/retro_logo.png" alt="RetroPatch" width="164" height="34"></a>
  <nav><a href="/urunler.html">ÜRÜNLER</a><a href="/#siparis" class="hide-s">ÖZEL SİPARİŞ</a><a href="/sepet.html">SEPET</a></nav>
</header>
<main>
  <nav class="crumb" aria-label="Sayfa yolu"><a href="/">Ana Sayfa</a> › <a href="${esc(cHref)}">${esc(p.cat || 'Ürünler')}</a> › <span>${esc(p.name)}</span></nav>
  <article class="prod">
    <div class="pimg">${p.image ? `<img src="${esc(img(p.image, 900))}" alt="${esc(p.name)} nakış yama" width="900" height="900" fetchpriority="high">` : ''}</div>
    <div>
      ${p.cat ? `<div class="cat">${esc(p.cat)}</div>` : ''}
      <h1>${esc(p.name)}</h1>
      <div><span class="price">${price ? '₺' + esc(price) : 'Fiyat için yazın'}</span><span class="badge${status === 'Tükendi' ? ' out' : ''}">${esc(status)}</span></div>
      ${shipLine && status !== 'Tükendi' ? `<p class="ship">${shipLine}</p>` : ''}
      ${desc ? `<p class="desc">${esc(desc)}</p>` : ''}
      <dl>${specs.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
      <div class="btns">
        <a class="btn btn-p" href="${esc(shopHref)}">${status === 'Tükendi' ? 'ÜRÜNÜ İNCELE' : 'SEPETE EKLE'}</a>
        <a class="btn btn-s" href="${esc(wa)}" target="_blank" rel="noopener" onclick="try{navigator.sendBeacon('/api/track?wa=product')}catch(e){}">WHATSAPP'TAN SOR</a>
        ${p.image ? `<a class="btn btn-s" style="border-color:#c8a96e;color:#c8a96e" href="${esc('/dene.html?' + new URLSearchParams({ img: p.image, ad: p.name || '', olcu: p.size || '', geri: productPath(p) }).toString())}" rel="nofollow">👕 ÜZERİNDE DENE</a>` : ''}
      </div>
      <p class="note">Arka yüzey (ütüyle / cırt cırt) ve boyut seçeneklerini sepete eklerken seçebilirsiniz. Kendi tasarımınız için <a href="/#siparis">özel sipariş</a> verebilirsiniz.</p>
    </div>
  </article>
  ${revs.length ? `<section><h2>Müşteri Yorumları <span style="font-size:22px;color:var(--accent)">★ ${avg.toFixed(1)} · ${revs.length} yorum</span></h2>${revs.slice(0, 6).map(r => `
    <div class="rv"><div class="rv-h"><b>${esc(r.userName || 'Üye')}</b>${r.verified ? '<span class="rv-v">✓ Doğrulanmış alıcı</span>' : ''}<span class="rv-s">${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</span></div>
    <p>${esc(String(r.text || '').slice(0, 600))}</p>${(r.photos || []).length ? `<div class="rv-ph">${r.photos.slice(0, 3).map(u => `<img src="${esc(img(u, 240))}" alt="Müşteri fotoğrafı" loading="lazy" width="96" height="96">`).join('')}</div>` : ''}</div>`).join('')}
    ${revs.length > 6 ? `<p class="note"><a href="${esc(shopHref)}">Tüm yorumları gör →</a></p>` : ''}</section>` : ''}
  ${related.length ? `<section><h2>Benzer Ürünler</h2><div class="grid">${related.map(r => `
    <a class="card" href="${esc(productPath(r))}"><img src="${esc(img(r.image, 400))}" alt="${esc(r.name)}" loading="lazy" decoding="async" width="400" height="400"><div>${esc(r.name)}${r.price ? `<b>₺${esc(r.price)}</b>` : ''}</div></a>`).join('')}
  </div></section>` : ''}
</main>
<footer>
  <a href="/urunler.html">Tüm Ürünler</a><a href="/dijital-dosyalar.html">Dijital Dosyalar</a><a href="/yasal.html#sozlesme">Mesafeli Satış Sözleşmesi</a><a href="/yasal.html#iade">İade</a><a href="/yasal.html#kvkk">KVKK</a>
  <p>RetroPatch · Mersin</p>
</footer>
<script>var RPI=${JSON.stringify({ id: p.id, name: String(p.name || '').slice(0, 80), image: p.image || '', price: p.price || '', t: 0 }).replace(/</g, '\\u003c')};try{var R=JSON.parse(localStorage.getItem('rp_recent')||'[]').filter(function(x){return x&&x.id!==RPI.id});R.unshift(RPI);localStorage.setItem('rp_recent',JSON.stringify(R.slice(0,12)))}catch(e){}</script><!-- Cloudflare Web Analytics (çerezsiz) --><script defer src='https://static.cloudflareinsights.com/beacon.min.js' data-cf-beacon='{"token": "14c23656d1214fc7905bfca9930cf2ff"}'></script><!-- End Cloudflare Web Analytics -->
<script>fetch('/api/track?site=1').then(function(r){return r.json()}).then(function(s){if(s&&s.mode==='closed'&&s.page){document.open();document.write(s.page);document.close();}else if(s&&s.catalog&&s.mode==='open'){var c=document.createElement('div');c.setAttribute('role','status');c.style.cssText='background:#1f6f43;color:#fff;text-align:center;padding:10px 14px;font:600 14px/1.5 Arial,sans-serif';document.querySelectorAll('a').forEach(function(a){if(a.textContent==='SEPETE EKLE')a.textContent='LİSTEYE EKLE';else if(a.textContent==='SEPET')a.textContent='SİPARİŞ LİSTESİ';});c.textContent='📲 Siparişlerimizi WhatsApp üzerinden alıyoruz. Ürünleri listenize ekleyin, sipariş listesinde "WhatsApp\\'tan sipariş ver"e basın.';document.body.insertBefore(c,document.body.firstChild);}else if(s&&s.mode==='orders'){var d=document.createElement('div');d.setAttribute('role','status');d.style.cssText='background:#7a1d1d;color:#fff;text-align:center;padding:10px 14px;font:600 14px/1.5 Arial,sans-serif';d.textContent='🛑 Şu an sipariş almıyoruz.'+(s.message?' '+s.message:'');document.body.insertBefore(d,document.body.firstChild);}}).catch(function(){});</script>
</body>
</html>`;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=86400');
  res.status(200).end(html);
}
