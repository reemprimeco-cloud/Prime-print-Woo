import { useEffect, useRef, useState } from 'react';
import { hasPixel, measuring, setConsent, subscribe } from '../../shared/track';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useLang } from '../../shared/i18n';
import { SHOP_EMAIL, SHOP_PHONE } from '../../shared/contact';
import { limitLabel } from '../uploadArtwork';
import { A } from '../ui';

/** The shop's policies, carried over from the old site (Terms & Condition, Delivery & Refund, Privacy Policy). The Arabic text is the original; the English follows it. */
export type PolicyId = 'terms' | 'delivery' | 'privacy' | 'artwork';
type Two = [en: string, ar: string];
type Section = { h: Two; p?: Two[]; li?: Two[] };
const ADDRESS: Two = ['Al-Dajeej, Block 1, Street 79, Dasman Mall, Floor 1, Office 18, Farwaniya, Kuwait', 'الضجيج، قطعة 1، شارع 79، مجمع دسمان، الدور الأول، مكتب 18، الفروانية، الكويت'];

const DOCS: Record<PolicyId, { title: Two; body: () => Section[] }> = {
  terms: { title: ['Terms and conditions', 'الشروط والأحكام'], body: () => [
    { h: ['Your order and design approval', 'تنفيذ الطلب واعتماد التصميم'], p: [
      ['Small orders are made and delivered in 1 to 3 days. Large quantities can take up to a week.', 'يتم تنفيذ وتوصيل الطلب من يوم إلى 3 أيام للطلبات ذات الكميات القليلة، ولمدة تصل إلى أسبوع للكميات الكبيرة.'],
      ['We contact you on WhatsApp to approve the design before it is printed. If you do not reply, the order is printed and delivered without any liability on Prime Printing Co.', 'سيتم التواصل معكم عن طريق الواتساب لاعتماد التصميم قبل تنفيذه. وفي حال عدم الرد، ستتم الطباعة وتسليم الطلب بدون أدنى مسؤولية على شركة برايم للطباعة.'],
    ] },
    { h: ['Your files', 'ملفاتكم'], p: [
      ['The files you send are printed as they are, without changes. Differences in colour or print quality that come from the file are the customer’s responsibility.', 'الملفات المرفقة من قبلكم ستتم طباعتها بدون أي تعديلات، وأي اختلاف في الألوان أو الجودة بالطباعة يتحمله العميل.'],
      ['Prime Printing Co. is not responsible for mistakes made by the customer. If there is a production problem, we assess the product and decide whether to repair or replace it. See Delivery and refunds.', 'شركة برايم غير مسؤولة عن أي أخطاء ناتجة عن العميل. وإذا تبيّن أن هنالك مشكلة على مستوى الإنتاج، سنقوم بتقييم وضع المنتج ونقرر إصلاح المنتج المتضرر أو استبداله. للمزيد، يرجى مراجعة صفحة التوصيل والاسترجاع.'],
    ] },
    { h: ['Delivery', 'التوصيل'], p: [
      ['For remote areas, the difference in the delivery fee is calculated and paid through a link for the driver.', 'للمناطق البعيدة سيتم احتساب فرق رسوم التوصيل ودفعه عن طريق رابط للمندوب.'],
    ] },
    { h: ['Cancelling and refunds', 'الإلغاء والاسترداد'], li: [
      ['Amounts paid are not refunded once work on the order has started, or once paper and other materials have been bought for it.', 'لا يوجد استرداد للمبالغ المدفوعة في حال تم العمل على الطلب أو شراء الاحتياجات الخاصة للعمل عليه من أوراق وغيره.'],
      ['The amount can be refunded if the order has not been carried out.', 'يمكن استرداد المبلغ في حال عدم تنفيذ الطلب.'],
      ['If an order is cancelled after work has started, the customer bears part of the loss. Prime Printing Co. decides that part.', 'يتحمل العميل جزءاً من الخسائر المادية في حال إلغاء الطلب بعد أن تم العمل عليه، ويتم تحديد الجزء المدفوع من قبل شركة برايم للطباعة.'],
    ] },
    { h: ['Offers and discount codes', 'العروض وأكواد الخصم'], p: [
      ['Prime Printing Co. is not responsible for discount codes that are lost, stolen or used without the owner’s consent.', 'شركة برايم غير مسؤولة عن أكواد الخصم الضائعة أو المسروقة أو المستخدمة بدون موافقة المالك.'],
      ['We may change the terms of special offers, and stop any offer at any time. Offers and products are not valid everywhere unless we say so, and a code cannot be used outside the country of purchase and shipping it was set for. If an invalid code is used, we may ask for the amount outstanding, and that request is not a reason to cancel the order.', 'بالنسبة للعروض الخاصة، يحق لشركة برايم تغيير البنود والشروط وفق اقتضائها، وتحتفظ بحقها في إيقاف أي عروض في أي وقت. لا تكون أي عروض أو منتجات صالحة في كافة المناطق حول العالم ما لم يتم الإعلان عن ذلك، ولا يحق للعملاء استخدام كود الخصم خارج بلد الشراء والشحن المحدد. وفي حال استخدام أي رمز غير صالح، تحتفظ برايم بحقها في طلب أي دفعات إضافية بشأن أي رسوم عالقة، ولا يُعتبر ذلك سبباً معقولاً لإلغاء الطلب.'],
    ] },
    { h: ['Paying safely', 'الدفع الآمن'], p: [
      ['To protect your rights when you pay online, please do not pay through another person or with a card in someone else’s name.', 'ضماناً لحقوقك القانونية وحفاظاً على أمنك أثناء الدفع عبر الإنترنت، يرجى تجنب الدفع بواسطة شخص أو طرف ثالث أو بواسطة بطاقة ائتمانية باسم شخص آخر.'],
    ] },
    { h: ['Liability', 'حدود المسؤولية القانونية'], p: [
      ['Prime Printing Co. is not a publisher. It supplies services to publishers.', 'إن شركة برايم ليست ناشراً، بل مورد خدمات للناشرين.'],
      ['By using this site you agree to follow the terms shown on it. We may remove content that does not fit our policies and block users who do not follow them. You agree to compensate and protect Prime Printing Co., its officers, employees, managers, agents, licensors, suppliers and any third parties against claims, liabilities, losses, expenses, damages and costs, including lawyers’ fees, that result from a breach of these terms or from claims that a third party’s intellectual property was infringed.', 'بمجرد استخدام موقع شركة برايم، يُطلب منكم التقيد بالبنود والشروط المبينة في الموقع الإلكتروني، ونحتفظ بحقنا في حذف أي محتوى لا يتلاءم وسياساتنا وفي حجب أي مستخدم لا يتقيد بها. وتوافقون على تعويض برايم وحمايتها، بالإضافة إلى مسؤوليها وموظفيها ومديريها ووكلائها ومرخصيها ومورديها وأي أطراف ثالثة، من أي مطالب ومسؤوليات وخسائر ونفقات وأضرار وتكاليف، بما في ذلك أتعاب المحامين، نتيجة لأي خرق لهذه المواد أو أي مطالب مرتبطة بخرق حقوق الملكية الفكرية لأي طرف ثالث.'],
      ['We do not guarantee that the site or our services will never stop, or that they are fully accurate, secure or free of errors, viruses or other harmful components. Programs, goods, services, special offers, delivery, quality, accuracy, timing and performance obtained or advertised through the site come without such guarantees, and no advice or information we give, spoken or written, creates a guarantee that is not stated here.', 'لا نقدم أي ضمانة بأن موقعنا أو خدماتنا لن تتعرض للتوقف، أو بأنها دقيقة أو آمنة للغاية أو خالية من الأخطاء، أو بأن موقعنا أو الخادم الذي نستخدمه خاليان من الفيروسات أو أي مكونات مضرة أخرى. كما لا تُقدَّم أي ضمانات بشأن البرامج أو السلع أو الخدمات أو العروض الخاصة أو التسليم أو الجودة أو الدقة أو التوقيت أو التنفيذ لما يتم شراؤه أو الحصول عليه أو الإعلان عنه من خلال موقعنا، ولا تُعتبر أي نصائح أو معلومات، شفهية أو كتابية، كفالة لم يتم التعبير عنها صراحة هنا.'],
    ] },
    { h: ['Law', 'القانون المطبق'], p: [['Kuwaiti law applies to any dispute.', 'في حال أي خلاف من جهة العميل، يُطبق القانون الكويتي.']] },
  ] },
  delivery: { title: ['Delivery and refunds', 'التوصيل والاسترجاع'], body: () => [
    { h: ['Delivery in Kuwait', 'التوصيل داخل الكويت'], p: [
      ['Orders go out by courier once they are ready. Delivery takes 2 to 6 working days, depending on the order and the time it needs to be made.', 'عند تجهيز الطلبات يتم التوصيل عبر البريد السريع، وتستغرق مدة التوصيل من 2 إلى 6 أيام عمل بحسب نوع الطلب والوقت الذي يحتاجه لتجهيزه.'],
      ['The delivery fee is shown at checkout before you pay. For remote areas, the difference is paid through a link for the driver.', 'تظهر رسوم التوصيل في صفحة الدفع قبل إتمام الطلب. وللمناطق البعيدة يُدفع فرق الرسوم عن طريق رابط للمندوب.'],
      [`You can also pick up your order from us: ${ADDRESS[0]}.`, `ويمكنكم أيضاً استلام الطلب من مقرنا: ${ADDRESS[1]}.`],
    ] },
    { h: ['If something arrives damaged', 'إذا وصل المنتج متضرراً'], p: [
      ['This is very rare. Please contact us before you send anything back, so we can find the right solution quickly:', 'هذا أمر نادر جداً. يرجى عدم إعادة المنتج إلينا قبل الاتصال أولاً، كي نجد الحل المناسب على الفور:'],
    ], li: [
      [`Take a photo of the damage and send it to ${SHOP_EMAIL} with your name, your order number and a clear description of the problem.`, `التقطوا صورة للضرر وأرسلوها إلى ${SHOP_EMAIL} مع الاسم ورقم الطلب ووصف مفصل للمشكلة.`],
      ['Report any fault within 14 days of receiving the order. Reports after that are not accepted.', 'يتم الإبلاغ عن أي خلل خلال 14 يوماً من الاستلام، ويُرفض ما يتم الإبلاغ عنه بعد ذلك.'],
      ['If the fault is from production, we ask you to send the product back so we can correct it.', 'في حال تبيّن أن الخلل منسوب للإنتاج، سنطلب إعادة المنتج إلينا كي نقوم بتصحيحه.'],
    ] },
    { h: ['Refunds', 'الاسترداد'], li: [
      ['Refunds are made to the original payment method only, never in cash or by cheque.', 'في حال الاسترداد، يتم ذلك من خلال أسلوب الدفع الأصلي فقط، وليس نقداً أو بشيك.'],
      ['Every product is made individually, so small differences in type or colour can happen. We may decline discounts, refunds or reprints for issues that can be corrected or for mistakes made by the customer.', 'كل منتج يتم تصنيعه بشكل فردي وقد تكون هناك تغيرات بسيطة في النوع أو اللون. وتحتفظ برايم بحقها في رفض أي خصومات أو استرداد أو إعادة طبع بشأن أي مسائل يمكن تصحيحها أو أي أخطاء ناتجة عن العميل.'],
      ['A change in the materials of a product is not a valid reason to cancel or ask for a refund.', 'إن التغيير على مستوى مواد المنتج لا يعدّ سبباً صالحاً لإلغاء الطلب أو الاسترداد.'],
      ['These are not valid reasons either: wrong customer details, items lost or delivered wrongly because of them, extra production time caused by a reprint or an upload mistake by the customer, and delays caused by natural disasters.', 'كما لا تُعدّ الحالات التالية سبباً صالحاً: الأخطاء في بيانات العميل وما ينتج عنها من ضياع أو خطأ في التسليم، وتمديد فترة التصنيع بسبب إعادة الطباعة أو أخطاء التحميل المنسوبة إلى العميل، والتأخير الناتج عن الكوارث الطبيعية.'],
    ] },
    { h: ['Check your file first', 'راجعوا ملفكم أولاً'], p: [
      ['We do not change the content of your order or correct the colours of your photos. You are responsible for checking your order before uploading it. Some screens show more colours than printing can reproduce.', 'لا تقوم برايم بتعديل محتوى طلبكم أو تصحيح ألوان صوركم، وأنتم مسؤولون عن مراجعة طلبكم قبل تحميله. وبعض الشاشات تُظهر ألواناً أوسع مما يمكن طباعته.'],
    ] },
  ] },
  artwork: { title: ['Artwork guidelines', 'إرشادات الملفات'], body: () => [
    { h: ['The best file', 'أفضل ملف'], li: [
      ['A PDF at the product’s size, with 3 mm of extra image past the cut line on every edge (bleed).', 'ملف PDF بمقاس المنتج، مع امتداد للتصميم 3 مم خارج خط القص من كل جهة (هامش القص).'],
      ['Colours in CMYK, at 300 dpi.', 'ألوان CMYK ودقة 300.'],
      ['Text converted to outlines, so the font does not change.', 'نصوص محوّلة إلى منحنيات، حتى لا يتغير الخط.'],
    ] },
    { h: ['Other files we accept', 'ملفات أخرى نقبلها'], p: [[`AI, EPS, TIFF, PNG and JPG, up to ${limitLabel()}.`, `AI وEPS وTIFF وPNG وJPG، حتى ${limitLabel()}.`]] },
    { h: ['Size', 'المقاس'], p: [['The size you type on the product page is the size we print. Please check it before you order.', 'المقاس الذي تدخلونه في صفحة المنتج هو المقاس الذي سنطبعه. يرجى التأكد منه قبل الطلب.']] },
    { h: ['No file?', 'لا يوجد ملف؟'], p: [['You can design some products online, or send your file later by WhatsApp or email.', 'يمكنكم تصميم بعض المنتجات أونلاين، أو إرسال الملف لاحقاً عبر واتساب أو الإيميل.']] },
  ] },
  privacy: { title: ['Privacy policy', 'سياسة الخصوصية'], body: () => [
    { h: ['Who we are', 'من نحن'], p: [[`This website (primekw.net) is operated by Prime Printing Co., ${ADDRESS[0]}. Phone: ${SHOP_PHONE}. Email: ${SHOP_EMAIL}.`, `يُدار هذا الموقع (primekw.net) من قبل شركة برايم للطباعة، ${ADDRESS[1]}. الهاتف: \u2066${SHOP_PHONE}\u2069. البريد الإلكتروني: ${SHOP_EMAIL}.`]] },
    { h: ['Information we collect', 'البيانات التي نجمعها'], li: [
      ['Contact details you give us when you order or contact us: name, phone number, email and delivery address.', 'بيانات التواصل التي تقدمها عند الطلب أو التواصل معنا: الاسم ورقم الهاتف والبريد الإلكتروني وعنوان التوصيل.'],
      ['If you choose to sign in with Google: your name and email address from your Google account. We use them only to open your account here.', 'إذا اخترت الدخول بحساب Google: اسمك وبريدك الإلكتروني من حسابك في Google، ونستخدمهما فقط لفتح حسابك هنا.'],
      ['If you choose to sign in with Apple: your name and email address, or the private relay address if you choose to hide your email. We use them only to open your account here and to write to you about your orders.', 'إذا اخترت الدخول بحساب Apple: اسمك وبريدك الإلكتروني، أو العنوان البديل إذا اخترت إخفاء بريدك، ونستخدمهما فقط لفتح حسابك هنا ومراسلتك بشأن طلباتك.'],
      ['Files and designs you upload for printing.', 'الملفات والتصاميم التي ترفعها للطباعة.'],
      ['Order history and basic technical data (device, browser, pages visited) collected through cookies and analytics tools.', 'سجل الطلبات وبيانات تقنية أساسية (الجهاز والمتصفح والصفحات التي تزورها) عبر ملفات تعريف الارتباط وأدوات التحليل.'],
    ] },
    { h: ['How we use it', 'كيف نستخدمها'], li: [
      ['To process, produce and deliver your orders and to contact you about them, including by WhatsApp for design approval.', 'لتنفيذ طلباتك وطباعتها وتوصيلها والتواصل معك بشأنها، بما في ذلك عبر واتساب لاعتماد التصميم.'],
      ['To provide customer support and improve our products and website.', 'لتقديم خدمة العملاء وتحسين منتجاتنا وموقعنا.'],
      ['To send offers and updates if you have agreed to receive them. You can unsubscribe at any time by emailing us.', 'لإرسال العروض والتحديثات إذا وافقت على ذلك، ويمكنك إلغاء الاشتراك في أي وقت عبر البريد الإلكتروني.'],
    ] },
    { h: ['Payments', 'الدفع'], p: [['Payments are processed securely by our licensed payment providers over an encrypted (SSL) connection. We do not store your card details.', 'تتم عمليات الدفع بشكل آمن عبر مزودي دفع مرخّصين وباتصال مشفّر (SSL)، ولا نحتفظ ببيانات بطاقتك.']] },
    { h: ['Sharing', 'مشاركة البيانات'], p: [['We do not sell or rent your personal data. We share it only with service providers needed to complete your order (such as payment and delivery), or when required by Kuwaiti law or a competent authority.', 'لا نبيع بياناتك الشخصية ولا نؤجرها. نشاركها فقط مع مزودي الخدمة اللازمين لإتمام طلبك (مثل الدفع والتوصيل)، أو عند طلب ذلك وفق القانون الكويتي أو من جهة مختصة.']] },
    { h: ['Cookies and advertising', 'ملفات تعريف الارتباط والإعلانات'], p: [['We use cookies and tools such as Meta to understand how the site is used and to measure our advertising: the pages and products you open, what you add to the cart and your orders. This starts when you open the site. In Europe, the UK and our iPhone app we ask you first. You can switch it off or on here at any time, or disable cookies in your browser settings.', 'نستخدم ملفات تعريف الارتباط وأدوات مثل Meta لفهم استخدام الموقع وقياس أداء إعلاناتنا: الصفحات والمنتجات التي تفتحها، وما تضيفه إلى السلة، وطلباتك. يبدأ ذلك عند فتح الموقع، أما في أوروبا وبريطانيا وفي تطبيق الآيفون فنطلب موافقتك أولاً. يمكنك إيقافه أو تشغيله من هنا في أي وقت، أو تعطيل ملفات الارتباط من إعدادات المتصفح.']] },
    { h: ['Your files and content', 'ملفاتك ومحتواك'], p: [['Files you upload are used only to produce your order. By uploading, you confirm you own the content or have permission to print it. We may refuse to print content that infringes intellectual property or breaks Kuwaiti law.', 'نستخدم الملفات التي ترفعها لتنفيذ طلبك فقط. وبرفعها تؤكد أنك تملك المحتوى أو لديك إذن بطباعته، ويحق لنا رفض طباعة أي محتوى يخالف حقوق الملكية الفكرية أو القوانين الكويتية.']] },
    { h: ['Your rights', 'حقوقك'], p: [[`You can ask to access, correct or delete your personal data by emailing ${SHOP_EMAIL}.`, `يمكنك طلب الاطلاع على بياناتك أو تصحيحها أو حذفها عبر البريد الإلكتروني ${SHOP_EMAIL}.`]] },
  ] },
};
const ORDER: PolicyId[] = ['terms', 'delivery', 'privacy', 'artwork'];

