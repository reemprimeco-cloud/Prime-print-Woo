import { ChevronDown } from 'lucide-react';
import { useLang } from '../shared/i18n';
import { useFaq } from './faqTopics';
import { A } from './ui';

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
