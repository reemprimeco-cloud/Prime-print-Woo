/**
 * Review-request email for Prime Printing Co.
 *
 * Email clients strip forms and scripts, so the email cannot hold the form itself.
 * Each star is a link that opens the review page with that rating already selected.
 * Table layout + inline styles only (Gmail, Apple Mail, Outlook).
 */

export type Locale = "ar" | "en";

export interface ReviewEmailInput {
  locale: Locale;
  customerName: string;
  orderNumber: string;
  /** Full URL of the review page for this order, without the rating. */
  reviewUrl: string;
  /** Appends the rating to reviewUrl. Default: `${reviewUrl}?rating=N`. */
  ratingUrl?: (rating: number) => string;
  productNames?: string[];
  logoUrl?: string;
  siteUrl?: string;
  whatsapp?: string; // digits only, e.g. 96565068000
}

const NAVY = "#172541";
const INK = "#0F1B33";
const MUTED = "#5B6B85";
const SKY = "#84B4CB";
const SOFT = "#F3F6FA";
const LINE = "#E2E8F0";
const GOLD = "#E0A526";

const COPY = {
  ar: {
    subject: (n: string) => `رأيك يهمنا — كيف كانت تجربتك مع طلبك رقم ${n}؟`,
    preheader: "دقيقة واحدة من وقتك تساعدنا على خدمتك بشكل أفضل.",
    title: "رأيك يهمنا",
    hello: (name: string) => `أهلاً ${name}،`,
    body: "شكراً لاختيارك Prime للطباعة. نودّ معرفة رأيك في المنتج وتجربة الطلب لنقدّم لك خدمة أفضل دائماً.",
    order: "طلب رقم",
    question: "ما تقييمك العام لتجربتك معنا؟",
    hint: "اضغط على عدد النجوم لتقييم تجربتك",
    starLabel: (n: number) => `${n} من 5`,
    cta: "قيّم تجربتك",
    note: "التقييم يأخذ أقل من دقيقة. قد ننشر تقييمك في موقعنا بعد مراجعته، وبموافقتك فقط.",
    help: "تحتاج مساعدة في طلبك؟",
    whatsapp: "تواصل معنا واتساب",
    footer: "وصلتك هذه الرسالة لأنك أتممت طلباً من primekw.net",
    tagline: "الجودة بنزاهة",
  },
  en: {
    subject: (n: string) => `Your opinion matters — how was order ${n}?`,
    preheader: "One minute of your time helps us serve you better.",
    title: "Your opinion matters",
    hello: (name: string) => `Hi ${name},`,
    body: "Thank you for choosing Prime Printing Co. We would like to hear how the product and the ordering experience went, so we can keep improving.",
    order: "Order",
    question: "How would you rate your experience?",
    hint: "Tap a star to rate your experience",
    starLabel: (n: number) => `${n} out of 5`,
    cta: "Rate your experience",
    note: "It takes less than a minute. We may publish your review on our website after checking it, and only with your consent.",
    help: "Need help with your order?",
    whatsapp: "Chat on WhatsApp",
    footer: "You received this email because you completed an order on primekw.net",
    tagline: "Quality with Integrity",
  },
} as const;

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function renderReviewEmail(input: ReviewEmailInput): { subject: string; html: string; text: string } {
  const t = COPY[input.locale];
  const rtl = input.locale === "ar";
  const dir = rtl ? "rtl" : "ltr";
  const align = rtl ? "right" : "left";
  const font = rtl
    ? "'Tajawal','Segoe UI',Tahoma,Arial,sans-serif"
    : "'Montserrat','Segoe UI',Helvetica,Arial,sans-serif";
  const siteUrl = input.siteUrl ?? "https://primekw.net";
  const logoUrl = input.logoUrl ?? `${siteUrl}/img/logo-navy.png`;
  const whatsapp = input.whatsapp ?? "96565068000";
  const ratingUrl = input.ratingUrl ?? ((n: number) => `${input.reviewUrl}?rating=${n}`);

  const name = escapeHtml(firstName(input.customerName));
  const orderNumber = escapeHtml(input.orderNumber);
  const reviewUrl = escapeHtml(input.reviewUrl);
  const products = (input.productNames ?? []).slice(0, 3).map(escapeHtml).join(rtl ? "، " : ", ");

  const stars = [1, 2, 3, 4, 5]
    .map(
      (n) =>
        `<td style="padding:0 5px;"><a href="${escapeHtml(ratingUrl(n))}" title="${t.starLabel(n)}" aria-label="${t.starLabel(n)}" style="font-family:Arial,sans-serif;font-size:40px;line-height:44px;color:${GOLD};text-decoration:none;">&#9733;</a></td>`,
    )
    .join("");

  const html = `<!DOCTYPE html>
<html lang="${input.locale}" dir="${dir}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(t.subject(input.orderNumber))}</title>
</head>
<body style="margin:0;padding:0;background:${SOFT};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${SOFT};">${t.preheader}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${SOFT}" style="background:${SOFT};">
<tr><td align="center" style="padding:28px 14px;">

  <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" dir="${dir}" style="width:100%;max-width:600px;background:#FFFFFF;border:1px solid ${LINE};border-radius:18px;overflow:hidden;font-family:${font};">
    <tr><td height="5" bgcolor="${NAVY}" style="height:5px;line-height:5px;font-size:0;background:${NAVY};">&nbsp;</td></tr>

    <tr><td align="center" style="padding:30px 32px 6px;">
      <a href="${escapeHtml(siteUrl)}" style="text-decoration:none;"><img src="${escapeHtml(logoUrl)}" width="132" alt="Prime Printing Co." style="display:block;border:0;width:132px;height:auto;"></a>
    </td></tr>

    <tr><td align="center" style="padding:22px 32px 0;">
      <h1 style="margin:0;font-family:${font};font-size:34px;line-height:1.3;font-weight:700;color:${NAVY};">${t.title}</h1>
    </td></tr>

    <tr><td align="${align}" style="padding:18px 40px 0;font-family:${font};font-size:16px;line-height:1.8;color:${INK};">
      <p style="margin:0 0 6px;font-weight:700;">${t.hello(name)}</p>
      <p style="margin:0;color:${MUTED};">${t.body}</p>
    </td></tr>

    <tr><td style="padding:20px 40px 0;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${SOFT}" style="background:${SOFT};border-radius:12px;">
        <tr><td align="${align}" style="padding:12px 16px;font-family:${font};font-size:14px;line-height:1.6;color:${MUTED};">
          ${t.order} <span dir="ltr" style="color:${NAVY};font-weight:700;unicode-bidi:isolate;">#${orderNumber}</span>${products ? ` &nbsp;·&nbsp; <span style="color:${INK};">${products}</span>` : ""}
        </td></tr>
      </table>
    </td></tr>

    <tr><td align="center" style="padding:30px 32px 0;font-family:${font};font-size:19px;line-height:1.5;font-weight:700;color:${NAVY};">${t.question}</td></tr>

    <tr><td align="center" style="padding:12px 20px 0;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" dir="${dir}"><tr>${stars}</tr></table>
    </td></tr>

    <tr><td align="center" style="padding:10px 32px 0;">
      <span style="display:inline-block;background:#FBF4E2;border-radius:999px;padding:6px 16px;font-family:${font};font-size:13px;line-height:1.5;color:#6B5310;">${t.hint}</span>
    </td></tr>

    <tr><td align="center" style="padding:26px 32px 0;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
        <td align="center" bgcolor="${NAVY}" style="background:${NAVY};border-radius:12px;">
          <a href="${reviewUrl}" style="display:inline-block;padding:15px 44px;font-family:${font};font-size:17px;line-height:1.3;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:12px;">${t.cta}</a>
        </td>
      </tr></table>
    </td></tr>

    <tr><td align="center" style="padding:18px 44px 30px;font-family:${font};font-size:13px;line-height:1.8;color:${MUTED};">${t.note}</td></tr>

    <tr><td style="padding:0 32px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td height="1" bgcolor="${LINE}" style="height:1px;line-height:1px;font-size:0;background:${LINE};">&nbsp;</td></tr></table></td></tr>

    <tr><td align="center" style="padding:18px 32px 24px;font-family:${font};font-size:14px;line-height:1.8;color:${MUTED};">
      ${t.help} <a href="https://wa.me/${escapeHtml(whatsapp)}" style="color:${NAVY};font-weight:700;text-decoration:underline;">${t.whatsapp}</a>
    </td></tr>

    <tr><td align="center" bgcolor="${NAVY}" style="background:${NAVY};padding:22px 32px;font-family:${font};font-size:12px;line-height:1.9;color:#C9D6EA;">
      <span dir="ltr" style="color:#FFFFFF;font-weight:700;letter-spacing:.04em;unicode-bidi:isolate;">PRIME PRINTING CO.</span> &nbsp;·&nbsp; <span style="color:${SKY};">${t.tagline}</span><br>
      <a href="${escapeHtml(siteUrl)}" style="color:#FFFFFF;text-decoration:none;">primekw.net</a> &nbsp;·&nbsp; <span dir="ltr" style="unicode-bidi:isolate;">+965 6506 8000</span> &nbsp;·&nbsp; <a href="https://instagram.com/prime_kw" style="color:#FFFFFF;text-decoration:none;">@prime_kw</a><br>
      ${t.footer}
    </td></tr>
  </table>

</td></tr>
</table>
</body>
</html>`;

  const text = [
    t.title,
    "",
    t.hello(firstName(input.customerName)),
    t.body,
    "",
    `${t.order} #${input.orderNumber}`,
    "",
    `${t.cta}: ${input.reviewUrl}`,
    "",
    t.note,
    "",
    `Prime Printing Co. — primekw.net — +965 6506 8000`,
  ].join("\n");

  return { subject: t.subject(input.orderNumber), html, text };
}

export function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] || fullName.trim();
}
