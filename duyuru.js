/* RetroPatch — Kargo notu: ".rp-ship-note" öğelerini admin'deki kargo ayarlarından doldurur ("Kargo ₺170 · ₺1.500 üzeri ücretsiz") */
(function () {
  function fill(t) { document.querySelectorAll('.rp-ship-note').forEach(function (e) { e.textContent = t; }); }
  function run() {
    try {
      if (typeof db === 'undefined' || !document.querySelector('.rp-ship-note')) return;
      db.collection('settings').doc('kargo').get().then(function (doc) {
        var d = doc.exists ? doc.data() : {}, prices = [];
        if (Array.isArray(d.companies) && d.companies.length) {
          d.companies.forEach(function (c) { if (c && c.name && c.active !== false && !isNaN(Number(c.price))) prices.push(Number(c.price)); });
        }
        if (!prices.length) ['mng', 'yurtici', 'ptt', 'surat'].forEach(function (k) { if (d[k] !== undefined && !isNaN(Number(d[k]))) prices.push(Number(d[k])); });
        if (!prices.length) return;
        var min = Math.min.apply(null, prices), max = Math.max.apply(null, prices);
        var limit = d.limit !== undefined ? Number(d.limit) : 0;
        var fmt = function (n) { return '₺' + Number(n).toLocaleString('tr-TR'); };
        var t = '🚚 Kargo ' + (min === max ? fmt(min) : fmt(min) + "'den başlayan fiyatlarla");
        if (limit > 0) t += ' · ' + fmt(limit) + ' ve üzeri siparişlerde ÜCRETSİZ';
        fill(t);
      }).catch(function () {});
    } catch (e) {}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
})();

/* RetroPatch — Site hata kaydı: tarayıcıda oluşan hatalar /api/log-error'a gönderilir (Admin → Site Hataları) */
(function () {
  var sent = 0, seen = {};
  function send(o) {
    try {
      if (sent >= 5) return;
      var key = o.type + '|' + o.msg + '|' + (o.src || '') + '|' + (o.line || 0);
      if (seen[key]) return; seen[key] = 1; sent++;
      o.page = location.pathname + location.search;
      var body = JSON.stringify(o);
      if (navigator.sendBeacon) { navigator.sendBeacon('/api/track', new Blob([body], { type: 'text/plain' })); }
      else fetch('/api/track', { method: 'POST', body: body, keepalive: true });
    } catch (e) {}
  }
  function ignore(m, src) {
    m = String(m || ''); src = String(src || '');
    return !m || /@firebase\//.test(m) || /^Script error\.?$/i.test(m) || /ResizeObserver loop/i.test(m) || /^(chrome|moz|safari)-extension:/i.test(src) || /extension:\/\//i.test(src);
  }
  window.addEventListener('error', function (e) {
    var t = e.target;
    if (t && t !== window && (t.tagName === 'IMG' || t.tagName === 'SCRIPT' || t.tagName === 'LINK')) {
      var u = t.src || t.href || ''; if (!u || /^data:/i.test(u)) return;
      if (u.split('#')[0] === location.href.split('#')[0]) return;   // boş src="" sayfanın kendi adresine çözülür: gerçek hata değil
      // Reklam engelleyici / ağ kaynaklı ve zaten yedeği olan dış kaynaklar gerçek site hatası değil
      if (/static\.cloudflareinsights\.com|googletagmanager\.com|google-analytics\.com|images\.unsplash\.com|retropatch\.vercel\.app/i.test(u)) return;
      return send({ type: 'resource', msg: 'Kaynak yüklenemedi: ' + String(u).slice(0, 220), src: u });
    }
    if (ignore(e.message, e.filename)) return;
    send({ type: 'error', msg: e.message, src: e.filename, line: e.lineno, col: e.colno, stack: e.error && e.error.stack });
  }, true);
  window.addEventListener('unhandledrejection', function (e) {
    var r = e.reason, m = r && (r.message || r.code) ? (r.code ? r.code + ': ' : '') + (r.message || '') : String(r);
    if (ignore(m, '')) return;
    send({ type: 'promise', msg: m, stack: r && r.stack });
  });
  var ce = console.error;
  console.error = function () {
    try { var a = arguments[0]; var m = a && a.message ? a.message : (typeof a === 'string' ? a : ''); if (m && !/api\/track/.test(m) && !/@firebase\//.test(m) && !/permission-denied|Missing or insufficient permissions/i.test(m + (arguments[1] && arguments[1].message || ''))) send({ type: 'console', msg: m + (arguments[1] && arguments[1].message ? ' · ' + arguments[1].message : '') }); } catch (x) {}
    return ce.apply(console, arguments);
  };
})();

/* RetroPatch — Duyuru sistemi (üst çubuk + açılır pencere)
   Admin → Duyurular'dan yönetilir. Veri: Firestore "announcements" koleksiyonu.
   Kullanım: sayfanın </body> kapanışından önce  <script src="duyuru.js"></script>
   Gereksinim: sayfada Firebase + global "db" tanımlı olmalı (mevcut sayfalarda var). */
(function () {
  'use strict';

  var TYPES = {
    info:     { bg: '#c8a96e', fg: '#000', icon: '📢', label: 'DUYURU' },
    kampanya: { bg: '#e63946', fg: '#fff', icon: '🔥', label: 'KAMPANYA' },
    yeni:     { bg: '#4ade80', fg: '#000', icon: '✨', label: 'YENİ' },
    uyari:    { bg: '#fb923c', fg: '#000', icon: '⚠️', label: 'DİKKAT' }
  };
  var LS_KEY = 'rp_ann_dismissed';       // kalıcı kapatılanlar  { id: sürüm }
  var SS_POP = 'rp_ann_popup_seen';      // bu oturumda gösterilen popup'lar

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  // Yalnızca güvenli bağlantılar (javascript: vb. engellenir)
  function safeUrl(u) {
    u = String(u || '').trim();
    if (!u) return '';
    if (/^(https?:\/\/|mailto:|tel:|\/|#)/i.test(u)) return u;
    if (/^[\w\-./]+\.html?(#.*|\?.*)?$/i.test(u)) return u;   // dijital-dosyalar.html gibi
    return '';
  }
  function readLS() { try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}'); } catch (e) { return {}; } }
  function writeLS(o) { try { localStorage.setItem(LS_KEY, JSON.stringify(o)); } catch (e) {} }
  function readSS() { try { return JSON.parse(sessionStorage.getItem(SS_POP) || '[]'); } catch (e) { return []; } }
  function writeSS(a) { try { sessionStorage.setItem(SS_POP, JSON.stringify(a)); } catch (e) {} }

  function version(a) { return String((a.updatedAt && a.updatedAt.seconds) || (a.createdAt && a.createdAt.seconds) || 0); }
  function inRange(a) {
    var now = new Date();
    if (a.startAt && new Date(a.startAt + 'T00:00:00') > now) return false;
    if (a.endAt && new Date(a.endAt + 'T23:59:59') < now) return false;
    return true;
  }
  // Açılır pencere ödeme/sipariş sayfalarında gösterilmez (alışverişi bölmesin)
  function popupAllowed() {
    return !/(sepet|tesekkur|admin|takip)(\.html)?$/i.test(location.pathname.replace(/\/+$/, ''));
  }

  /* ───────── CSS ───────── */
  function injectCSS() {
    if (document.getElementById('rpAnnCss')) return;
    var st = document.createElement('style');
    st.id = 'rpAnnCss';
    st.textContent =
      ':root{--rp-ann-h:0px}' +
      'nav{top:calc(var(--rp-ann-h) + var(--rp-site-h,0px))!important;transition:top .25s}' +
      'body{padding-top:calc(var(--rp-ann-h) + var(--rp-site-h,0px))}' +
      '.mobile-menu{top:calc(64px + var(--rp-ann-h) + var(--rp-site-h,0px))!important}' +
      '#rpAnn{position:fixed;top:var(--rp-site-h,0px);left:0;right:0;z-index:260;display:flex;align-items:center;justify-content:center;gap:12px;padding:9px 44px 9px 16px;min-height:38px;font-family:"Barlow Condensed",sans-serif;font-weight:600;font-size:13px;letter-spacing:1.2px;line-height:1.35;text-align:center;transition:background .35s,color .35s}' +
      '#rpAnn .rpa-txt{transition:opacity .3s}' +
      '#rpAnn .rpa-txt.out{opacity:0}' +
      '#rpAnn b{font-weight:800;letter-spacing:2px;margin-right:6px}' +
      '#rpAnn a.rpa-btn{display:inline-block;padding:3px 12px;border:1.5px solid currentColor;color:inherit;text-decoration:none;font-size:11px;font-weight:800;letter-spacing:2px;white-space:nowrap;transition:background .2s,color .2s}' +
      '#rpAnn a.rpa-btn:hover{background:rgba(0,0,0,.18)}' +
      '#rpAnn .rpa-x{position:absolute;right:10px;top:50%;transform:translateY(-50%);width:26px;height:26px;background:none;border:none;color:inherit;font-size:16px;cursor:pointer;opacity:.7;line-height:1}' +
      '#rpAnn .rpa-x:hover{opacity:1}' +
      '#rpAnn .rpa-dots{position:absolute;left:12px;top:50%;transform:translateY(-50%);display:flex;gap:5px}' +
      '#rpAnn .rpa-dots i{width:6px;height:6px;border-radius:50%;background:currentColor;opacity:.35;cursor:pointer;display:block}' +
      '#rpAnn .rpa-dots i.on{opacity:1}' +
      '@media(max-width:640px){#rpAnn{font-size:12px;letter-spacing:.6px;padding:8px 38px 8px 12px}#rpAnn .rpa-dots{display:none}}' +
      /* popup */
      '#rpAnnPop{position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.82);backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;padding:20px;opacity:0;transition:opacity .3s}' +
      '#rpAnnPop.show{opacity:1}' +
      '#rpAnnPop .rpp-box{background:#111;border:1px solid #2a2a2a;max-width:440px;width:100%;position:relative;transform:translateY(18px);transition:transform .35s;overflow:hidden}' +
      '#rpAnnPop.show .rpp-box{transform:none}' +
      '#rpAnnPop .rpp-top{padding:26px 28px 18px;text-align:center}' +
      '#rpAnnPop .rpp-ic{font-size:42px;line-height:1}' +
      '#rpAnnPop .rpp-tag{display:inline-block;margin-top:12px;font-family:"Barlow Condensed",sans-serif;font-size:10px;font-weight:800;letter-spacing:3px;padding:3px 12px}' +
      '#rpAnnPop h3{font-family:"Bebas Neue",cursive;font-size:30px;letter-spacing:3px;margin:12px 0 8px;color:#e8e8e8;font-weight:400;line-height:1.1}' +
      '#rpAnnPop p{font-family:"Barlow",sans-serif;font-size:14px;line-height:1.7;color:#aaa;white-space:pre-line}' +
      '#rpAnnPop .rpp-act{padding:4px 28px 24px;display:flex;flex-direction:column;gap:10px}' +
      '#rpAnnPop .rpp-go{display:block;text-align:center;padding:13px;font-family:"Bebas Neue",cursive;font-size:19px;letter-spacing:3px;text-decoration:none}' +
      '#rpAnnPop .rpp-no{background:none;border:1px solid #2a2a2a;color:#888;padding:9px;font-family:"Barlow Condensed",sans-serif;font-size:11px;font-weight:700;letter-spacing:2px;cursor:pointer}' +
      '#rpAnnPop .rpp-no:hover{border-color:#c8a96e;color:#c8a96e}' +
      '#rpAnnPop .rpp-never{display:flex;align-items:center;justify-content:center;gap:7px;font-size:11px;color:#666;font-family:"Barlow",sans-serif;cursor:pointer}' +
      '#rpAnnPop .rpp-x{position:absolute;right:10px;top:10px;width:30px;height:30px;background:rgba(0,0,0,.4);border:none;color:#aaa;font-size:16px;cursor:pointer}';
    document.head.appendChild(st);
  }

  /* ───────── ÜST ÇUBUK ───────── */
  var bar, items = [], idx = 0, timer = null, paused = false;

  function setOffset() {
    var h = bar ? bar.offsetHeight : 0;
    document.documentElement.style.setProperty('--rp-ann-h', h + 'px');
  }

  function paint(i, animate) {
    var a = items[i]; if (!a) return;
    var t = TYPES[a.type] || TYPES.info;
    bar.style.background = t.bg; bar.style.color = t.fg;
    var link = safeUrl(a.linkUrl);
    var html =
      '<span class="rpa-txt' + (animate ? ' out' : '') + '">' +
      '<b>' + t.icon + ' ' + esc(a.title || t.label) + '</b>' + esc(a.text) +
      '</span>' +
      (link ? '<a class="rpa-btn" href="' + esc(link) + '">' + esc(a.linkText || 'İNCELE') + ' →</a>' : '');
    var holder = bar.querySelector('.rpa-body');
    holder.innerHTML = html;
    if (animate) requestAnimationFrame(function () {
      var s = holder.querySelector('.rpa-txt'); if (s) s.classList.remove('out');
    });
    var dots = bar.querySelectorAll('.rpa-dots i');
    for (var k = 0; k < dots.length; k++) dots[k].className = k === i ? 'on' : '';
    var x = bar.querySelector('.rpa-x');
    if (x) x.style.display = a.dismissible === false ? 'none' : '';
    setOffset();
  }

  function start() {
    if (timer) clearInterval(timer);
    if (items.length < 2) return;
    timer = setInterval(function () {
      if (paused) return;
      idx = (idx + 1) % items.length;
      paint(idx, true);
    }, 6500);
  }

  function buildBar(list) {
    items = list; idx = 0;
    if (!items.length) { if (bar) { bar.remove(); bar = null; } setOffset(); return; }
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'rpAnn';
      bar.setAttribute('role', 'region');
      bar.setAttribute('aria-label', 'Duyuru');
      document.body.insertBefore(bar, document.body.firstChild);
      bar.addEventListener('mouseenter', function () { paused = true; });
      bar.addEventListener('mouseleave', function () { paused = false; });
      window.addEventListener('resize', setOffset);
    }
    bar.innerHTML =
      '<div class="rpa-dots">' + items.map(function (_, i) { return '<i data-i="' + i + '"></i>'; }).join('') + '</div>' +
      '<div class="rpa-body" style="display:flex;align-items:center;justify-content:center;gap:12px;flex-wrap:wrap"></div>' +
      '<button class="rpa-x" aria-label="Kapat" title="Kapat">✕</button>';
    if (items.length < 2) bar.querySelector('.rpa-dots').style.display = 'none';
    bar.querySelector('.rpa-dots').onclick = function (e) {
      var i = e.target && e.target.getAttribute && e.target.getAttribute('data-i');
      if (i != null) { idx = +i; paint(idx, true); }
    };
    bar.querySelector('.rpa-x').onclick = function () {
      var a = items[idx], d = readLS(); d[a.id] = version(a); writeLS(d);
      items.splice(idx, 1);
      if (!items.length) { bar.remove(); bar = null; if (timer) clearInterval(timer); setOffset(); return; }
      idx = idx % items.length;
      buildBar(items);
    };
    paint(0, false);
    start();
    setTimeout(setOffset, 60);
  }

  /* ───────── POPUP ───────── */
  function showPopup(a) {
    var t = TYPES[a.type] || TYPES.info;
    var link = safeUrl(a.linkUrl);
    var ov = document.createElement('div');
    ov.id = 'rpAnnPop';
    ov.innerHTML =
      '<div class="rpp-box" role="dialog" aria-modal="true">' +
        '<button class="rpp-x" aria-label="Kapat">✕</button>' +
        '<div class="rpp-top">' +
          '<div class="rpp-ic">' + t.icon + '</div>' +
          '<span class="rpp-tag" style="background:' + t.bg + ';color:' + t.fg + '">' + t.label + '</span>' +
          (a.title ? '<h3>' + esc(a.title) + '</h3>' : '') +
          '<p>' + esc(a.text) + '</p>' +
        '</div>' +
        '<div class="rpp-act">' +
          (link ? '<a class="rpp-go" href="' + esc(link) + '" style="background:' + t.bg + ';color:' + t.fg + '">' + esc(a.linkText || 'İNCELE') + ' →</a>' : '') +
          '<button class="rpp-no">KAPAT</button>' +
          (a.dismissible === false ? '' : '<label class="rpp-never"><input type="checkbox" id="rppNever"> Bir daha gösterme</label>') +
        '</div>' +
      '</div>';
    document.body.appendChild(ov);
    var prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(function () { ov.classList.add('show'); });
    var firstBtn = ov.querySelector('.rpp-no'); if (firstBtn) try { firstBtn.focus(); } catch (e) {}

    var closed = false;
    function close() {
      if (closed) return; closed = true;
      var never = document.getElementById('rppNever');
      if (never && never.checked) { var d = readLS(); d[a.id] = version(a); writeLS(d); }
      if (a.freq !== 'always') { var seen = readSS(); if (seen.indexOf(a.id) < 0) seen.push(a.id); writeSS(seen); }
      ov.classList.remove('show');
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKey);
      setTimeout(function () { ov.remove(); popupQueue.shift(); nextPopup(); }, 300);
    }
    function onKey(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
    ov.querySelector('.rpp-x').onclick = close;
    ov.querySelector('.rpp-no').onclick = close;
    var go = ov.querySelector('.rpp-go');
    if (go) go.addEventListener('click', function () { if (a.freq !== 'always') { var seen = readSS(); if (seen.indexOf(a.id) < 0) seen.push(a.id); writeSS(seen); } });
  }

  var popupQueue = [];
  function nextPopup() {
    if (popupQueue.length && !document.getElementById('rpAnnPop')) showPopup(popupQueue[0]);
  }


  /* ───────── SEPET SENKRONU (terk sepet hatırlatma için) ─────────
     Giriş yapmış üyenin sepeti abandoned_carts/{uid} belgesine yazılır; sepet boşsa silinir. */
  var lastCartSig = '';
  function cartSync() {
    try {
      if (typeof firebase === 'undefined' || !firebase.auth || typeof db === 'undefined') return;
      var u = firebase.auth().currentUser; if (!u || !u.email) return;
      var cart = JSON.parse(localStorage.getItem('retropatch_cart') || '[]');
      var sig = u.uid + JSON.stringify(cart.map(function (i) { return [i.id, i.qty]; }));
      if (sig === lastCartSig) return; lastCartSig = sig;
      var ref = db.collection('abandoned_carts').doc(u.uid);
      if (!cart.length) { ref.delete().catch(function () {}); return; }
      var total = cart.reduce(function (s, i) { return s + (i.price || 0) * (i.qty || 1); }, 0);
      ref.set({
        email: u.email, name: u.displayName || '', total: total, reminded: false,
        items: cart.slice(0, 20).map(function (i) { return { name: String(i.name || '').slice(0, 80), qty: i.qty || 1, price: i.price || 0 }; }),
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      }).catch(function () {});
    } catch (e) {}
  }
  /* ───────── HAVALE ÖDEME HATIRLATMA ÇUBUĞU ─────────
     Üyenin 1 saati geçmiş, ödemesi gelmemiş havale siparişi varsa her sayfada üstte ince bir uyarı gösterir. */
  function payDueBar(u) {
    try {
      if (/\/(hesap|admin)(\.html)?$/.test(location.pathname) || document.getElementById('rpPayBar')) return;
      db.collection('orders').where('userId', '==', u.uid).get().then(function (snap) {
        var now = Date.now(), late = [];
        snap.docs.forEach(function (d) {
          var o = d.data(), p = o.payment || {}, t = o.createdAt && o.createdAt.seconds ? o.createdAt.seconds * 1000 : 0;
          if (p.method === 'havale' && p.status === 'awaiting_transfer' && (!o.status || o.status === 'yeni') && t && now - t > 3600e3 && now - t < 14 * 864e5)
            late.push({ code: o.orderCode || d.id.slice(-6).toUpperCase(), total: Number(o.total) || 0 });
        });
        if (!late.length) return;
        var key = 'rp_paybar_' + late.map(function (x) { return x.code; }).join(',');
        try { if (sessionStorage.getItem(key)) return; } catch (e) {}
        var bar = document.createElement('div');
        bar.id = 'rpPayBar';
        bar.style.cssText = 'position:relative;z-index:9990;background:#e63946;color:#fff;font:600 13px/1.4 Arial,sans-serif;padding:9px 40px 9px 14px;text-align:center';
        var txt = late.length === 1
          ? '⏰ ' + late[0].code + ' siparişinizin ödemesi (₺' + late[0].total.toLocaleString('tr-TR') + ') henüz bize ulaşmadı.'
          : '⏰ ' + late.length + ' siparişinizin havale ödemesi henüz bize ulaşmadı.';
        bar.innerHTML = '<span></span> <a href="hesap.html?odeme=1" style="color:#fff;text-decoration:underline;font-weight:800;margin-left:6px">IBAN ve ödeme bilgileri →</a>' +
          '<button aria-label="Kapat" style="position:absolute;right:8px;top:50%;transform:translateY(-50%);background:none;border:0;color:#fff;font-size:20px;cursor:pointer;line-height:1">×</button>';
        bar.firstChild.textContent = txt;
        bar.querySelector('button').onclick = function () { try { sessionStorage.setItem(key, '1'); } catch (e) {} bar.remove(); };
        document.body.insertBefore(bar, document.body.firstChild);
      }).catch(function () {});
    } catch (e) {}
  }
  window.rpCartSync = function () { lastCartSig = ''; cartSync(); };
  window.rpAuthMenu = function(u) {
  try {
    var nm = u ? String(u.displayName || (u.email || '').split('@')[0] || 'Hesabım').trim() : '';
    var sh = nm.length > 18 ? nm.slice(0, 17) + '…' : nm;
    document.querySelectorAll('a.mm-hesap, #navHesap').forEach(function (a) {
      a.setAttribute('href', u ? 'hesap.html' : 'uye.html');
      if (a.classList.contains('mm-hesap')) a.textContent = u ? '👤 ' + nm.toLocaleUpperCase('tr-TR') : 'GİRİŞ YAP / ÜYE OL';
      else a.textContent = u ? '👤 ' + sh : 'Giriş Yap';
      if (u) a.title = (u.displayName ? u.displayName + ' · ' : '') + (u.email || '');
    });
    document.querySelectorAll('a.mm-hesap').forEach(function (a) {
      var li = a.closest('li'); if (!li || !li.parentNode) return;
      var nx = li.nextElementSibling, has = nx && nx.classList.contains('mm-out-li');
      if (u && !has) {
        var o = document.createElement('li'); o.className = 'mm-out-li';
        o.innerHTML = '<button type="button" class="mm-btn" style="color:#e57373">ÇIKIŞ YAP</button>';
        o.firstChild.onclick = function () {
          if (!confirm('Çıkış yapılsın mı?')) return;
          try { firebase.auth().signOut().then(function () { location.href = 'index.html'; }); } catch (e) { location.href = 'index.html'; }
        };
        li.parentNode.insertBefore(o, li.nextSibling);
      } else if (!u && has) nx.remove();
    });
  } catch (e) {}
}
;
  (function waitAuth() {
    if (typeof firebase !== 'undefined' && firebase.auth && typeof db !== 'undefined') {
      firebase.auth().onAuthStateChanged(function (u) {
        setTimeout(cartSync, 1500);
        // Giriş yapılmışsa menüdeki "Giriş Yap" bağlantıları Hesabım'a gitsin (giriş sayfası açılıp geri atmasın)
        rpAuthMenu(u); setTimeout(function () { rpAuthMenu(u); }, 400);
        if (u) setTimeout(function () { payDueBar(u); }, 1200);
        // Üye kaydı yoksa oluştur (Google girişinde kayıt eksik kalabiliyordu); admin üye listesi bu kayıttan okur
        if (u) {
          try {
            var r = db.collection('users').doc(u.uid);
            r.get().then(function (d) {
              if (d.exists) return;
              return r.set({ name: u.displayName || '', email: u.email || '', phone: u.phoneNumber || '',
                createdAt: firebase.firestore.FieldValue.serverTimestamp(), role: 'customer' }, { merge: true });
            }).catch(function () {});
          } catch (e) {}
        }
      });
    } else setTimeout(waitAuth, 400);
  })();


  /* ───────── SEPET GÖSTERGESİ: ürün adedi + toplam tutar, büyük ve her sayfada ───────── */
  (function () {
    var skip = /(sepet|tesekkur|admin|takip|uye|yasal)/i.test(location.pathname);
    var st = document.createElement('style');
    st.textContent =
      '.rp-cart-pill{display:inline-flex!important;align-items:center;gap:5px;padding:2px 6px!important;border-radius:8px;transition:background .2s}' +
      '.rp-cart-pill:hover{background:rgba(200,169,110,.12)}' +
      '.rp-cart-pill .ic,.rp-cart-pill svg{width:1em!important;height:1em!important}' +
      '.rp-cart-pill #cartCount{background:var(--accent,#c8a96e);color:#000;border-radius:999px;min-width:16px;height:16px;display:inline-flex;align-items:center;justify-content:center;font-size:10px;font-weight:800;padding:0 5px;letter-spacing:0}' +
      '.rp-cart-pill .rp-cart-sum{color:inherit;font-size:inherit;letter-spacing:inherit;font-weight:700}' +
      '.rp-cartdd .rp-ci .rp-ctl{display:inline-flex;align-items:center;border:1px solid #333;border-radius:999px;overflow:hidden;margin-top:5px}' +
      '.rp-cartdd .rp-ci .rp-ctl button{background:#1b1b1b;border:0;color:#fff;width:24px;height:22px;cursor:pointer;font-size:14px;line-height:1}' +
      '.rp-cartdd .rp-ci .rp-ctl i{font-style:normal;min-width:24px;text-align:center;color:#fff;font-size:12px}' +
      '.rp-cartdd .rp-ci .rp-del{background:none;border:0;color:#e06666;cursor:pointer;font-size:12px;display:block;margin:6px 0 0 auto;text-decoration:underline;padding:0;font-family:inherit}' +
      '.rp-cartdd .rp-ci .rp-right{text-align:right;flex:0 0 auto}' +
      '.rp-cart-pill.rp-bump{animation:rpBump .6s}' +
      '@keyframes rpBump{0%{transform:scale(1)}35%{transform:scale(1.18)}100%{transform:scale(1)}}' +
      '.rp-hasdd{position:relative}' +
      '.rp-dd{display:none;position:absolute;top:100%;right:0;padding-top:10px;z-index:9999;min-width:230px;text-align:left}' +
      '.rp-dd>.rp-ddb{background:#141414;border:1px solid #2a2a2a;border-radius:12px;box-shadow:0 18px 50px rgba(0,0,0,.6);padding:8px;font-family:"Barlow",sans-serif}' +
      '.rp-hasdd:hover>.rp-dd,.rp-hasdd.rp-open>.rp-dd{display:block}' +
      '.rp-dd a,.rp-dd button.rp-lnk{display:flex;align-items:center;gap:10px;width:100%;padding:10px 12px;border:0;background:none;color:#ddd!important;text-decoration:none;font-family:"Barlow Condensed",sans-serif;font-size:14px;font-weight:600;letter-spacing:1.5px;text-transform:uppercase;border-radius:8px;cursor:pointer;text-align:left;background:transparent!important;white-space:nowrap}' +
      '.rp-dd a:hover,.rp-dd button.rp-lnk:hover{background:rgba(200,169,110,.14)!important;color:var(--accent,#c8a96e)!important}' +
      '.rp-dd hr{border:0;border-top:1px solid #2a2a2a;margin:6px 0}' +
      '.rp-dd.rp-cartdd{min-width:320px;max-width:92vw}' +
      '.rp-cartdd .rp-ci{display:flex;gap:10px;align-items:center;padding:8px 6px;border-bottom:1px solid #222}' +
      '.rp-cartdd .rp-ci img{width:44px;height:44px;object-fit:cover;border-radius:6px;background:#222;flex-shrink:0}' +
      '.rp-cartdd .rp-ci div{flex:1;min-width:0;text-transform:none;letter-spacing:0}' +
      '.rp-cartdd .rp-ci b{display:block;color:#fff;font-size:13px;font-weight:600;white-space:normal;line-height:1.25}' +
      '.rp-cartdd .rp-ci small{display:block;color:#999;font-size:11px;margin-top:2px;line-height:1.35}' +
      '.rp-cartdd .rp-ci span{color:var(--accent,#c8a96e);font-weight:700;font-size:13px;white-space:nowrap}' +
      '.rp-cartdd .rp-ct{display:flex;justify-content:space-between;padding:10px 6px 6px;color:#fff;font-size:14px;text-transform:none;letter-spacing:0}' +
      '.rp-cartdd .rp-ct b{color:var(--accent,#c8a96e)}' +
      '.rp-cartdd .rp-cgo{justify-content:center;background:var(--accent,#c8a96e)!important;color:#000!important;margin-top:6px}' +
      '.rp-cartdd .rp-cgo:hover{background:#d4b77a!important;color:#000!important}' +
      '#rpCartFloat{position:fixed;left:14px;bottom:14px;z-index:9990;display:none;align-items:center;gap:12px;background:var(--accent,#c8a96e);color:#000;text-decoration:none;padding:13px 20px;box-shadow:0 8px 30px rgba(0,0,0,.55);font-family:"Barlow Condensed",sans-serif;font-weight:800;letter-spacing:1.5px;font-size:16px;max-width:calc(100vw - 28px)}' +
      '#rpCartFloat.show{display:flex}' +
      '#rpCartFloat .rp-fc-n{background:#000;color:var(--accent,#c8a96e);min-width:26px;height:26px;border-radius:13px;display:inline-flex;align-items:center;justify-content:center;font-size:14px;padding:0 6px}' +
      '#rpCartFloat .rp-fc-go{opacity:.75;font-size:13px}' +
      '#rpCartFloat.rp-bump{animation:rpBump .6s}' +
      '#rpCartNote{position:fixed;left:14px;bottom:78px;z-index:9991;background:#111;border:1px solid var(--accent,#c8a96e);color:#fff;padding:12px 16px;font-size:14px;line-height:1.5;opacity:0;transform:translateY(10px);pointer-events:none;transition:all .3s;max-width:calc(100vw - 28px)}' +
      '#rpCartNote.show{opacity:1;transform:none}#rpCartNote b{color:var(--accent,#c8a96e)}';
    st.textContent += '#navLoginLi a.nav-cta,#navHesap.nav-cta{background:var(--accent,#c8a96e)!important;color:#000!important;padding:7px 16px!important;font-size:inherit!important;font-weight:800!important;border-radius:8px;box-shadow:0 2px 10px rgba(200,169,110,.3);transition:transform .15s,box-shadow .15s}#navLoginLi a.nav-cta:hover,#navHesap.nav-cta:hover{transform:translateY(-1px);box-shadow:0 4px 14px rgba(200,169,110,.45)}';
    document.head.appendChild(st);

    function read() {
      try {
        var c = JSON.parse(localStorage.getItem('retropatch_cart') || '[]'), n = 0, t = 0;
        c.forEach(function (i) { var q = i.qty || 1; n += q; t += (parseFloat(i.price) || 0) * q; });
        return { n: n, t: Math.round(t * 100) / 100 };
      } catch (e) { return { n: 0, t: 0 }; }
    }
    function money(v) { return v.toLocaleString('tr-TR', { maximumFractionDigits: 2 }) + ' ₺'; }

    var float = null, note = null, last = null, noteTimer = 0, cartDD = null;
    function esc2(x) { return String(x == null ? '' : x).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
    function paintCartDD(v) {
      if (!cartDD) return;
      var c = []; try { c = JSON.parse(localStorage.getItem('retropatch_cart') || '[]'); } catch (e) {}
      var h = '';
      c.forEach(function (i, ix) {
        var q = i.qty || 1, pr = parseFloat(i.price) || 0, feat = [];
        if (i.backType || i.back) feat.push('Arka: ' + (i.backType || i.back));
        if (i.size) feat.push('Boyut: ' + i.size);
        if (i.cat) feat.push(i.cat);
        h += '<div class="rp-ci"><img src="' + esc2(i.image) + '" alt=""><div><b>' + esc2(i.name) + '</b><small>' + esc2(feat.join(' · ')) + '</small><span class="rp-ctl"><button type="button" data-a="m" data-i="' + ix + '">−</button><i>' + q + '</i><button type="button" data-a="p" data-i="' + ix + '">+</button></span></div><div class="rp-right"><span>' + money(pr * q) + '</span><button type="button" class="rp-del" data-a="r" data-i="' + ix + '">Çıkar</button></div></div>';
      });
      cartDD.querySelector('.rp-ddb').innerHTML = c.length
        ? h + '<div class="rp-ct"><span>' + v.n + ' ürün · Toplam</span><b>' + money(v.t) + '</b></div><a class="rp-cgo" href="sepet.html">SEPETE GİT</a>'
        : '<div style="padding:18px;color:#888;text-align:center;text-transform:none;letter-spacing:0">Sepetiniz boş</div>';
    }
    function ensure() {
      if (!document.body) return false;
      var cc = document.getElementById('cartCount');
      var a = cc && cc.closest ? cc.closest('a') : null;
      if (a && !a.classList.contains('rp-cart-pill')) {
        a.classList.add('rp-cart-pill');
        var li = a.parentElement; if (li) { li.classList.add('rp-hasdd'); cartDD = document.createElement('div'); cartDD.className = 'rp-dd rp-cartdd'; cartDD.innerHTML = '<div class="rp-ddb"></div>'; li.appendChild(cartDD);
          cartDD.addEventListener('click', function (e) {
            var t = e.target.closest ? e.target.closest('[data-a]') : null; if (!t) return;
            e.preventDefault(); e.stopPropagation();
            var c2 = []; try { c2 = JSON.parse(localStorage.getItem('retropatch_cart') || '[]'); } catch (x) {}
            var ix = +t.getAttribute('data-i'), a2 = t.getAttribute('data-a'); if (!c2[ix]) return;
            if (a2 === 'p') c2[ix].qty = Math.min(99, (c2[ix].qty || 1) + 1);
            else if (a2 === 'm') c2[ix].qty = Math.max(1, (c2[ix].qty || 1) - 1);
            else c2.splice(ix, 1);
            localStorage.setItem('retropatch_cart', JSON.stringify(c2));
            try { if (typeof updateCartCount === 'function') updateCartCount(); } catch (x) {}
            tick();
          }); }
        var sp = document.createElement('span'); sp.className = 'rp-cart-sum'; sp.id = 'rpCartSum'; a.appendChild(sp);
      }
      if (!skip && !float) {
        float = document.createElement('a'); float.id = 'rpCartFloat'; float.href = 'sepet.html';
        float.innerHTML = '<span>SEPETİM</span><span class="rp-fc-n" id="rpFcN">0</span><span id="rpFcT"></span><span class="rp-fc-go">GÖR →</span>';
        document.body.appendChild(float);
        note = document.createElement('div'); note.id = 'rpCartNote'; document.body.appendChild(note);
      }
      return true;
    }
    function paint(showNote) {
      if (!ensure()) return;
      var v = read();
      var pill = document.querySelector('.rp-cart-pill'), sum = document.getElementById('rpCartSum');
      if (sum) sum.textContent = v.n ? money(v.t) : '';
      paintCartDD(v);
      if (float) {
        float.classList.toggle('show', v.n > 0);
        document.getElementById('rpFcN').textContent = v.n;
        document.getElementById('rpFcT').textContent = money(v.t);
      }
      if (showNote && v.n) {
        [pill, float].forEach(function (el) { if (el) { el.classList.remove('rp-bump'); void el.offsetWidth; el.classList.add('rp-bump'); } });
        if (note) {
          note.innerHTML = '✓ Sepete eklendi · Sepetinizde <b>' + v.n + ' ürün</b> var · Toplam <b>' + money(v.t) + '</b>';
          note.classList.add('show'); clearTimeout(noteTimer);
          noteTimer = setTimeout(function () { note.classList.remove('show'); }, 3500);
        }
      }
    }
    function tick() {
      var v = read();
      if (last === null) { last = v; paint(false); return; }
      if (v.n !== last.n || v.t !== last.t) { var up = v.n > last.n; last = v; paint(up); }
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tick); else tick();
    setInterval(tick, 500);
    window.addEventListener('storage', tick);
  })();

  /* ───────── HIZLI SEPETE EKLE (ek özellikleri sorar) + SEPET ÇEKMECESİ ───────── */
  (function () {
    var st = document.createElement('style');
    st.textContent =
      '#rpQA{position:fixed;inset:0;z-index:100010;background:rgba(0,0,0,.72);display:none;align-items:flex-end;justify-content:center}' +
      '#rpQA.open{display:flex}' +
      '#rpQA .rp-sheet{background:#141414;border:1px solid #2a2a2a;border-bottom:0;width:100%;max-width:460px;padding:20px 20px 22px;border-radius:18px 18px 0 0;animation:rpUp .25s ease;max-height:92vh;overflow:auto}' +
      '@media(min-width:640px){#rpQA{align-items:center}#rpQA .rp-sheet{border-bottom:1px solid #2a2a2a;border-radius:18px}}' +
      '@keyframes rpUp{from{transform:translateY(30px);opacity:0}to{transform:none;opacity:1}}' +
      '#rpQA .rp-top{display:flex;gap:14px;align-items:center;margin-bottom:16px}' +
      '#rpQA .rp-thumb{width:64px;height:64px;object-fit:cover;border-radius:10px;background:#222;flex-shrink:0}' +
      '#rpQA .rp-nm{font-family:"Barlow Condensed",sans-serif;font-weight:700;letter-spacing:1px;font-size:18px;color:#fff;line-height:1.2}' +
      '#rpQA .rp-bp{color:var(--accent,#c8a96e);font-size:14px;margin-top:2px}' +
      '#rpQA .rp-x{margin-left:auto;background:none;border:1px solid #333;color:#aaa;width:32px;height:32px;border-radius:50%;cursor:pointer;flex-shrink:0}' +
      '#rpQA .rp-lbl{font-family:"Barlow Condensed",sans-serif;font-size:11px;letter-spacing:2px;color:#888;text-transform:uppercase;margin:12px 0 7px}' +
      '#rpQA .rp-opts{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}' +
      '#rpQA .rp-opt{background:#1b1b1b;border:1px solid #2f2f2f;color:#ddd;border-radius:12px;padding:11px 6px;cursor:pointer;text-align:center;font-size:13px;font-family:inherit;line-height:1.3}' +
      '#rpQA .rp-opt small{display:block;color:var(--accent,#c8a96e);font-size:12px;margin-top:2px}' +
      '#rpQA .rp-opt.on{border-color:var(--accent,#c8a96e);background:rgba(200,169,110,.14);color:#fff}' +
      '#rpQA .rp-qty{display:inline-flex;align-items:center;border:1px solid #2f2f2f;border-radius:999px;overflow:hidden}' +
      '#rpQA .rp-qty button{background:#1b1b1b;border:0;color:#fff;width:42px;height:40px;font-size:20px;cursor:pointer}' +
      '#rpQA .rp-qty span{min-width:44px;text-align:center;font-weight:700;color:#fff}' +
      '#rpQA .rp-go{width:100%;margin-top:18px;background:var(--accent,#c8a96e);color:#000;border:0;border-radius:999px;padding:15px;font-family:"Bebas Neue",cursive;font-size:20px;letter-spacing:2px;cursor:pointer}' +
      '#rpDr{position:fixed;inset:0;z-index:100008;background:rgba(0,0,0,.6);display:none}#rpDr.open{display:block}' +
      '#rpDr .rp-panel{position:absolute;right:0;top:0;bottom:0;width:min(400px,100vw);background:#121212;border-left:1px solid #2a2a2a;display:flex;flex-direction:column;animation:rpSl .25s ease}' +
      '@keyframes rpSl{from{transform:translateX(40px);opacity:0}to{transform:none;opacity:1}}' +
      '#rpDr .rp-h{padding:16px 18px;border-bottom:1px solid #2a2a2a;display:flex;justify-content:space-between;align-items:center;font-family:"Bebas Neue",cursive;font-size:22px;letter-spacing:2px;color:#fff}' +
      '#rpDr .rp-l{flex:1;overflow:auto;padding:10px 16px}' +
      '#rpDr .rp-it{display:flex;gap:12px;padding:12px 0;border-bottom:1px solid #222;align-items:center}' +
      '#rpDr .rp-it img{width:56px;height:56px;object-fit:cover;border-radius:8px;background:#222;flex-shrink:0}' +
      '#rpDr .rp-in{flex:1;min-width:0}#rpDr .rp-in b{display:block;color:#fff;font-size:14px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '#rpDr .rp-in small{color:#888;font-size:12px;display:block;margin:2px 0 6px}' +
      '#rpDr .rp-q{display:inline-flex;align-items:center;border:1px solid #2f2f2f;border-radius:999px;overflow:hidden}#rpDr .rp-q button{background:#1b1b1b;border:0;color:#fff;width:28px;height:26px;cursor:pointer}#rpDr .rp-q span{min-width:28px;text-align:center;font-size:13px;color:#fff}' +
      '#rpDr .rp-pr{text-align:right;color:var(--accent,#c8a96e);font-weight:700;font-size:14px;white-space:nowrap}#rpDr .rp-pr button{display:block;margin:6px 0 0 auto;background:none;border:0;color:#777;font-size:12px;cursor:pointer;text-decoration:underline}' +
      '#rpDr .rp-f{padding:16px 18px;border-top:1px solid #2a2a2a}#rpDr .rp-tot{display:flex;justify-content:space-between;color:#fff;font-size:17px;margin-bottom:12px}#rpDr .rp-tot b{color:var(--accent,#c8a96e)}' +
      '#rpDr .rp-gosepet{display:block;text-align:center;background:var(--accent,#c8a96e);color:#000;text-decoration:none;border-radius:999px;padding:14px;font-family:"Bebas Neue",cursive;font-size:20px;letter-spacing:2px}' +
      '#rpDr .rp-empty{color:#777;text-align:center;padding:50px 10px}';
    document.head.appendChild(st);

    function esc(x) { return String(x == null ? '' : x).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
    function money(v) { return v.toLocaleString('tr-TR', { maximumFractionDigits: 2 }) + ' ₺'; }
    function readCart() { try { return JSON.parse(localStorage.getItem('retropatch_cart') || '[]'); } catch (e) { return []; } }
    function writeCart(c) { localStorage.setItem('retropatch_cart', JSON.stringify(c)); try { if (typeof updateCartCount === 'function') updateCartCount(); } catch (e) {} }
    function prices() {
      var p = { 'Düz': 0, 'Ütüyle Yapışan': 50, 'Cırt Cırt': 75 };
      try { if (typeof BACK_PRICES_IDX !== 'undefined') p = BACK_PRICES_IDX; else if (typeof BACK_PRICES !== 'undefined') p = BACK_PRICES; } catch (e) {}
      return p;
    }
    function product(id) {
      try { if (typeof allProducts !== 'undefined') { for (var i = 0; i < allProducts.length; i++) if (allProducts[i].id === id) return allProducts[i]; } } catch (e) {}
      return null;
    }

    var qa = null, cur = null, selBack = 'Düz', qty = 1;
    function ensureQA() {
      if (qa) return;
      qa = document.createElement('div'); qa.id = 'rpQA';
      qa.innerHTML = '<div class="rp-sheet"><div class="rp-top"><img class="rp-thumb" id="rpQi" alt=""><div><div class="rp-nm" id="rpQn"></div><div class="rp-bp" id="rpQb"></div></div><button class="rp-x" aria-label="Kapat">✕</button></div>' +
        '<div class="rp-lbl">Arka yüzey</div><div class="rp-opts" id="rpQo"></div>' +
        '<div class="rp-lbl">Adet</div><div class="rp-qty"><button type="button" id="rpQm">−</button><span id="rpQq">1</span><button type="button" id="rpQp">+</button></div>' +
        '<button class="rp-go" id="rpQgo" type="button"></button></div>';
      document.body.appendChild(qa);
      qa.addEventListener('click', function (e) { if (e.target === qa || e.target.className === 'rp-x') closeQA(); });
      document.getElementById('rpQm').onclick = function () { if (qty > 1) { qty--; paintQA(); } };
      document.getElementById('rpQp').onclick = function () { if (qty < 99) { qty++; paintQA(); } };
      document.getElementById('rpQgo').onclick = confirmQA;
    }
    function closeQA() { if (qa) qa.classList.remove('open'); document.body.style.overflow = ''; }
    function paintQA() {
      var pr = prices(), base = parseFloat(cur.price) || 0, extra = pr[selBack] || 0;
      document.querySelectorAll('#rpQo .rp-opt').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-b') === selBack); });
      document.getElementById('rpQq').textContent = qty;
      document.getElementById('rpQgo').textContent = 'SEPETE EKLE · ' + money((base + extra) * qty);
    }
    function confirmQA() {
      var pr = prices(), extra = pr[selBack] || 0, base = parseFloat(cur.price) || 0;
      var c = readCart(), ex = null;
      for (var i = 0; i < c.length; i++) if (c[i].id === cur.id && (c[i].backType || c[i].back || 'Düz') === selBack) { ex = c[i]; break; }
      if (ex) ex.qty = (ex.qty || 1) + qty;
      else c.push({ id: cur.id, name: cur.name, price: base + extra, basePrice: base, backType: selBack, back: selBack, backExtra: extra, image: cur.image || '', cat: cur.cat || '', size: cur.size || '', qty: qty });
      writeCart(c); closeQA();
    }
    window.rpQuickAdd = function (id) {
      var p = product(id); if (!p) { location.href = 'urunler.html'; return; }
      ensureQA(); cur = p; qty = 1; selBack = 'Düz';
      var pr = prices();
      document.getElementById('rpQi').src = (window.rpIk ? rpIk(p.image, 600) : (p.image || ''));
      document.getElementById('rpQn').textContent = p.name || '';
      document.getElementById('rpQb').textContent = 'Başlangıç: ' + money(parseFloat(p.price) || 0);
      var o = document.getElementById('rpQo'); o.innerHTML = '';
      ['Düz', 'Ütüyle Yapışan', 'Cırt Cırt'].forEach(function (k) {
        var b = document.createElement('button'); b.type = 'button'; b.className = 'rp-opt'; b.setAttribute('data-b', k);
        b.innerHTML = esc(k) + '<small>' + ((pr[k] || 0) ? '+' + (pr[k] || 0) + ' ₺' : 'Ücretsiz') + '</small>';
        b.onclick = function () { selBack = k; paintQA(); };
        o.appendChild(b);
      });
      paintQA(); qa.classList.add('open'); document.body.style.overflow = 'hidden';
    };

    /* Sepet çekmecesi */
    var dr = null;
    function paintDrawer() {
      var c = readCart(), tot = 0, n = 0, h = '';
      c.forEach(function (i, ix) {
        var q = i.qty || 1, pr = parseFloat(i.price) || 0; tot += pr * q; n += q;
        h += '<div class="rp-it"><img src="' + esc(i.image) + '" alt=""><div class="rp-in"><b>' + esc(i.name) + '</b><small>' + esc(i.backType || i.back || 'Düz') + ' · ' + money(pr) + '</small>' +
          '<span class="rp-q"><button data-a="m" data-i="' + ix + '">−</button><span>' + q + '</span><button data-a="p" data-i="' + ix + '">+</button></span></div>' +
          '<div class="rp-pr">' + money(pr * q) + '<button data-a="r" data-i="' + ix + '">Kaldır</button></div></div>';
      });
      document.getElementById('rpDrL').innerHTML = h || '<div class="rp-empty">Sepetiniz boş</div>';
      document.getElementById('rpDrN').textContent = n ? '(' + n + ' ürün)' : '';
      document.getElementById('rpDrT').textContent = money(tot);
      document.getElementById('rpDrF').style.display = n ? '' : 'none';
    }
    window.rpOpenCart = function () {
      if (!dr) {
        dr = document.createElement('div'); dr.id = 'rpDr';
        dr.innerHTML = '<div class="rp-panel"><div class="rp-h"><span>SEPETİM <small id="rpDrN" style="font-size:14px;color:#888"></small></span><button class="rp-x" style="background:none;border:1px solid #333;color:#aaa;width:32px;height:32px;border-radius:50%;cursor:pointer">✕</button></div>' +
          '<div class="rp-l" id="rpDrL"></div><div class="rp-f" id="rpDrF"><div class="rp-tot"><span>Ara toplam</span><b id="rpDrT"></b></div><a class="rp-gosepet" href="sepet.html">SEPETE GİT / ÖDEME</a></div></div>';
        document.body.appendChild(dr);
        dr.addEventListener('click', function (e) {
          if (e.target === dr || (e.target.className === 'rp-x')) { dr.classList.remove('open'); document.body.style.overflow = ''; return; }
          var a = e.target.getAttribute && e.target.getAttribute('data-a'); if (!a) return;
          var ix = +e.target.getAttribute('data-i'), c = readCart(); if (!c[ix]) return;
          if (a === 'p') c[ix].qty = Math.min(99, (c[ix].qty || 1) + 1);
          else if (a === 'm') c[ix].qty = Math.max(1, (c[ix].qty || 1) - 1);
          else c.splice(ix, 1);
          writeCart(c); paintDrawer();
        });
      }
      paintDrawer(); dr.classList.add('open'); document.body.style.overflow = 'hidden';
    };
    document.addEventListener('click', function (e) {
      var f = e.target.closest && e.target.closest('#rpCartFloat');
      if (f) { e.preventDefault(); window.rpOpenCart(); }
    });
  })();



  /* ───────── SON BAKILAN ÜRÜNLER (Hesabım'da gösterilir) — ana sayfa ve tüm ürün sayfaları ───────── */
  (function () {
    var last = '';
    function rec(p) {
      try {
        if (!p || !p.id || p.id === last) return; last = p.id;
        var a = JSON.parse(localStorage.getItem('rp_recent') || '[]').filter(function (x) { return x && x.id !== p.id; });
        a.unshift({ id: p.id, name: String(p.name || '').slice(0, 80), image: p.image || '', price: p.price || '', t: Date.now() });
        localStorage.setItem('rp_recent', JSON.stringify(a.slice(0, 12)));
      } catch (e) {}
    }
    window.rpRecordRecent = rec;
    setInterval(function () {
      try {
        var cp = (typeof currentProduct !== 'undefined') ? currentProduct : null;
        var open = document.querySelector('#modalOverlay.active, #modalOverlay.open');
        if (cp && open) rec(cp); else if (!open) last = '';
      } catch (e) {}
    }, 700);
  })();

  /* ───────── HESABIM AÇILIR MENÜ ───────── */
  (function () {
    var done = false;
    function build() {
      var li = document.getElementById('navHesapLi'); if (!li || done) return;
      var a = li.querySelector('a'); if (!a) return;
      if (!/hesap\.html/.test(a.getAttribute('href') || '')) return;
      if (li.style.display === 'none') return;
      done = true;
      li.classList.add('rp-hasdd');
      var d = document.createElement('div'); d.className = 'rp-dd';
      d.innerHTML = '<div class="rp-ddb">' +
        '<a href="hesap.html#orders">Siparişlerim</a><a href="hesap.html#cargo">Kargo Takibi</a><a href="hesap.html#onay">Tasarım Onayları</a><a href="hesap.html#dijital">Dijital Dosyalarım</a><a href="hesap.html#favorites">Favorilerim</a>' +
        '<a href="hesap.html#addresses">Adreslerim</a><a href="hesap.html#profile">Profilim</a><hr>' +
        '<button type="button" class="rp-lnk" id="rpLogout">Çıkış Yap</button></div>';
      li.appendChild(d);
      a.addEventListener('click', function (e) { if (window.matchMedia('(hover:none)').matches) { e.preventDefault(); li.classList.toggle('rp-open'); } });
      d.querySelector('#rpLogout').onclick = function () {
        try { firebase.auth().signOut().then(function () { location.href = 'index.html'; }); } catch (e) { location.href = 'index.html'; }
      };
    }
    setInterval(build, 600);
  })();

  /* ───────── SEO / PERFORMANS ─────────
     1) Dinamik eklenen görsellere lazy-load; ürün kartı görsellerine ImageKit otomatik biçim/kalite
     2) Ürünler yüklenince schema.org Product listesi (Google zengin sonuçlar) */
  function optimizeImg(img) {
    try {
      if (img.getAttribute('data-rp-opt')) return; img.setAttribute('data-rp-opt', '1');
      if (img.closest('nav,header,.logo,.mobile-menu')) return;
      if (!img.hasAttribute('loading')) img.setAttribute('loading', 'lazy');
      if (!img.hasAttribute('decoding')) img.setAttribute('decoding', 'async');
      var src = img.getAttribute('src') || '';
      if (img.closest('.product-img,.pcard-img,.dgh-img') && /^https:\/\/ik\.imagekit\.io\//.test(src) && src.indexOf('tr=') < 0 && src.indexOf('tr:') < 0)
        img.setAttribute('src', src + (src.indexOf('?') < 0 ? '?' : '&') + 'tr=w-700,q-80,f-auto');
    } catch (e) {}
  }
  function scanImgs(root) {
    var list = (root.querySelectorAll ? root.querySelectorAll('img') : []);
    for (var i = 0; i < list.length; i++) optimizeImg(list[i]);
    if (root.tagName === 'IMG') optimizeImg(root);
  }
  try {
    scanImgs(document);
    new MutationObserver(function (ms) {
      ms.forEach(function (m) { m.addedNodes.forEach(function (n) { if (n.nodeType === 1) scanImgs(n); }); });
    }).observe(document.documentElement, { childList: true, subtree: true });
  } catch (e) {}

  var ldDone = false, ldTries = 0;
  function productLD() {
    if (ldDone) return;
    var list = null;
    try { list = (typeof allProducts !== 'undefined' && allProducts && allProducts.length) ? allProducts : null; } catch (e) {}
    if (!list) { if (++ldTries < 30) setTimeout(productLD, 1000); return; }
    ldDone = true;
    var origin = location.origin;
    var items = list.slice(0, 50).filter(function (p) { return p && p.name && Number(p.price) > 0; }).map(function (p, i) {
      var out = p.status === 'Tükendi';
      return { '@type': 'ListItem', position: i + 1, item: {
        '@type': 'Product', name: p.name, sku: p.id,
        image: p.image ? [p.image] : undefined,
        description: (p.desc || p.description || p.name + ' — RetroPatch özel nakış yama').toString().slice(0, 300),
        category: p.cat || undefined,
        brand: { '@type': 'Brand', name: 'RetroPatch' },
        offers: { '@type': 'Offer', priceCurrency: 'TRY', price: String(Number(p.price)), url: origin + location.pathname,
                  availability: out ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock' }
      } };
    });
    if (!items.length) return;
    var tag = document.createElement('script'); tag.type = 'application/ld+json';
    tag.textContent = JSON.stringify({ '@context': 'https://schema.org', '@type': 'ItemList', itemListElement: items });
    document.head.appendChild(tag);
  }
  setTimeout(productLD, 2500);


  /* ───────── YASAL BAĞLANTILAR + BİLGİLENDİRME ÇUBUĞU ───────── */
  (function mobileFix(){try{var st=document.createElement('style');st.id='rpMobFix';st.textContent='@media(max-width:900px){input:not([type=checkbox]):not([type=radio]):not([type=range]),select,textarea{font-size:16px!important}input[type=checkbox],input[type=radio]{width:20px!important;height:20px!important;min-width:20px}#rpLegal a{padding:6px 4px;margin:0 4px!important}.drawer-stock-btn,.drawer-sort-btn,.filter-clear-btn,.drawer-cat-btn,.chip,.cat-chip{min-height:40px}}';(document.head||document.documentElement).appendChild(st);}catch(e){}})();
  function legalFooter() {
    try {
      if (/yasal(\.html)?$/i.test(location.pathname) || document.getElementById('rpLegal')) return;
      var links = [['sozlesme', 'Mesafeli Satış Sözleşmesi'], ['on-bilgi', 'Ön Bilgilendirme'], ['iade', 'İade · İptal · Cayma'], ['kvkk', 'KVKK Aydınlatma'], ['gizlilik', 'Gizlilik · Çerez']];
      var box = document.createElement('div'); box.id = 'rpLegal';
      box.style.cssText = 'padding:14px 20px;text-align:center;font:600 11px "Barlow Condensed",sans-serif;letter-spacing:1px;color:#777;border-top:1px solid #2a2a2a;background:#0a0a0a;line-height:2';
      box.innerHTML = links.map(function (l) { return '<a href="yasal.html#' + l[0] + '" style="color:#999;text-decoration:none;margin:0 8px;white-space:nowrap;display:inline-block">' + l[1] + '</a>'; }).join(' ') +
        '<div style="font-weight:400;letter-spacing:.3px;color:#666;font-size:11px">RetroPatch · Mersin · Satıcı bilgileri için sözleşme sayfalarına bakınız</div>';
      var f = document.querySelector('footer');
      if (f && f.parentNode) f.parentNode.insertBefore(box, f.nextSibling);
      else document.body.appendChild(box);
    } catch (e) {}
  }
  function cookieNote() {
    try {
      if (/yasal(\.html)?$/i.test(location.pathname)) return;
      var c = null; try { c = localStorage.getItem('rp_consent'); } catch (e) {}
      if (c === 'granted' || c === 'denied') return;
      var n = document.createElement('div');
      n.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:99990;max-width:600px;margin:0 auto;background:#141414;border:1px solid #c8a96e;color:#ccc;padding:12px 14px;font:13px/1.5 Barlow,sans-serif;display:flex;gap:10px;align-items:center;flex-wrap:wrap;box-shadow:0 8px 30px rgba(0,0,0,.6)';
      n.innerHTML = '<span style="flex:1;min-width:220px">Siteyi geliştirmek için Google Analytics ile ziyaret istatistikleri toplamak istiyoruz. Reklam çerezi kullanmayız. <a href="yasal.html#gizlilik" style="color:#c8a96e">Ayrıntı</a></span>' +
        '<button data-v="denied" style="background:transparent;border:1px solid #555;color:#bbb;padding:8px 12px;font:700 12px \'Barlow Condensed\',sans-serif;letter-spacing:1px;cursor:pointer">REDDET</button>' +
        '<button data-v="granted" style="background:#c8a96e;border:none;color:#000;padding:8px 14px;font:700 12px \'Barlow Condensed\',sans-serif;letter-spacing:1px;cursor:pointer">KABUL ET</button>';
      n.addEventListener('click', function (ev) {
        var v = ev.target.getAttribute && ev.target.getAttribute('data-v'); if (!v) return;
        try { localStorage.setItem('rp_consent', v); } catch (e) {}
        try { if (typeof gtag === 'function') gtag('consent', 'update', { analytics_storage: v }); } catch (e) {}
        n.remove();
      });
      document.body.appendChild(n);
    } catch (e) {}
  }
  // Gizlilik sayfasından tercih değiştirme
  window.rpConsentReset = function () { try { localStorage.removeItem('rp_consent'); if (typeof gtag === 'function') gtag('consent', 'update', { analytics_storage: 'denied' }); } catch (e) {} location.reload(); };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { legalFooter(); cookieNote(); });
  else { legalFooter(); cookieNote(); }

  /* ───────── YÜKLE ───────── */
  function load() {
    injectCSS();
    db.collection('announcements').where('active', '==', true).get().then(function (snap) {
      var dismissed = readLS();
      var all = snap.docs.map(function (d) { var o = d.data(); o.id = d.id; return o; })
        .filter(inRange)
        .sort(function (a, b) { return (a.order || 0) - (b.order || 0); });

      // Kayan şerit (marquee) duyuruları anasayfadaki altın şeride eklenir
      window.rpMarqueeExtra = all.filter(function (a) { return a.place === 'marquee'; })
        .map(function (a) { return (a.title ? a.title + ': ' : '') + a.text; });
      if (typeof window.rpRenderMarquee === 'function') window.rpRenderMarquee();

      var popupOK = popupAllowed(), seen = readSS();
      var pops = !popupOK ? [] : all.filter(function (x) {
        return (x.place === 'popup' || x.place === 'both') && dismissed[x.id] !== version(x) &&
               (x.freq === 'always' || seen.indexOf(x.id) < 0);
      });
      // Aynı duyuru hem üst bantta hem pencerede çıkmasın: pencere gösterilecekse bant tekrarını atla
      var popKeys = {}; pops.forEach(function (x) { popKeys[x.id] = 1; popKeys[(x.title || '') + '|' + (x.text || '')] = 1; });
      var bars = all.filter(function (a) {
        var p = a.place || 'bar';
        if (!((p === 'bar' || p === 'both') && dismissed[a.id] !== version(a))) return false;
        if (p === 'both') return true;   // "Çubuk + pencere" seçilen duyuru hem çubukta hem pencerede görünür
        return !(popKeys[a.id] || popKeys[(a.title || '') + '|' + (a.text || '')]);
      });
      buildBar(bars);

      if (pops.length) { popupQueue = pops; setTimeout(nextPopup, 1200); }
    }).catch(function (e) { console.warn('Duyurular yüklenemedi:', e && e.message); });
  }

  // db hazır olana kadar bekle (en fazla ~8 sn)
  var tries = 0;
  (function wait() {
    if (typeof db !== 'undefined' && db && db.collection) { load(); return; }
    if (++tries < 55) setTimeout(wait, 150);
  })();
})();

/* ───────── MOBİL: yüzen butonlar (sepet rozeti, WhatsApp, başa dön) sipariş butonunun/toplamın üstüne binmesin ───────── */
(function () {
  if (!('IntersectionObserver' in window)) return;
  var st = document.createElement('style');
  st.textContent = '@media(max-width:768px){#rpFabGroup,#rpCartFloat{transition:opacity .2s,transform .2s}' +
    'body.rp-fab-off #rpFabGroup,body.rp-fab-off #rpCartFloat{opacity:0!important;pointer-events:none!important;transform:translateY(16px)}}';
  document.head.appendChild(st);
  function init() {
    var targets = document.querySelectorAll('#siparis form button[type=submit], #siparis form .btn-submit, .order-summary, .checkout-btn');
    if (!targets.length) return;
    var vis = new Set();
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { e.isIntersecting ? vis.add(e.target) : vis.delete(e.target); });
      document.body.classList.toggle('rp-fab-off', vis.size > 0);
    });
    targets.forEach(function (t) { io.observe(t); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();

/* İndirimli ürün gösterimi (aylık kampanya): kartlarda ve ürün penceresinde eski fiyat üstü çizili + %X rozeti */
(function () {
  'use strict';
  var prods = function () { try { return allProducts || []; } catch (e) { return []; } };
  var cur = function () { try { return currentProduct; } catch (e) { return null; } };
  var onSale = function (p) { return p && Number(p.oldPrice) > Number(p.price) && Number(p.price) > 0; };
  var pct = function (p) { return Math.round((1 - Number(p.price) / Number(p.oldPrice)) * 100); };
  var st = document.createElement('style');
  st.textContent = '.rp-old{color:#888;text-decoration:line-through;font-size:.72em;margin-right:6px;font-weight:400}' +
    '.rp-salerib{position:absolute;top:10px;right:10px;z-index:4;background:#e63946;color:#fff;font:800 12px "Barlow Condensed",sans-serif;letter-spacing:1px;padding:4px 9px}' +
    '.product-img,.product-card .img-wrap{position:relative}';
  (document.head || document.documentElement).appendChild(st);
  var busy = false;
  function run() {
    if (busy) return; busy = true;
    try {
      var P = prods(); if (!P.length) return;
      var map = {}; P.forEach(function (p) { map[p.id] = p; });
      document.querySelectorAll('.product-card').forEach(function (c) {
        var p = map[c.getAttribute('data-pid') || c.getAttribute('data-id') || (c.dataset && c.dataset.id)];
        var pr = c.querySelector('.product-price'); if (!p || !pr) return;
        var key = onSale(p) ? p.price + '/' + p.oldPrice : '';
        if (pr.getAttribute('data-sale') === key) return;
        pr.setAttribute('data-sale', key);
        var r = c.querySelector('.rp-salerib'); if (r) r.remove();
        if (key) {
          pr.innerHTML = '<span class="rp-old">₺' + p.oldPrice + '</span>₺' + p.price;
          var img = c.querySelector('.product-img') || c;
          img.insertAdjacentHTML('beforeend', '<span class="rp-salerib">%' + pct(p) + ' İNDİRİM</span>');
        }
      });
      var mp = document.getElementById('modalPrice'), p = cur();
      if (mp && p && onSale(p) && mp.getAttribute('data-sale') !== p.id + p.price) {
        mp.setAttribute('data-sale', p.id + p.price);
        mp.innerHTML = '<span class="rp-old">₺' + p.oldPrice + '</span>₺' + p.price + ' <span style="background:#e63946;color:#fff;font-size:.45em;padding:3px 8px;vertical-align:middle;letter-spacing:1px">%' + pct(p) + ' İNDİRİM</span>';
      } else if (mp && p && !onSale(p)) mp.removeAttribute('data-sale');
    } catch (e) {} finally { setTimeout(function () { busy = false; }, 0); }
  }
  var t = null;
  new MutationObserver(function () { clearTimeout(t); t = setTimeout(run, 60); }).observe(document.documentElement, { childList: true, subtree: true });
  setTimeout(run, 1500);
})();

/* RetroPatch — Site açık / kapalı (Admin → Ayarlar → Site Durumu; settings/status)
   mode 'orders': site görünür, üstte kırmızı şerit, sepette sipariş verilemez.
   mode 'closed': herkese "Kısa bir aradayız" sayfası; admin hesabıyla girilince site normal görünür (üstte uyarı). */
(function () {
  var ADMINS = ['retropatchyama@gmail.com', 'admin@retropatch.com'];
  var K = 'rp_site_status';
  window.RP_SITE = { mode: 'open', message: '', reopenAt: 0 };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function eff(d) {
    d = d || {}; var m = (d.mode === 'orders' || d.mode === 'closed') ? d.mode : 'open';
    var r = Number(d.reopenAt) || 0; if (m !== 'open' && r && Date.now() >= r) m = 'open';
    return { mode: m, message: String(d.message || ''), reopenAt: r, catalog: d.catalog === true };
  }
  function when(ms) { try { return ms ? new Date(ms).toLocaleString('tr-TR', { day: 'numeric', month: 'long', weekday: 'long', hour: '2-digit', minute: '2-digit' }) : ''; } catch (e) { return ''; } }
  function isAdmin() { try { var u = firebase.auth().currentUser; return !!(u && ADMINS.indexOf(String(u.email || '').toLowerCase()) >= 0); } catch (e) { return false; } }
  // Şerit sabit (fixed) en üstte durur; sitenin sabit menüsü ve duyuru şeridi şeridin yüksekliği kadar aşağı kayar
  function siteCss() {
    if (document.getElementById('rpSiteCss')) return;
    var c = document.createElement('style'); c.id = 'rpSiteCss';
    c.textContent = ':root{--rp-site-h:0px}' +
      'nav{top:calc(var(--rp-ann-h,0px) + var(--rp-site-h))!important;transition:top .25s}' +
      'body{padding-top:calc(var(--rp-ann-h,0px) + var(--rp-site-h))}' +
      '.mobile-menu{top:calc(64px + var(--rp-ann-h,0px) + var(--rp-site-h))!important}' +
      '#rpSiteBar{position:fixed;top:0;left:0;right:0;z-index:270;color:#fff;text-align:center;padding:8px 14px;font:600 13px/1.45 Barlow,Arial,sans-serif}' +
      '@media(max-width:640px){#rpSiteBar{font-size:12px;padding:7px 10px}}';
    document.head.appendChild(c);
  }
  function setH() { var b = document.getElementById('rpSiteBar'); document.documentElement.style.setProperty('--rp-site-h', (b ? b.offsetHeight : 0) + 'px'); }
  window.addEventListener('resize', setH);
  function clear() { ['rpSiteOverlay', 'rpSiteBar'].forEach(function (id) { var e = document.getElementById(id); if (e) e.remove(); }); document.documentElement.style.overflow = ''; setH(); }
  function bar(html, bg) {
    siteCss();
    var d = document.createElement('div'); d.id = 'rpSiteBar'; d.setAttribute('role', 'status');
    d.style.background = bg;
    d.innerHTML = html; document.body.insertBefore(d, document.body.firstChild);
    setH();
  }
  function overlay(st) {
    var w = when(st.reopenAt);
    var d = document.createElement('div'); d.id = 'rpSiteOverlay';
    d.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#0a0a0a;color:#e8e8e8;display:flex;align-items:center;justify-content:center;text-align:center;padding:24px;font-family:Barlow,Arial,sans-serif';
    d.innerHTML = '<div style="max-width:520px"><div style="font:900 30px Bebas Neue,Arial,sans-serif;letter-spacing:6px;color:#c8a96e">RETRO<span style="color:#e8e8e8">PATCH</span></div>' +
      '<h1 style="font-size:26px;margin:26px 0 10px">Kısa bir aradayız</h1><p style="color:#aaa;line-height:1.7;font-size:15px">' + esc(st.message || 'Sitemizde çalışma yapıyoruz. En kısa sürede yeniden açılacağız.') + '</p>' +
      (w ? '<div style="display:inline-block;margin-top:16px;border:1px solid #c8a96e;color:#c8a96e;padding:10px 16px;font-size:14px">Açılış: ' + esc(w) + '</div>' : '') +
      '<p style="margin-top:22px;font-size:13px;color:#888">Instagram: <a style="color:#c8a96e" href="https://instagram.com/retropatchyama">@retropatchyama</a> · <a style="color:#666" href="uye.html">Giriş</a></p></div>';
    document.body.appendChild(d); document.documentElement.style.overflow = 'hidden';
  }
  // Katalog modunda menüdeki "Sepet" yazıları "Sipariş listesi" olur (kapatınca geri döner)
  function navLabels(on) {
    document.querySelectorAll('a[href*="sepet.html"]').forEach(function (a) {
      var w = document.createTreeWalker(a, NodeFilter.SHOW_TEXT), n;
      while ((n = w.nextNode())) {
        if (on) {
          if (n.__rpOrig == null && /SEPET|Sepet/.test(n.nodeValue)) { n.__rpOrig = n.nodeValue; n.nodeValue = n.nodeValue.replace(/SEPETE GİT/g, 'LİSTEYE GİT').replace(/SEPETİM/g, 'LİSTEM').replace(/SEPET/g, 'SİPARİŞ LİSTESİ').replace(/Sepete git/gi, 'Listeye git').replace(/Sepetim/g, 'Listem').replace(/Sepet/g, 'Sipariş listesi'); }
        } else if (n.__rpOrig != null) { n.nodeValue = n.__rpOrig; n.__rpOrig = null; }
      }
    });
  }
  function apply(st) {
    window.RP_SITE = st; window.RP_CATALOG = !!st.catalog; clear();
    try { navLabels(!!st.catalog && st.mode === 'open'); } catch (e) {}
    if (st.mode === 'open') {
      if (st.catalog) bar('📲 Siparişlerimizi <b>WhatsApp</b> üzerinden alıyoruz. Ürünleri listenize ekleyin, sipariş listesinde "WhatsApp\'tan sipariş ver"e basın.' + (isAdmin() ? ' <span style="opacity:.8">(Katalog modu açık — Ayarlar → Site Durumu)</span>' : ''), '#1f6f43');
      document.dispatchEvent(new CustomEvent('rp-site', { detail: st }));
      return;
    }
    document.dispatchEvent(new CustomEvent('rp-site', { detail: st }));
    var w = when(st.reopenAt);
    if (isAdmin()) { bar('⚠ Site şu an ' + (st.mode === 'closed' ? 'TAMAMEN KAPALI' : 'SİPARİŞE KAPALI') + ' — müşteriler ' + (st.mode === 'closed' ? 'bakım sayfasını' : 'sipariş verememe uyarısını') + ' görüyor. (Bu şeridi sadece siz görüyorsunuz.)', '#5a3e00'); return; }
    if (st.mode === 'closed') return overlay(st);
    bar('🛑 Şu an sipariş almıyoruz.' + (st.message ? ' ' + esc(st.message) : '') + (w ? ' · Yeniden açılış: ' + esc(w) : ''), '#7a1d1d');
  }
  // Hızlı başlangıç: son bilinen durum (yanıp sönmeyi önler)
  try { var c = JSON.parse(localStorage.getItem(K) || 'null'); if (c) { var e0 = eff(c); if (e0.mode !== 'open' || e0.catalog) { if (document.body) apply(e0); else document.addEventListener('DOMContentLoaded', function () { apply(e0); }); } } } catch (e) {}
  function run() {
    try {
      if (typeof db === 'undefined') return;
      db.collection('settings').doc('status').onSnapshot(function (doc) {
        var d = doc.exists ? doc.data() : {};
        try { localStorage.setItem(K, JSON.stringify({ mode: d.mode || 'open', message: d.message || '', reopenAt: d.reopenAt || 0, catalog: d.catalog === true })); } catch (e) {}
        var st = eff(d); apply(st);
        if (st.mode !== 'open' && st.reopenAt) { var left = st.reopenAt - Date.now(); if (left > 0 && left < 864e5) setTimeout(function () { apply(eff(d)); }, left + 1000); }
      }, function () {});
      try { firebase.auth().onAuthStateChanged(function () { apply(window.RP_SITE); }); } catch (e) {}
    } catch (e) {}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
})();

/* RetroPatch — Katalog modunda "Sepete ekle / Sepete eklendi" yazıları "Listeye ekle / Listeye eklendi" olur (kapatınca geri döner) */
(function () {
  var RX = [
    // kampanya slaytları ve kupon/kampanya yazıları: indirim WhatsApp siparişinde uygulanır
    [/Sepette (\S+) kodunu kullanın\./g, 'WhatsApp siparişinizde $1 kodunu belirtin.'],
    [/İndirim sepette kendiliğinden uygulanır\./g, 'İndirim WhatsApp siparişinizde uygulanır.'],
    [/Sepette otomatik uygulanır, kod gerekmez/g, 'WhatsApp siparişinizde uygulanır, kod gerekmez'],
    [/sepette (kendiliğinden|otomatik) uygulanır/g, 'WhatsApp siparişinizde uygulanır'],
    [/Sepette otomatik uygulanan kampanya/g, 'WhatsApp siparişinizde uygulanan kampanya'],
    [/Sepette otomatik kampanya/g, 'Kampanya'],
    [/Sepette geçerli/g, 'Siparişte geçerli'],
    [/Sepette (\d+) ürün alana/g, '$1 ürün alana'],
    [/SEPETE EKLENDİ/g, 'LİSTEYE EKLENDİ'], [/SEPETE EKLE/g, 'LİSTEYE EKLE'], [/Sepete eklendi/g, 'Listeye eklendi'], [/Sepete Eklendi/g, 'Listeye Eklendi'], [/Sepete ekle/g, 'Listeye ekle'], [/Sepete Ekle/g, 'Listeye Ekle'], [/SEPETE GİT/g, 'LİSTEYE GİT'], [/Sepete git/g, 'Listeye git'], [/Sepete Git/g, 'Listeye Git']];
  // Katalog modunda (ETBİS) sitede online sipariş/ödeme anlatan SSS ve bilgi cümleleri WhatsApp akışına göre değişir
  var SENT = [
    ['Anasayfadaki fiyat hesaplayıcıda ürün, boyut, arka yüzey ve tasarım durumunu seçin, ardından “Sipariş formuna aktar”a basın. Tasarımınızı yükleyip formu gönderebilir ya da WhatsApp\'tan bize yazabilirsiniz. Hazır ürünleri ise mağaza sayfalarından sepete ekleyip sepetten tamamlayabilirsiniz.',
     'Siparişlerimizi WhatsApp üzerinden alıyoruz. Özel yama için fiyat hesaplayıcıda seçimlerinizi yapıp “Sipariş formuna aktar”a basın; form bilgileriniz WhatsApp mesajı olarak bize gelir. Hazır ürünleri listenize ekleyip sipariş listesinde “WhatsApp\'tan sipariş ver”e basmanız yeterli. Siparişiniz WhatsApp yazışmasında onaylanır.'],
    ['Kargo ücreti seçtiğiniz kargo firmasına göre sepet sayfasında gösterilir. Belirli bir tutarın üzerindeki siparişlerde kargo ücretsizdir; kalan tutar sepetinizde görünür.',
     'Kargo ücreti, siparişiniz WhatsApp\'ta onaylanırken bildirilir. Belirli bir tutarın üzerindeki siparişlerde kargo ücretsizdir.'],
    ['Ödeme yöntemleri sepet sayfasında listelenir: banka havalesi/EFT; açık olduğu dönemlerde kapıda ödeme ve kartla ödeme de seçilebilir. Tüm işlemler SSL şifreleme ile güvence altındadır.',
     'Ödemeyi banka havalesi/EFT ile ya da (açık olduğu dönemlerde) kapıda ödeme ile yapabilirsiniz. Ödeme bilgileri siparişiniz WhatsApp\'ta onaylanırken iletilir; sitede kart bilgisi alınmaz.'],
    ['Kodu kopyalayın, sepet sayfasında “Kupon kodu” alanına yapıştırın.',
     'Kodu kopyalayın ve WhatsApp siparişinizde belirtin (sipariş listesindeki kupon alanına yazarsanız mesaja kendiliğinden eklenir).'],
    ['🚚 Kargo ücreti ödeme adımında gösterilir', '🚚 Kargo ücreti sipariş onayında WhatsApp\'ta bildirilir'],
    ['Fiyatlar güncellenebilir; kargo ücreti sepette ayrıca gösterilir. Kesin tutarı sipariş öncesinde hesaplayıcıda görürsünüz.',
     'Fiyatlar güncellenebilir; kargo ücreti sipariş onayında ayrıca bildirilir. Tahmini tutarı hesaplayıcıda görürsünüz, kesin tutar WhatsApp\'ta onaylanır.'],
    ['Kargo ücreti seçtiğiniz firmaya göre sepette gösterilir; belirli bir tutarın üzerindeki siparişlerde kargo ücretsizdir.',
     'Kargo ücreti sipariş onayında WhatsApp\'ta bildirilir; belirli bir tutarın üzerindeki siparişlerde kargo ücretsizdir.'],
    ['Havale/EFT ödemesi onaylandığında dosyalarınız hesabınızda açılır ve hemen indirebilirsiniz.',
     'Siparişinizi WhatsApp\'tan verin; ödemeniz onaylanınca dosyalarınızı size iletiyoruz.'],
    ['Havale/EFT ödemeniz onaylandığında dosyalarınız hesabınızda açılır ve hemen indirebilirsiniz.',
     'Siparişinizi WhatsApp\'tan verin; ödemeniz onaylanınca dosyalarınızı size iletiyoruz.'],
    ['Hazır ürünler ödeme onayından sonra 1–2 iş gününde kargoya verilir;', 'Hazır ürünler, WhatsApp\'ta onaylanan siparişin ödemesinden sonra 1–2 iş gününde kargoya verilir;']
  ];
  RX = SENT.map(function (x) { return [new RegExp(x[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), x[1]]; }).concat(RX);
  var on = false, mo = null, touched = [];
  function fix(root) {
    if (!root) return;
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: function (n) { return /sepet|ödeme|havale|kargo ücreti/i.test(n.nodeValue) && !(n.parentNode && /^(SCRIPT|STYLE|TEXTAREA)$/.test(n.parentNode.nodeName)) ? 1 : 3; } }), n, list = [];
    while ((n = w.nextNode())) list.push(n);
    list.forEach(function (t) { var v = t.nodeValue, o = v; RX.forEach(function (r) { v = v.replace(r[0], r[1]); }); if (v !== o) { if (t.__rpCatOrig == null) { t.__rpCatOrig = o; touched.push(t); } t.nodeValue = v; } });
    if (root.querySelectorAll) root.querySelectorAll('[aria-label*="epete"],[title*="epete"]').forEach(function (e) { ['aria-label', 'title'].forEach(function (a) { var v = e.getAttribute(a); if (v && /sepete/i.test(v)) { e.setAttribute('data-rp-' + a, v); e.setAttribute(a, v.replace(/Sepete/g, 'Listeye').replace(/sepete/g, 'listeye')); } }); });
  }
  function set(v) {
    if (v === on) return; on = v;
    if (on) {
      fix(document.body);
      mo = new MutationObserver(function (ms) { ms.forEach(function (m) { if (m.type === 'characterData') fix(m.target.parentNode); else m.addedNodes.forEach(function (n) { if (n.nodeType === 1) fix(n); else if (n.nodeType === 3 && n.parentNode) fix(n.parentNode); }); }); });
      mo.observe(document.body, { childList: true, subtree: true, characterData: true });
    } else {
      if (mo) mo.disconnect(); mo = null;
      touched.forEach(function (t) { if (t.__rpCatOrig != null) { t.nodeValue = t.__rpCatOrig; t.__rpCatOrig = null; } }); touched = [];
      document.querySelectorAll('[data-rp-aria-label],[data-rp-title]').forEach(function (e) { ['aria-label', 'title'].forEach(function (a) { var v = e.getAttribute('data-rp-' + a); if (v) { e.setAttribute(a, v); e.removeAttribute('data-rp-' + a); } }); });
    }
  }
  document.addEventListener('rp-site', function (e) { var st = e.detail || {}; set(!!st.catalog && st.mode === 'open'); });
})();
