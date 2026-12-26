import { lazy, Suspense, useMemo, useRef, useState, type FormEvent } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import { useLang } from '../../shared/i18n';
import { ApiError, api, connected } from '../../shared/api';
import { go } from '../../shared/router';
import { categories, img, products } from '../../shared/data';
import { useStore } from '../state';
import { A } from '../ui';
import { dropQuoteDraft, quoteDraft } from './Quote';

const Auth = lazy(() => import('../later').then(m => ({ default: m.Auth })));

/** The quote form on the contact page: signed-in customers choose any product, say how many and what they need, and the price comes back by email and in their account. */
export default function QuoteRequest({ slug }: { slug?: string }) {
  const { t, tx, lang } = useLang();
  const { user } = useStore();
  const opened = useRef(Date.now());
  const [draft] = useState(() => { const d = quoteDraft(); return d && (!slug || d.slug === slug) ? d : null; });   // the choices made on the product page, when the customer came from one
  const list = useMemo(() => products.filter(p => p.status === 'published' && p.kind !== 'digital'), []);
  const [pick, setPick] = useState(() => { const s = slug ?? draft?.slug; return list.some(p => p.slug === s) ? s! : ''; });
  const [f, setF] = useState({ name: null as string | null, phone: null as string | null, message: '', website: '' });
  const [qty, setQty] = useState(draft ? String(draft.line.qty) : '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ number: string; token: string } | null>(null);
  const shelves = useMemo(() => {
    const by = (a: { name: { en: string; ar: string } }, b: { name: { en: string; ar: string } }) => tx(a.name).localeCompare(tx(b.name), lang);
    const known = new Set(categories.map(c => c.id));
    return [...categories.map(c => ({ id: c.id, label: tx(c.name), items: list.filter(p => p.cat === c.id).sort(by) })), { id: '-', label: t('Other', 'أخرى'), items: list.filter(p => !known.has(p.cat)).sort(by) }].filter(s => s.items.length);
  }, [list, lang]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (!user) return (
    <div className="quote-login">
      <p className="muted">{t('Sign in first, so your request and its price are kept in your account.', 'سجّل الدخول أولاً، ليُحفظ طلبك وسعره في حسابك.')}</p>
      <Suspense fallback={<p className="muted" role="status">{t('Loading…', 'جارٍ التحميل…')}</p>}><Auth back="contact" /></Suspense>
    </div>
  );
  const p = list.find(x => x.slug === pick), kept = p && draft?.slug === p.slug ? draft : null;
  const name = f.name ?? user.name ?? '', phone = f.phone ?? (user.phone ?? '').replace(/\D/g, '').slice(-8);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (busy) return;
    const digits = phone.replace(/\D/g, ''), n = Math.round(Number(qty));
    if (!p) { setErr(t('Choose the product.', 'اختر المنتج.')); return; }
    if (!(n >= 1)) { setErr(t('Enter how many pieces you need.', 'اكتب عدد القطع المطلوبة.')); return; }
    if (!kept && f.message.trim().length < 5) { setErr(t('Write the details: size, printing, finish and the date you need it.', 'اكتب التفاصيل: المقاس والطباعة والتشطيب والتاريخ المطلوب.')); return; }
    if (name.trim().length < 2) { setErr(t('Enter your name.', 'اكتب اسمك.')); return; }
    if (!/^[2569]\d{7}$/.test(digits)) { setErr(t('Kuwaiti numbers have 8 digits and start with 5, 6, 9 or 2.', 'رقم الكويت من 8 أرقام ويبدأ بـ 5 أو 6 أو 9 أو 2.')); return; }
    setBusy(true); setErr('');
    try {
      const r = connected ? await api.post<{ quote: { number: string; token: string } }>('/quotes', { name: name.trim(), phone: `+965${digits}`, language: lang, message: f.message.trim() || undefined, line: { ...(kept?.line ?? {}), productId: p.id, qty: n }, website: f.website, elapsedMs: Date.now() - opened.current }) : { quote: { number: 'Q-1001', token: 'demo' } };
      dropQuoteDraft(); setDone(r.quote);
    } catch (x) { setErr(x instanceof ApiError ? (x.status === 401 ? t('Your sign-in has ended. Reload the page and sign in again.', 'انتهى تسجيل دخولك. حدّث الصفحة وسجّل الدخول مرة أخرى.') : x.message) : t('Could not send your request. Try again.', 'تعذّر إرسال طلبك. حاول مرة أخرى.')); }
    finally { setBusy(false); }
  };
  if (done) return (
    <div className="sent" role="status"><CheckCircle2 size={34} /><h3>{t('Your request is in.', 'وصلنا طلبك.')} <span className="num" dir="ltr">{done.number}</span></h3>
      <p className="muted">{t('We email you the price with a link to accept it and pay on the site. It also shows in your account, under Quotes.', 'نرسل لك السعر على الإيميل مع رابط لقبوله والدفع من الموقع، ويظهر أيضاً في حسابك ضمن «عروض الأسعار».')}</p>
      <button type="button" className="btn primary" onClick={() => go(`quote/${done.token}`)}>{t('Follow the request', 'متابعة الطلب')}</button></div>
  );
  return (
    <form className="quote-f" onSubmit={e => { void submit(e); }} noValidate>
      <p className="muted small span2">{t('For special sizes and large quantities. To order at the price on the site, add the product to your cart from its own page.', 'للمقاسات الخاصة والكميات الكبيرة. وللطلب بالسعر المعروض في الموقع، أضف المنتج إلى السلة من صفحته مباشرة.')}</p>
      <div className="field span2"><label htmlFor="q-prod">{t('Product', 'المنتج')}</label>
        <select id="q-prod" value={pick} onChange={e => { setPick(e.target.value); setErr(''); }}>
          <option value="" disabled>{t('Choose a product', 'اختر المنتج')}</option>
          {shelves.map(s => <optgroup key={s.id} label={s.label}>{s.items.map(x => <option key={x.id} value={x.slug}>{tx(x.name)}</option>)}</optgroup>)}
        </select></div>
      {p && <div className="quote-p"><img src={img(p.images[0])} alt="" /><span><b>{tx(p.name)}</b>{kept?.spec && <small className="muted">{kept.spec}</small>}<A to={`product/${p.slug}`} className="link small">{t('Open the product and its prices', 'افتح صفحة المنتج وأسعاره')}</A></span></div>}
      <div className="field span2"><label htmlFor="q-q">{t('Quantity', 'الكمية')}</label><input id="q-q" inputMode="numeric" value={qty} onChange={e => setQty(e.target.value.replace(/[^\d]/g, '').slice(0, 6))} /></div>
      <div className="field span2"><label htmlFor="q-m">{t('Details', 'التفاصيل')}</label><textarea id="q-m" rows={4} maxLength={2000} value={f.message} onChange={e => setF({ ...f, message: e.target.value })} placeholder={t('Size, printing, finish, the date you need it…', 'المقاس، الطباعة، التشطيب، التاريخ المطلوب…')} /></div>
      <div className="field"><label htmlFor="q-n">{t('Name', 'الاسم')}</label><input id="q-n" autoComplete="name" value={name} onChange={e => setF({ ...f, name: e.target.value })} /></div>
      <div className="field"><label htmlFor="q-p">{t('Mobile', 'رقم الجوال')}</label><div className="phone" dir="ltr"><span>+965</span><input id="q-p" inputMode="tel" autoComplete="tel-national" maxLength={9} value={phone} onChange={e => setF({ ...f, phone: e.target.value })} /></div></div>
      <p className="muted small span2">{t('The price is sent to', 'يصلك السعر على')} <bdi dir="ltr">{user.email}</bdi></p>
      <input type="text" tabIndex={-1} autoComplete="off" aria-hidden="true" value={f.website} onChange={e => setF({ ...f, website: e.target.value })} style={{ position: 'absolute', insetInlineStart: 0, width: 1, height: 1, padding: 0, border: 0, opacity: 0, clipPath: 'inset(50%)', pointerEvents: 'none' }} />
      {err && <p className="field-err span2" role="alert"><AlertCircle size={14} />{err}</p>}
      <button type="submit" className="btn primary block span2" disabled={busy}>{busy ? t('Sending…', 'جارٍ الإرسال…') : t('Send the request', 'إرسال الطلب')}</button>
    </form>
  );
}
