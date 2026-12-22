/** Email text in both languages. White page, one ink colour: light to print and light to load. */
export type Lang = 'ar' | 'en';
export type Mail = { subject: string; html: string; text: string; attachments?: { filename: string; content: string; content_id?: string }[]; headers?: Record<string, string>; replyTo?: string };

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const SHOP = { phone: '+965 6506 8000', email: 'sales@primekw.net' };

const APP_URL = 'https://apps.apple.com/app/id6809028470';
const BADGE = 'https://primekw.net/img/app-store-badge.png';
const INK = '#0C1830', PAPER = '#F4F1EA', MUTED = '#5d6b80';

/** Branded layout: warm paper background, one white card, navy ink, a filled button and (for order emails) the App Store invitation. */
function shell(lang: Lang, _siteUrl: string, title: string, body: string, button?: { label: string; url: string }, opts: { app?: boolean; lead?: string } = {}) {
  const rtl = lang === 'ar', ar = rtl, align = rtl ? 'right' : 'left';
  const btn = button ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:26px 0 4px"><tr><td style="background:${INK};border-radius:999px"><a href="${esc(button.url)}" style="display:inline-block;padding:14px 30px;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;letter-spacing:.2px">${esc(button.label)}</a></td></tr></table>` : '';
  const app = opts.app ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:28px;background:${PAPER};border-radius:14px"><tr><td style="padding:18px 20px;text-align:${align}">
<p style="margin:0 0 10px;font-size:14px;color:${INK}">${ar ? 'لتجربة أفضل، حمّل التطبيق من App Store.' : 'For a better experience, download the app from the App Store.'}</p>
<a href="${APP_URL}"><img src="${BADGE}" alt="App Store" height="40" style="height:40px;width:auto;border:0;display:block"></a></td></tr></table>` : '';
  return `<!doctype html><html lang="${lang}" dir="${rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:${PAPER}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PAPER}"><tr><td align="center" style="padding:28px 14px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;font-family:-apple-system,'Segoe UI',Tahoma,Arial,sans-serif;color:${INK};line-height:1.65;font-size:15px">
<tr><td style="padding:0 6px 16px;text-align:center"><img src="cid:prime-logo" alt="Prime Printing Co." width="92" height="40" style="height:40px;width:auto;border:0"></td></tr>
<tr><td style="background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #e6e1d6">
<div style="height:5px;background:${INK}"></div>
<div style="padding:30px 28px 26px;text-align:${align}">
<h1 style="font-size:23px;line-height:1.3;margin:0 0 6px;font-weight:600;color:${INK}">${esc(title)}</h1>
${opts.lead ? `<p style="margin:0 0 18px;color:${MUTED};font-size:15px">${esc(opts.lead)}</p>` : '<div style="height:12px"></div>'}
${body}${btn}${app}</div></td></tr>
<tr><td style="padding:18px 10px 0;text-align:center;color:${MUTED};font-size:12.5px">Prime Printing Co. · <span dir="ltr">${SHOP.phone}</span> · ${SHOP.email}<br><a href="https://primekw.net" style="color:${MUTED}">primekw.net</a></td></tr>
</table></td></tr></table></body></html>`;
}
const p = (s: string) => `<p style="margin:0 0 10px">${s}</p>`;

export function loginCodeMail(lang: Lang, siteUrl: string, code: string): Mail {
  const ar = lang === 'ar';
  const subject = ar ? `رمز الدخول: ${code}` : `Your sign-in code: ${code}`;
  const body = p(ar ? 'استخدم هذا الرمز لتسجيل الدخول. ينتهي خلال 10 دقائق.' : 'Use this code to sign in. It expires in 10 minutes.') + `<p style="font-size:30px;letter-spacing:6px;font-weight:700;margin:14px 0" dir="ltr">${esc(code)}</p>` + p(ar ? 'إن لم تطلب الرمز فتجاهل هذه الرسالة.' : 'If you did not ask for this code, ignore this email.');
  return { subject, html: shell(lang, siteUrl, ar ? 'رمز الدخول' : 'Sign-in code', body), text: `${ar ? 'رمز الدخول' : 'Sign-in code'}: ${code}` };
}

const ORDER: Record<string, { en: [string, string]; ar: [string, string] }> = {
  payment_received: { en: ['We received your order', 'Thank you for your order. We are working on it now.'], ar: ['استلمنا طلبك', 'شكراً لطلبك. جاري العمل عليه الآن.'] },
  proof_ready: { en: ['Your proof is ready', 'Please check it and approve it so we can start printing, or tell us what to change.'], ar: ['بروفتك جاهزة', 'يرجى مراجعتها واعتمادها لنبدأ الطباعة، أو أخبرنا بما يجب تعديله.'] },
  order_ready: { en: ['Your order is ready', 'It is ready for pick up or on its way out. We will keep you posted.'], ar: ['طلبك جاهز', 'طلبك جاهز للاستلام أو في طريقه للتوصيل. سنوافيك بأي جديد.'] },
  download_ready: { en: ['Your file is ready to download', 'Thank you for your purchase. Tap the button to download your file.'], ar: ['ملفك جاهز للتحميل', 'شكراً لشرائك. اضغط الزر لتحميل ملفك.'] },
  order_ready_pickup: { en: ['Your order is ready for pickup', 'Your order is printed and waiting for you at Prime Printing.'], ar: ['طلبك جاهز للاستلام', 'طلبك مطبوع وبانتظارك في برايم للطباعة.'] },
  order_ready_delivery: { en: ['Your order is ready for delivery', 'Your order is printed and will be on its way to you. Please keep your phone close.'], ar: ['طلبك جاهز للتوصيل', 'طلبك مطبوع وسيصلك قريباً. يرجى إبقاء هاتفك قريباً.'] },
  order_out_for_delivery: { en: ['Your order is out for delivery', 'Our driver is on the way. Please keep your phone close.'], ar: ['طلبك خرج للتوصيل', 'المندوب في الطريق إليك. يرجى إبقاء هاتفك قريباً.'] },
  order_delivered: { en: ['Your order was delivered', 'Thank you for choosing Prime Printing. We hope you love it.'], ar: ['تم تسليم طلبك', 'شكراً لاختيارك برايم للطباعة. نتمنى أن ينال إعجابك.'] },
  order_completed: { en: ['Your order is complete', 'Thank you for choosing Prime Printing. How did we do? Your feedback matters to us and takes less than a minute.'], ar: ['اكتمل طلبك', 'شكراً لاختيارك برايم للطباعة. ما رأيك بتجربتك معنا؟ رأيك يهمّنا ولن يستغرق أكثر من دقيقة.'] },
};
const SHOP_WA = '96565068000';
export const ORDER_TEMPLATES = Object.keys(ORDER);

export function orderMail(template: string, lang: Lang, siteUrl: string, o: { number: string; token: string; name: string; /** download_ready: the names of the files attached to this email */ copies?: string[]; /** the shop still waits for the design file */ needsFile?: boolean }): Mail | null {
  const t = ORDER[template]; if (!t) return null;
  const [title, line] = t[lang]; const ar = lang === 'ar';
  const file = template === 'download_ready';
  const url = `${siteUrl}/#/${file ? 'downloads' : 'track'}/${encodeURIComponent(o.number)}/${encodeURIComponent(o.token)}`;
  const card = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 4px;background:${PAPER};border-radius:14px"><tr><td style="padding:14px 18px;text-align:${ar ? 'right' : 'left'}"><span style="color:${MUTED};font-size:12.5px;letter-spacing:.4px">${ar ? 'رقم الطلب' : 'ORDER NUMBER'}</span><br><b dir="ltr" style="font-size:19px;letter-spacing:.5px">${esc(o.number)}</b></td></tr></table>`;
  const done = template === 'order_completed';
  const feedback = `https://wa.me/${SHOP_WA}?text=${encodeURIComponent(ar ? `رأيي في الطلب ${o.number}: ` : `My feedback on order ${o.number}: `)}`;
  const copy = o.copies?.length ? (ar ? 'أرفقنا نسخة من الملف بهذا البريد أيضاً. ' : 'A copy is attached to this email too. ') : '';
  const track = file
    ? p(ar ? `${copy}يمكنك كذلك تسجيل الدخول إلى حسابك بنفس البريد لتجد ملفك ضمن طلباتك.` : `${copy}You can also log in to your account with this email to find your file under your orders.`)
    : done
    ? p(ar ? 'اضغط الزر أدناه وأرسل لنا رأيك على واتساب. يمكنك أيضاً الرد على هذا البريد.' : 'Tap the button below to send us your feedback on WhatsApp, or simply reply to this email.')
    : o.needsFile
    ? p(ar ? '<b>بقي ملف التصميم:</b> ارفعه من صفحة طلبك بالزر أدناه، وتبدأ الطباعة بعد وصوله.' : '<b>We still need your design file:</b> upload it on your order page with the button below. Printing starts once it arrives.')
    : p(ar ? 'لمتابعة طلبك في أي وقت اضغط الزر أدناه.' : 'To follow your order at any time, tap the button below.');
  const body = (ar ? `<p style="margin:0 0 12px">مرحباً ${esc(o.name || '')}،</p>` : `<p style="margin:0 0 12px">Hello ${esc(o.name || '')},</p>`) + p(esc(line)) + card + `<div style="height:8px"></div>` + track;
  return { subject: `${title} · ${o.number}`, html: shell(lang, siteUrl, title, body, done ? { label: ar ? 'شاركنا رأيك' : 'Share your feedback', url: feedback } : { label: file ? (ar ? 'تحميل الملف' : 'Download your file') : ar ? 'تتبّع طلبك' : 'Track your order', url }, { app: true }), text: `${title}\n${line}\n${ar ? 'رقم الطلب' : 'Order'}: ${o.number}\n${done ? `${ar ? 'شاركنا رأيك' : 'Share your feedback'}: ${feedback}` : `${file ? (ar ? 'تحميل الملف' : 'Download your file') : ar ? 'لمتابعة الطلب' : 'Track your order'}: ${url}`}\n${ar ? 'حمّل التطبيق' : 'Get the app'}: ${APP_URL}` };
}

