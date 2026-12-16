import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock } from 'lucide-react';
import { useLang } from '../../shared/i18n';
import { ApiError, api } from '../../shared/api';
import { A, DownloadList, type DownloadItem } from '../ui';

type View = { number: string; stage: string; payment: { status: string } | null; downloads?: DownloadItem[] };

/** The buyer's own downloads page: bookmarkable, opened from the confirmation, and the page the emailed link will point to. It waits for the payment, then shows the links. */
export default function DownloadsPage({ number, token }: { number: string; token: string }) {
  const { t } = useLang();
  const [v, setV] = useState<View | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let live = true; let timer = 0;
    const load = async () => {
      try {
        const r = await api.get<{ order: View }>(`/orders/${encodeURIComponent(number)}?token=${encodeURIComponent(token)}`);
        if (!live) return;
        setV(r.order); setErr('');
        if (r.order.payment?.status !== 'paid' && r.order.stage !== 'cancelled') timer = window.setTimeout(load, 4000);   // payment confirmations can take a moment
      } catch (e) { if (live) setErr(e instanceof ApiError ? e.message : t('Could not load your downloads.', 'تعذّر تحميل ملفاتك.')); }
    };
    void load();
    return () => { live = false; window.clearTimeout(timer); };
  }, [number, token]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (err && !v) return <div className="wrap page narrow"><p className="field-err" role="alert"><AlertCircle size={14} />{err}</p><A to="" className="btn ghost">{t('Back to the shop', 'العودة للمتجر')}</A></div>;
  if (!v) return <div className="wrap page narrow"><p className="muted" role="status">{t('Loading…', 'جارٍ التحميل…')}</p></div>;
  const paid = v.payment?.status === 'paid';
  return (
    <div className="wrap page narrow">
      <div className="page-h"><h1>{t('Your downloads', 'تحميلاتك')}</h1><p className="muted">{t('Order', 'الطلب')} <span className="num">{v.number}</span></p></div>
      {v.stage === 'cancelled' ? <p className="field-err" role="alert"><AlertCircle size={14} />{t('This order was cancelled, so there is nothing to download.', 'أُلغي هذا الطلب، فلا توجد ملفات للتحميل.')}</p>
        : !paid ? <div className="info-card" role="status"><Clock size={20} /><div><b>{t('Waiting for your payment', 'بانتظار تأكيد الدفع')}</b><p className="muted small">{t('Your links appear here the moment the payment is confirmed. You can keep this page open.', 'تظهر الروابط هنا فور تأكيد الدفع، ويمكنك إبقاء الصفحة مفتوحة.')}</p></div></div>
        : <>
          <p className="ok-note"><CheckCircle2 size={16} />{t('Payment confirmed.', 'تم تأكيد الدفع.')}</p>
          {v.downloads && v.downloads.length > 0 ? <DownloadList items={v.downloads} /> : <p className="muted">{t('This order has no downloads.', 'لا توجد ملفات للتحميل في هذا الطلب.')}</p>}
          <p className="muted small">{t('Save this page address: you can come back to it any time until the links expire.', 'احفظ عنوان هذه الصفحة لتعود إليها في أي وقت قبل انتهاء الروابط.')}</p>
        </>}
      <div className="btns"><A to="shop" className="btn ghost">{t('Keep shopping', 'متابعة التسوّق')}</A></div>
    </div>
  );
}
