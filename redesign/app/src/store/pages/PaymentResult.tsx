import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, FileUp } from 'lucide-react';
import { useLang, useMoney } from '../../shared/i18n';
import { ApiError, api } from '../../shared/api';
import { go } from '../../shared/router';
import { payOnline } from '../../shared/config';
import { track } from '../../shared/track';
import { A } from '../ui';
import { useStore } from '../state';

type View = { number: string; stage: string; deliveryMethod: string; totals: { total: number }; payment: { status: string } | null; items: { name: { en: string; ar: string }; qty: number; canUpload?: boolean; takesFile?: boolean; files?: unknown[] }[] };

/** Where the gateway sends the customer back. The server has already asked the gateway; this page shows what it found and keeps checking while it is unclear. */
export default function PaymentResultPage({ number, token, result }: { number: string; token: string; result?: string }) {
  const { t, tx } = useLang();
  const money = useMoney();
  const { cart, orderPaid } = useStore();
  const [v, setV] = useState<View | null>(null);
  const [err, setErr] = useState('');
  const [retryErr, setRetryErr] = useState('');
  useEffect(() => {
    let live = true; let timer = 0; let tries = 0;
    const load = async () => {
      try {
        const r = await api.get<{ order: View }>(`/orders/${encodeURIComponent(number)}?token=${encodeURIComponent(token)}`);
        if (!live) return;
        setV(r.order); setErr('');
        if (r.order.payment?.status !== 'paid' && result !== 'failed' && ++tries < 15) timer = window.setTimeout(load, 4000);   // the gateway's own notice can arrive a moment later
      } catch (e) { if (live) setErr(e instanceof ApiError ? e.message : t('Could not load your order.', 'تعذّر تحميل طلبك.')); }
    };
    void load();
    return () => { live = false; window.clearTimeout(timer); };
  }, [number, token, result]);   // eslint-disable-line react-hooks/exhaustive-deps
  const paid = v?.payment?.status === 'paid';
  useEffect(() => {
    if (!paid || !v) return;
    orderPaid(v.number);   // only now do its items leave the cart
    track('Purchase', { value: v.totals.total, currency: 'KWD', content_type: 'product', order_id: v.number }, `purchase-${v.number}`);
    if (v.deliveryMethod === 'digital') go(`downloads/${v.number}/${token}`);
  }, [paid]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (err && !v) return <div className="wrap page narrow"><p className="field-err" role="alert"><AlertCircle size={14} />{err}</p><A to="" className="btn ghost">{t('Back to the shop', 'العودة للمتجر')}</A></div>;
  if (!v) return <div className="wrap page narrow"><p className="muted" role="status">{t('Checking your payment…', 'جارٍ التحقق من الدفع…')}</p></div>;
  const retry = async () => { setRetryErr(''); try { await payOnline(number, token); } catch (e) { setRetryErr(e instanceof ApiError ? e.message : t('Could not start the payment.', 'تعذّر بدء الدفع.')); } };
  return (
    <div className="wrap page narrow">
      <div className="page-h"><h1>{paid ? t('Payment received', 'تم استلام الدفع') : result === 'failed' ? t('Payment did not go through', 'لم تتم عملية الدفع') : t('Confirming your payment', 'نتأكد من الدفع')}</h1>
        <p className="muted">{t('Order', 'الطلب')} <span className="num">{v.number}</span> · <span className="num">{money(v.totals.total)}</span></p></div>
      {paid ? <>
        <p className="ok-note"><CheckCircle2 size={16} />{t('Thank you. We have your payment and your order is moving.', 'شكراً لك. استلمنا الدفع وبدأنا العمل على طلبك.')}</p>
        <ul className="muted small">{v.items.map((i, k) => <li key={k}>{tx(i.name)} × {i.qty}</li>)}</ul>
        {v.items.some(i => i.canUpload && i.takesFile && !i.files?.length)
          ? <div className="info-card"><FileUp size={20} /><div><b>{t('One thing left: your design file', 'بقي شيء واحد: ملف التصميم')}</b><p className="muted small">{t('Upload it now or later from your order page. The link is in your email too.', 'ارفعه الآن أو لاحقاً من صفحة طلبك. الرابط في إيميلك أيضاً.')}</p><A to={`track/${v.number}/${token}`} className="btn primary">{t('Upload my file', 'ارفع ملفي')}</A></div></div>
          : <A to={`track/${v.number}/${token}`} className="btn primary lg">{t('Track this order', 'تتبّع هذا الطلب')}</A>}
      </> : result === 'failed' ? <>
        <p className="field-err" role="alert"><AlertCircle size={14} />{t('The payment was cancelled or declined. Nothing was charged. Your cart is saved: pay now, or go back and change it.', 'أُلغي الدفع أو رُفض ولم يُخصم أي مبلغ. سلتك محفوظة: ادفع الآن أو ارجع لتعديلها.')}</p>
        <div className="btns"><button type="button" className="btn primary" onClick={retry}>{t('Try paying again', 'حاول الدفع مرة أخرى')}</button>{cart.length > 0 ? <A to="cart" className="btn ghost">{t('Back to my cart', 'العودة إلى السلة')}</A> : <A to={`track/${v.number}/${token}`} className="btn ghost">{t('Track this order', 'تتبّع هذا الطلب')}</A>}</div>
        {retryErr && <p className="field-err" role="alert"><AlertCircle size={14} />{retryErr}</p>}
      </> : <>
        <div className="info-card" role="status"><Clock size={20} /><div><b>{t('Waiting for the bank', 'بانتظار تأكيد البنك')}</b><p className="muted small">{t('This usually takes a few seconds. You can keep this page open; if you already paid, do not pay again.', 'يستغرق ذلك ثوانٍ عادة. أبقِ الصفحة مفتوحة، وإن كنت قد دفعت فلا تدفع مرة أخرى.')}</p></div></div>
        <A to={`track/${v.number}/${token}`} className="btn ghost">{t('Track this order', 'تتبّع هذا الطلب')}</A>
      </>}
    </div>
  );
}