/** Quotes: "we got your request" and "your price is ready". */
type QuoteMail = { number: string; token: string; name: string; product: { en: string; ar: string }; qty: number; spec: { value: { en: string; ar: string } }[]; total: number | null; note: string | null; validUntil: string | null; message: string | null };
export function quoteMail(kind: 'received' | 'ready', lang: Lang, siteUrl: string, q: QuoteMail): Mail {
  const ar = lang === 'ar', ready = kind === 'ready';
  const title = ready ? (ar ? 'عرض السعر جاهز' : 'Your quote is ready') : (ar ? 'استلمنا طلب عرض السعر' : 'We received your quote request');
  const url = `${siteUrl}/#/quote/${encodeURIComponent(q.token)}`;
  const day = q.validUntil ? new Date(`${q.validUntil}T12:00:00Z`).toLocaleDateString(ar ? 'ar-KW-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  const rows = [`<b>${esc(ar ? q.product.ar : q.product.en)}</b> × <span dir="ltr">${q.qty.toLocaleString('en-US')}</span>`, esc(q.spec.map(s => (ar ? s.value.ar : s.value.en)).join(' · ')), ready && q.total != null ? `<span style="font-size:22px;font-weight:700"><span dir="ltr">${q.total.toFixed(3)}</span> ${ar ? 'د.ك' : 'KWD'}</span>` : ''].filter(Boolean);
  const card = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 14px;background:${PAPER};border-radius:14px"><tr><td style="padding:14px 18px;text-align:${ar ? 'right' : 'left'};line-height:1.8">${rows.join('<br>')}</td></tr></table>`;
  const body = p(ar ? `مرحباً ${esc(q.name)}،` : `Hello ${esc(q.name)},`) + card
    + (ready ? (q.note ? p(esc(q.note).replace(/\n/g, '<br>')) : '') + p(ar ? `افتح العرض لقبوله والدفع من الموقع مباشرة.${day ? ` السعر صالح حتى ${day}.` : ''}` : `Open the quote to accept it and pay on the site.${day ? ` The price is valid until ${day}.` : ''}`)
      : p(ar ? 'نراجع التفاصيل ونرسل لك السعر على هذا البريد. يمكنك متابعة الطلب من الزر أدناه.' : 'We are checking the details and will send the price to this email. You can follow the request with the button below.'));
  return { subject: `${title} · ${q.number}`, html: shell(lang, siteUrl, title, body, { label: ready ? (ar ? 'افتح العرض وادفع' : 'Open the quote and pay') : (ar ? 'متابعة الطلب' : 'Follow the request'), url }), text: `${title} (${q.number})\n${ar ? q.product.ar : q.product.en} × ${q.qty}${ready && q.total != null ? `\n${q.total.toFixed(3)} KWD` : ''}\n${url}` };
}
export function staffQuoteMail(siteUrl: string, q: QuoteMail & { email: string; phone: string }): Mail {
  const body = p(`<b>${esc(q.product.en)}</b> × ${q.qty.toLocaleString('en-US')}`) + (q.spec.length ? p(esc(q.spec.map(s => s.value.en).join(' · '))) : '') + (q.message ? `<div dir="auto" style="white-space:pre-wrap;margin:0 0 12px;padding:12px 16px;background:${PAPER};border-radius:12px">${esc(q.message)}</div>` : '') + p(`${esc(q.name)} · <span dir="ltr">${esc(q.phone)}</span> · ${esc(q.email)}`);
  return { subject: `Quote request ${q.number}: ${q.product.en} × ${q.qty}`.replace(/[\r\n]+/g, ' ').slice(0, 180), html: shell('en', siteUrl, `Quote request ${q.number}`, body, { label: 'Answer with a price', url: `${siteUrl}/admin/#/quotes` }), text: `Quote request ${q.number}\n${q.product.en} × ${q.qty}\n${q.message ?? ''}\n${q.name} ${q.phone} ${q.email}\n${siteUrl}/admin/#/quotes`, replyTo: q.email };
}

/** The "new order" email for the shop owner: who ordered, what, how much, how it was paid, and a link to manage it. English first, Arabic labels beside. */
type L2 = { en: string; ar: string };
const PAY_L: Record<string, L2> = { knet: { en: 'KNET', ar: 'كي نت' }, card: { en: 'Card', ar: 'بطاقة' }, deema: { en: 'Deema (4 instalments)', ar: 'ديما (4 دفعات)' }, cash: { en: 'Cash', ar: 'نقداً' }, bank_transfer: { en: 'Bank transfer', ar: 'تحويل بنكي' }, other: { en: 'Other', ar: 'أخرى' } };
const STATUS_L: Record<string, L2> = { paid: { en: 'Paid', ar: 'مدفوع' }, pending: { en: 'Awaiting payment', ar: 'بانتظار الدفع' }, failed: { en: 'Failed', ar: 'فشل الدفع' }, refunded: { en: 'Refunded', ar: 'مسترد' }, partially_refunded: { en: 'Partly refunded', ar: 'مسترد جزئياً' } };
const ART_L: Record<string, L2> = { uploaded: { en: 'Design file attached', ar: 'ملف التصميم مرفق' }, designer: { en: 'Designed online', ar: 'صُمّم أونلاين' }, later: { en: 'Customer will send the file (email or WhatsApp)', ar: 'سيرسل العميل الملف (إيميل أو واتساب)' } };

/** The owners' "new order" email: every label and value in English (left) and Arabic (right), side by side. */
export function staffOrderMail(siteUrl: string, d: { id: number; number: string; date: Date; name: string; phone: string | null; email: string | null; method: 'delivery' | 'pickup' | 'digital'; address: { en: string; ar: string } | null;
  payment: { method: string; status: string; gateway?: string | null } | null; gatewayRef: string | null; isTest?: boolean; items: { name: L2; qty: number; total: number; artwork?: string; thumb?: Buffer | null; spec: { group: L2; value: L2 }[] }[];
  subtotal: number; discount: number; coupon?: string | null; delivery: number; total: number; note: string | null; fileNames: string[]; bigFiles?: string[] }): Mail {
  const k = (n: number) => `<span dir="ltr">${n.toFixed(3)} KWD</span>`;
  const MUT = 'color:#5d6b80', LN = 'border-top:1px solid #d9e0e8';
  /** one row: English cell on the left, Arabic cell on the right */
  const bi = (en: string, ar: string, o: { bold?: boolean; muted?: boolean; size?: number } = {}) => `<tr><td style="padding:3px 0;vertical-align:top;${o.bold ? 'font-weight:700;' : ''}${o.muted ? MUT + ';' : ''}${o.size ? `font-size:${o.size}px;` : ''}">${en}</td><td dir="rtl" style="padding:3px 0 3px 12px;vertical-align:top;text-align:right;${o.bold ? 'font-weight:700;' : ''}${o.muted ? MUT + ';' : ''}${o.size ? `font-size:${o.size}px;` : ''}">${ar}</td></tr>`;
  /** English | Arabic | amount (kept on one line) */
  const tri = (en: string, ar: string, v: string, o: { bold?: boolean; muted?: boolean; size?: number } = {}) => `<tr><td style="padding:3px 0;vertical-align:top;${o.bold ? 'font-weight:700;' : ''}${o.muted ? MUT + ';' : ''}${o.size ? `font-size:${o.size}px;` : ''}">${en}</td><td dir="rtl" style="padding:3px 8px;vertical-align:top;text-align:right;${o.bold ? 'font-weight:700;' : ''}${o.muted ? MUT + ';' : ''}${o.size ? `font-size:${o.size}px;` : ''}">${ar}</td><td style="padding:3px 0;vertical-align:top;text-align:right;white-space:nowrap;${o.bold ? 'font-weight:700;' : ''}${o.size ? `font-size:${o.size}px;` : ''}">${v}</td></tr>`;
  const table = (rows: string, top = 16) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px;margin-top:${top}px">${rows}</table>`;
  const head = (en: string, ar: string) => bi(`<b>${en}</b>`, `<b>${ar}</b>`, { size: 13 });
  const test = d.isTest || d.payment?.gateway === 'test';
  const pm = test ? { en: 'Test order, no payment', ar: 'طلب تجريبي بدون دفع' } : PAY_L[d.payment?.method ?? ''] ?? { en: d.payment?.method ?? '-', ar: d.payment?.method ?? '-' };
  const ps = STATUS_L[d.payment?.status ?? ''] ?? { en: '-', ar: '-' };
  const date = d.date.toLocaleDateString('en-GB', { timeZone: 'Asia/Kuwait', day: '2-digit', month: 'short', year: 'numeric' });
  const items = d.items.map((i, n) => {
    const specs = i.spec.map(s => bi(`${esc(s.group.en || 'Option')}: ${esc(s.value.en)}`, `${esc(s.group.ar || s.group.en || 'الخيار')}: ${esc(s.value.ar || s.value.en)}`, { muted: true })).join('');
    const art = i.artwork && ART_L[i.artwork] ? bi(esc(ART_L[i.artwork]!.en), esc(ART_L[i.artwork]!.ar), { muted: true }) : '';
    const pic = i.thumb ? `<tr><td colspan="2" style="padding:2px 0 6px"><img src="cid:item-${n}" alt="" width="64" height="64" style="width:64px;height:64px;border-radius:10px;border:1px solid #e6e1d6;display:block"></td></tr>` : '';
    return `<tr><td colspan="2" style="padding:12px 0 0;${LN}"></td></tr>${pic}${bi(`<b>${esc(i.name.en)}</b>`, `<b>${esc(i.name.ar || i.name.en)}</b>`)}${bi(`Quantity: ${i.qty} · ${k(i.total)}`, `الكمية: ${i.qty}`, { muted: true })}${specs}${art}`;
  }).join('');
  const where = d.method === 'pickup' ? { en: 'Pick up from Prime Printing', ar: 'استلام من المطبعة' } : d.method === 'digital' ? { en: 'Digital download', ar: 'تحميل رقمي' } : { en: esc(d.address?.en ?? ''), ar: esc(d.address?.ar ?? '') };
  const files = d.fileNames.length ? { en: `Attached: invoice and design file${d.fileNames.length > 1 ? 's' : ''} (${esc(d.fileNames.join(', '))})`, ar: `مرفق: الفاتورة وملف التصميم (${esc(d.fileNames.join('، '))})` }
    : { en: 'Attached: invoice. No design file uploaded yet.', ar: 'مرفق: الفاتورة. لم يُرفع ملف تصميم بعد.' };
  const url = `${siteUrl}/admin/#/orders/${d.id}`;
  const body = `${test ? `<div style="margin:0 0 14px;padding:8px 12px;border:1px dashed #3F6F96;border-radius:10px;background:#EAF1F6">${table(bi('<b>TEST ORDER</b> · no payment taken', '<b>طلب تجريبي</b> · بدون دفع'), 0)}</div>` : ''}
${table(bi(`From <b>${esc(d.name)}</b>`, `من <b>${esc(d.name)}</b>`), 0)}
${table(head('Items', 'المنتجات') + items)}
${table(`<tr><td colspan="3" style="padding:6px 0 0;${LN}"></td></tr>${tri('Subtotal', 'المجموع', k(d.subtotal))}${d.discount > 0 ? tri(d.coupon ? `Discount (${esc(d.coupon)})` : 'Discount', d.coupon ? `الخصم (${esc(d.coupon)})` : 'الخصم', `-${k(d.discount)}`) : ''}${tri('Delivery', 'التوصيل', k(d.delivery))}${tri('Total', 'الإجمالي', k(d.total), { bold: true, size: 16 })}`, 10)}
${table(head('Payment', 'الدفع') + bi(`${esc(pm.en)} · ${esc(ps.en)}`, `${esc(pm.ar)} · ${esc(ps.ar)}`) + (d.gatewayRef ? bi(`<span dir="ltr">${esc(d.gatewayRef)}</span>`, '', { muted: true }) : ''))}
${table(head(d.method === 'delivery' ? 'Deliver to' : 'Delivery', d.method === 'delivery' ? 'التوصيل إلى' : 'التسليم') + bi(where.en, where.ar))}
${table(head('Customer', 'العميل') + bi(esc(d.name), esc(d.name)) + (d.phone ? bi(`<a href="tel:${esc(d.phone)}" style="color:#0C1830" dir="ltr">${esc(d.phone)}</a>`, '') : '') + (d.email ? bi(esc(d.email), '') : ''))}
${d.note ? table(head('Customer note', 'ملاحظة العميل') + bi(esc(d.note), esc(d.note))) : ''}
${table(bi(files.en, files.ar, { muted: true }) + (d.bigFiles?.length ? bi(`Too large to attach, download from the order page: ${esc(d.bigFiles.join(', '))}`, `ملفات كبيرة لا تُرفق، حمّلها من صفحة الطلب: ${esc(d.bigFiles.join('، '))}`, { muted: true }) : ''))}`;
  const subject = `${test ? 'TEST · ' : ''}New order · طلب جديد: ${d.number} · ${d.total.toFixed(3)} KWD`;
  const pics = d.items.flatMap((i, n) => (i.thumb ? [{ filename: `item-${n + 1}.jpg`, content: i.thumb.toString('base64'), content_id: `item-${n}` }] : []));
  return { attachments: pics, subject, html: shell('en', siteUrl, 'New order · طلب جديد', body, { label: 'Manage the order · إدارة الطلب', url }, { lead: `${d.number} · ${date}` }), text: `New order · طلب جديد ${d.number} - ${d.name}\nTotal · الإجمالي ${d.total.toFixed(3)} KWD\n${url}` };
}

/**
 * "Our new website is live" announcement for past customers: Arabic first, then English, one email.
 * The discount code is shown as text and as a link that applies it on the website; the picture (if any) is a bonus,
 * since many email apps hide images until the reader allows them.
 */
export function newSiteMail(d: { name: string | null; code: string; percent: number; until: string; siteUrl: string; unsubscribe: string; imageUrl?: string | null }): Mail {
  const site = d.siteUrl.replace(/\/$/, '');
  const codeUrl = `${site}/?code=${encodeURIComponent(d.code)}`;
  const first = (d.name ?? '').trim().split(/\s+/)[0] ?? '';
  const pct = `${d.percent}%`, pctAr = `${d.percent.toLocaleString('ar-EG')}٪`;
  const untilAr = new Date(`${d.until}T00:00:00Z`).toLocaleDateString('ar-KW-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const untilEn = new Date(`${d.until}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const button = (label: string, url: string) => `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:18px auto 4px"><tr><td style="background:${INK};border-radius:999px"><a href="${esc(url)}" style="display:inline-block;padding:13px 28px;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px">${esc(label)}</a></td></tr></table>`;
  const codeBox = (label: string, note: string, cta: string, rtl: boolean) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0 6px;background:${PAPER};border-radius:16px;border:1px dashed #c9c1b1"><tr><td style="padding:20px 18px;text-align:center" dir="${rtl ? 'rtl' : 'ltr'}">
<p style="margin:0 0 6px;font-size:15px;color:${INK};font-weight:600">${esc(label)}</p>
<a href="${esc(codeUrl)}" style="display:inline-block;margin:4px 0 8px;padding:10px 22px;border:2px solid ${INK};border-radius:12px;color:${INK};text-decoration:none;font-size:24px;font-weight:700;letter-spacing:2px" dir="ltr">${esc(d.code)}</a>
<p style="margin:0;font-size:13px;color:${MUTED}">${esc(note)}</p>${button(cta, codeUrl)}</td></tr></table>`;
  const badge = `<p style="margin:16px 0 0;text-align:center"><a href="${APP_URL}"><img src="${BADGE}" alt="App Store" height="42" style="height:42px;width:auto;border:0;display:inline-block"></a></p>`;
  const section = (rtl: boolean, title: string, hello: string, lines: string[], offer: [string, string, string], shop: string, app: string) => `<div dir="${rtl ? 'rtl' : 'ltr'}" style="text-align:${rtl ? 'right' : 'left'}">
<h1 style="font-size:22px;line-height:1.35;margin:0 0 10px;font-weight:700;color:${INK}">${esc(title)}</h1>
<p style="margin:0 0 10px">${esc(hello)}</p>${lines.map(l => `<p style="margin:0 0 10px">${esc(l)}</p>`).join('')}
${codeBox(offer[0], offer[1], offer[2], rtl)}
<div style="text-align:center">${button(shop, site)}</div>
<p style="margin:14px 0 0;text-align:center;font-size:14px;color:${INK}">${esc(app)}</p>${badge}</div>`;
  const ar = section(true, 'موقع برايم الجديد صار جاهزاً', first ? `مرحباً ${first}،` : 'مرحباً،',
    ['أطلقنا موقع برايم للطباعة بحلّة جديدة: اطلب بسهولة أكبر، ارفع ملفك أو صمّم طلبك أونلاين، وتابع طلبك خطوة بخطوة حتى يصلك.', 'وحمّل تطبيق برايم لتطلب من جوالك في أي وقت.'],
    [`خصم ${pctAr} على أول طلب`, `اضغط على الكود ليُطبَّق تلقائياً في الموقع. لمرة واحدة لكل عميل، حتى ${untilAr}.`, 'استخدم الخصم الآن'],
    'زُر الموقع', 'حمّل تطبيق برايم من App Store');
  const en = section(false, 'The new Prime website is live', first ? `Hello ${first},` : 'Hello,',
    ['We have relaunched Prime Printing with a fresh new look: order more easily, upload your file or design online, and follow your order step by step until it reaches you.', 'Download the Prime app to order from your phone anytime.'],
    [`${pct} off your first order`, `Tap the code and it is applied on the website automatically. Once per customer, until ${untilEn}.`, 'Use my discount'],
    'Visit the website', 'Get the Prime app on the App Store');
  const hero = d.imageUrl ? `<tr><td style="padding:0 0 14px"><a href="${esc(codeUrl)}"><img src="${esc(d.imageUrl)}" alt="${esc(`خصم ${pctAr} · ${pct} off · ${d.code}`)}" width="560" style="width:100%;max-width:560px;height:auto;border:0;border-radius:18px;display:block"></a></td></tr>` : '';
  const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:${PAPER}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PAPER}"><tr><td align="center" style="padding:28px 14px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;font-family:-apple-system,'Segoe UI',Tahoma,Arial,sans-serif;color:${INK};line-height:1.7;font-size:15px">
<tr><td style="padding:0 6px 16px;text-align:center"><img src="cid:prime-logo" alt="Prime Printing Co." width="92" height="40" style="height:40px;width:auto;border:0"></td></tr>
${hero}
<tr><td style="background:#ffffff;border-radius:20px;border:1px solid #e6e1d6;overflow:hidden"><div style="height:5px;background:${INK}"></div>
<div style="padding:28px 26px">${ar}<div style="height:1px;background:#e6e1d6;margin:28px 0"></div>${en}</div></td></tr>
<tr><td style="padding:18px 10px 0;text-align:center;color:${MUTED};font-size:12.5px;line-height:1.7">Prime Printing Co. · <span dir="ltr">${SHOP.phone}</span> · ${SHOP.email}<br><a href="${esc(site)}" style="color:${MUTED}">primekw.net</a><br>
<a href="${esc(d.unsubscribe)}" style="color:${MUTED}">إلغاء الاشتراك في رسائل العروض · Unsubscribe from offers</a></td></tr>
</table></td></tr></table></body></html>`;
  const text = [`موقع برايم الجديد صار جاهزاً`, `خصم ${pctAr} على أول طلب بالكود ${d.code} (لمرة واحدة، حتى ${untilAr}): ${codeUrl}`, `الموقع: ${site}`, `تطبيق برايم: ${APP_URL}`, '',
    'The new Prime website is live', `${pct} off your first order with code ${d.code} (once per customer, until ${untilEn}): ${codeUrl}`, `Website: ${site}`, `Prime app: ${APP_URL}`, '',
    `إلغاء الاشتراك · Unsubscribe: ${d.unsubscribe}`].join('\n');
  return { subject: `موقع برايم الجديد + خصم ${pctAr} · New Prime website + ${pct} off`, html, text,
    headers: { 'List-Unsubscribe': `<${d.unsubscribe}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } };
}
