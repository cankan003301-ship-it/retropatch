// api/_cargoin.mjs — DHL takip kodlarını Gmail'den siteye otomatik alma.
// POST /api/track?cargoin=in      (başlık x-cargo-secret = CARGO_INBOX_SECRET) { code, cancel? } ← Gmail betiği çağırır
// POST /api/track?cargoin=list    (admin)  → bekleyen/eşleşmemiş kodlar + atanabilir siparişler
// POST /api/track?cargoin=assign  (admin)  { code, orderId } → kodu siparişe elle ata
// POST /api/track?cargoin=dismiss (admin)  { code }          → kodu yok say
// Kod tek bir "kargoya hazır" siparişe uyuyorsa otomatik girilir; birden fazla/hiç yoksa admin'de bekler.
// Takip kodu girilir ama durum "Hazırlanıyor" kalır (DHL talebi şubeye teslimden önce açılır); "Kargoya Verildi" admin'den.
import crypto from 'node:crypto';
import { fb } from './_fb.mjs';
import { bodyOf } from './_http.mjs';

const ADMIN_EMAILS = ['retropatchyama@gmail.com', 'admin@retropatch.com'];
const CODE_RE = /^\d{9,14}$/;
const fail = (res, s, m) => res.status(s).json({ error: m });
const unpaid = o => { const p = o.payment || {}; return ['awaiting_card', 'awaiting_transfer', 'failed'].includes(p.status); };
const hasCode = o => !!(o.cargo && o.cargo.trackingCode);
const open = o => !['iptal', 'iade', 'tamamlandı', 'kargoda'].includes(o.status) && !(o.cargo && ['Kargoya Verildi', 'Dağıtımda', 'Teslim Edildi'].includes(o.cargo.status));
const ready = o => open(o) && !hasCode(o) && !unpaid(o) && (o.orderSource === 'form' ? ['kalite', 'kargo'].includes(o.production) : o.status === 'hazırlanıyor');

async function who(req) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  if (!m) return null;
  try { return await fb().auth.verifyIdToken(m[1]); } catch (e) { return null; }
}
const norm = v => String(v || '').toLocaleLowerCase('tr').replace(/ı/g, 'i').replace(/i̇/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
// İsim eşleşmesi: alıcı adındaki tüm kelimeler sipariş adında olmalı (ya da tersi)
function nameHit(o, nm) {
  const t = norm(nm); if (t.split(' ').length < 2) return false;
  const tw = t.split(' ');
  return [o.address && o.address.name, o.userName, o.name].some(c => { const cw = norm(c).split(' ').filter(Boolean); if (cw.length < 2) return false;
    return tw.every(w => cw.includes(w)) || cw.every(w => tw.includes(w)); });
}
const same = (a, b) => { const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || '')); return x.length === y.length && crypto.timingSafeEqual(x, y); };

async function setCargo(db, id, code) {
  await db.collection('orders').doc(id).update({ 'cargo.company': 'mng', 'cargo.companyName': 'DHL eCommerce', 'cargo.trackingCode': code, 'cargo.status': 'Hazırlanıyor', 'cargo.autoFrom': 'gmail' });
}
async function openOrders(db) {
  const s = await db.collection('orders').where('status', 'in', ['yeni', 'hazırlanıyor', 'üretimde']).get();
  return s.docs.map(d => ({ id: d.id, ...d.data() })).filter(o => open(o) && !hasCode(o));
}

export async function cargoinApi(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const act = String(req.query.cargoin || ''), b = bodyOf(req), { db, FieldValue } = fb();
    const code = String(b.code || '').replace(/\s/g, '');

    if (act === 'in') {
      const secret = process.env.CARGO_INBOX_SECRET;
      if (!secret || !same(req.headers['x-cargo-secret'], secret)) return fail(res, 401, 'Yetkisiz');
      if (!CODE_RE.test(code)) return fail(res, 400, 'Geçersiz kod');
      const ref = db.collection('cargo_inbox').doc(code), cur = await ref.get();
      if (b.cancel) { await ref.set({ code, status: 'cancelled', at: FieldValue.serverTimestamp() }, { merge: true }); return res.status(200).json({ ok: true, status: 'cancelled' }); }
      if (cur.exists) return res.status(200).json({ ok: true, status: cur.data().status, dup: true });
      const dup = await db.collection('orders').where('cargo.trackingCode', '==', code).limit(1).get();
      if (!dup.empty) { await ref.set({ code, status: 'matched', orderId: dup.docs[0].id, at: FieldValue.serverTimestamp() }); return res.status(200).json({ ok: true, status: 'matched', dup: true }); }
      const all = await openOrders(db), rname = String(b.name || '').slice(0, 80);
      let cands = [], how = 'ready';
      if (rname) { cands = all.filter(o => !unpaid(o) && nameHit(o, rname)); how = 'name'; }
      if (!rname || !cands.length) { if (!rname) { cands = all.filter(ready); how = 'ready'; } }
      if (cands.length === 1) {
        await setCargo(db, cands[0].id, code);
        await ref.set({ code, status: 'matched', orderId: cands[0].id, orderCode: cands[0].orderCode || '', auto: how, name: rname, at: FieldValue.serverTimestamp() });
        return res.status(200).json({ ok: true, status: 'matched', by: how, orderCode: cands[0].orderCode || '' });
      }
      await ref.set({ code, status: 'pending', candidates: cands.length, name: rname, at: FieldValue.serverTimestamp() });
      return res.status(200).json({ ok: true, status: 'pending', by: how, name: rname, candidates: cands.length });
    }

    const u = await who(req);
    if (!u || !ADMIN_EMAILS.includes(u.email)) return fail(res, 403, 'Yetkisiz');

    if (act === 'list') {
      const ps = await db.collection('cargo_inbox').where('status', '==', 'pending').get();
      const pending = ps.docs.map(d => d.data().code), names = Object.fromEntries(ps.docs.map(d => [d.data().code, d.data().name || '']));
      const orders = pending.length ? (await openOrders(db)).filter(o => !unpaid(o)).map(o => ({ id: o.id, code: o.orderCode || o.id.slice(-6).toUpperCase(), name: (o.address && o.address.name) || o.userName || o.name || '', ready: ready(o) })) : [];
      return res.status(200).json({ ok: true, pending, names, orders });
    }
    if (act === 'assign') {
      const orderId = String(b.orderId || '');
      if (!CODE_RE.test(code) || !/^[A-Za-z0-9]{10,40}$/.test(orderId)) return fail(res, 400, 'Geçersiz istek');
      const os = await db.collection('orders').doc(orderId).get(); if (!os.exists) return fail(res, 404, 'Sipariş yok');
      await setCargo(db, orderId, code);
      await db.collection('cargo_inbox').doc(code).set({ code, status: 'matched', orderId, orderCode: os.data().orderCode || '', manual: true, at: FieldValue.serverTimestamp() }, { merge: true });
      return res.status(200).json({ ok: true });
    }
    if (act === 'dismiss') {
      if (!CODE_RE.test(code)) return fail(res, 400, 'Geçersiz kod');
      await db.collection('cargo_inbox').doc(code).set({ status: 'dismissed', at: FieldValue.serverTimestamp() }, { merge: true });
      return res.status(200).json({ ok: true });
    }
    return fail(res, 400, 'Geçersiz işlem');
  } catch (e) { console.error('[cargoin]', e); res.status(500).json({ error: 'Sunucu hatası' }); }
}
