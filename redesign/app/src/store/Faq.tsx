import { ChevronDown } from 'lucide-react';
import { useLang, useMoney } from '../shared/i18n';
import { DEEMA_MIN } from '../shared/config';
import { A } from './ui';
import { PolicyLink } from './pages/Policies';

type Topic = 'ready' | 'file' | 'proof' | 'pay' | 'cancel' | 'quote';
/** Short answers at the moment of deciding, so the order can be finished on the page. */
export default function Faq({ show = ['ready', 'file', 'proof', 'pay', 'cancel'] }: { show?: Topic[] }) {
  const { t } = useLang();
  const money = useMoney();
  const Q: Record<Topic, [string, string]> = {
    ready: [t('When will I get my order?', 'متى يصلني الطلب؟'), t('Each product page shows how many working days it needs. We start once your file is checked, and you follow every step on your order page.', 'مدة التجهيز مكتوبة في صفحة كل منتج. نبدأ بعد مراجعة ملفك، وتتابع كل خطوة من صفحة طلبك.')],
    file: [t('My file is not ready. Can I still order?', 'ملفي غير جاهز، هل يمكنني الطلب؟'), t('Yes. Order now and upload it later from your order page. The link is in your confirmation email.', 'نعم. اطلب الآن وارفعه لاحقاً من صفحة طلبك. الرابط يصلك في إيميل التأكيد.')],
    proof: [t('Will I see it before you print?', 'هل سأرى التصميم قبل الطباعة؟'), t('We check every file. When a proof is needed, it appears on your order page and you approve it or ask for changes with one tap.', 'نراجع كل ملف. وعند الحاجة إلى بروفة، تظهر في صفحة طلبك وتعتمدها أو تطلب تعديلاً بضغطة.')],
    pay: [t('How can I pay?', 'كيف أدفع؟'), t(`KNET, Visa, Mastercard or Apple Pay. Orders of ${money(DEEMA_MIN)} or more can be split into 4 payments with Deema, without interest.`, `كي نت أو فيزا أو ماستركارد أو Apple Pay. والطلبات من ${money(DEEMA_MIN)} فأكثر يمكن تقسيمها على 4 دفعات مع ديما بدون فوائد.`)],
    cancel: [t('Can I cancel?', 'هل يمكنني إلغاء الطلب؟'), t('Yes, from your order page, as long as we have not started on it.', 'نعم، من صفحة طلبك، ما دمنا لم نبدأ العمل عليه.')],
    quote: [t('Need another size or a large quantity?', 'تحتاج مقاساً آخر أو كمية كبيرة؟'), t('Ask for a quote on this page. We email you the price with a link to pay on the site.', 'اطلب عرض سعر من هذه الصفحة. نرسل لك السعر على الإيميل مع رابط للدفع من الموقع.')],
  };
  return (
    <section className="faq" aria-label={t('Common questions', 'أسئلة شائعة')}>
      <h3>{t('Common questions', 'أسئلة شائعة')}</h3>
      {show.map(k => <details key={k}><summary>{Q[k][0]}<ChevronDown size={16} aria-hidden /></summary><p>{Q[k][1]}</p></details>)}
      <p className="xsmall muted">{t('More in', 'المزيد في')} <PolicyLink id="delivery">{t('Delivery and refunds', 'التوصيل والاسترجاع')}</PolicyLink> · <A to="about" className="link">{t('Contact us', 'تواصل معنا')}</A></p>
    </section>
  );
}
