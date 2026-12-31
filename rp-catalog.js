/* rp-catalog.js — ürün listesini Firestore yerine sunucudaki önbellekten alır (okuma tasarrufu).
   db.collection('products').get() ve .onSnapshot() çağrıları kendiliğinden buradan beslenir;
   tek ürün okuma/yazma (doc), yorum ekleme vb. olduğu gibi Firestore'a gider.
   Önbellek alınamazsa eski yönteme (doğrudan Firestore) döner. Admin sayfasında YÜKLENMEZ. */
(function () {
  if (!window.firebase || !firebase.firestore || !firebase.firestore.CollectionReference) return;
  var CR = firebase.firestore.CollectionReference.prototype;
  var origGet = CR.get, origSnap = CR.onSnapshot;
  var TS = firebase.firestore.Timestamp;
  function rev(v) {
    if (v && typeof v === 'object') {
      if (typeof v.__ts === 'number' && Object.keys(v).length === 1) return TS.fromMillis(v.__ts);
      if (Array.isArray(v)) return v.map(rev);
      var o = {}; for (var k in v) o[k] = rev(v[k]); return o;
    }
    return v;
  }
  var _p = null;
  window.rpCatalog = function () {
    if (!_p) _p = fetch('/api/track?catalog=1').then(function (r) { if (!r.ok) throw new Error('catalog ' + r.status); return r.json(); })
      .then(function (c) { if (!c || !Array.isArray(c.products) || !c.products.length) throw new Error('boş liste'); return { builtAt: c.builtAt, products: c.products.map(rev), reviews: rev(c.reviews || {}) }; })
      .catch(function (e) { _p = null; throw e; });
    return _p;
  };
  function snapOf(col, list) {
    var docs = list.map(function (p) {
      var id = p.id, data = {}; for (var k in p) if (k !== 'id') data[k] = p[k];
      return { id: id, exists: true, ref: col.doc(id), metadata: { fromCache: true, hasPendingWrites: false },
        data: function () { return Object.assign({}, data); }, get: function (f) { return data[f]; } };
    });
    return { docs: docs, size: docs.length, empty: !docs.length, metadata: { fromCache: true },
      forEach: function (fn, t) { docs.forEach(fn, t); }, docChanges: function () { return docs.map(function (d, i) { return { type: 'added', doc: d, oldIndex: -1, newIndex: i }; }); } };
  }
  function isProducts(ref) { try { return ref.path === 'products'; } catch (e) { return false; } }
  CR.get = function (opts) {
    var self = this;
    if (!isProducts(self) || (opts && opts.source === 'server')) return origGet.apply(self, arguments);
    var args = arguments;
    return window.rpCatalog().then(function (c) { return snapOf(self, c.products); }, function () { return origGet.apply(self, args); });
  };
  CR.onSnapshot = function () {
    var self = this, args = Array.prototype.slice.call(arguments);
    if (!isProducts(self)) return origSnap.apply(self, args);
    var a = args.slice(); if (a[0] && typeof a[0] === 'object' && typeof a[0].next !== 'function' && typeof a[0] !== 'function' && !('next' in a[0])) a.shift();   // seçenekler
    var next = typeof a[0] === 'function' ? a[0] : (a[0] && a[0].next), err = typeof a[0] === 'function' ? a[1] : (a[0] && a[0].error);
    var off = false, unsub = null;
    window.rpCatalog().then(function (c) { if (!off && next) next(snapOf(self, c.products)); },
      function () { if (!off) unsub = origSnap.apply(self, args); });
    return function () { off = true; if (unsub) unsub(); };
  };
})();
