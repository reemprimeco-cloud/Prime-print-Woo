/** Email text in both languages. White page, one ink colour: light to print and light to load. */
export type Lang = 'ar' | 'en';
export type Mail = { subject: string; html: string; text: string; attachments?: { filename: string; content: string }[] };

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
  order_out_for_delivery: { en: ['Your order is out for delivery', 'Our driver is on the way. Please keep your phone close.'], ar: ['طلبك خرج للتوصيل', 'المندوب في الطريق إليك. يرجى إبقاء هاتفك قريباً.'] },
  order_delivered: { en: ['Your order was delivered', 'Thank you for choosing Prime Printing. We hope you love it.'], ar: ['تم تسليم طلبك', 'شكراً لاختيارك برايم للطباعة. نتمنى أن ينال إعجابك.'] },
};
export const ORDER_TEMPLATES = Object.keys(ORDER);

export function orderMail(template: string, lang: Lang, siteUrl: string, o: { number: string; token: string; name: string }): Mail | null {
  const t = ORDER[template]; if (!t) return null;
  const [title, line] = t[lang]; const ar = lang === 'ar';
  const url = `${siteUrl}/#/track/${encodeURIComponent(o.number)}/${encodeURIComponent(o.token)}`;
  const card = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 4px;background:${PAPER};border-radius:14px"><tr><td style="padding:14px 18px;text-align:${ar ? 'right' : 'left'}"><span style="color:${MUTED};font-size:12.5px;letter-spacing:.4px">${ar ? 'رقم الطلب' : 'ORDER NUMBER'}</span><br><b dir="ltr" style="font-size:19px;letter-spacing:.5px">${esc(o.number)}</b></td></tr></table>`;
  const track = p(ar ? 'لمتابعة طلبك في أي وقت اضغط الزر أدناه.' : 'To follow your order at any time, tap the button below.');
  const body = (ar ? `<p style="margin:0 0 12px">مرحباً ${esc(o.name || '')}،</p>` : `<p style="margin:0 0 12px">Hello ${esc(o.name || '')},</p>`) + p(esc(line)) + card + `<div style="height:8px"></div>` + track;
  return { subject: `${title} · ${o.number}`, html: shell(lang, siteUrl, title, body, { label: ar ? 'تتبّع طلبك' : 'Track your order', url }, { app: true }), text: `${title}\n${line}\n${ar ? 'رقم الطلب' : 'Order'}: ${o.number}\n${ar ? 'لمتابعة الطلب' : 'Track your order'}: ${url}\n${ar ? 'حمّل التطبيق' : 'Get the app'}: ${APP_URL}` };
}

