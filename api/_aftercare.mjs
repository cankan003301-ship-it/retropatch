// api/_aftercare.mjs — Günlük (cron-cleanup içinden): teslim sonrası yorum isteği, kargo gecikme bildirimi,
// kargoya verilmeyi bekleyen siparişler için admin hatırlatması. Ayarlar: settings/aftercare (admin'den açılıp kapanır).
import { siteStatus } from './_sitestatus.mjs';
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
  return shell('Yamanız nasıl duruyor? 📸', `<p style="font-size:14px;line-height:1.7;color:#bbb">Merhaba <b style="color:#e8e8e8">${esc(name)}</b>,<br><b style="color:#c8a96e">#${esc(code)}</b> numaralı siparişiniz birkaç gün önce elinize ulaştı. Umarız yamalarınızı beğenmişsinizdir!</p>
<p style="font-size:14px;line-height:1.7;color:#bbb">Yamanızı taktığınız ceketin, çantanın ya da şapkanın <b style="color:#e8e8e8">bir fotoğrafını</b> bizimle paylaşır mısınız? Sitemizdeki <b style="color:#c8a96e">"Müşterilerimizden"</b> bölümünde adınızın baş harfiyle yer alsın. Birkaç kelimelik yorumunuz da bizim gibi küçük bir işletme için çok değerli.</p>
<div style="text-align:center;margin:20px 0">${btn('https://www.retropatch.com.tr/?foto=1#rpGallerySection', '📸 FOTOĞRAFINI PAYLAŞ')}${btn('https://www.retropatch.com.tr/hesap.html#orders', 'YORUM YAP')}${gUrl ? btn(esc(gUrl), 'GOOGLE\'DA DEĞERLENDİR') : ''}</div>
<p style="font-size:12px;color:#777">Bir sorun varsa yanıtlamanız yeterli; hemen ilgileniriz.</p>`);
}
const TRACK_URL_AC = { mng: 'https://kargotakip.dhlecommerce.com.tr?takipNo={kod}', hepsijet: 'https://www.hepsijet.com/gonderi-takibi/{kod}', aras: 'https://kargotakip.araskargo.com.tr/mainpage.aspx?code={kod}', yurtici: 'https://www.yurticikargo.com/tr/online-islemler/gonderi-sorgula?code={kod}', ptt: 'https://gonderitakip.ptt.gov.tr/Track/Verify?q={kod}', surat: 'https://www.suratkargo.com.tr/KargoTakip/?kargotakipno={kod}' };
export function delayMail(name, code, track, url) {
  return shell('Kargonuz biraz gecikti, takipteyiz 🚚', `<p style="font-size:14px;line-height:1.7;color:#bbb">Merhaba <b style="color:#e8e8e8">${esc(name)}</b>,<br><b style="color:#c8a96e">#${esc(code)}</b> numaralı siparişiniz kargoda ama teslimat beklediğimizden uzun sürüyor. Kargo firmasıyla takip ediyoruz.</p>
<p style="font-size:14px;line-height:1.7;color:#bbb">Takip numaranız: <b style="color:#c8a96e;letter-spacing:2px">${esc(track)}</b></p>
<div style="text-align:center;margin:20px 0">${btn(esc(url || ('https://kargotakip.dhlecommerce.com.tr?takipNo=' + encodeURIComponent(track))), 'KARGOYU TAKİP ET')}</div>
<p style="font-size:12px;color:#777">Sorunuz olursa bu e-postayı yanıtlayabilir ya da WhatsApp'tan yazabilirsiniz.</p>`);
}