/** Turns the advertising measurement off or on for this browser. */
function MeasureSwitch() {
  const { t } = useLang();
  const [, tick] = useState(0);
  useEffect(() => subscribe(() => tick(n => n + 1)), []);
  if (!hasPixel()) return null;
  const on = measuring();
  return <label className="switch"><input type="checkbox" checked={on} onChange={() => setConsent(on ? 'denied' : 'granted')} /><span className="sw" /><span>{t('Measure ads and visits on this device', 'قياس الإعلانات والزيارات على هذا الجهاز')}</span></label>;
}

function Body({ id }: { id: PolicyId }) {
  const { t } = useLang();
  return <div className="rich policy">{DOCS[id].body().map(s => (
    <section key={s.h[0]}><h3>{t(...s.h)}</h3>
      {s.p?.map(x => <p key={x[0]}>{t(...x)}</p>)}
      {s.li && <ul>{s.li.map(x => <li key={x[0]}>{t(...x)}</li>)}</ul>}
      {s.h[0] === 'Cookies and advertising' && <MeasureSwitch />}
    </section>))}</div>;
}

export default function PolicyPage({ id }: { id: PolicyId }) {
  const { t } = useLang();
  return (
    <div className="wrap page narrow">
      <div className="page-h"><h1>{t(...DOCS[id].title)}</h1></div>
      <Body id={id} />
      <nav className="policy-nav" aria-label={t('Policies', 'السياسات')}>{ORDER.filter(x => x !== id).map(x => <A key={x} to={x} className="link">{t(...DOCS[x].title)}</A>)}</nav>
    </div>
  );
}

/** A policy's name as a link that opens it over the current page, so a half-filled checkout is never left. */
export function PolicyLink({ id, children }: { id: PolicyId; children: string }) {
  const { t } = useLang();
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => () => { document.body.style.overflow = ''; }, []);
  return (
    <>
      <button type="button" className="linkbtn inline" onClick={e => { e.preventDefault(); box.current?.showModal(); document.body.style.overflow = 'hidden'; }}>{children}</button>
      {/* outside the checkbox's label, so a tap in the text never ticks the box */}
      {createPortal(<dialog ref={box} className="policy-box" aria-label={t(...DOCS[id].title)} onClick={e => { if (e.target === box.current) box.current?.close(); }} onClose={() => { document.body.style.overflow = ''; }}>
        <div className="policy-in">
          <header><h2>{t(...DOCS[id].title)}</h2><button type="button" className="icon-btn" aria-label={t('Close', 'إغلاق')} onClick={() => box.current?.close()}><X size={20} /></button></header>
          <Body id={id} />
        </div>
      </dialog>, document.body)}
    </>
  );
}
