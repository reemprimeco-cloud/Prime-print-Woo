import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, Lock } from 'lucide-react';
import { useLang, useMoney, type L10n } from '../../shared/i18n';
import { ApiError, api } from '../../shared/api';
import { go } from '../../shared/router';
import { defaultSelection, img, products, type Product } from '../../shared/data';
import { useStore } from '../state';
import { A } from '../ui';

export type QuoteLine = { productId: number; qty: number; [k: string]: unknown };

type Draft = { slug: string; line: QuoteLine; spec: string; at: number };
const DRAFT = 'quote-draft';
/** The choices made on a product page, on their way to the quote form. Kept for this tab only, so they are still there after signing in. */
export function quoteDraft(): Draft | null { try { const d = JSON.parse(sessionStorage.getItem(DRAFT) ?? 'null') as Draft | null; return d?.slug && d.line?.productId && Date.now() - d.at < 30 * 60e3 ? d : null; } catch { return null; } }
export function dropQuoteDraft() { try { sessionStorage.removeItem(DRAFT); } catch { /* private mode */ } }

/** Only on products (or bag runs) the site has no price for: opens the quote form on the contact page with the choices already made. */
export function QuoteButton({ p, line, spec, className = 'btn ghost block', children }: { p: Product; line: QuoteLine; spec: string; className?: string; children: string }) {
  const open = () => { try { sessionStorage.setItem(DRAFT, JSON.stringify({ slug: p.slug, line, spec, at: Date.now() } satisfies Draft)); } catch { /* private mode: the product is still chosen */ } go(`contact/quote/${p.slug}`); };
  return <button type="button" className={className} onClick={open}>{children}</button>;
}

type View = { number: string; state: 'open' | 'quoted' | 'expired' | 'paid' | 'declined'; productId: number | null; slug: string | null; product: L10n; image: string | null; qty: number; spec: { value: L10n }[]; message: string | null; total: number | null; note: string | null; validUntil: string | null; available: boolean };

/** The customer's quote: the price when it is ready, and the way into the normal checkout. */
export default function QuotePage({ token }: { token: string }) {
  const { t, tx, lang } = useLang();
  const money = useMoney();
  const { cart, remove, addLines } = useStore();
  const [v, setV] = useState<View | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { api.get<{ quote: View }>(`/quotes/${encodeURIComponent(token)}`).then(r => setV(r.quote)).catch(e => setErr(e instanceof ApiError && e.status === 404 ? t('We could not find this quote. Check the link in your email.', 'لم نجد هذا العرض. تأكد من الرابط في الإيميل.') : t('Something went wrong. Try again.', 'حدث خطأ. حاول مرة أخرى.'))); }, [token]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <div className="wrap page narrow"><p className="field-err" role="alert"><AlertCircle size={14} />{err}</p><A to="shop" className="btn ghost">{t('Back to the shop', 'العودة للمتجر')}</A></div>;
  if (!v) return <div className="wrap page narrow"><p className="muted" role="status">{t('Loading…', 'جارٍ التحميل…')}</p></div>;
  const p = products.find(x => x.id === v.productId);
  const until = v.validUntil ? new Date(`${v.validUntil}T12:00:00Z`).toLocaleDateString(lang === 'ar' ? 'ar-KW-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  const accept = () => {
    if (!p || v.total == null) return;
    for (const l of cart) if ((l.custom?.api as { quote?: string } | undefined)?.quote === token) remove(l.key);
    addLines([{ productId: p.id, sel: defaultSelection(p), artwork: { kind: 'later' }, custom: { total: v.total, qty: v.qty, spec: [...v.spec.map(s => tx(s.value)), `${t('Quote', 'عرض سعر')} ${v.number}`], api: { quote: token } } }]);
    go('checkout');
  };
  return (
    <div className="wrap page narrow">
      <div className="page-h"><h1>{v.state === 'quoted' ? t('Your quote is ready', 'عرض السعر جاهز') : t('Your quote', 'عرض السعر')}</h1><p className="muted"><span className="num" dir="ltr">{v.number}</span></p></div>
      <section className="co-sec quote-v">
        <div className="quote-p">{v.image && <img src={img(v.image)} alt="" />}<span><b>{tx(v.product)} <span className="muted num">× {v.qty.toLocaleString('en-US')}</span></b><small className="muted">{v.spec.map(s => tx(s.value)).join(' · ')}</small></span></div>
        {v.message && <p className="muted small">{t('Your request', 'طلبك')}: <bdi>{v.message}</bdi></p>}
        {v.state === 'open' && <div className="info-card" role="status"><Clock size={20} /><div><b>{t('We are preparing your price', 'نجهّز لك السعر')}</b><p className="muted small">{t('We email you as soon as it is ready. It appears on this page too.', 'نرسل لك إيميلاً فور جاهزيته، ويظهر في هذه الصفحة أيضاً.')}</p></div></div>}
        {v.state === 'quoted' && v.total != null && <>
          {v.note && <p className="quote-note"><bdi>{v.note}</bdi></p>}
          <p className="quote-total"><span className="muted">{t('Total', 'الإجمالي')}</span><b className="num">{money(v.total)}</b></p>
          {until && <p className="muted small">{t(`Valid until ${until}. Delivery is added at checkout.`, `السعر صالح حتى ${until}. يُضاف التوصيل عند الدفع.`)}</p>}
          {p ? <button type="button" className="btn primary block lg" onClick={accept}><Lock size={16} />{t('Accept and pay', 'قبول العرض والدفع')}</button> : <p className="field-err" role="alert"><AlertCircle size={14} />{t('This product is not available right now. Please contact us.', 'هذا المنتج غير متاح حالياً. يرجى التواصل معنا.')}</p>}
        </>}
        {v.state === 'paid' && <p className="ok-note"><CheckCircle2 size={16} />{t('This quote is paid. Your order is on its way.', 'تم دفع هذا العرض، وطلبك قيد التنفيذ.')}</p>}
        {(v.state === 'expired' || v.state === 'declined') && <><p className="muted">{v.state === 'expired' ? t('This price has expired. Ask for a new one.', 'انتهت صلاحية هذا السعر. اطلب عرضاً جديداً.') : t('We cannot offer this job right now.', 'لا يمكننا تنفيذ هذا الطلب حالياً.')}</p>{v.slug && <A to={`contact/quote/${v.slug}`} className="btn ghost">{t('Ask for a new price', 'اطلب سعراً جديداً')}</A>}</>}
      </section>
    </div>
  );
}