export function proofRemindMail(name, code) {
  return shell('Tasarımınız onayınızı bekliyor 🎨', `<p style="font-size:14px;line-height:1.7;color:#bbb">Merhaba <b style="color:#e8e8e8">${esc(name)}</b>,<br><b style="color:#c8a96e">#${esc(code)}</b> numaralı özel siparişinizin tasarımını birkaç gün önce gönderdik. Onayınız gelince üretime geçebiliyoruz.</p>
<p style="font-size:14px;line-height:1.7;color:#bbb">Tasarımı Hesabım sayfasından görüp tek tıkla onaylayabilir ya da değişiklik isteyebilirsiniz.</p>
<div style="text-align:center;margin:20px 0">${btn('https://www.retropatch.com.tr/hesap.html#orders', 'TASARIMI GÖR')}</div>
<p style="font-size:12px;color:#777">Sorunuz varsa bu e-postayı yanıtlayabilir ya da WhatsApp'tan yazabilirsiniz.</p>`);
}
export function payRemindMail(name, code, total, catalog) {
  return shell('Siparişiniz ödemenizi bekliyor 💳', `<p style="font-size:14px;line-height:1.7;color:#bbb">Merhaba <b style="color:#e8e8e8">${esc(name)}</b>,<br><b style="color:#c8a96e">#${esc(code)}</b> numaralı özel siparişinizin tasarımı onaylandı; ödemeniz alınınca hemen üretime başlayacağız.</p>
<p style="font-size:14px;line-height:1.7;color:#bbb">Ödenecek tutar: <b style="color:#c8a96e">₺${esc(Number(total || 0).toLocaleString('tr-TR'))}</b></p>
<div style="text-align:center;margin:20px 0">${btn('https://www.retropatch.com.tr/hesap.html#orders', 'ÖDEMEYİ YAP')}</div>
<p style="font-size:12px;color:#777">${catalog ? 'Havale/EFT ile ödeyebilirsiniz.' : 'Kartla ya da havale/EFT ile ödeyebilirsiniz.'} Sorunuz varsa bu e-postayı yanıtlayabilirsiniz.</p>`);
}
export function reorderMail(name, coupon, pct, days, catalog) {
  return shell('Yeni yamalara ne dersiniz? 🧵', `<p style="font-size:14px;line-height:1.7;color:#bbb">Merhaba <b style="color:#e8e8e8">${esc(name)}</b>,<br>Bir süre önce bizden sipariş vermiştiniz, umarız yamalarınızı keyifle kullanıyorsunuzdur!</p>
<p style="font-size:14px;line-height:1.7;color:#bbb">Bir sonraki siparişiniz için size özel <b style="color:#c8a96e">%${esc(pct)} indirim</b> kodu hazırladık:</p>
<div style="text-align:center;margin:18px 0;padding:16px;border:1px dashed #c8a96e;font-size:24px;font-weight:900;letter-spacing:4px;color:#c8a96e">${esc(coupon)}</div>
<p style="font-size:12px;color:#888;text-align:center">Kod tek kullanımlıktır, ${esc(days)} gün geçerlidir. ${catalog ? 'Siparişinizi WhatsApp\'tan verirken bu kodu belirtmeniz yeterli.' : 'Sepette "Kupon kodu" alanına yazmanız yeterli.'}</p>
<div style="text-align:center;margin:20px 0">${btn('https://www.retropatch.com.tr/', 'ALIŞVERİŞE BAŞLA')}</div>
<p style="font-size:11px;color:#777;text-align:center">Bu e-postayı kampanya iletilerine onay verdiğiniz için aldınız. Almak istemiyorsanız <a href="https://www.retropatch.com.tr/hesap.html#profile" style="color:#999">Hesabım → Bildirim tercihleri</a>'nden kapatabilir ya da bu e-postayı “RET” yazarak yanıtlayabilirsiniz.</p>`);
}

