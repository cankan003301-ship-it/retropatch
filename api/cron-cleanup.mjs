// Vercel Cron (günlük): 2 saatten eski, ödenmemiş kart siparişlerini iptal eder.
// Vercel → Environment Variables: CRON_SECRET = uzun rastgele bir metin (Vercel cron çağrısına otomatik ekler)
import { fb } from './_fb.mjs';
import { campaignCron } from './_campaign.mjs';
import { havaleRemind } from './_havale.mjs';
import { alertSweep } from './_stockalert.mjs';
import { aftercareCron } from './_aftercare.mjs';
import { refCron } from './_ref.mjs';
import { bkSyncCron, bkAutoDraft } from './_bk.mjs';
import { waOrderCron } from './_waorder.mjs';
import { proofAutoApprove } from './_proof.mjs';

export function cronAuthorized(req) {
  const sec = process.env.CRON_SECRET;
  return !!sec && req.headers.authorization === 'Bearer ' + sec;
}
export default async function handler(req, res) {
  if (!process.env.CRON_SECRET) return res.status(500).json({ error: 'CRON_SECRET tanımlı değil' });
  if (!cronAuthorized(req)) return res.status(401).json({ error: 'Yetkisiz' });
  try {
    const { db } = fb();
    const cutoff = new Date(Date.now() - 2 * 3600 * 1000);
    let n = 0;
    for (const col of ['orders', 'digital_orders']) {
      const s = await db.collection(col).where('payment.status', '==', 'awaiting_card').get();
      for (const d of s.docs) {
        const t = d.data().createdAt;
        if (t && t.toDate && t.toDate() < cutoff) {
          await d.ref.update({ 'payment.status': 'abandoned', status: 'iptal' });
          n++;
        }
      }
    }
    let campaign = null;
    try { campaign = await campaignCron(db); } catch (e) { console.error('[cron-cleanup] kampanya', e); campaign = { error: e.message }; }
    let havale = null;
    try { havale = await havaleRemind(db, { force: true }); } catch (e) { havale = { error: e.message }; }
    let stock = null;
    try { stock = await alertSweep(); } catch (e) { stock = { error: e.message }; }
    let aftercare = null;
    try { aftercare = await aftercareCron(db, fb().FieldValue); } catch (e) { console.error('[cron-cleanup] aftercare', e); aftercare = { error: e.message }; }
    let referral = null; try { referral = await refCron(db, fb().FieldValue); } catch (e) { referral = { error: e.message }; }
    let bksync = null; try { bksync = { sync: await bkSyncCron(db, fb().FieldValue), drafts: await bkAutoDraft(db, fb().FieldValue) }; } catch (e) { bksync = { error: e.message }; }
    let waCancelled = null; try { waCancelled = await waOrderCron(db); } catch (e) { waCancelled = { error: e.message }; }
    let proofAuto = null; try { proofAuto = await proofAutoApprove(db, 3); } catch (e) { proofAuto = { error: e.message }; }
    res.status(200).json({ cancelled: n, waCancelled, campaign, havale, stock, aftercare, bksync, referral, proofAuto });
  } catch (e) { console.error('[cron-cleanup]', e); res.status(500).json({ error: 'Sunucu hatası' }); }
}
