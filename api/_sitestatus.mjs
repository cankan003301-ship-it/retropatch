// api/_sitestatus.mjs — Site açık/kapalı durumu (settings/status).
// mode: 'open' | 'orders' (site görünür, sipariş alınmaz) | 'closed' (bakım sayfası)
// reopenAt (ms): bu zaman gelince site kendiliğinden açık sayılır.
let _c = null, _t = 0;
export async function siteStatus(db) {
  if (_c && Date.now() - _t < 30000) return eff(_c);
  try { _c = (await db.collection('settings').doc('status').get()).data() || {}; } catch (e) { _c = _c || { _unknown: true }; }   // okunamadıysa: bilinmiyor
  _t = Date.now();
  return eff(_c);
}
function eff(d) {
  let mode = ['orders', 'closed'].includes(d.mode) ? d.mode : 'open';
  const reopenAt = Number(d.reopenAt) || 0;
  if (mode !== 'open' && reopenAt && Date.now() >= reopenAt) mode = 'open';
  return { mode, message: String(d.message || '').slice(0, 400), reopenAt, catalog: d.catalog === true, ...(d._unknown ? { unknown: true } : {}) };
}
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function reopenText(ms) {
  if (!ms) return '';
  return new Date(ms).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', weekday: 'long', hour: '2-digit', minute: '2-digit' });
}
// Tamamen kapalıyken sunucunun döndürdüğü sayfa (ürün ve kategori sayfaları)
export function closedPage(st) {
  const when = reopenText(st.reopenAt);
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>RetroPatch · Kısa bir aradayız</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0a0a0a;color:#e8e8e8;font-family:Arial,sans-serif;text-align:center;padding:24px;box-sizing:border-box}
.b{max-width:520px}.l{font-size:30px;font-weight:900;letter-spacing:6px;color:#c8a96e}.l span{color:#e8e8e8}h1{font-size:24px;margin:26px 0 10px}p{color:#aaa;line-height:1.7;font-size:15px}.w{display:inline-block;margin-top:18px;border:1px solid #c8a96e;color:#c8a96e;padding:10px 16px;font-size:14px}a{color:#c8a96e}</style></head>
<body><div class="b"><div class="l">RETRO<span>PATCH</span></div><h1>Kısa bir aradayız</h1><p>${esc(st.message || 'Sitemizde çalışma yapıyoruz. En kısa sürede yeniden açılacağız.')}</p>${when ? `<div class="w">Açılış: ${esc(when)}</div>` : ''}<p style="margin-top:22px;font-size:13px">Instagram: <a href="https://instagram.com/retropatchyama">@retropatchyama</a></p></div></body></html>`;
}
