/** Email text in both languages. White page, one ink colour: light to print and light to load. */
export type Lang = 'ar' | 'en';
export type Mail = { subject: string; html: string; text: string; attachments?: { filename: string; content: string }[] };

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const SHOP = { phone: '+965 6506 8000', email: 'sales@primekw.net' };

function shell(lang: Lang, _siteUrl: string, title: string, body: string, button?: { label: string; url: string }) {
  const rtl = lang === 'ar';
  const btn = button ? `<p style="margin:24px 0"><a href="${esc(button.url)}" style="display:inline-block;border:1.5px solid #0C1830;border-radius:8px;padding:11px 22px;color:#0C1830;text-decoration:none;font-weight:600">${esc(button.label)}</a></p>` : '';
  return `<!doctype html><html lang="${lang}" dir="${rtl ? 'rtl' : 'ltr'}"><body style="margin:0;background:#ffffff"><div style="max-width:560px;margin:0 auto;padding:28px 20px;font-family:-apple-system,Segoe UI,Tahoma,Arial,sans-serif;color:#0C1830;line-height:1.6;font-size:15px">
<img src="cid:prime-logo" alt="Prime Printing Co." width="78" height="34" style="height:34px;width:auto;margin-bottom:18px">
<h1 style="font-size:20px;margin:0 0 12px;border-bottom:1.5px solid #0C1830;padding-bottom:12px">${esc(title)}</h1>${body}${btn}
<p style="margin-top:28px;border-top:1px solid #d9e0e8;padding-top:12px;color:#5d6b80;font-size:12.5px">Prime Printing Co. · ${SHOP.phone} · ${SHOP.email}</p></div></body></html>`;
}
const p = (s: string) => `<p style="margin:0 0 10px">${s}</p>`;

export function loginCodeMail(lang: Lang, siteUrl: string, code: string): Mail {
  const ar = lang === 'ar';
  const subject = ar ? `رمز الدخول: ${code}` : `Your sign-in code: ${code}`;
  const body = p(ar ? 'استخدم هذا الرمز لتسجيل الدخول. ينتهي خلال 10 دقائق.' : 'Use this code to sign in. It expires in 10 minutes.') + `<p style="font-size:30px;letter-spacing:6px;font-weight:700;margin:14px 0" dir="ltr">${esc(code)}</p>` + p(ar ? 'إن لم تطلب الرمز فتجاهل هذه الرسالة.' : 'If you did not ask for this code, ignore this email.');
  return { subject, html: shell(lang, siteUrl, ar ? 'رمز الدخول' : 'Sign-in code', body), text: `${ar ? 'رمز الدخول' : 'Sign-in code'}: ${code}` };
}

const ORDER: Record<string, { en: [string, string]; ar: [string, string] }> = {
  payment_received: { en: ['We received your payment', 'Thank you. Your order is confirmed and we are starting on it.'], ar: ['استلمنا دفعتك', 'شكراً لك. تم تأكيد طلبك ونبدأ العمل عليه.'] },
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
  const body = p(ar ? `مرحباً ${esc(o.name || '')}،` : `Hello ${esc(o.name || '')},`) + p(esc(line)) + p(`${ar ? 'رقم الطلب' : 'Order'}: <b dir="ltr">${esc(o.number)}</b>`);
  return { subject: `${title} · ${o.number}`, html: shell(lang, siteUrl, title, body, { label: ar ? 'تتبّع طلبك' : 'Track your order', url }), text: `${title}\n${line}\n${o.number}\n${url}` };
}

/** The "new order" email for the shop owner: who ordered, what, how much, how it was paid, and a link to manage it. English first, Arabic labels beside. */
export function staffOrderMail(siteUrl: string, d: { id: number; number: string; date: Date; name: string; phone: string | null; email: string | null; method: 'delivery' | 'pickup' | 'digital'; address: { en: string; ar: string } | null;
  payment: { method: string; status: string } | null; gatewayRef: string | null; items: { name: { en: string; ar: string }; qty: number; total: number; spec: { group: { en: string; ar: string }; value: { en: string; ar: string } }[] }[];
  subtotal: number; discount: number; delivery: number; total: number; note: string | null; fileNames: string[] }): Mail {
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
<p style="margin:14px 0 4px;color:#5d6b80">${d.fileNames.length ? `Attached: invoice PDF and the customer's design file${d.fileNames.length > 1 ? 's' : ''} (${esc(d.fileNames.join(', '))}).` : 'Attached: invoice PDF. The customer has not uploaded a design file yet.'}</p>`;
  return { subject: `New order: ${d.number} · ${k(d.total)}`, html: shell('en', siteUrl, `New order: ${d.number}`, body, { label: 'Manage the order', url }), text: `New order ${d.number} from ${d.name}\nTotal ${k(d.total)}\n${url}` };
}
