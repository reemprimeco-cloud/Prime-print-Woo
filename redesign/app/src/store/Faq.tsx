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
      <p className="xsmall muted">{t('More in', 'المزيد في')} <PolicyLink id="delivery">{t('Delivery and refunds', 'التوصيل والاسترجاع')}</PolicyLink> · <A to="about" className="link">{t('Contact us', 'تواصل معنا')}</A></p>
    </section>
  );
}
