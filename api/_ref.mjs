// api/_ref.mjs — "Arkadaşını getir" davet sistemi.
// POST /api/track?ref=my     (giriş yapmış üye)  → kendi davet kodu (yoksa oluşturur) + kazandığı ödüller
// POST /api/track?ref=admin  (yalnızca admin)     → ayarlar + son davet kayıtları
// Davet kodu = coupons/DAVET-XXXXX (referral:true, refOwner:uid). Arkadaş bu kodla İLK siparişinde friendPct indirim alır.
// Arkadaşın siparişi "tamamlandı" olunca (günlük cron) davet edene tek kullanımlık ODUL-XXXXX kuponu + e-posta gider.
// Ayarlar: settings/referral { on, friendPct, ownerPct, days, minCart }
import crypto from 'node:crypto';
import { fb } from './_fb.mjs';

const ADMIN_EMAILS = ['retropatchyama@gmail.com', 'admin@retropatch.com'];
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fail = (res, s, m) => res.status(s).json({ error: m });
const ms = t => (t && t.toDate ? t.toDate().getTime() : t && t.seconds ? t.seconds * 1000 : t ? new Date(t).getTime() : 0);
const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const rnd = n => Array.from(crypto.randomBytes(n), b => ALPH[b % ALPH.length]).join('');

export const REF_DEFAULTS = { on: false, friendPct: 10, ownerPct: 10, days: 60, minCart: 0 };
export async function refSettings(db) {
  const d = (await db.collection('settings').doc('referral').get()).data() || {};
  const n = (v, def, lo, hi) => { const x = Number(v); return Number.isFinite(x) && x >= lo && x <= hi ? x : def; };
  return { on: d.on === true, friendPct: n(d.friendPct, 10, 1, 50), ownerPct: n(d.ownerPct, 10, 1, 50), days: n(d.days, 60, 7, 365), minCart: n(d.minCart, 0, 0, 100000) };
}

async function who(req) {
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  if (!m) return null;
  try { return await fb().auth.verifyIdToken(m[1]); } catch (e) { return null; }
}

// Bu kullanıcının (hariç tutulanlar dışında) iptal edilmemiş başka siparişi var mı?
export async function hasOtherOrders(db, uid, exceptIds = []) {
  const s = await db.collection('orders').where('userId', '==', uid).limit(30).get();
  return s.docs.some(d => !exceptIds.includes(d.id) && !/iptal/i.test(String(d.data().status || '')));
}
// Sunucu tarafı davet kuponu kontrolü (kart ödemesinde _pay.mjs çağırır)
export async function refCouponOk(db, c, uid, exceptIds) {
  if (!c || c.referral !== true) return true;
  if (!uid || c.refOwner === uid) return false;
  const st = await refSettings(db);
  if (!st.on) return false;
  return !(await hasOtherOrders(db, uid, exceptIds));
}

