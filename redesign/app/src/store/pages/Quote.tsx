import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, CheckCircle2, Clock, Lock, X } from 'lucide-react';
import { useLang, useMoney, type L10n } from '../../shared/i18n';
import { ApiError, api, connected } from '../../shared/api';
import { cleanEmail } from '../../shared/email';
import { go } from '../../shared/router';
import { defaultSelection, img, products, type Product } from '../../shared/data';
import { useStore } from '../state';
import { A } from '../ui';

export type QuoteLine = { productId: number; qty: number; [k: string]: unknown };

/** "Request a quote" on a product page: the choices already made go with it, the answer comes by email with a link to pay. */
export function QuoteButton({ p, line, spec, className = 'btn ghost block', children }: { p: Product; line: QuoteLine; spec: string; className?: string; children: string }) {
  const { t, tx, lang } = useLang();
  const { user } = useStore();
  const box = useRef<HTMLDialogElement>(null);
  const opened = useRef(0);
  const [f, setF] = useState({ name: '', email: '', phone: '', message: '', website: '' });
  const [qty, setQty] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ number: string; token: string } | null>(null);
  useEffect(() => () => { document.body.style.overflow = ''; }, []);
  const open = () => {
    opened.current = Date.now(); setDone(null); setErr(''); setQty(String(line.qty || 1));
    setF(x => ({ ...x, name: x.name || user?.name || '', email: x.email || user?.email || '', phone: x.phone || (user?.phone ?? '').replace(/\D/g, '').slice(-8) }));
    box.current?.showModal(); document.body.style.overflow = 'hidden';
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (busy) return;
    const digits = f.phone.replace(/\D/g, ''), n = Math.round(Number(qty));
    if (!(n >= 1)) { setErr(t('Enter how many pieces you need.', 'اكتب عدد القطع المطلوبة.')); return; }
    if (f.name.trim().length < 2) { setErr(t('Enter your name.', 'اكتب اسمك.')); return; }
    if (!/^\S+@\S+\.\S+$/.test(cleanEmail(f.email))) { setErr(t('Enter a valid email: the price is sent there.', 'اكتب إيميلاً صحيحاً، لأن السعر يصلك عليه.')); return; }
    if (!/^[2569]\d{7}$/.test(digits)) { setErr(t('Kuwaiti numbers have 8 digits and start with 5, 6, 9 or 2.', 'رقم الكويت من 8 أرقام ويبدأ بـ 5 أو 6 أو 9 أو 2.')); return; }
    setBusy(true); setErr('');
    try {
      const r = connected ? await api.post<{ quote: { number: string; token: string } }>('/quotes', { name: f.name.trim(), email: cleanEmail(f.email), phone: `+965${digits}`, language: lang, message: f.message.trim() || undefined, line: { ...line, qty: n }, website: f.website, elapsedMs: Date.now() - opened.current }) : { quote: { number: 'Q-1001', token: 'demo' } };
      setDone(r.quote);
    } catch (x) { setErr(x instanceof ApiError ? x.message : t('Could not send your request. Try again.', 'تعذّر إرسال طلبك. حاول مرة أخرى.')); }
    finally { setBusy(false); }
  };
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF(x => ({ ...x, [k]: e.target.value }));
  return (
    <>
      <button type="button" className={className} onClick={open}>{children}</button>
      {createPortal(<dialog ref={box} className="policy-box quote-box" aria-label={t('Request a quote', 'اطلب عرض سعر')} onClick={e => { if (e.target === box.current) box.current?.close(); }} onClose={() => { document.body.style.overflow = ''; }}>
        <div className="policy-in">
          <header><h2>{t('Request a quote', 'اطلب عرض سعر')}</h2><button type="button" className="icon-btn" aria-label={t('Close', 'إغلاق')} onClick={() => box.current?.close()}><X size={20} /></button></header>
          {done ? <div className="sent" role="status"><CheckCircle2 size={34} /><h3>{t('Your request is in.', 'وصلنا طلبك.')} <span className="num" dir="ltr">{done.number}</span></h3>
            <p className="muted">{t('We email you the price with a link to accept it and pay on the site. It also shows in your account, under Quotes.', 'نرسل لك السعر على الإيميل مع رابط لقبوله والدفع من الموقع، ويظهر أيضاً في حسابك ضمن «عروض الأسعار».')}</p>
            <button type="button" className="btn primary" onClick={() => { box.current?.close(); go(`quote/${done.token}`); }}>{t('Follow the request', 'متابعة الطلب')}</button></div>
          : <form className="quote-f" onSubmit={e => { void submit(e); }} noValidate>
            <div className="quote-p"><img src={img(p.images[0])} alt="" /><span><b>{tx(p.name)}</b>{spec && <small className="muted">{spec}</small>}</span></div>
            <div className="field"><label htmlFor="q-q">{t('Quantity', 'الكمية')}</label><input id="q-q" inputMode="numeric" value={qty} onChange={e => setQty(e.target.value.replace(/[^\d]/g, '').slice(0, 7))} /></div>
            <div className="field"><label htmlFor="q-n">{t('Name', 'الاسم')}</label><input id="q-n" autoComplete="name" value={f.name} onChange={set('name')} /></div>
            <div className="field"><label htmlFor="q-e">{t('Email', 'الإيميل')}</label><input id="q-e" type="email" autoComplete="email" dir="ltr" value={f.email} onChange={set('email')} /></div>
            <div className="field"><label htmlFor="q-p">{t('Mobile', 'رقم الجوال')}</label><div className="phone" dir="ltr"><span>+965</span><input id="q-p" inputMode="tel" autoComplete="tel-national" maxLength={9} value={f.phone} onChange={set('phone')} /></div></div>
            <div className="field span2"><label htmlFor="q-m">{t('What do you need?', 'ماذا تحتاج؟')} <span className="muted">· {t('optional', 'اختياري')}</span></label><textarea id="q-m" rows={3} maxLength={2000} value={f.message} onChange={set('message')} placeholder={t('Size, finish, the date you need it…', 'المقاس، التشطيب، التاريخ المطلوب…')} /></div>
            <input type="text" tabIndex={-1} autoComplete="off" aria-hidden="true" value={f.website} onChange={set('website')} style={{ position: 'absolute', insetInlineStart: 0, width: 1, height: 1, padding: 0, border: 0, opacity: 0, clipPath: 'inset(50%)', pointerEvents: 'none' }} />
            {err && <p className="field-err span2" role="alert"><AlertCircle size={14} />{err}</p>}
            <button type="submit" className="btn primary block span2" disabled={busy}>{busy ? t('Sending…', 'جارٍ الإرسال…') : t('Send the request', 'إرسال الطلب')}</button>
          </form>}
        </div>
      </dialog>, document.body)}
    </>
  );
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
        {(v.state === 'expired' || v.state === 'declined') && <><p className="muted">{v.state === 'expired' ? t('This price has expired. Ask for a new one.', 'انتهت صلاحية هذا السعر. اطلب عرضاً جديداً.') : t('We cannot offer this job right now.', 'لا يمكننا تنفيذ هذا الطلب حالياً.')}</p>{v.slug && <A to={`product/${v.slug}`} className="btn ghost">{t('Open the product', 'افتح المنتج')}</A>}</>}
      </section>
    </div>
  );
}
