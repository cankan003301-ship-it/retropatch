// api/_aftercare.mjs — Günlük (cron-cleanup içinden): teslim sonrası yorum isteği, kargo gecikme bildirimi,
// kargoya verilmeyi bekleyen siparişler için admin hatırlatması. Ayarlar: settings/aftercare (admin'den açılıp kapanır).
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DAY = 86400e3;
const ms = t => (t && t.toDate ? t.toDate().getTime() : t && t.seconds ? t.seconds * 1000 : t ? new Date(t).getTime() : 0);

async function sendMail(to, subject, html) {
  const key = process.env.RESEND_API_KEY, from = process.env.EMAIL_FROM || process.env.FROM_EMAIL || 'RetroPatch <onboarding@resend.dev>';
  if (!key || !to) return false;
  try {
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(8000), body: JSON.stringify({ from, to, subject, html }) });
    return r.ok;
  } catch (e) { return false; }
}
const shell = (title, body) => `<!DOCTYPE html><html><head><meta charset="UTF-8"></head><body style="margin:0;background:#0a0a0a;font-family:Arial,sans-serif;color:#e8e8e8">
<div style="max-width:580px;margin:0 auto;background:#111;border:1px solid #2a2a2a"><div style="padding:28px;border-bottom:2px solid #c8a96e;text-align:center;font-size:26px;font-weight:900;letter-spacing:4px;color:#c8a96e">RETRO<span style="color:#e8e8e8">PATCH</span></div>
<div style="padding:32px"><div style="font-size:20px;font-weight:700;margin-bottom:12px">${title}</div>${body}</div>
<div style="padding:18px;text-align:center;border-top:1px solid #2a2a2a;font-size:11px;color:#666"><a href="https://www.retropatch.com.tr" style="color:#c8a96e;text-decoration:none">retropatch.com.tr</a></div></div></body></html>`;
const btn = (href, t) => `<a href="${href}" style="display:inline-block;background:#c8a96e;color:#000;padding:12px 26px;font-weight:700;letter-spacing:2px;text-decoration:none;font-size:13px;margin:6px">${t}</a>`;

export function reviewMail(name, code, gUrl) {
  return shell('Ürününüzü beğendiniz mi? 🧵', `<p style="font-size:14px;line-height:1.7;color:#bbb">Merhaba <b style="color:#e8e8e8">${esc(name)}</b>,<br><b style="color:#c8a96e">#${esc(code)}</b> numaralı siparişiniz birkaç gün önce elinize ulaştı. Umarız yamalarınızı beğenmişsinizdir!</p>
<p style="font-size:14px;line-height:1.7;color:#bbb">Birkaç kelimelik yorumunuz bizim gibi küçük bir atölye için çok değerli; başka müşterilerin de karar vermesine yardımcı oluyor. Fotoğraf eklerseniz ayrıca seviniriz 📸</p>
<div style="text-align:center;margin:20px 0">${btn('https://www.retropatch.com.tr/hesap.html#orders', 'SİTEDE YORUM YAP')}${gUrl ? btn(esc(gUrl), 'GOOGLE\'DA DEĞERLENDİR') : ''}</div>
<p style="font-size:12px;color:#777">Bir sorun varsa yanıtlamanız yeterli; hemen ilgileniriz.</p>`);
}
export function delayMail(name, code, track) {
  return shell('Kargonuz biraz gecikti, takipteyiz 🚚', `<p style="font-size:14px;line-height:1.7;color:#bbb">Merhaba <b style="color:#e8e8e8">${esc(name)}</b>,<br><b style="color:#c8a96e">#${esc(code)}</b> numaralı siparişiniz kargoda ama teslimat beklediğimizden uzun sürüyor. Kargo firmasıyla takip ediyoruz.</p>
<p style="font-size:14px;line-height:1.7;color:#bbb">Takip numaranız: <b style="color:#c8a96e;letter-spacing:2px">${esc(track)}</b></p>
<div style="text-align:center;margin:20px 0">${btn('https://kargotakip.dhlecommerce.com.tr?takipNo=' + encodeURIComponent(track), 'KARGOYU TAKİP ET')}</div>
<p style="font-size:12px;color:#777">Sorunuz olursa bu e-postayı yanıtlayabilir ya da WhatsApp'tan yazabilirsiniz.</p>`);
}