async function ensureCode(db, FieldValue, uid, st) {
  const uref = db.collection('users').doc(uid);
  const u = (await uref.get()).data() || {};
  if (u.refCode) {
    const c = await db.collection('coupons').doc(u.refCode).get();
    if (c.exists) {
      // ayar değiştiyse arkadaş indirimi güncel kalsın
      const cd = c.data();
      if (Number(cd.value) !== st.friendPct || Number(cd.minCart || 0) !== st.minCart || cd.active !== true)
        await c.ref.set({ value: st.friendPct, minCart: st.minCart, active: true, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      return u.refCode;
    }
  }
  for (let i = 0; i < 6; i++) {
    const code = 'DAVET-' + rnd(5);
    const ref = db.collection('coupons').doc(code);
    try {
      await ref.create({ type: 'percent', value: st.friendPct, limit: 0, used: 0, active: true, public: false, auto: false, minCart: st.minCart,
        referral: true, refOwner: uid, desc: 'Davet kodu (arkadaş ilk sipariş indirimi)', createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
      await uref.set({ refCode: code }, { merge: true });
      return code;
    } catch (e) { if (!/already exists|ALREADY_EXISTS/i.test(String(e.message || e.code))) throw e; }
  }
  throw new Error('Kod üretilemedi');
}

export async function refApi(req, res) {
  try {
    const { db, FieldValue } = fb();
    const tok = await who(req);
    if (!tok) return fail(res, 401, 'Giriş gerekli');
    const st = await refSettings(db);
    if (req.query.ref === 'my') {
      if (!st.on) return res.json({ on: false });
      const code = await ensureCode(db, FieldValue, tok.uid, st);
      const log = await db.collection('ref_log').where('owner', '==', tok.uid).limit(50).get();
      const rows = log.docs.map(d => d.data()).sort((a, b) => ms(b.at) - ms(a.at));
      const rewards = [];
      for (const r of rows.filter(r => r.reward).slice(0, 10)) {
        const c = await db.collection('coupons').doc(r.reward).get();
        const cd = c.exists ? c.data() : {};
        rewards.push({ code: r.reward, pct: r.pct || cd.value, used: (cd.used || 0) >= (cd.limit || 1), expiry: cd.expiry || '' });
      }
      return res.json({ on: true, code, friendPct: st.friendPct, ownerPct: st.ownerPct, days: st.days, minCart: st.minCart, count: rows.filter(r => r.reward).length, rewards });
    }
    if (req.query.ref === 'admin') {
      if (!ADMIN_EMAILS.includes(String(tok.email || '').toLowerCase())) return fail(res, 403, 'Yetkisiz');
      const log = await db.collection('ref_log').orderBy('at', 'desc').limit(30).get();
      const codes = await db.collection('coupons').where('referral', '==', true).get();
      let used = 0; codes.forEach(d => { used += Number(d.data().used) || 0; });
      return res.json({ settings: st, codes: codes.size, used, log: log.docs.map(d => { const x = d.data(); return { orderCode: x.orderCode, ownerName: x.ownerName, friendName: x.friendName, reward: x.reward, skip: x.skip || '', at: ms(x.at) }; }) });
    }
    return fail(res, 400, 'Geçersiz istek');
  } catch (e) { return fail(res, 500, String(e.message || e)); }
}

async function sendMail(to, subject, html) {
  const key = process.env.RESEND_API_KEY, from = process.env.EMAIL_FROM || process.env.FROM_EMAIL || 'RetroPatch <onboarding@resend.dev>';
  if (!key || !to) return false;
  try {
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(8000), body: JSON.stringify({ from, to, subject, html }) });
    return r.ok;
  } catch (e) { return false; }
}
export function refRewardMail(name, friend, coupon, pct, days) {
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"></head><body style="margin:0;background:#0a0a0a;font-family:Arial,sans-serif;color:#e8e8e8">
<div style="max-width:580px;margin:0 auto;background:#111;border:1px solid #2a2a2a"><div style="padding:28px;border-bottom:2px solid #c8a96e;text-align:center;font-size:26px;font-weight:900;letter-spacing:4px;color:#c8a96e">RETRO<span style="color:#e8e8e8">PATCH</span></div>
<div style="padding:32px"><div style="font-size:20px;font-weight:700;margin-bottom:12px">Davetiniz işe yaradı, teşekkürler! 🎁</div>
<p style="font-size:14px;line-height:1.7;color:#bbb">Merhaba <b style="color:#e8e8e8">${esc(name)}</b>,<br>Davet ettiğiniz ${friend ? '<b style="color:#e8e8e8">' + esc(friend) + '</b>' : 'arkadaşınız'} RetroPatch'ten ilk siparişini verdi ve teslim aldı. Teşekkür olarak size özel <b style="color:#c8a96e">%${esc(pct)} indirim</b> kodu hazırladık:</p>
<div style="text-align:center;margin:18px 0;padding:16px;border:1px dashed #c8a96e;font-size:24px;font-weight:900;letter-spacing:4px;color:#c8a96e">${esc(coupon)}</div>
<p style="font-size:12px;color:#888;text-align:center">Kod tek kullanımlıktır, ${esc(days)} gün geçerlidir. Sepette "Kupon kodu" alanına yazmanız yeterli.</p>
<div style="text-align:center;margin:20px 0"><a href="https://www.retropatch.com.tr/" style="display:inline-block;background:#c8a96e;color:#000;padding:12px 26px;font-weight:700;letter-spacing:2px;text-decoration:none;font-size:13px">ALIŞVERİŞE BAŞLA</a></div>
<p style="font-size:12px;color:#777">Daha fazla arkadaşınızı davet ettikçe yeni indirimler kazanırsınız. Davet linkiniz Hesabım sayfasında.</p></div>
<div style="padding:18px;text-align:center;border-top:1px solid #2a2a2a;font-size:11px;color:#666"><a href="https://www.retropatch.com.tr" style="color:#c8a96e;text-decoration:none">retropatch.com.tr</a></div></div></body></html>`;
}

// Günlük: davet koduyla verilip teslim edilen ilk siparişler için davet edene ödül kuponu
export async function refCron(db, FieldValue) {
  const st = await refSettings(db);
  const out = { ref: 0, refSkip: 0 };
  if (!st.on) return out;
  const s = await db.collection('orders').where('status', '==', 'tamamlandı').get();
  const now = Date.now();
  for (const d of s.docs) {
    const o = d.data();
    const code = String(o.coupon || '');
    if (!code.startsWith('DAVET-') || o.refRewarded) continue;
    if (now - ms(o.createdAt) > 120 * 86400e3) { await d.ref.set({ refRewarded: 'eski' }, { merge: true }); continue; }
    const logRef = db.collection('ref_log').doc(d.id);
    const cp = await db.collection('coupons').doc(code).get();
    const c = cp.exists ? cp.data() : null;
    let skip = '';
    if (!c || c.referral !== true) skip = 'kod bulunamadı';
    else if (!o.userId || o.userId === c.refOwner) skip = 'kendi kodu';
    else {
      // arkadaşın bu siparişten önce iptal edilmemiş siparişi varsa ilk sipariş sayılmaz
      const prev = await db.collection('orders').where('userId', '==', o.userId).limit(30).get();
      if (prev.docs.some(x => x.id !== d.id && !/iptal/i.test(String(x.data().status || '')) && ms(x.data().createdAt) < ms(o.createdAt))) skip = 'ilk sipariş değil';
    }
    const ownerUid = c && c.refOwner;
    let owner = null;
    if (!skip) { try { owner = await fb().auth.getUser(ownerUid); } catch (e) { skip = 'davet eden üye bulunamadı'; } }
    if (skip) {
      await logRef.set({ owner: ownerUid || '', friend: o.userId || '', orderCode: o.orderCode || d.id, friendName: o.userName || o.name || '', skip, at: FieldValue.serverTimestamp() }, { merge: true });
      await d.ref.set({ refRewarded: 'atla' }, { merge: true });
      out.refSkip++; continue;
    }
    const exp = new Date(now + st.days * 86400e3).toISOString().slice(0, 10);
    let reward = '';
    for (let i = 0; i < 6 && !reward; i++) {
      const rc = 'ODUL-' + rnd(5);
      try {
        await db.collection('coupons').doc(rc).create({ type: 'percent', value: st.ownerPct, limit: 1, used: 0, active: true, public: false, auto: false, expiry: exp,
          refReward: true, refOwner: ownerUid, desc: 'Davet ödülü (' + (o.orderCode || d.id) + ')', createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
        reward = rc;
      } catch (e) { if (!/already exists|ALREADY_EXISTS/i.test(String(e.message || e.code))) throw e; }
    }
    const friendFirst = String(o.userName || o.name || '').trim().split(/\s+/)[0] || '';
    const ownerName = owner.displayName || String(owner.email || '').split('@')[0];
    await logRef.set({ owner: ownerUid, friend: o.userId, orderCode: o.orderCode || d.id, ownerName, friendName: o.userName || o.name || '', reward, pct: st.ownerPct, at: FieldValue.serverTimestamp() });
    await d.ref.set({ refRewarded: reward }, { merge: true });
    if (owner.email) await sendMail(owner.email, 'Davetiniz için teşekkürler: %' + st.ownerPct + ' indirim kodunuz 🎁', refRewardMail(ownerName, friendFirst, reward, st.ownerPct, st.days));
    out.ref++;
  }
  return out;
}
