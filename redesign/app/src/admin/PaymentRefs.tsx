import { Copy } from 'lucide-react';
import type { Order } from '../shared/data';
import { useLang } from '../shared/i18n';
import { useAdmin } from './ui';

/** The payment company's own numbers, to find the payment in its dashboard and emails. */
export default function PaymentRefs({ o }: { o: Order }) {
  const { t } = useLang(), { notify } = useAdmin(), p = o.payment;
  const rows = [[t('Transaction no.', 'رقم العملية'), p.tranId], [t('Track ID', 'رقم التتبع'), p.trackId !== p.tranId ? p.trackId : undefined], [t('Our reference', 'مرجعنا'), p.ref || undefined]].filter((r): r is [string, string] => !!r[1]);
  const copy = (v: string) => { void navigator.clipboard?.writeText(v).then(() => notify(t('Copied', 'تم النسخ')), () => notify(v)); };
  if (!rows.length) return p.status === 'paid' && !o.test ? <p className="muted xs payrefs">{t('No transaction number is on record for this payment.', 'لا يوجد رقم عملية محفوظ لهذه الدفعة.')}</p> : null;
  return (
    <dl className="payrefs">
      {rows.map(([l, v]) => <div key={l}><dt>{l}</dt><dd><span className="num" dir="ltr">{v}</span><button type="button" className="ibtn" onClick={() => copy(v)} aria-label={`${t('Copy', 'نسخ')}: ${l}`}><Copy size={14} /></button></dd></div>)}
    </dl>
  );
}
