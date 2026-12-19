import type { Mail } from './templates.ts';

/** The owner's own design for the new-website announcement (code WLCM27), with the code linked so it applies on the website. */
const HTML = `<!doctype html>
<html lang="ar" dir="rtl" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light only">
<title>موقع برايم الجديد صار جاهز</title>
<style>
  :root{color-scheme:light only;supported-color-schemes:light only}
  body{margin:0;padding:0;background:#EEF3F7}
  a{text-decoration:none}
  @media (max-width:620px){
    .wrap{width:100%!important}
    .px{padding-left:24px!important;padding-right:24px!important}
    .h1{font-size:30px!important}
    .code{font-size:30px!important;letter-spacing:4px!important}
    .btn{display:block!important;width:100%!important}
  }
</style>
</head>
<body style="margin:0;padding:0;background:#EEF3F7;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">موقعنا الجديد صار جاهز، والتطبيق متوفر على App Store، وتقدر تقسّط طلبك على 4 دفعات مع ديما، ومعاه خصم 10% على أول طلب بكود WLCM27.</div>

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#EEF3F7;">
<tr><td align="center" style="padding:32px 12px;">

<table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:600px;background:#FFFFFF;border-radius:20px;overflow:hidden;font-family:Tahoma,Arial,sans-serif;color:#1A2541;">

  <!-- Logo -->
  <tr><td align="center" style="padding:36px 40px 8px;">
    <img src="https://primekw.net/img/email-logo.png" width="200" height="94" alt="Prime Printing Co." style="display:block;width:200px;height:auto;border:0;border-radius:14px;">
  </td></tr>

  <!-- Hero (Arabic) -->
  <tr><td class="px" dir="rtl" align="right" style="padding:28px 48px 8px;text-align:right;">
    <p style="margin:0 0 12px;font-size:14px;color:#5A7A92;font-weight:bold;">الموقع الجديد صار جاهز</p>
    <h1 class="h1" style="margin:0 0 16px;font-size:36px;line-height:1.3;font-weight:bold;color:#1A2541;">برايم بحلّته الجديدة</h1>
    <p style="margin:0 0 14px;font-size:17px;line-height:1.8;color:#3B4763;">عميلنا العزيز،<br>نفس المنتجات، بنفس الجودة… بس صار أسهل عليكم.</p>
    <p style="margin:0;font-size:16px;line-height:1.9;color:#3B4763;">
      تصفّح كل الفئات، اختار منتجك، احسب السعر مباشرة بالدينار، وارفع ملفك أو صمّمه أونلاين. والدفع بكي نت أو Apple Pay أو ديما، والتوصيل لكل مناطق الكويت.
    </p>
  </td></tr>

  <!-- Deema -->
  <tr><td class="px" style="padding:24px 48px 0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#EEF3F7;border-radius:16px;">
      <tr><td dir="rtl" align="right" style="padding:20px 24px;text-align:right;">
        <img src="https://primekw.net/img/email-deema.png" width="130" height="39" alt="Deema · ديما" style="display:block;width:130px;height:auto;border:0;border-radius:10px;margin:0 0 12px auto;">
        <p style="margin:0 0 6px;font-size:13px;color:#5A7A92;font-weight:bold;">جديد مع ديما</p>
        <p style="margin:0 0 6px;font-size:20px;color:#1A2541;font-weight:bold;">اطلب الحين وقسّطها على 4 دفعات</p>
        <p style="margin:0;font-size:15px;line-height:1.8;color:#3B4763;">ادفع الربع اليوم، والباقي على ثلاثة أشهر بدون فوائد.</p>
      </td></tr>
    </table>
  </td></tr>

  <!-- Buttons -->
  <tr><td class="px" align="center" style="padding:28px 48px 8px;">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
      <tr>
        <td class="btn" align="center" style="padding:0 0 12px;">
          <a href="https://primekw.net" style="display:block;background:#1A2541;color:#FFFFFF;font-size:17px;font-weight:bold;padding:16px 24px;border-radius:999px;">تصفّح الموقع الجديد</a>
        </td>
      </tr>
      <tr>
        <td class="btn" align="center">
          <a href="https://apps.apple.com/app/id6809028470" style="display:block;background:#FFFFFF;color:#1A2541;font-size:17px;font-weight:bold;padding:14px 24px;border-radius:999px;border:2px solid #1A2541;">حمّل التطبيق من App Store</a>
        </td>
      </tr>
    </table>
  </td></tr>

  <!-- Coupon -->
  <tr><td class="px" style="padding:28px 48px 8px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#1A2541;border-radius:18px;">
      <tr><td align="center" dir="rtl" style="padding:28px 24px 10px;">
        <p style="margin:0 0 6px;font-size:15px;color:#86B4CC;font-weight:bold;">هدية أول طلب</p>
        <p style="margin:0 0 18px;font-size:28px;color:#FFFFFF;font-weight:bold;">خصم 10%</p>
      </td></tr>
      <tr><td align="center" style="padding:0 24px;">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0">
          <tr><td align="center" class="code" style="background:#FFFFFF;border:2px dashed #86B4CC;border-radius:12px;padding:14px 32px;font-family:'Courier New',monospace;font-size:34px;letter-spacing:6px;font-weight:bold;color:#1A2541;direction:ltr;"><a href="{{CODE_URL}}" style="color:#1A2541;text-decoration:none;">WLCM27</a></td></tr>
        </table>
      </td></tr>
      <tr><td align="center" dir="rtl" style="padding:16px 24px 0;">
        <a href="{{CODE_URL}}" style="display:inline-block;background:#86B4CC;color:#1A2541;font-size:15px;font-weight:bold;padding:11px 22px;border-radius:999px;">اضغط هنا ليُطبَّق الخصم تلقائياً</a>
      </td></tr>
      <tr><td align="center" dir="rtl" style="padding:16px 24px 26px;">
        <p style="margin:0;font-size:14px;line-height:1.8;color:#C9D7E2;">على أول طلب من الموقع أو التطبيق، للطلبات فوق 10.000 د.ك.<br>العرض ساري لين 31 يناير.</p>
      </td></tr>
    </table>
  </td></tr>

  <!-- Divider -->
  <tr><td class="px" style="padding:32px 48px 0;"><div style="border-top:1px solid #E3EAF0;font-size:0;line-height:0;">&nbsp;</div></td></tr>

  <!-- English -->
  <tr><td class="px" dir="ltr" align="left" style="padding:24px 48px 8px;text-align:left;font-family:Arial,sans-serif;">
    <h2 style="margin:0 0 10px;font-size:22px;color:#1A2541;">Our new website is live</h2>
    <p style="margin:0 0 12px;font-size:15px;line-height:1.7;color:#3B4763;">Same products, same quality, just easier. Browse every category, see live prices in KWD, upload your file or design online, pay with KNET or Apple Pay, and get delivery across Kuwait. New: split any order into 4 payments with Deema — pay a quarter today and the rest over three months, interest-free.</p>
    <p style="margin:0;font-size:15px;line-height:1.7;color:#3B4763;">Use code <a href="{{CODE_URL}}" style="color:#1A2541;font-weight:bold;text-decoration:underline;">WLCM27</a> for <b>10% off your first order</b> on the website or app. Orders over 10.000 KWD, valid until 31 January. Tap the code and it is applied for you.</p>
    <p style="margin:16px 0 0;font-size:15px;">
      <a href="https://primekw.net" style="color:#1A2541;font-weight:bold;text-decoration:underline;">Visit primekw.net</a>
      &nbsp;·&nbsp;
      <a href="https://apps.apple.com/app/id6809028470" style="color:#1A2541;font-weight:bold;text-decoration:underline;">Get the app</a>
    </p>
  </td></tr>

  <!-- Footer -->
  <tr><td align="center" style="padding:36px 40px 32px;background:#F6F8FA;margin-top:24px;">
    <p style="margin:0 0 8px;font-size:14px;color:#1A2541;font-weight:bold;"><span dir="ltr">Prime Printing Co.</span> · برايم للطباعة</p>
    <p style="margin:0 0 6px;font-size:13px;color:#5A6B80;">
      <a href="https://wa.me/96565068000" style="color:#5A6B80;">واتساب <span dir="ltr">+965 6506 8000</span></a>
      &nbsp;·&nbsp;
      <a href="mailto:sales@primekw.net" style="color:#5A6B80;">sales@primekw.net</a>
    </p>
    <p style="margin:0;font-size:12px;color:#8A98A8;">وصلك هذا الإيميل لأنك من عملاء موقع برايم.&nbsp;<a href="{{UNSUBSCRIBE_URL}}" style="color:#8A98A8;text-decoration:underline;">إلغاء الاشتراك</a> · <a href="{{UNSUBSCRIBE_URL}}" dir="ltr" style="color:#8A98A8;text-decoration:underline;">Unsubscribe</a></p>
  </td></tr>

</table>
</td></tr>
</table>
</body>
</html>
`;

export function wlcm27Mail(d: { unsubscribe: string; siteUrl: string }): Mail {
  const codeUrl = `${d.siteUrl.replace(/\/$/, '')}/?code=WLCM27`;
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  const html = HTML.replaceAll('{{CODE_URL}}', esc(codeUrl)).replaceAll('{{UNSUBSCRIBE_URL}}', esc(d.unsubscribe));
  const text = [
    'برايم بحلّته الجديدة. الموقع الجديد صار جاهز.',
    'خصم 10% على أول طلب بالكود WLCM27 (للطلبات فوق 10.000 د.ك، حتى 31 يناير): ' + codeUrl,
    'الموقع: https://primekw.net',
    'التطبيق: https://apps.apple.com/app/id6809028470',
    '',
    'Our new website is live. 10% off your first order with code WLCM27 (orders over 10.000 KWD, until 31 January): ' + codeUrl,
    '',
    'إلغاء الاشتراك · Unsubscribe: ' + d.unsubscribe,
  ].join('\n');
  return { subject: 'برايم بحلّته الجديدة + خصم 10% · Prime\u2019s new website + 10% off', html, text,
    headers: { 'List-Unsubscribe': `<${d.unsubscribe}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } };
}