/** The "new order" email for the shop owner: who ordered, what, how much, how it was paid, and a link to manage it. English first, Arabic labels beside. */
export function staffOrderMail(siteUrl: string, d: { id: number; number: string; date: Date; name: string; phone: string | null; email: string | null; method: 'delivery' | 'pickup' | 'digital'; address: { en: string; ar: string } | null;
  payment: { method: string; status: string } | null; gatewayRef: string | null; items: { name: { en: string; ar: string }; qty: number; total: number; spec: { group: { en: string; ar: string }; value: { en: string; ar: string } }[] }[];
  subtotal: number; discount: number; delivery: number; total: number; note: string | null; fileNames: string[]; bigFiles?: string[] }): Mail {
  const k = (n: number) => `${n.toFixed(3)} KWD`;
  const pay = d.payment ? `${({ knet: 'KNET', card: 'Card', deema: 'Deema' } as Record<string, string>)[d.payment.method] ?? d.payment.method} · ${d.payment.status.toUpperCase()}` : '-';
  const row = (a: string, b: string, bold = false) => `<tr><td style="padding:6px 0;${bold ? 'font-weight:700;' : ''}">${a}</td><td style="padding:6px 0;text-align:right;${bold ? 'font-weight:700;' : ''}">${b}</td></tr>`;
  const items = d.items.map(i => `<tr><td style="padding:10px 0;border-top:1px solid #d9e0e8;vertical-align:top"><b>${esc(i.name.en)}</b>${i.name.ar && i.name.ar !== i.name.en ? `<br><span dir="rtl">${esc(i.name.ar)}</span>` : ''}${i.spec.map(s => `<br><span style="color:#5d6b80">${esc(s.group.en || 'Option')}: ${esc(s.value.en)}${s.value.ar && s.value.ar !== s.value.en ? ` · <span dir="rtl">${esc(s.value.ar)}</span>` : ''}</span>`).join('')}</td>
<td style="padding:10px 12px;border-top:1px solid #d9e0e8;vertical-align:top;white-space:nowrap">× ${i.qty}</td><td style="padding:10px 0;border-top:1px solid #d9e0e8;vertical-align:top;text-align:right;white-space:nowrap">${k(i.total)}</td></tr>`).join('');
  const where = d.method === 'pickup' ? 'Pick up from Prime Printing · استلام من المطبعة' : d.method === 'digital' ? 'Digital download · تحميل رقمي' : `${esc(d.address?.en ?? '')}<br><span dir="rtl">${esc(d.address?.ar ?? '')}</span>`;
  const url = `${siteUrl}/admin/#/orders/${d.id}`;
  const body = `<p style="margin:0 0 10px">You have received a new order from <b>${esc(d.name)}</b>.<br><span dir="rtl">وصلك طلب جديد من ${esc(d.name)}</span></p>
<p style="margin:0 0 14px;color:#5d6b80">${esc(d.number)} · ${esc(d.date.toLocaleDateString('en-GB', { timeZone: 'Asia/Kuwait', day: '2-digit', month: 'short', year: 'numeric' }))}</p>
<table style="width:100%;border-collapse:collapse;font-size:14px">${items}</table>
<table style="width:100%;border-collapse:collapse;font-size:14px;margin-top:8px">${row('Subtotal · المجموع', k(d.subtotal))}${d.discount > 0 ? row('Discount · الخصم', `-${k(d.discount)}`) : ''}${row('Delivery · التوصيل', k(d.delivery))}${row('Total · الإجمالي', k(d.total), true)}</table>
<p style="margin:18px 0 4px"><b>Payment · الدفع</b><br>${esc(pay)}${d.gatewayRef ? `<br><span style="color:#5d6b80">${esc(d.gatewayRef)}</span>` : ''}</p>
<p style="margin:14px 0 4px"><b>${d.method === 'delivery' ? 'Deliver to · التوصيل إلى' : 'Delivery · التسليم'}</b><br>${where}</p>
<p style="margin:14px 0 4px"><b>Customer · العميل</b><br>${esc(d.name)}${d.phone ? `<br><a href="tel:${esc(d.phone)}" style="color:#0C1830">${esc(d.phone)}</a>` : ''}${d.email ? `<br>${esc(d.email)}` : ''}</p>
${d.note ? `<p style="margin:14px 0 4px"><b>Customer note · ملاحظة العميل</b><br>${esc(d.note)}</p>` : ''}
<p style="margin:14px 0 4px;color:#5d6b80">${d.fileNames.length ? `Attached: invoice PDF and the customer's design file${d.fileNames.length > 1 ? 's' : ''} (${esc(d.fileNames.join(', '))}).` : d.bigFiles?.length ? 'Attached: invoice PDF.' : 'Attached: invoice PDF. The customer has not uploaded a design file yet.'}</p>
${d.bigFiles?.length ? `<p style="margin:4px 0;color:#5d6b80">Too large to attach, download from the order page: ${esc(d.bigFiles.join(', '))}<br><span dir="rtl">ملفات كبيرة لا تُرفق بالبريد، حمّليها من صفحة الطلب.</span></p>` : ''}`;
  return { subject: `New order: ${d.number} · ${k(d.total)}`, html: shell('en', siteUrl, `New order: ${d.number}`, body, { label: 'Manage the order', url }), text: `New order ${d.number} from ${d.name}\nTotal ${k(d.total)}\n${url}` };
}