export async function aftercareCron(db, FieldValue) {
  const cfg = (await db.collection('settings').doc('aftercare').get()).data() || {};
  const out = { review: 0, delay: 0, remind: 0 }, now = Date.now();
  const catalog = (await siteStatus(db)).catalog;   // katalog modu: e-postalarda kart/sepet yerine WhatsApp
  const reviewDays = Number(cfg.reviewDays) || 3, delayDays = Number(cfg.delayDays) || 5;

  if (cfg.reviewOn) {
    const s = await db.collection('orders').where('status', '==', 'tamamlandı').get();
    for (const d of s.docs) {
      const o = d.data(), t = ms(o.cargo && o.cargo.deliveredAt);
      if (o.reviewAsked || !o.userEmail || !t || now - t < reviewDays * DAY || now - t > (reviewDays + 7) * DAY) continue;
      const ok = await sendMail(o.userEmail, `Yamanız nasıl duruyor? 📸 — #${o.orderCode || ''}`, reviewMail(o.userName || (o.address && o.address.name) || 'Müşterimiz', o.orderCode || d.id, cfg.googleReviewUrl || ''));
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
      const ok = await sendMail(o.userEmail, `Kargonuz biraz gecikti — #${o.orderCode || ''}`, delayMail(o.userName || (o.address && o.address.name) || 'Müşterimiz', o.orderCode || d.id, c.trackingCode, c.trackUrl || (TRACK_URL_AC[c.company] || '').replace('{kod}', encodeURIComponent(c.trackingCode))));
      upd['cargo.delayMailed'] = ok ? FieldValue.serverTimestamp() : 'hata'; if (ok) out.delay++;
    }
    if (Object.keys(upd).length) await d.ref.update(upd);
  }
  // Özel sipariş: tasarım onayı / ödeme hatırlatması (her biri sipariş+tur başına bir kez)
  if (cfg.customRemindOn) {
    const nm = o => o.userName || (o.address && o.address.name) || 'Müşterimiz';
    const sp = await db.collection('orders').where('proof.status', '==', 'pending').get();
    for (const d of sp.docs) {
      const o = d.data(), p = o.proof || {}, t = ms(p.sentAt), key = String(p.round || 1);
      if (o.orderSource !== 'form' || !o.userEmail || ['iptal', 'iade'].includes(o.status) || !t || now - t < 3 * DAY || now - t > 30 * DAY || (o.proofReminded || {})[key]) continue;
      const ok = await sendMail(o.userEmail, `Tasarımınız onayınızı bekliyor — #${o.orderCode || ''}`, proofRemindMail(nm(o), o.orderCode || d.id));
      await d.ref.update({ ['proofReminded.' + key]: ok ? FieldValue.serverTimestamp() : 'hata' }); if (ok) out.proofRemind = (out.proofRemind || 0) + 1;
    }
    const cp = await db.collection('orders').where('cpay.status', '==', 'awaiting').get();
    for (const d of cp.docs) {
      const o = d.data(), c = o.cpay || {}, ps = (o.payment || {}).status, t = ms(c.at);
      if (!o.userEmail || ['iptal', 'iade'].includes(o.status) || ps === 'paid' || ps === 'awaiting_transfer' || !t || now - t < 3 * DAY || now - t > 30 * DAY || c.reminded) continue;
      const ok = await sendMail(o.userEmail, `Siparişiniz ödemenizi bekliyor — #${o.orderCode || ''}`, payRemindMail(nm(o), o.orderCode || d.id, c.total, catalog));
      await d.ref.update({ 'cpay.reminded': ok ? FieldValue.serverTimestamp() : 'hata' }); if (ok) out.payRemind = (out.payRemind || 0) + 1;
    }
  }
  // Tekrar sipariş: teslimden X gün sonra kişiye özel, tek kullanımlık indirim kodu
  if (cfg.reorderOn) {
    const pct = Math.min(50, Math.max(1, Number(cfg.reorderPct) || 10)), after = Number(cfg.reorderDays) || 30, valid = 30;
    const s = await db.collection('orders').where('status', '==', 'tamamlandı').get();
    const seen = new Set();
    for (const d of s.docs) {
      const o = d.data(), t = ms(o.cargo && o.cargo.deliveredAt), mail = String(o.userEmail || '').toLowerCase();
      if (o.reorderMailed || !mail || !t || now - t < after * DAY || now - t > (after + 14) * DAY || seen.has(mail)) continue;
      seen.add(mail);
      // Ticari ileti: yalnızca kampanya e-postasına onay vermiş üyelere
      let okMail = false;
      try { if (o.userId && !['guest', 'whatsapp'].includes(o.userId)) { const u = await db.collection('users').doc(o.userId).get(); okMail = !!(u.exists && u.data().notify && u.data().notify.campEmail === true); } } catch (e) {}
      if (!okMail) continue;
      const code = 'TEKRAR-' + Math.random().toString(36).slice(2, 7).toUpperCase();
      const exp = new Date(now + valid * DAY).toISOString().slice(0, 10);
      await db.collection('coupons').doc(code).set({ type: 'percent', value: pct, limit: 1, used: 0, active: true, public: false, expiry: exp, desc: 'Tekrar sipariş indirimi (' + (o.orderCode || '') + ')', auto: false, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), reorderFor: o.orderCode || d.id });
      const ok = await sendMail(o.userEmail, `Size özel %${pct} indirim 🧵`, reorderMail(o.userName || (o.address && o.address.name) || 'Müşterimiz', code, pct, valid, catalog));
      await d.ref.update({ reorderMailed: ok ? code : 'hata' }); if (ok) out.reorder = (out.reorder || 0) + 1;
    }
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
