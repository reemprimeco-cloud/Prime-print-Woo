import { ChevronDown } from 'lucide-react';
import { useLang } from '../shared/i18n';
import { useFaq, type Topic } from './faqTopics';
import { A } from './ui';
import { PolicyLink } from './pages/Policies';

/** Short answers at the moment of paying, so the order can be finished on the page. */
export default function Faq({ show = ['ready', 'file', 'proof', 'pay', 'cancel'] }: { show?: Topic[] }) {
  const { t } = useLang();
  const Q = useFaq();
  return (
    <section className="faq" aria-label={t('Common questions', 'أسئلة شائعة')}>
      <h3>{t('Common questions', 'أسئلة شائعة')}</h3>
      {show.map(k => <details key={k}><summary>{Q[k][0]}<ChevronDown size={16} aria-hidden /></summary><p>{Q[k][1]}</p></details>)}
      <p className="xsmall muted">{t('More in', 'المزيد في')} <PolicyLink id="delivery">{t('Delivery and refunds', 'التوصيل والاسترجاع')}</PolicyLink> · <A to="contact" className="link">{t('Contact us', 'تواصل معنا')}</A></p>
    </section>
  );
}

/** The questions as their own page: "FAQ" under Help in the footer. */
export function FaqPage() {
  const { t } = useLang();
  const Q = useFaq();
  return (
    <div className="wrap page narrow">
      <div className="page-h"><h1>{t('Common questions', 'الأسئلة الشائعة')}</h1></div>
      <div className="faq full">
        {Object.entries(Q).map(([k, [q, a]]) => <details key={k}><summary>{q}<ChevronDown size={18} aria-hidden /></summary><p>{a}</p></details>)}
        <p className="muted">{t('Did not find your answer?', 'لم تجد إجابتك؟')} <A to="contact" className="link">{t('Contact us', 'تواصل معنا')}</A></p>
      </div>
    </div>
  );
}
