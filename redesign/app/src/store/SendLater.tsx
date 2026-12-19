import { Mail, MessageCircle } from 'lucide-react';
import { useLang } from '../shared/i18n';
import { SHOP_EMAIL, waUrl } from '../shared/contact';

/** A design file too large to upload: the customer sends it by email or WhatsApp, with the order number already written in. */
export function SendLaterBox({ number, files, compact = false }: { number: string; files: string[]; compact?: boolean }) {
  const { t } = useLang();
  const names = files.filter(Boolean).join(', ');
  const subject = `Design file for order ${number}`;
  const body = `Hello Prime Printing,\n\nHere is the design file for my order ${number}${names ? ` (${names})` : ''}.\n\nThank you`;
  const wa = t(`Hello Prime Printing, I will send the design file for my order ${number}${names ? ` (${names})` : ''} here.`, `مرحباً برايم للطباعة، سأرسل ملف التصميم لطلبي ${number}${names ? ` (${names})` : ''} هنا.`);
  return (
    <div className={`send-later ${compact ? 'compact' : ''}`} role="note">
      {!compact && <b>{t('Send us your design file', 'أرسل لنا ملف التصميم')}</b>}
      <p>{t(`${names || 'Your file'} is too large to upload here. Send it by email or WhatsApp and mention order ${number}. Printing starts when it arrives.`, `${names || 'ملفك'} أكبر من أن يُرفع هنا. أرسله بالإيميل أو واتساب واذكر رقم الطلب ${number}. تبدأ الطباعة فور وصوله.`)}</p>
      <div className="btns">
        <a className="btn primary" href={`mailto:${SHOP_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`}><Mail size={16} />{t('Send by email', 'أرسل بالإيميل')}</a>
        <a className="btn wa" href={waUrl(wa)} target="_blank" rel="noreferrer"><MessageCircle size={16} />{t('Send on WhatsApp', 'أرسل على واتساب')}</a>
      </div>
      <small className="muted">{t('Large files: use WeTransfer or Google Drive and send the link.', 'للملفات الكبيرة: استخدم WeTransfer أو Google Drive وأرسل الرابط.')}</small>
    </div>
  );
}
