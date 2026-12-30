/* RetroPatch — Mağaza ürün penceresi ekleri (urunler, sapka, tisort-sweatshirt, canta-anahtarlik)
   Çoklu fotoğraf + yakınlaştırma, ölçü görseli, standart ürün bilgisi, benzer ürünler, set, stok görünürlüğü.
   Sayfanın kendi openModal/renderGrid/openLB fonksiyonlarını sarar; duyuru.js'ten SONRA yüklenmeli. */
(function () {
  'use strict';
  if (typeof openModal !== 'function' || typeof allProducts === 'undefined') return;

  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var money = function (v) { return '₺' + (Number(v) || 0).toLocaleString('tr-TR', { maximumFractionDigits: 2 }); };
  var prods = function () { try { return allProducts || []; } catch (e) { return []; } };
  var cur = function () { try { return currentProduct; } catch (e) { return null; } };
  var isOut = function (p) { return p && p.status === 'Tükendi'; };
  var thumb = function (u, w) { u = String(u || ''); if (!/ik\.imagekit\.io/.test(u) || /\.svg(\?|#|$)/i.test(u) || /[?&]tr=/.test(u)) return u; return u + (u.indexOf('?') > -1 ? '&' : '?') + 'tr=w-' + (w || 300) + ',q-80'; };

  /* ───────── CSS ───────── */
  var st = document.createElement('style');
  st.textContent = [
    '.rp-thumbs{display:flex;gap:6px;padding:8px;background:var(--bg2,#111);overflow-x:auto;cursor:default}',
    '.rp-thumbs img{width:56px!important;height:56px!important;max-height:none!important;object-fit:cover!important;border:2px solid transparent;opacity:.65;cursor:pointer;flex:0 0 auto;transform:none!important}',
    '.rp-thumbs img.on{border-color:var(--accent,#c8a96e);opacity:1}',
    '#modalImg .rp-main{transition:transform .15s ease-out;will-change:transform}',
    '#modalImg.rp-zooming .modal-zoom-hint{opacity:0}',
    '.rp-stock{display:flex;align-items:center;gap:8px;margin:2px 0 10px;font-family:"Barlow Condensed",sans-serif;font-weight:700;letter-spacing:1px;font-size:14px}',
    '.rp-stock i{width:10px;height:10px;border-radius:50%;display:inline-block}',
    '.rp-stock.ok{color:#2ecc71}.rp-stock.ok i{background:#2ecc71;box-shadow:0 0 0 4px rgba(46,204,113,.15)}',
    '.rp-stock.low{color:#f39c12}.rp-stock.low i{background:#f39c12;box-shadow:0 0 0 4px rgba(243,156,18,.18);animation:rpPulse 1.4s infinite}',
    '.rp-stock.out{color:#e63946}.rp-stock.out i{background:#e63946}',
    '.rp-stock small{font-family:"Barlow",sans-serif;font-weight:400;letter-spacing:0;color:var(--muted,#888);font-size:12px}',
    '@keyframes rpPulse{50%{box-shadow:0 0 0 7px rgba(243,156,18,0)}}',
    '.modal-order-btn.rp-dis,.modal-order-btn-main.rp-dis{background:#333!important;color:#888!important;cursor:not-allowed}',
    '.rp-sec{margin-top:16px;border-top:1px solid var(--border,#2a2a2a);padding-top:14px}',
    '.rp-sec>b{display:block;font-family:"Barlow Condensed",sans-serif;font-size:11px;letter-spacing:2.5px;color:var(--accent,#c8a96e);margin-bottom:10px}',
    '.rp-info{display:grid;grid-template-columns:auto 1fr;gap:6px 14px;font-size:12px}',
    '.rp-info dt{color:var(--muted,#888);font-family:"Barlow Condensed",sans-serif;letter-spacing:1px;font-size:11px;text-transform:uppercase;padding-top:1px}',
    '.rp-info dd{margin:0;color:var(--text,#ddd);line-height:1.5}',
    '.rp-size>svg{width:100%;max-width:340px;display:block}',
    '.rp-size div{font-size:11px;color:var(--muted,#888);margin-top:4px}',
    '#modalOverlay .modal-body,#modalOverlay .modal-img,#rpExtra{min-width:0;max-width:100%}',
    '.rp-sim{max-width:100%;display:flex;gap:8px;overflow-x:auto;padding-bottom:6px;scroll-snap-type:x mandatory}',
    '.rp-sim a{flex:0 0 118px;scroll-snap-align:start;background:var(--bg3,#1a1a1a);border:1px solid var(--border,#2a2a2a);text-decoration:none;color:var(--text,#ddd);cursor:pointer;position:relative}',
    '.rp-sim a:hover{border-color:var(--accent,#c8a96e)}',
    '.rp-sim img{width:100%;height:100px;object-fit:cover;display:block;background:#222}',
    '.rp-sim span{display:block;font-size:11px;line-height:1.3;padding:6px 7px 2px;height:30px;overflow:hidden}',
    '.rp-sim em{display:block;font-style:normal;color:var(--accent,#c8a96e);font-weight:700;font-size:12px;padding:2px 7px 7px}',
    '.rp-sim .so{position:absolute;top:6px;left:6px;background:#e63946;color:#fff;font-size:9px;padding:2px 6px;letter-spacing:1px}',
    '.rp-set{display:flex;align-items:center;gap:6px;flex-wrap:wrap}',
    '.rp-set img{width:64px;height:64px;object-fit:cover;border:1px solid var(--border,#2a2a2a);background:#222}',
    '.rp-set .pl{color:var(--muted,#888);font-size:18px}',
    '.rp-set-f{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:10px;flex-wrap:wrap}',
    '.rp-set-f div{font-size:12px;color:var(--muted,#888)}.rp-set-f div b{color:var(--text,#ddd);font-size:15px}',
    '.rp-set-f button{background:var(--accent,#c8a96e);color:#000;border:0;padding:10px 16px;font-family:"Barlow Condensed",sans-serif;font-weight:700;letter-spacing:1.5px;font-size:13px;cursor:pointer}',
    '.rp-set-c{margin-top:8px;font-size:12px;color:#2ecc71}',
    /* kartlar */
    '.product-card .rp-rib{position:absolute;top:10px;left:10px;z-index:3;font-family:"Barlow Condensed",sans-serif;font-weight:800;letter-spacing:1.5px;font-size:11px;padding:4px 9px}',
    '.product-card .rp-rib.low{background:#f39c12;color:#000}',
    '.product-card .rp-rib.out{background:#e63946;color:#fff}',
    '.product-card[data-stock=out] .product-img img{filter:grayscale(1);opacity:.45}',
    '.product-card[data-stock=out] button[onclick*="rpQuickAdd"]{background:#2a2a2a!important;color:#777!important;cursor:not-allowed}',
    '.product-card .rp-more{position:absolute;bottom:10px;right:10px;z-index:3;background:rgba(0,0,0,.7);color:#fff;font-size:10px;padding:3px 7px;letter-spacing:1px}',
    '.product-img{position:relative}',
    /* lightbox */
    '#lightbox .lb-img-wrap{overflow:hidden;position:relative}',
    '#lbImg{transition:transform .2s;cursor:zoom-in;touch-action:none}',
    '#lbImg.rp-z{transform:scale(2.5);cursor:zoom-out}',
    '.rp-lbn{position:absolute;top:50%;transform:translateY(-50%);z-index:5;background:rgba(0,0,0,.6);color:#fff;border:1px solid #444;width:42px;height:56px;font-size:24px;cursor:pointer}',
    '.rp-lbn.p{left:8px}.rp-lbn.n{right:8px}',
    '.rp-lbh{text-align:center;font-size:11px;color:#888;margin-top:6px;letter-spacing:1px}',
    /* v6.2 ekleri */
    '.rp-hide{display:none!important}',
    '#rpQtyRow{display:flex;align-items:center;gap:12px;margin:12px 0 10px;flex-wrap:wrap}',
    '#rpQtyRow .lb{font-family:"Barlow Condensed",sans-serif;font-size:11px;font-weight:600;letter-spacing:2px;color:var(--muted2,#999)}',
    '.rp-qty{display:flex;align-items:center;border:1px solid var(--border,#2a2a2a);border-radius:10px;overflow:hidden;background:var(--bg2,#111)}',
    '.rp-qty button{width:38px;height:38px;background:none;border:0;color:var(--accent,#c8a96e);font-size:20px;cursor:pointer}',
    '.rp-qty button:active{background:rgba(200,169,110,.15)}',
    '.rp-qty input{width:48px;height:38px;background:none;border:0;color:var(--text,#ddd);text-align:center;font:700 16px "Barlow",sans-serif;outline:none;-moz-appearance:textfield}',
    '.rp-qty input::-webkit-inner-spin-button,.rp-qty input::-webkit-outer-spin-button{-webkit-appearance:none;margin:0}',
    '#rpQtyTot{font-size:13px;color:var(--muted,#999)}#rpQtyTot b{color:var(--accent,#c8a96e);font-size:15px}',
    '#rpCamps{margin:0 0 12px;padding:10px 12px;border:1px dashed rgba(230,57,70,.45);border-radius:10px;background:rgba(230,57,70,.05);font-size:13px;line-height:1.7}',
    '#rpCamps>b{display:block;font-family:"Barlow Condensed",sans-serif;font-size:11px;letter-spacing:2px;color:#ff6b6b;margin-bottom:2px}',
    '#rpCamps .ok{color:#2ecc71}#rpCamps small{font-size:11px;opacity:.8}#rpCamps a{color:var(--accent,#c8a96e);font-size:12px}',
    '#rpFree{margin:4px 0 14px;font-size:13px;color:var(--text,#ddd)}#rpFree small{color:var(--muted,#888);font-size:11px}',
    '#rpFree i{display:block;height:6px;border-radius:9px;background:rgba(255,255,255,.08);margin-top:7px;overflow:hidden}',
    '#rpFree s{display:block;height:100%;border-radius:9px;background:linear-gradient(90deg,#c8a96e,#e6c98a);transition:width .3s}',
    '#rpFree.done{color:#2ecc71}#rpFree.done s{background:#2ecc71}',
    '#rpEta{margin:10px 0 0;font-size:13px;color:var(--text,#ddd)}#rpEta b{color:#2ecc71}',
    '#rpNotify{margin:12px 0 14px;padding:14px;border:1px solid rgba(200,169,110,.35);border-radius:12px;background:rgba(200,169,110,.06)}',
    '#rpNotify>b{font-family:"Barlow Condensed",sans-serif;font-size:12px;letter-spacing:2px;color:var(--accent,#c8a96e)}',
    '.rp-nf{display:flex;gap:8px;margin:10px 0 6px}.rp-nf input{flex:1;min-width:0;background:var(--bg2,#111);border:1px solid var(--border,#2a2a2a);color:var(--text,#ddd);border-radius:10px;padding:11px 12px;font-size:16px;outline:none}',
    '.rp-nf button{background:var(--accent,#c8a96e);color:#000;border:0;border-radius:10px;padding:0 16px;font:700 13px "Barlow Condensed",sans-serif;letter-spacing:1.5px;cursor:pointer;white-space:nowrap}',
    '#rpNotify small{font-size:11px;color:var(--muted,#888)}#rpNotify.done{border-color:rgba(46,204,113,.45);background:rgba(46,204,113,.06)}',
    '.rp-q{width:18px;height:18px;border-radius:50%;border:1px solid var(--accent,#c8a96e);background:none;color:var(--accent,#c8a96e);font-size:11px;line-height:1;cursor:pointer;margin-left:6px;vertical-align:middle;padding:0}',
    '#rpBackHelp{margin:4px 0 10px;padding:10px 12px;border-radius:10px;background:var(--bg2,#111);border:1px solid var(--border,#2a2a2a);font-size:12.5px;line-height:1.55;color:var(--text,#ccc);letter-spacing:0;text-transform:none}',
    '#rpBackHelp div+div{margin-top:6px}#rpBackHelp b{color:var(--accent,#c8a96e)}',
    '#rpCustom{margin-top:16px;font-size:13px}',
    '.rp-cust{display:block;padding:12px 14px;border:1px solid rgba(255,255,255,.08);border-radius:12px;color:var(--muted,#aaa);text-decoration:none;line-height:1.5}',
    '.rp-cust b{color:var(--accent,#c8a96e)}.rp-cust:hover{border-color:rgba(200,169,110,.45)}',
    '.rp-share{display:flex;flex-wrap:wrap;align-items:center;gap:6px 8px;margin-top:10px;font-size:12px;color:var(--muted,#888)}',
    '.rp-more{flex-basis:100%;display:flex;flex-wrap:wrap;gap:6px;padding:10px;margin-top:4px;border:1px solid var(--border,#2a2a2a);border-radius:12px;background:var(--bg2,#111)}',
    '.rp-share a{color:var(--text,#ddd);text-decoration:none;border:1px solid var(--border,#2a2a2a);border-radius:99px;padding:5px 12px}.rp-share a:hover{border-color:var(--accent,#c8a96e)}',
    '.rp-thumbs img.cust{border-color:rgba(46,204,113,.6)}',
    '.rp-thumbs img.cust.on{border-color:#2ecc71}'
  ].join('');
  document.head.appendChild(st);
  var st2 = document.createElement('style');
  st2.textContent = '@media(min-width:769px){' + [
    '#modalOverlay{padding:24px!important}',
    '#modalOverlay .modal.rp-desk{display:grid!important;grid-template-columns:minmax(0,46fr) minmax(0,54fr)!important;grid-template-areas:"lcol body" "bot bot";align-items:start;max-width:1040px!important;width:100%!important;max-height:calc(100vh - 48px)!important;overflow-y:auto!important;overflow-x:hidden!important;border-radius:18px;border-color:rgba(200,169,110,.22)!important;box-shadow:0 40px 120px rgba(0,0,0,.7)}',
    '#modalOverlay .modal.rp-desk #rpLCol{grid-area:lcol;min-width:0;padding:18px 0 18px 18px}',
    '#modalOverlay .modal.rp-desk .modal-img{width:100%!important;min-width:0!important;max-width:none!important;height:auto!important;min-height:0!important;aspect-ratio:auto!important;display:block!important;position:relative!important;border-radius:14px;background:#151515!important;overflow:hidden}',
    '#modalOverlay .modal.rp-desk .modal-img>img,#modalOverlay .modal.rp-desk .modal-img img.rp-main{position:static!important;width:100%!important;height:auto!important;max-height:500px;object-fit:contain!important;display:block;margin:0 auto}',
    '#modalOverlay .modal.rp-desk .modal-img .modal-zoom-hint{bottom:auto!important;top:12px;right:12px}',
    '#modalOverlay .modal.rp-desk #rpLCol .rp-size{margin-top:12px;padding:14px 16px;border:1px solid rgba(255,255,255,.07);border-radius:14px;background:rgba(255,255,255,.02)}',
    '#modalOverlay .modal.rp-desk #rpLCol .rp-size>b{margin-bottom:6px}',
    '#modalOverlay .modal.rp-desk #rpLCol .rp-size>svg{max-width:300px;margin:0 auto}',
    '#modalOverlay .modal.rp-desk #rpLCol .rp-size div{text-align:center}',
    '#modalOverlay .modal.rp-desk .modal-img .rp-thumbs{flex:0 0 auto;width:100%;background:rgba(0,0,0,.35);justify-content:center}',
    '#modalOverlay .modal.rp-desk .modal-img .rp-thumbs img{width:48px!important;height:48px!important;border-radius:8px}',
    '#modalOverlay .modal.rp-desk .modal-zoom-hint{border-radius:99px;bottom:12px;right:12px}',
    '#modalOverlay .modal.rp-desk .modal-body{grid-area:body;overflow:visible!important;max-height:none!important;padding:26px 28px 18px!important;min-width:0}',
    '#modalOverlay .modal.rp-desk .modal-close{top:14px!important;right:14px!important;width:36px!important;height:36px!important;border-radius:50%;z-index:6}',
    '#modalOverlay .modal.rp-desk .modal-cat{margin-bottom:4px}',
    '#modalOverlay .modal.rp-desk .modal-name{font-size:34px!important;line-height:1.05;margin:0 40px 8px 0!important;letter-spacing:1.5px}',
    '#modalOverlay .modal.rp-desk .modal-desc{margin-bottom:12px!important;font-size:13px}',
    /* özellik tablosu → küçük etiketler */
    '#modalOverlay .modal.rp-desk .modal-specs{display:flex;flex-wrap:wrap;gap:6px;border:0!important;padding:0!important;margin:0 0 16px!important}',
    '#modalOverlay .modal.rp-desk .modal-spec{display:inline-flex;align-items:center;gap:6px;padding:5px 11px!important;border-radius:99px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.08);font-size:12px}',
    '#modalOverlay .modal.rp-desk .modal-spec:nth-child(n+2){display:none}',
    '#modalOverlay .modal.rp-desk .modal-spec-key{font-size:10px;letter-spacing:1px;text-transform:uppercase}',
    /* fiyat + stok yan yana */
    '#modalOverlay .modal.rp-desk .modal-price{display:inline-block;font-size:44px!important;line-height:1;margin:0 14px 0 0!important;vertical-align:middle}',
    '#modalOverlay .modal.rp-desk #rpStock{display:inline-flex!important;vertical-align:middle;margin:0!important;padding:6px 12px;border-radius:99px;background:rgba(46,204,113,.08)}',
    '#modalOverlay .modal.rp-desk #rpStock.low{background:rgba(243,156,18,.1)}#modalOverlay .modal.rp-desk #rpStock.out{background:rgba(230,57,70,.1)}',
    '#modalOverlay .modal.rp-desk #rpStock small{display:none}',
    '#modalOverlay .modal.rp-desk .rp-ship-note{margin:10px 0 16px!important}',
    /* arka yüzey: yuvarlak segment */
    '#modalOverlay .modal.rp-desk .back-opt{border-radius:12px;padding:9px 4px!important;line-height:1.25}',
    '#modalOverlay .modal.rp-desk .back-opt small{opacity:.75}',
    '#modalOverlay .modal.rp-desk .modal-order-btn,#modalOverlay .modal.rp-desk .modal-order-btn-main{border-radius:12px;min-height:52px;font-size:20px!important;box-shadow:0 10px 26px rgba(200,169,110,.25)}',
    '#modalOverlay .modal.rp-desk #modalFavBtn,#modalOverlay .modal.rp-desk .modal-fav-btn{border-radius:12px;width:52px!important;height:52px!important;align-self:stretch}',
    '#modalOverlay .modal.rp-desk .modal-zoom-btn:not(.rp-try){display:none!important}',
    '#modalOverlay .modal.rp-desk .modal-zoom-btn.rp-try{border-radius:12px;min-height:44px;font-size:14px!important;margin-top:8px}',
    '#rpTrust{display:flex;flex-wrap:wrap;gap:6px 14px;margin:12px 0 4px;font-size:12px;color:var(--muted,#999)}',
    '#modalOverlay .modal.rp-desk #rpLCol #rpExtra .rp-sec{margin-top:12px}',
    '#modalOverlay .modal.rp-desk #rpExtra .rp-sec{margin-top:16px;padding:14px;border:1px solid rgba(255,255,255,.07);border-radius:14px;background:rgba(255,255,255,.02)}',
    '#modalOverlay .modal.rp-desk #rpExtra .rp-set img{width:52px;height:52px;border-radius:8px}',
    '#modalOverlay .modal.rp-desk #rpExtra .rp-set-f button{border-radius:10px}',
    /* alt: sekmeler + benzer ürünler */
    '#modalOverlay .modal.rp-desk #rpBottom{grid-area:bot;padding:6px 18px 20px;min-width:0}',
    '#rpStats{display:flex;flex-wrap:wrap;gap:6px 16px;margin:14px 2px 0;font-size:12px;color:var(--muted,#999)}#rpStats b{color:var(--text,#ddd)}',
    '#modalOverlay .modal.rp-desk .modal-body .rp-tabs{margin-top:14px}',
    '#modalOverlay .modal.rp-desk .modal-body .rp-pane{max-height:260px;padding:14px 16px}',
    '#modalOverlay .modal.rp-desk .modal-body .rp-pane .rp-info{grid-template-columns:96px 1fr;gap:7px 12px;font-size:12.5px}',
    '#modalOverlay .modal.rp-desk .modal-body .rp-pane .review-list{grid-template-columns:1fr}',
    '.rp-tabs{border:1px solid rgba(255,255,255,.08);border-radius:14px;background:rgba(255,255,255,.015);overflow:hidden}',
    '.rp-tabh{display:flex;border-bottom:1px solid rgba(255,255,255,.08)}',
    '.rp-tabh button{flex:1;background:none;border:0;border-bottom:2px solid transparent;color:var(--muted,#888);padding:13px 10px;font:700 12px "Barlow Condensed",sans-serif;letter-spacing:2px;cursor:pointer}',
    '.rp-tabh button.on{color:var(--accent,#c8a96e);border-bottom-color:var(--accent,#c8a96e);background:rgba(200,169,110,.05)}',
    '.rp-pane{display:none;padding:16px 18px;max-height:340px;overflow-y:auto}.rp-pane.on{display:block}',
    '.rp-pane .rp-sec{margin:0!important;border:0!important;padding:0!important}.rp-pane .rp-sec>b{display:none}',
    '.rp-pane .rp-info{grid-template-columns:140px 1fr;font-size:13px;gap:8px 18px}',
    '.rp-pane .rp-size{display:flex;align-items:center;gap:24px}.rp-pane .rp-size>svg{max-width:320px}',
    '.rp-pane .reviews-section{margin:0!important;padding:0!important;border:0!important}.rp-pane .reviews-title{display:none}',
    '.rp-pane .review-list{display:grid;grid-template-columns:1fr 1fr;gap:10px;align-items:start}',
    '.rp-pane .review-list>div[style*="text-align:center"]{grid-column:1/-1}',
    '#modalOverlay .modal.rp-desk #rpSim .rp-sec{margin-top:14px;border:0;padding:0}',
    '#modalOverlay .modal.rp-desk #rpSim .rp-sim{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px;overflow:hidden}',
    '#modalOverlay .modal.rp-desk #rpSim .rp-sim a{border-radius:10px;overflow:hidden}',
    '#modalOverlay .modal.rp-desk #rpSim .rp-sim a:nth-child(n+7){display:none}',
    '#modalOverlay .modal.rp-desk #rpSim .rp-sim img{height:auto;aspect-ratio:1/1}'
  ].join('') + '}';
  document.head.appendChild(st2);


  /* ───────── Galeri ───────── */
  var gal = [], gi = 0;
  function imagesOf(p) {
    return p && p.image && /^https?:\/\//.test(p.image) ? [p.image] : [];   // yalnızca ana görsel
  }
  function showImg(i) {
    gi = (i + gal.length) % gal.length;
    var m = document.querySelector('#modalImg img.rp-main'); if (m) m.src = gal[gi];
    document.querySelectorAll('.rp-thumbs img').forEach(function (t, k) { t.classList.toggle('on', k === gi); });
  }
  function setupGallery(p) {
    var box = document.getElementById('modalImg'); if (!box) return;
    gal = imagesOf(p); gi = 0;
    var main = box.querySelector('img'); if (!main) return;
    main.classList.add('rp-main');
    if (gal.length > 1) {
      var th = document.createElement('div'); th.className = 'rp-thumbs';
      th.innerHTML = gal.map(function (u, k) { return '<img src="' + esc(thumb(u, 150)) + '" data-k="' + k + '"' + (k ? '' : ' class="on"') + ' alt="">'; }).join('');
      th.addEventListener('click', function (e) { e.stopPropagation(); var k = e.target.getAttribute && e.target.getAttribute('data-k'); if (k != null) showImg(+k); });
      box.appendChild(th);
      var hh = box.querySelector('.modal-zoom-hint'); if (hh) { hh.style.top = '10px'; hh.style.bottom = 'auto'; }
    }
    // masaüstünde fareyle yakınlaştırma
    if (window.matchMedia && matchMedia('(hover:hover) and (pointer:fine)').matches) {
      main.addEventListener('mousemove', function (e) {
        var r = main.getBoundingClientRect();
        main.style.transformOrigin = ((e.clientX - r.left) / r.width * 100) + '% ' + ((e.clientY - r.top) / r.height * 100) + '%';
        main.style.transform = 'scale(2.2)'; box.classList.add('rp-zooming');
      });
      main.addEventListener('mouseleave', function () { main.style.transform = ''; box.classList.remove('rp-zooming'); });
      var hint = box.querySelector('.modal-zoom-hint'); if (hint) hint.innerHTML = '🔍 Üzerine gel: yakınlaştır · Tıkla: tam ekran';
    }
  }

  /* ───────── Ölçü görseli ───────── */
  function parseSize(s) {
    var n = (String(s || '').replace(',', '.').match(/\d+(?:\.\d+)?/g) || []).map(Number).filter(function (x) { return x > 0 && x < 100; });
    if (!n.length) return null;
    return { w: n[0], h: n[1] || n[0] };
  }
  function sizeViz(p) {
    var z = parseSize(p.size); if (!z) return '';
    var S = Math.min(10, 150 / Math.max(z.w, z.h, 8.56)), base = Math.max(z.h, 8.4) * S + 12, W = z.w * S, H = z.h * S;
    var cx = 10 + W + 22;
    var svg = '<svg viewBox="0 0 ' + Math.ceil(cx + 8.56 * S + 12) + ' ' + Math.ceil(base + 22) + '" font-family="Barlow Condensed,Arial,sans-serif">' +
      '<rect x="10" y="' + (base - H) + '" width="' + W + '" height="' + H + '" rx="' + Math.min(W, H) * .1 + '" fill="rgba(200,169,110,.15)" stroke="#c8a96e" stroke-width="2" stroke-dasharray="4 2"/>' +
      '<text x="' + (10 + W / 2) + '" y="' + (base - H / 2 + 4) + '" text-anchor="middle" font-size="12" font-weight="700" fill="#c8a96e">' + z.w + (z.h !== z.w ? '×' + z.h : '') + ' cm</text>' +
      '<line x1="10" y1="' + (base + 8) + '" x2="' + (10 + W) + '" y2="' + (base + 8) + '" stroke="#666"/><text x="' + (10 + W / 2) + '" y="' + (base + 19) + '" text-anchor="middle" font-size="9" fill="#888">' + z.w + ' cm</text>' +
      '<rect x="' + cx + '" y="' + (base - 5.4 * S) + '" width="' + 8.56 * S + '" height="' + 5.4 * S + '" rx="4" fill="#2a4365" stroke="#4a6fa5"/><rect x="' + (cx + 1.2 * S) + '" y="' + (base - 5.4 * S + 1.6 * S) + '" width="' + 1.1 * S + '" height="' + .85 * S + '" rx="1" fill="#d4af37"/>' +
      '<text x="' + (cx + 4.28 * S) + '" y="' + (base + 12) + '" text-anchor="middle" font-size="9" fill="#888">Kredi kartı 8,6×5,4 cm</text>' +
      '<circle cx="' + (cx + 8.56 * S - 1.3 * S) + '" cy="' + (base - 5.4 * S - 1.3 * S - 6) + '" r="' + 1.3 * S + '" fill="#b8a46a" stroke="#8a7a45"/><text x="' + (cx + 8.56 * S - 2.6 * S - 6) + '" y="' + (base - 5.4 * S - 1.3 * S - 3) + '" text-anchor="end" font-size="9" fill="#888">1 TL</text>' +
      '</svg>';
    return '<div class="rp-sec rp-size"><b>📏 GERÇEK BOYUT KARŞILAŞTIRMASI</b>' + svg + '<div>Oranlar gerçek ölçülere göre çizilmiştir.</div></div>';
  }

  /* ───────── Standart ürün bilgisi ───────── */
  function infoBlock(p) {
    var cat = String(p.cat || ''), patch = !/tişört|tisort|sweat|şapka|sapka|çanta|canta|anahtar/i.test(cat);
    var z = parseSize(p.size);
    var rows = [
      ['Ölçü', z ? z.w + (z.h !== z.w ? ' × ' + z.h : '') + ' cm (en uzun kenar ' + Math.max(z.w, z.h) + ' cm)' : esc(p.size || '—')],
      ['Teknik', patch ? 'Makine nakışı, kenarları overlok/saten dikişle bitirilmiş yama' : 'Makine nakışı'],
      patch ? ['Arka yüzey', 'Düz (dikilerek), Ütüyle yapışan veya Cırt cırt — yukarıdan seçin'] : null,
      ['Malzeme', 'Nakış ipliği, kumaş zemin, tela'],
      ['Bakım', 'Ters çevirerek 30°C\'de yıkayın, ağartıcı kullanmayın, nakışın üzerine doğrudan ütü basmayın'],
      ['Stok', isOut(p) ? 'Tükendi' : p.status === 'Son 3' ? 'Son 3 adet' : 'Stokta, hazır ürün'],
      ['Kategori', esc(cat || '—')]
    ].filter(Boolean);
    return '<div class="rp-sec"><b>📋 ÜRÜN BİLGİLERİ</b><dl class="rp-info">' + rows.map(function (r) { return '<dt>' + r[0] + '</dt><dd>' + r[1] + '</dd>'; }).join('') + '</dl></div>';
  }

  /* ───────── Benzer ürünler ───────── */
  var STOP = { patch: 1, yama: 1, arma: 1, ve: 1, ile: 1, 'nakış': 1, nakis: 1, the: 1, of: 1 };
  function words(s) { return String(s || '').toLocaleLowerCase('tr').split(/[^a-zçğıöşü0-9]+/i).filter(function (w) { return w.length > 2 && !STOP[w]; }); }
  function similar(p, n) {
    var pw = words(p.name), mainCat = String(p.cat || '').split('/')[0].trim();
    return prods().filter(function (x) { return x.id !== p.id && x.image; }).map(function (x) {
      var s = 0, xw = words(x.name);
      if (x.cat && x.cat === p.cat) s += 4; else if (mainCat && String(x.cat || '').split('/')[0].trim() === mainCat) s += 2;
      pw.forEach(function (w) { if (xw.indexOf(w) >= 0) s += 3; });
      if (!isOut(x)) s += 1;
      s += Math.min(2, (x.sales || 0) / 20);
      return { x: x, s: s };
    }).filter(function (o) { return o.s >= 2; }).sort(function (a, b) { return b.s - a.s; }).slice(0, n).map(function (o) { return o.x; });
  }
  function similarBlock(list) {
    if (!list.length) return '';
    return '<div class="rp-sec"><b>🔁 BENZER ÜRÜNLER</b><div class="rp-sim">' + list.map(function (x) {
      return '<a data-open="' + esc(x.id) + '">' + (isOut(x) ? '<i class="so">TÜKENDİ</i>' : '') + '<img src="' + esc(thumb(x.image, 240)) + '" alt="" loading="lazy"><span>' + esc(x.name) + '</span><em>' + money(x.price) + '</em></a>';
    }).join('') + '</div></div>';
  }

  /* ───────── Set ───────── */
  var autoCamps = null;
  function loadCamps() {
    if (autoCamps || typeof db === 'undefined') return;
    autoCamps = [];
    try {
      db.collection('coupons').where('public', '==', true).get().then(function (s) {
        autoCamps = s.docs.map(function (d) { var o = d.data(); o.id = d.id; return o; }).filter(function (c) {
          return c.auto === true && c.active !== false && !(c.expiry && new Date(c.expiry + 'T23:59:59') < new Date());
        });
        var el = document.getElementById('rpSetCamp'); if (el) el.innerHTML = campNote();
        try { rpUpd(); } catch (e) {}
      }).catch(function () {});
    } catch (e) {}
  }
  function campNote() {
    var c = (autoCamps || []).filter(function (c) { return (parseInt(c.buy, 10) || 0) <= 3 && (parseInt(c.buy, 10) || 0) >= 2; })[0];
    if (!c) return '';
    return '🔥 Sepette otomatik kampanya: ' + (c.type === 'xpay' ? esc(c.buy) + ' al ' + esc(c.pay) + ' öde' : esc(c.buy) + '. ürüne %' + esc(c.value) + ' indirim') + (c.minCart ? ' (min. ₺' + esc(c.minCart) + ')' : '');
  }
  var setItems = [];
  function setBlock(p, sims) {
    if (isOut(p)) return '';
    setItems = [p].concat(sims.filter(function (x) { return !isOut(x); }).slice(0, 2));
    if (setItems.length < 3) return '';
    var tot = setItems.reduce(function (s, x) { return s + (parseFloat(x.price) || 0); }, 0);
    return '<div class="rp-sec"><b>🧩 SET OLARAK AL</b><div class="rp-set">' + setItems.map(function (x, i) {
      return (i ? '<span class="pl">+</span>' : '') + '<img src="' + esc(thumb(x.image, 160)) + '" title="' + esc(x.name) + '" alt="">';
    }).join('') + '</div><div class="rp-set-f"><div>3 ürün · <b>' + money(tot) + '</b> (düz arka yüzey)</div><button type="button" id="rpSetBtn">SETİ SEPETE EKLE</button></div><div class="rp-set-c" id="rpSetCamp">' + campNote() + '</div></div>';
  }
  function addSet() {
    var c = []; try { c = JSON.parse(localStorage.getItem('retropatch_cart') || '[]'); } catch (e) {}
    setItems.forEach(function (x) {
      var base = parseFloat(x.price) || 0, ex = null;
      for (var i = 0; i < c.length; i++) if (c[i].id === x.id && (c[i].backType || c[i].back || 'Düz') === 'Düz') { ex = c[i]; break; }
      if (ex) ex.qty = (ex.qty || 1) + 1;
      else c.push({ id: x.id, name: x.name, price: base, basePrice: base, backType: 'Düz', back: 'Düz', backExtra: 0, image: x.image || '', cat: x.cat || '', size: x.size || '', qty: 1 });
    });
    localStorage.setItem('retropatch_cart', JSON.stringify(c));
    try { updateCartCount(); } catch (e) {}
    try { window.rpCartSync && window.rpCartSync(); } catch (e) {}
    try { window.dispatchEvent(new StorageEvent('storage', { key: 'retropatch_cart' })); } catch (e) {}
    try { showToast('✓ Set sepete eklendi (3 ürün)'); } catch (e) {}
  }

  /* ───────── Stok satırı ───────── */
  function stockLine(p) {
    var el = document.getElementById('rpStock');
    if (!el) { el = document.createElement('div'); el.id = 'rpStock'; var pr = document.getElementById('modalPrice'); if (!pr) return; pr.insertAdjacentElement('afterend', el); }
    if (isOut(p)) el.innerHTML = '<i></i>TÜKENDİ <small>Bu ürün şu an satışta değil. Benzerlerine aşağıdan bakabilirsiniz.</small>', el.className = 'rp-stock out';
    else if (p.status === 'Son 3') el.innerHTML = '<i></i>SON 3 ADET! <small>Tükenmeden alın.</small>', el.className = 'rp-stock low';
    else el.innerHTML = '<i></i>STOKTA <small>Hazır ürün, hızlı kargo.</small>', el.className = 'rp-stock ok';
    var b = document.querySelector('#modalOverlay .modal-order-btn, #modalOverlay .modal-order-btn-main');
    if (b) { b.classList.toggle('rp-dis', isOut(p)); b.disabled = isOut(p); if (!b.dataset.html) b.dataset.html = b.innerHTML; b.innerHTML = isOut(p) ? 'TÜKENDİ' : b.dataset.html; }
  }

  /* ───────── Yerleşim: bilgisayarda sağlı sollu, telefonda alt alta ───────── */
  var DESK = window.matchMedia('(min-width: 769px)');
  function rpPlace() {
    var m = document.querySelector('#modalOverlay .modal'), mb = m && m.querySelector('.modal-body');
    if (!m || !mb) return;
    var ex = document.getElementById('rpExtra'), lf = document.getElementById('rpLeft'), sm = document.getElementById('rpSim');
    var rev = m.querySelector('.reviews-section'), img = document.getElementById('modalImg');
    var lc = document.getElementById('rpLCol'), bot = document.getElementById('rpBottom');
    var secs = lf ? lf.querySelectorAll('.rp-sec') : [];
    var sizeSec = lf && lf.querySelector('.rp-size'), infoSec = [].filter.call(secs, function (x) { return !x.classList.contains('rp-size'); })[0];
    if (DESK.matches) {
      if (!lc) { lc = document.createElement('div'); lc.id = 'rpLCol'; }
      if (!bot) { bot = document.createElement('div'); bot.id = 'rpBottom'; }
      m.insertBefore(lc, m.firstChild); if (img) lc.insertBefore(img, lc.firstChild);
      if (sizeSec) lc.appendChild(sizeSec);
      m.appendChild(bot); bot.innerHTML = '';
      // güven rozetleri (Sepete ekle'nin altına)
      var tr = document.getElementById('rpTrust');
      if (!tr) { tr = document.createElement('div'); tr.id = 'rpTrust'; tr.innerHTML = '<span>🔁 Hatalı üründe ücretsiz değişim</span><span>🔒 Güvenli ödeme</span><span>📦 Özenle paketlenir</span>'; }
      var row = mb.querySelector('.modal-order-btn, .modal-order-btn-main'); row = row && row.parentElement;
      if (row) row.insertAdjacentElement('afterend', tr);
      // sekmeler
      var p = cur() || {}, nrev = parseInt(p.reviews, 10) || 0;
      var tabs = [['info', 'ÜRÜN BİLGİLERİ', infoSec], ['rev', 'YORUMLAR' + (nrev ? ' (' + nrev + ')' : ''), rev]].filter(function (t) { return t[2]; });
      var tb = document.createElement('div'); tb.className = 'rp-tabs';
      tb.innerHTML = '<div class="rp-tabh">' + tabs.map(function (t, k) { return '<button type="button" data-t="' + t[0] + '"' + (k ? '' : ' class="on"') + '>' + t[1] + '</button>'; }).join('') + '</div>';
      tabs.forEach(function (t, k) { var pn = document.createElement('div'); pn.className = 'rp-pane' + (k ? '' : ' on'); pn.setAttribute('data-t', t[0]); pn.appendChild(t[2]); tb.appendChild(pn); });
      tb.querySelector('.rp-tabh').addEventListener('click', function (e) {
        var b = e.target.closest('button'); if (!b) return;
        tb.querySelectorAll('.rp-tabh button').forEach(function (x) { x.classList.toggle('on', x === b); });
        tb.querySelectorAll('.rp-pane').forEach(function (x) { x.classList.toggle('on', x.getAttribute('data-t') === b.getAttribute('data-t')); });
      });
      // sayaçlar (satış · yorum · favori) → sağ sütunun altında, sekmelerin üstünde
      var stt = document.getElementById('rpStats'); if (stt) stt.remove();
      var nS = parseInt(p.sales, 10) || 0, nF = parseInt(p.favorites, 10) || 0, parts = [];
      if (nS) parts.push('<span>🔥 <b>' + nS + '</b> kişi aldı</span>');
      if (nrev) parts.push('<span>★ <b>' + nrev + '</b> yorum</span>');
      if (nF) parts.push('<span>♥ <b>' + nF + '</b> favori</span>');
      if (parts.length) { stt = document.createElement('div'); stt.id = 'rpStats'; stt.innerHTML = parts.join(''); mb.appendChild(stt); }
      mb.appendChild(tb);
      var cuX = document.getElementById('rpCustom'); if (cuX) mb.appendChild(cuX);
      if (sm) bot.appendChild(sm);
      if (lf) lf.remove();
      m.classList.add('rp-desk');
      rpBalance();
      var im0 = img && img.querySelector('img'); if (im0 && !im0.complete) im0.addEventListener('load', rpBalance, { once: true });
    } else {
      // telefonda eski sıra: set → benzer → boyut → bilgiler → yorumlar
      if (img) m.insertBefore(img, m.firstChild);
      if (ex) mb.appendChild(ex);
      if (sm) mb.appendChild(sm);
      if (!lf) { lf = document.createElement('div'); lf.id = 'rpLeft'; }
      if (sizeSec) lf.appendChild(sizeSec); if (infoSec) lf.appendChild(infoSec);
      mb.appendChild(lf);
      if (rev) mb.appendChild(rev);
      var cuM = document.getElementById('rpCustom'); if (cuM) mb.insertBefore(cuM, ex || sm || null);
      var t2 = document.getElementById('rpTrust'); if (t2) t2.remove();
      if (bot) bot.remove(); if (lc) lc.remove();
      m.classList.remove('rp-desk');
    }
  }
  // Sütun dengesi: sağ taraf soldan belirgin uzunsa "Set olarak al" sola (gerçek boyutun altına) geçer
  function rpBalance() {
    var m = document.querySelector('#modalOverlay .modal.rp-desk'); if (!m) return;
    var lc = document.getElementById('rpLCol'), mb = m.querySelector('.modal-body'), ex = document.getElementById('rpExtra');
    if (!lc || !mb || !ex || !ex.innerHTML.trim()) return;
    var anchor = document.getElementById('rpStats') || mb.querySelector('.rp-tabs');
    if (ex.parentNode !== mb) { if (anchor) mb.insertBefore(ex, anchor); else mb.appendChild(ex); }
    var diff = mb.offsetHeight - lc.offsetHeight;
    if (diff > ex.offsetHeight * 0.9) lc.appendChild(ex);
  }
  try { DESK.addEventListener('change', rpPlace); } catch (e) { try { DESK.addListener(rpPlace); } catch (e2) {} }

  /* ═════════ ÜRÜN PENCERESİ EKLERİ (v6.2) ═════════ */
  var Q = 1, KARGO = null;
  function unitPrice() { var p = cur() || {}; var ex = 0; try { ex = (BACK_PRICES[selectedBack] || 0); } catch (e) {} return (parseFloat(p.price) || 0) + ex; }
  function cartSum() { try { return JSON.parse(localStorage.getItem('retropatch_cart') || '[]').reduce(function (t, i) { return t + (parseFloat(i.price) || 0) * (parseInt(i.qty, 10) || 1); }, 0); } catch (e) { return 0; } }
  function loadKargo(cb) {
    if (KARGO) return cb(KARGO);
    try { db.collection('settings').doc('kargo').get().then(function (d) { KARGO = d.exists ? d.data() : {}; cb(KARGO); }).catch(function () { KARGO = {}; cb(KARGO); }); } catch (e) { KARGO = {}; cb(KARGO); }
  }
  // 4) tahmini kargoya veriliş: hafta içi 16:00'dan önce → o gün sayılır; 1–2 iş günü
  var GUN = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'], AY = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  function addBiz(d, n) { d = new Date(d); while (n > 0) { d.setDate(d.getDate() + 1); if (d.getDay() !== 0 && d.getDay() !== 6) n--; } return d; }
  function etaText() {
    var now = new Date(), wk = now.getDay() === 0 || now.getDay() === 6;
    var last = addBiz(now, 2);   // "1–2 iş gününde kargoya verilir" → en geç 2. iş günü
    var f = function (d) { return d.getDate() + ' ' + AY[d.getMonth()] + ' ' + GUN[d.getDay()]; };
    return (wk ? 'Şimdi' : now.getHours() >= 16 ? 'Bu akşam' : 'Bugün') + ' sipariş verirseniz en geç <b>' + f(last) + '</b> kargoda';
  }
  function slug(s) { var m = { 'ç': 'c', 'ğ': 'g', 'ı': 'i', 'i': 'i', 'ö': 'o', 'ş': 's', 'ü': 'u', 'â': 'a', 'î': 'i', 'û': 'u' }; return (String(s || '').toLocaleLowerCase('tr').replace(/[çğıiöşüâîû]/g, function (c) { return m[c] || c; }).normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80)) || 'urun'; }
  function prodUrl(p) { return 'https://www.retropatch.com.tr/urun/' + slug(p.name) + '-' + p.id; }
  function campLabel(c) {
    var t = c.type;
    if (t === 'xpay') return esc(c.buy) + ' al ' + esc(c.pay) + ' öde';
    if (t === 'nthpct') return esc(c.buy) + '. ürüne %' + esc(c.value) + ' indirim';
    if (t === 'freeship') return 'Ücretsiz kargo' + (c.minCart ? ' (₺' + esc(c.minCart) + ' üzeri)' : '');
    if (t === 'percent') return '%' + esc(c.value) + ' indirim' + (c.minCart ? ' (₺' + esc(c.minCart) + ' üzeri)' : '');
    return '₺' + esc(c.value) + ' indirim' + (c.minCart ? ' (₺' + esc(c.minCart) + ' üzeri)' : '');
  }
  function campOk(c, qty, total) {
    if (c.active === false) return false;
    if (c.expiry && new Date(c.expiry + 'T23:59:59') < new Date()) return null;
    if (c.minCart && total < c.minCart) return false;
    if (c.type === 'xpay' || c.type === 'nthpct') return qty >= (parseInt(c.buy, 10) || 99);
    return true;
  }
  function rpUpd() {
    var p = cur(); if (!p) return;
    var u = unitPrice(), tot = u * Q, inCart = cartSum(), all = inCart + tot;
    var qv = document.getElementById('rpQtyV'); if (qv) qv.value = Q;
    var tl = document.getElementById('rpQtyTot'); if (tl) tl.innerHTML = Q > 1 ? Q + ' × ₺' + u.toLocaleString('tr-TR') + ' = <b>₺' + tot.toLocaleString('tr-TR') + '</b>' : '';
    // 2) kampanyalar
    var cb = document.getElementById('rpCamps');
    if (cb) {
      var cs = (autoCamps || []).filter(function (c) { return c.active !== false && !(c.expiry && new Date(c.expiry + 'T23:59:59') < new Date()) && !(c.limit && (c.used || 0) >= c.limit); });
      cb.innerHTML = cs.length ? '<b>🔥 SEPETTE OTOMATİK KAMPANYALAR</b>' + cs.map(function (c) {
        var ok = campOk(c, Q, all);
        var hint = !ok && (c.type === 'xpay' || c.type === 'nthpct') ? ' <a href="#" data-q="' + esc(c.buy) + '">→ ' + esc(c.buy) + ' adet yap</a>' : '';
        return '<div class="' + (ok ? 'ok' : '') + '">' + (ok ? '✓ ' : '• ') + campLabel(c) + (ok ? ' <small>uygulanır</small>' : hint) + '</div>';
      }).join('') : '';
      cb.style.display = cs.length ? '' : 'none';
    }
    // 3) ücretsiz kargoya kalan
    var fb = document.getElementById('rpFree');
    if (fb && isOut(p)) fb.style.display = 'none';
    else if (fb && KARGO) {
      var lim = Number(KARGO.limit) || 0;
      if (lim > 0) {
        var left = lim - all, pct = Math.max(4, Math.min(100, all / lim * 100));
        fb.innerHTML = (left > 0 ? '🚚 <b>₺' + Math.ceil(left).toLocaleString('tr-TR') + '</b> daha ekleyin, <b>kargo ücretsiz</b>' + (inCart ? ' <small>(sepetinizde ₺' + Math.round(inCart).toLocaleString('tr-TR') + ')</small>' : '') : '✓ <b>Kargo ücretsiz!</b> <small>(₺' + lim.toLocaleString('tr-TR') + ' üzeri)</small>') +
          '<i><s style="width:' + pct + '%"></s></i>';
        fb.className = left > 0 ? '' : 'done'; fb.style.display = '';
      } else fb.style.display = 'none';
    }
  }
  window.rpUpd = rpUpd;
  function rpExtras(p) {
    var mb = document.querySelector('#modalOverlay .modal-body'); if (!mb) return;
    ['rpQtyRow', 'rpCamps', 'rpFree', 'rpEta', 'rpNotify', 'rpCustom', 'rpBackHelp'].forEach(function (id) { var o = document.getElementById(id); if (o) o.remove(); });
    Q = 1;
    var btn = mb.querySelector('.modal-order-btn, .modal-order-btn-main'), row = btn && btn.parentElement;
    var out = isOut(p);
    if (row) row.classList.toggle('rp-hide', out);
    // 1) adet
    if (row && !out) {
      var qr = document.createElement('div'); qr.id = 'rpQtyRow';
      qr.innerHTML = '<span class="lb">ADET</span><div class="rp-qty"><button type="button" data-d="-1" aria-label="Azalt">−</button><input id="rpQtyV" type="number" inputmode="numeric" min="1" max="999" value="1" aria-label="Adet"><button type="button" data-d="1" aria-label="Artır">+</button></div><span id="rpQtyTot"></span>';
      row.parentNode.insertBefore(qr, row);
      qr.addEventListener('click', function (e) { var d = e.target.getAttribute && e.target.getAttribute('data-d'); if (d) { Q = Math.max(1, Math.min(999, Q + (+d))); rpUpd(); } });
      qr.querySelector('input').addEventListener('input', function () { Q = Math.max(1, Math.min(999, parseInt(this.value, 10) || 1)); rpUpd(); });
      var cbx = document.createElement('div'); cbx.id = 'rpCamps'; cbx.style.display = 'none';
      row.parentNode.insertBefore(cbx, row);
      cbx.addEventListener('click', function (e) { var a = e.target.closest && e.target.closest('[data-q]'); if (a) { e.preventDefault(); Q = +a.getAttribute('data-q') || Q; rpUpd(); } });
    }
    // 3) kargo çubuğu (kargo notunun yerine)
    var note = mb.querySelector('.rp-ship-note');
    var fr = document.createElement('div'); fr.id = 'rpFree'; fr.style.display = 'none';
    if (note) note.insertAdjacentElement('afterend', fr);
    else { var anc = document.getElementById('rpStock') || mb.querySelector('.modal-price'); if (anc) anc.insertAdjacentElement('afterend', fr); }
    if (out) fr.classList.add('rp-hide');
    loadKargo(function (k) { if (note && Number(k.limit) > 0) note.style.display = 'none'; rpUpd(); });
    // 4) tahmini tarih
    if (row && !out) { var et = document.createElement('div'); et.id = 'rpEta'; et.innerHTML = '📦 ' + etaText(); row.insertAdjacentElement('afterend', et); }
    // 5) gelince haber ver
    if (out) {
      var nt = document.createElement('div'); nt.id = 'rpNotify';
      var em = ''; try { em = (firebase.auth().currentUser || {}).email || ''; } catch (e) {}
      nt.innerHTML = '<b>🔔 STOKA GİRİNCE HABER VER</b><div class="rp-nf"><input type="email" placeholder="E-posta adresiniz" value="' + esc(em) + '" autocomplete="email"><button type="button">HABER VER</button></div><small>Ürün tekrar satışa çıktığında tek seferlik e-posta gönderilir.</small>';
      var stk = document.getElementById('rpStock'); (stk || mb.querySelector('.modal-price')).insertAdjacentElement('afterend', nt);
      nt.querySelector('button').addEventListener('click', function () {
        var b = this, v = nt.querySelector('input').value.trim();
        if (!/^\S+@\S+\.\S+$/.test(v)) { try { showToast('Geçerli bir e-posta yazın'); } catch (e) {} return; }
        b.disabled = true; b.textContent = '...';
        fetch('/api/track?alert=1', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ productId: p.id, email: v }) })
          .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Hata'); return j; }); })
          .then(function () { nt.innerHTML = '<b>🔔 TAMAM!</b><div style="font-size:13px;margin-top:6px">Ürün stoka girince <b>' + esc(v) + '</b> adresine haber vereceğiz.</div>'; nt.classList.add('done'); })
          .catch(function (e) { b.disabled = false; b.textContent = 'HABER VER'; try { showToast(e.message || 'Kaydedilemedi'); } catch (x) {} });
      });
    }
    // 9) arka yüzey açıklaması
    var lbl = [].filter.call(mb.querySelectorAll('div'), function (d) { return /^\s*ARKA YÜZEY\s*\??\s*$/i.test(d.textContent) && !d.querySelector('div'); })[0];
    if (lbl) { lbl.classList.toggle('rp-hide', out); if (lbl.nextElementSibling) lbl.nextElementSibling.classList.toggle('rp-hide', out); }
    if (lbl && !out) {
      lbl.innerHTML = 'ARKA YÜZEY <button type="button" class="rp-q" aria-label="Arka yüzey seçenekleri nedir?">?</button>';
      var hp = document.createElement('div'); hp.id = 'rpBackHelp'; hp.style.display = 'none';
      hp.innerHTML = '<div><b>Düz</b> — Arkası kumaş. İğne iplikle veya dikiş makinesiyle dikilir; en kalıcı yöntem.</div><div><b>Ütüyle yapışan</b> — Arkasında ısıyla eriyen yapışkan tabaka var. Üstüne ince bir bez koyup ütüyle 20–30 sn bastırın; makinede yıkanacaksa kenarlarından birkaç dikiş önerilir.</div><div><b>Cırt cırt</b> — Arkasına cırt (velcro) dikilir, karşı parçası da birlikte gelir. Yamayı çantadan çantaya takıp çıkarabilirsiniz.</div>';
      lbl.insertAdjacentElement('afterend', hp);
      lbl.querySelector('.rp-q').addEventListener('click', function (e) { e.stopPropagation(); hp.style.display = hp.style.display === 'none' ? '' : 'none'; });
    }
    // 6) özel istek + 8) paylaş
    var cu = document.createElement('div'); cu.id = 'rpCustom';
    cu.innerHTML = '<a href="#" class="rp-cust">✂️ Farklı ölçü, renk ya da kendi logonuzla mı istiyorsunuz? <b>Özel sipariş verin →</b></a>' +
      '<div class="rp-share"><span>Paylaş:</span><a href="#" data-s="wa">WhatsApp</a><a href="#" data-s="copy">Bağlantıyı kopyala</a><a href="#" data-s="more">Diğer…</a>' +
      '<div class="rp-more rp-hide">' + (navigator.share ? '<a href="#" data-s="native">📱 Telefonun paylaş menüsü</a>' : '') +
      '<a href="#" data-s="fb">Facebook</a><a href="#" data-s="x">X (Twitter)</a><a href="#" data-s="tg">Telegram</a><a href="#" data-s="pin">Pinterest</a><a href="#" data-s="mail">E-posta</a></div></div>';
    mb.appendChild(cu);
    cu.addEventListener('click', function (e) {
      var a = e.target.closest && e.target.closest('a'); if (!a) return; e.preventDefault();
      var url = prodUrl(p);
      if (a.classList.contains('rp-cust')) {
        try { sessionStorage.setItem('rp_reorder', JSON.stringify({ notes: 'Referans ürün: ' + p.name + ' (' + url + ')\nİstediğim değişiklik (ölçü / renk / yazı): ', designFileUrl: p.image || '', designFile: 'Referans görsel: ' + p.name, msg: '✂️ ' + p.name + ' referans olarak eklendi; istediğiniz değişikliği yazıp gönderin.' })); } catch (x) {}
        location.href = 'index.html#siparis'; return;
      }
      var s = a.getAttribute('data-s'), txt = p.name + ' — RetroPatch', U = encodeURIComponent(url), T = encodeURIComponent(txt);
      var more = cu.querySelector('.rp-more');
      var go = function (u) { var w = window.open(u, '_blank', 'noopener'); if (!w) location.href = u; };
      if (s === 'more') { more.classList.toggle('rp-hide'); return; }
      if (more) more.classList.add('rp-hide');
      if (s === 'wa') go('https://wa.me/?text=' + encodeURIComponent(txt + '\n' + url));
      else if (s === 'fb') go('https://www.facebook.com/sharer/sharer.php?u=' + U);
      else if (s === 'x') go('https://twitter.com/intent/tweet?text=' + T + '&url=' + U);
      else if (s === 'tg') go('https://t.me/share/url?url=' + U + '&text=' + T);
      else if (s === 'pin') go('https://pinterest.com/pin/create/button/?url=' + U + '&description=' + T + (p.image ? '&media=' + encodeURIComponent(p.image) : ''));
      else if (s === 'mail') location.href = 'mailto:?subject=' + T + '&body=' + encodeURIComponent(txt + '\n' + url);
      else if (s === 'native') { try { navigator.share({ title: txt, text: txt, url: url }).catch(function (er) { if (er && er.name !== 'AbortError') { try { showToast('Paylaşım menüsü açılamadı, bağlantı kopyalandı'); navigator.clipboard.writeText(url); } catch (x) {} } }); } catch (x) {} }
      else rpCopy(url);
    });
    rpUpd();
  }
  function rpCopy(t) {
    var ok = function () { try { showToast('✓ Bağlantı kopyalandı'); } catch (e) {} };
    var fb = function () { try { var a = document.createElement('textarea'); a.value = t; a.style.cssText = 'position:fixed;top:0;left:0;opacity:0'; document.body.appendChild(a); a.select(); document.execCommand('copy'); a.remove(); ok(); } catch (e) { prompt('Bağlantıyı kopyalayın:', t); } };
    try { if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(t).then(ok, fb); else fb(); } catch (e) { fb(); }
  }
  // 7) müşteri fotoğrafları galeriye
  function addCustPhotos() {
    var p = cur(); if (!p) return;
    var list = []; try { list = (_rvAll || []); } catch (e) { return; }
    var urls = []; list.forEach(function (r) { (r.photos || []).forEach(function (u) { if (/^https:\/\/ik\.imagekit\.io\//.test(u) && urls.indexOf(u) < 0) urls.push(u); }); });
    var box = document.getElementById('modalImg'); if (!box || !urls.length) return;
    var th = box.querySelector('.rp-thumbs');
    if (!th) {
      th = document.createElement('div'); th.className = 'rp-thumbs';
      th.innerHTML = gal.map(function (u, k) { return '<img src="' + esc(thumb(u, 150)) + '" data-k="' + k + '"' + (k ? '' : ' class="on"') + ' alt="">'; }).join('');
      th.addEventListener('click', function (e) { e.stopPropagation(); var k = e.target.getAttribute && e.target.getAttribute('data-k'); if (k != null) showImg(+k); });
      box.appendChild(th);
    }
    urls.forEach(function (u) { if (gal.indexOf(u) >= 0) return; gal.push(u); th.insertAdjacentHTML('beforeend', '<img class="cust" src="' + esc(thumb(u, 150)) + '" data-k="' + (gal.length - 1) + '" alt="Müşteri fotoğrafı" title="Müşteri fotoğrafı">'); });
  }
  if (typeof window.renderReviewList === 'function') {
    var origRL = window.renderReviewList;
    window.renderReviewList = function () { var r = origRL.apply(this, arguments); try { addCustPhotos(); } catch (e) {} return r; };
  }
  if (typeof window.onBackChoice === 'function') {
    var origBC = window.onBackChoice;
    window.onBackChoice = function () { var r = origBC.apply(this, arguments); try { rpUpd(); } catch (e) {} return r; };
  }
  // sepete eklerken seçilen adet kadar
  if (typeof window.addToCartFromModal === 'function') {
    var origATC = window.addToCartFromModal;
    window.addToCartFromModal = function () {
      var n = Q, oAdd = window.addToCart;
      if (n > 1 && typeof oAdd === 'function') window.addToCart = function () { for (var i = 0; i < n; i++) oAdd.apply(this, arguments); };
      try { return origATC.apply(this, arguments); } finally { window.addToCart = oAdd; Q = 1; }
    };
  }

  /* ───────── openModal sarmalayıcı ───────── */
  var origOpen = window.openModal;
  window.openModal = function (id) {
    origOpen.apply(this, arguments);
    var p = cur(); if (!p || p.id !== id) return;
    try {
      setupGallery(p);
      stockLine(p);
      rpExtras(p);
      loadCamps();
      var old = document.getElementById('rpExtra'); if (old) old.remove();
      var sims = similar(p, 8);
      // önceki ürünün parçalarını temizle (yorumlar bölümü korunur, gövdeye geri alınır)
      var mbC = document.querySelector('#modalOverlay .modal-body'), revC = document.querySelector('#modalOverlay .reviews-section');
      if (mbC && revC && revC.parentNode !== mbC) mbC.appendChild(revC);
      document.querySelectorAll('#modalOverlay .rp-tabs, #rpStats, #rpLCol .rp-sec, #modalOverlay .modal-body > .rp-sec').forEach(function (o) { o.remove(); });
      ['rpLeft', 'rpSim'].forEach(function (id) { var o = document.getElementById(id); if (o) o.remove(); });
      var ex = document.createElement('div'); ex.id = 'rpExtra';
      ex.innerHTML = setBlock(p, sims);
      var lf = document.createElement('div'); lf.id = 'rpLeft'; lf.innerHTML = sizeViz(p) + infoBlock(p);
      var sm = document.createElement('div'); sm.id = 'rpSim'; sm.innerHTML = similarBlock(sims);
      var mb0 = document.querySelector('#modalOverlay .modal-body'); if (mb0) mb0.appendChild(ex);
      document.querySelector('#modalOverlay .modal').appendChild(lf); document.querySelector('#modalOverlay .modal').appendChild(sm);
      rpPlace();
      [ex, sm].forEach(function (box) { box.addEventListener('click', function (e) {
        var a = e.target.closest && e.target.closest('[data-open]');
        if (a) { e.preventDefault(); var mid = a.getAttribute('data-open'); window.openModal(mid); var m = document.querySelector('#modalOverlay .modal'); if (m) m.scrollTop = 0; var ov = document.getElementById('modalOverlay'); if (ov) ov.scrollTop = 0; return; }
        if (e.target.id === 'rpSetBtn') addSet();
      }); });
    } catch (e) { console.warn('[urun-ek]', e); }
  };

  /* ───────── Tükenmiş ürün sepete eklenmesin ───────── */
  if (typeof window.addToCartFromModal === 'function') {
    var origAdd = window.addToCartFromModal;
    window.addToCartFromModal = function () { var p = cur(); if (isOut(p)) { try { showToast('Bu ürün tükendi'); } catch (e) {} return; } return origAdd.apply(this, arguments); };
  }
  function wrapQuick() {
    if (typeof window.rpQuickAdd !== 'function' || window.rpQuickAdd._rp) return;
    var oq = window.rpQuickAdd;
    window.rpQuickAdd = function (id) { var p = prods().find(function (x) { return x.id === id; }); if (isOut(p)) { try { showToast('Bu ürün tükendi'); } catch (e) {} return; } return oq.apply(this, arguments); };
    window.rpQuickAdd._rp = 1;
  }
  wrapQuick(); document.addEventListener('DOMContentLoaded', wrapQuick); window.addEventListener('load', wrapQuick);

  /* ───────── Kartlar: stok şeridi + foto sayısı ───────── */
  function decorate() {
    var map = {}; prods().forEach(function (p) { map[p.id] = p; });
    document.querySelectorAll('.product-card[data-pid]').forEach(function (c) {
      var p = map[c.getAttribute('data-pid')]; if (!p) return;
      var img = c.querySelector('.product-img'); if (!img) return;
      var s = isOut(p) ? 'out' : p.status === 'Son 3' ? 'low' : 'ok';
      c.setAttribute('data-stock', s);
      var r = img.querySelector('.rp-rib'); if (r) r.remove();
      if (s !== 'ok') img.insertAdjacentHTML('beforeend', '<span class="rp-rib ' + s + '">' + (s === 'out' ? 'TÜKENDİ' : 'SON 3 ADET') + '</span>');
      var m = img.querySelector('.rp-more'); if (m) m.remove();
      var n = imagesOf(p).length; if (n > 1) img.insertAdjacentHTML('beforeend', '<span class="rp-more">📷 ' + n + '</span>');
      if (s === 'out') { var q = c.querySelector('button[onclick*="rpQuickAdd"]'); if (q) q.textContent = 'TÜKENDİ'; }
    });
  }
  var SALE_ONLY = /[?&]indirim=1/.test(location.search);
  if (SALE_ONLY) {
    var bn = document.createElement('div');
    bn.style.cssText = 'margin:0 0 16px;padding:12px 16px;border:1px solid #e63946;background:rgba(230,57,70,.08);color:var(--text,#ddd);font-size:14px;display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap';
    bn.innerHTML = '<span>🔥 <b>Ayın fırsatı:</b> yalnızca indirimli ürünler gösteriliyor.</span><a href="urunler.html" style="color:var(--accent,#c8a96e)">Tüm ürünleri göster →</a>';
    var g0 = document.getElementById('productsGrid'); if (g0 && g0.parentNode) g0.parentNode.insertBefore(bn, g0);
  }
  if (typeof window.renderGrid === 'function') {
    var origGrid = window.renderGrid;
    window.renderGrid = function () {
      if (SALE_ONLY) { try { filtered = filtered.filter(function (p) { return Number(p.oldPrice) > Number(p.price); }); } catch (e) {} }
      var r = origGrid.apply(this, arguments); try { decorate(); } catch (e) {} return r;
    };
  }
  decorate();

  /* ───────── Tam ekran: galeri + tıkla/dokun yakınlaştır ───────── */
  if (typeof window.openLB === 'function') {
    window.openLB = function () {
      var p = cur(); if (!p || !gal.length) return;
      var lb = document.getElementById('lightbox'), im = document.getElementById('lbImg'); if (!lb || !im) return;
      im.classList.remove('rp-z'); im.src = gal[gi];
      var nm = document.getElementById('lbName'), pr = document.getElementById('lbPrice');
      if (nm) nm.textContent = p.name || ''; if (pr) pr.textContent = p.price ? '₺' + p.price : '';
      var wrap = im.parentElement;
      wrap.querySelectorAll('.rp-lbn').forEach(function (b) { b.remove(); });
      if (gal.length > 1) {
        ['p', 'n'].forEach(function (d) {
          var b = document.createElement('button'); b.type = 'button'; b.className = 'rp-lbn ' + d; b.textContent = d === 'p' ? '‹' : '›';
          b.onclick = function (e) { e.stopPropagation(); showImg(gi + (d === 'p' ? -1 : 1)); im.classList.remove('rp-z'); im.src = gal[gi]; };
          wrap.appendChild(b);
        });
      }
      var h = lb.querySelector('.rp-lbh'); if (!h) { h = document.createElement('div'); h.className = 'rp-lbh'; wrap.insertAdjacentElement('afterend', h); }
      h.textContent = 'Detay için görsele tıklayın' + (gal.length > 1 ? ' · ' + (gi + 1) + '/' + gal.length : '');
      lb.classList.add('open');
    };
    var lbi = document.getElementById('lbImg');
    if (lbi) {
      var pan = function (x, y) { var r = lbi.parentElement.getBoundingClientRect(); lbi.style.transformOrigin = Math.max(0, Math.min(100, (x - r.left) / r.width * 100)) + '% ' + Math.max(0, Math.min(100, (y - r.top) / r.height * 100)) + '%'; };
      lbi.addEventListener('click', function (e) { e.stopPropagation(); pan(e.clientX, e.clientY); lbi.classList.toggle('rp-z'); });
      lbi.addEventListener('mousemove', function (e) { if (lbi.classList.contains('rp-z')) pan(e.clientX, e.clientY); });
      lbi.addEventListener('touchmove', function (e) { if (lbi.classList.contains('rp-z') && e.touches[0]) { e.preventDefault(); pan(e.touches[0].clientX, e.touches[0].clientY); } }, { passive: false });
      document.addEventListener('keydown', function (e) {
        var lb = document.getElementById('lightbox'); if (!lb || !lb.classList.contains('open') || gal.length < 2) return;
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { showImg(gi + (e.key === 'ArrowLeft' ? -1 : 1)); lbi.classList.remove('rp-z'); lbi.src = gal[gi]; }
      });
    }
  }
})();