export async function aftercareCron(db, FieldValue) {
  const cfg = (await db.collection('settings').doc('aftercare').get()).data() || {};
  const out = { review: 0, delay: 0, remind: 0 }, now = Date.now();
  const reviewDays = Number(cfg.reviewDays) || 3, delayDays = Number(cfg.delayDays) || 5;

  if (cfg.reviewOn) {
    const s = await db.collection('orders').where('status', '==', 'tamamlandı').get();
    for (const d of s.docs) {
      const o = d.data(), t = ms(o.cargo && o.cargo.deliveredAt);
      if (o.reviewAsked || !o.userEmail || !t || now - t < reviewDays * DAY || now - t > (reviewDays + 7) * DAY) continue;
      const ok = await sendMail(o.userEmail, `Ürününüzü beğendiniz mi? — #${o.orderCode || ''}`, reviewMail(o.userName || (o.address && o.address.name) || 'Müşterimiz', o.orderCode || d.id, cfg.googleReviewUrl || ''));
      await d.ref.update({ reviewAsked: ok ? FieldValue.serverTimestamp() : 'hata' }); if (ok) out.review++;
    }
  }
  const sk = await db.collection('orders').where('status', '==', 'kargoda').get();
  for (const d of sk.docs) {
    const o = d.data(), c = o.cargo || {}, t = ms(c.shippedAt);
    if (c.status !== 'Kargoya Verildi' || !t || now - t < delayDays * DAY) continue;
    const upd = {};
    if (!c.delayed) upd['cargo.delayed'] = true;
    if (cfg.delayOn && !c.delayMailed && o.userEmail && c.trackingCode) {
      const ok = await sendMail(o.userEmail, `Kargonuz biraz gecikti — #${o.orderCode || ''}`, delayMail(o.userName || (o.address && o.address.name) || 'Müşterimiz', o.orderCode || d.id, c.trackingCode));
      upd['cargo.delayMailed'] = ok ? FieldValue.serverTimestamp() : 'hata'; if (ok) out.delay++;
    }
    if (Object.keys(upd).length) await d.ref.update(upd);
  }
  if (cfg.remindOn !== false && process.env.ADMIN_EMAIL) {
    const s = await db.collection('orders').where('status', 'in', ['yeni', 'hazırlanıyor', 'üretimde']).get();
    const wait = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(o => {
      const p = o.payment || {}; if (['awaiting_card', 'awaiting_transfer', 'failed', 'abandoned'].includes(p.status)) return false;
      if (o.cargo && o.cargo.trackingCode) return false;
      if (o.orderSource === 'form') return ['kalite', 'kargo'].includes(o.production) && now - ms(o.productionAt) > 1 * DAY;
      return now - ms(o.createdAt) > 2 * DAY;
    });
    if (wait.length) {
      const rows = wait.map(o => `<tr><td style="padding:6px 10px;border-bottom:1px solid #2a2a2a;color:#c8a96e"><b>${esc(o.orderCode || o.id)}</b></td><td style="padding:6px 10px;border-bottom:1px solid #2a2a2a">${esc((o.address && o.address.name) || o.userName || '')}</td><td style="padding:6px 10px;border-bottom:1px solid #2a2a2a;color:#888">${Math.floor((now - ms(o.orderSource === 'form' ? o.productionAt : o.createdAt)) / DAY)} gün</td></tr>`).join('');
      if (await sendMail(process.env.ADMIN_EMAIL, `📦 Kargoya verilmeyi bekleyen ${wait.length} sipariş`, shell('Kargoya verilmeyi bekleyen siparişler', `<p style="font-size:13px;color:#bbb">Ödemesi alınmış ama henüz kargo kodu girilmemiş siparişler:</p><table style="width:100%;border-collapse:collapse;font-size:13px">${rows}</table><div style="text-align:center;margin-top:18px">${btn('https://www.retropatch.com.tr/admin.html', 'ADMİN PANELİ')}</div>`))) out.remind = wait.length;
    }
  }
  return out;
}
