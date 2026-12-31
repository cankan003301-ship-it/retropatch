// GET /api/track?code=RP-XXXXXX — sipariş durumunu herkese açık, ADRES/TELEFON/E-POSTA OLMADAN döner.
// (Firestore kuralları artık siparişleri yalnızca sahibine ve admin'e açar.)
import { fb } from './_fb.mjs';
import { clientIp } from './_http.mjs';
import { logError, adminErrors } from './_errors.mjs';
import { proofAnswer } from './_proof.mjs';
import { cpayApi } from './_cpay.mjs';
import { refApi } from './_ref.mjs';
import { siteStatus, closedPage } from './_sitestatus.mjs';
import { cargoinApi } from './_cargoin.mjs';
import { bkApi } from './_bk.mjs';
import { dolapFetch } from './_dolap.mjs';
import { campaignApi } from './_campaign.mjs';
import { havaleApi } from './_havale.mjs';
import { addrUpdate } from './_addr.mjs';
import { reviewSubmit, accountDelete, galleryUpload } from './_account.mjs';
import { alertAdd, alertSend } from './_stockalert.mjs';
import { waOrderApi } from './_waorder.mjs';
import { ozelApi } from './_ozel.mjs';
import { catalogApi } from './_catalog.mjs';

const hits = new Map();   // basit IP sınırlayıcı (sunucu örneği başına)
function limited(ip) {
  const now = Date.now(), arr = (hits.get(ip) || []).filter(t => now - t < 60000);
  arr.push(now); hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > 10;
}
const iso = ts => { try { return ts && ts.toDate ? ts.toDate().toISOString() : null; } catch { return null; } };

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  // Site hata kaydı / admin hata listesi (ayrı fonksiyon açmamak için burada)
  if (req.method === 'POST' && req.query && req.query.wa) {   // katalog modu: "WhatsApp'tan sipariş ver" tıklama sayacı (kişisel veri yok)
    const src = ['cart', 'form', 'product'].includes(req.query.wa) ? req.query.wa : 'cart';
    const day = new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
    try { const { db, FieldValue } = fb(); await db.collection('settings').doc('waStats').set({ d: { [day]: { [src]: FieldValue.increment(1) } } }, { merge: true }); } catch (e) {}
    return res.status(204).end();
  }
  if (req.query && req.query.catalog) return catalogApi(req, res);   // ürün kataloğu önbelleği (GET herkes, POST admin yenile)
  if (req.method === 'POST' && req.query && req.query.waorder) return waOrderApi(req, res);
  if (req.method === 'POST' && req.query && req.query.ozel) return ozelApi(req, res);   // WhatsApp özel sipariş formu (ozel.html)   // katalog: WhatsApp siparişi → panele 'onay bekliyor'
  if (req.method === 'GET' && req.query && req.query.site) {   // site açık/kapalı durumu (ürün sayfaları okur)
    try { const st = await siteStatus(fb().db); return res.json(st.mode === 'closed' ? { ...st, page: closedPage(st) } : st); } catch (e) { return res.json({ mode: 'open', unknown: true }); }
  }
  if (req.method === 'GET' && req.query && req.query.dolap) return dolapFetch(req, res);
  if (req.method === 'GET' && req.query && req.query.havale) return havaleApi(req, res);   // saatlik havale hatırlatma
  if (req.method === 'POST' && req.query && req.query.campaign) return campaignApi(req, res);   // admin: aylık kampanya
  if (req.method === 'POST' && req.query && req.query.bk) return bkApi(req, res);   // Basit Kargo
  if (req.method === 'POST' && req.query && req.query.cargoin) return cargoinApi(req, res);   // DHL takip kodu (Gmail betiği / admin)
  if (req.method === 'POST' && req.query && req.query.ref) return refApi(req, res);   // arkadaşını getir (davet kodu)
  if (req.method === 'POST' && req.query && req.query.cpay) return cpayApi(req, res);   // özel sipariş ödemesi (admin fiyat / müşteri yöntem)
  if (req.method === 'POST' && req.query && req.query.proof) return proofAnswer(req, res);   // tasarım onayı (müşteri)
  if (req.method === 'POST' && req.query && req.query.addr) return addrUpdate(req, res);   // müşteri adres değişikliği → açık siparişler
  if (req.method === 'POST' && req.query && req.query.galup) return galleryUpload(req, res);   // üye: Müşterilerimizden fotoğrafı (onay bekler)
  if (req.method === 'POST' && req.query && req.query.review) return reviewSubmit(req, res);   // Hesabım: doğrulanmış alıcı yorumu
  if (req.method === 'POST' && req.query && req.query.acct) return accountDelete(req, res);
  if (req.method === 'POST' && req.query && req.query.alert) return alertAdd(req, res);   // ürün: stoka girince haber ver
  if (req.method === 'POST' && req.query && req.query.alertSend) return alertSend(req, res);   // admin: stoka girdi → bildir   // Hesabım: hesabı sil
  if (req.method === 'POST') return req.headers.authorization ? adminErrors(req, res) : logError(req, res);
  if (req.query && req.query.errors) return adminErrors(req, res);
  if (req.method !== 'GET') return res.status(405).json({ error: 'GET gerekli' });
  if (limited(clientIp(req))) return res.status(429).json({ error: 'Çok fazla deneme, biraz bekleyin' });
  const raw = String(req.query.code || '').trim().toUpperCase();
  if (!/^(RP-)?[A-Z0-9]{4,12}$/.test(raw)) return res.status(400).json({ error: 'Geçersiz kod' });
  try {
    const { db } = fb();
    const codes = [raw, 'RP-' + raw.replace(/^RP-/, '')];
    let doc = null;
    for (const c of [...new Set(codes)]) {
      const s = await db.collection('orders').where('orderCode', '==', c).limit(1).get();
      if (!s.empty) { doc = s.docs[0]; break; }
    }
    if (!doc) return res.status(404).json({ error: 'Sipariş bulunamadı' });
    const o = doc.data(), c = o.cargo || {}, p = o.payment || {};
    res.status(200).json({ order: {
      id: doc.id, orderCode: o.orderCode, createdAt: iso(o.createdAt), status: o.status || 'yeni',
      cargo: { company: c.company || '', companyName: c.companyName || '', trackingCode: c.trackingCode || '', status: c.status || '', price: c.price || 0,
        shippedAt: c.shippedAt && c.shippedAt.toMillis ? c.shippedAt.toMillis() : 0, deliveredAt: c.deliveredAt && c.deliveredAt.toMillis ? c.deliveredAt.toMillis() : 0 },
      payment: { method: p.method || '', status: p.status || '' },
      production: o.production || '', orderSource: o.orderSource === 'form' ? 'form' : '',
      items: (o.items || []).map(i => ({ id: i.id, name: i.name, qty: i.qty || 1, price: i.price || 0, image: i.image || '' })),
      subtotal: o.subtotal || 0, cargoPrice: o.cargoPrice || 0, discount: o.discount || 0, total: o.total || 0,
      address: { city: (o.address && o.address.city) || '' }
    } });
  } catch (e) { console.error('[track]', e); res.status(500).json({ error: 'Sunucu hatası' }); }
}
