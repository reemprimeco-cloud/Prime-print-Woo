import { qtyText } from '../qtyText';
import { PolicyLink } from './Policies';
import { cleanEmail } from '../../shared/email';
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, Apple, RefreshCw, ArrowLeft, Bell, Check, ChevronRight, Eye, EyeOff, FileText, LogOut, Mail, MapPin, Package, Pencil, Plus, Star, Trash2, Truck, User as UserIcon, X, Download } from 'lucide-react';
import { useDate, useLang, useMoney } from '../../shared/i18n';
import { governorates, img, orders as allOrders, products, type Address, type Order, type Stage } from '../../shared/data';
import { go } from '../../shared/router';
import { A } from '../ui';
import { useStore } from '../state';
import { ApiError, api, connected } from '../../shared/api';
import LocationPin from '../LocationPin';
import { publicConfig } from '../../shared/config';
import { appleSheet, enablePush, hasAppleSheet, inApp, pushState } from '../nativeApp';

/* ============================== AUTH ============================== */
type Step = 'email' | 'password' | 'code' | 'create';

/** Google refuses to open its sign-in inside other apps' built-in browsers (Instagram, Facebook, our own app shell): there the button stays hidden and the email code is used. */
const EMBEDDED = /FBAN|FBAV|FB_IAB|Instagram|Snapchat|TikTok|musical_ly|BytedanceWebview|Line\/|MicroMessenger|; wv\)/i;
const GoogleMark = () => <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" /><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" /><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" /><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" /></svg>;

const AppleMark = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" /></svg>;

export function Auth({ back: to }: { back?: 'contact' } = {}) {
  const { t, lang } = useLang();
  const [google, setGoogle] = useState(false);
  const [apple, setApple] = useState(() => connected && hasAppleSheet());   // in the app: only in builds that have Apple's own sheet
  const [fromCheckout] = useState(() => { try { return sessionStorage.getItem('login-back') === 'checkout'; } catch { return false; } });
  useEffect(() => { if (connected && !inApp()) void publicConfig().then(c => { setGoogle(!!c.googleLogin && !EMBEDDED.test(navigator.userAgent)); setApple(!!c.appleLogin); }); }, []);
  useEffect(() => { if (/[?&]apple=failed/.test(location.hash)) { setErr(t('Apple sign-in did not finish. Try again, or use your email.', 'لم يكتمل الدخول بحساب Apple. حاول مرة أخرى أو استخدم إيميلك.')); history.replaceState(history.state, '', '#/account'); } }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (/[?&]google=failed/.test(location.hash)) { setErr(t('Google sign-in did not finish. Try again, or use your email.', 'لم يكتمل الدخول بحساب Google. حاول مرة أخرى أو استخدم إيميلك.')); history.replaceState(history.state, '', '#/account'); } }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const { signIn, showToast } = useStore();
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [show, setShow] = useState(false);
  const [name, setName] = useState('');
  const [code, setCode] = useState(['', '', '', '', '', '']);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const boxes = useRef<(HTMLInputElement | null)[]>([]);

  const known = email.trim().toLowerCase() !== 'new@example.com'; // demo: this address has no account yet
  const done = (via: 'email' | 'email-code' | 'apple') => {
    setBusy(true);
    window.setTimeout(() => {
      signIn({ name: name || 'Noura Al-Mutairi', email: email || 'noura@example.com', phone: '55501201', via });
      showToast(t('Welcome back', 'أهلاً بعودتك'));
    }, 700);
  };
  const enter = async (via: 'email-code' | 'apple') => {
    const { customer } = await api.get<{ customer: { name: string | null; email: string; phone: string | null } }>('/me');
    signIn({ name: customer.name || customer.email.split('@')[0], email: customer.email, phone: (customer.phone ?? '').replace(/^\+965/, ''), via });
    showToast(t('Welcome', 'أهلاً بك'));
  };
  const appleInApp = async () => {
    setErr(''); setBusy(true);
    try { if (await appleSheet()) { await enter('apple'); if (fromCheckout && !to) go('checkout'); } }
    catch (x) { setErr(x instanceof ApiError ? x.message : t('Apple sign-in did not finish. Try again, or use your email.', 'لم يكتمل الدخول بحساب Apple. حاول مرة أخرى أو استخدم إيميلك.')); }
    finally { setBusy(false); }
  };
  /** Connected site: a 6-digit code by email is the only sign-in. A first code creates the account. */
  const nextLive = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    try {
      if (step === 'email') {
        if (!/^\S+@\S+\.\S+$/.test(cleanEmail(email))) { setErr(t('Enter a valid email address.', 'اكتب إيميلاً صحيحاً.')); return; }
        setBusy(true);
        await api.post('/auth/code/request', { email: cleanEmail(email), language: document.documentElement.lang === 'en' ? 'en' : 'ar' });
        setStep('code');
      } else {
        const digits = code.join('');
        if (digits.length < 6) { setErr(t('Enter all 6 digits.', 'اكتب الأرقام الستة.')); return; }
        setBusy(true);
        await api.post('/auth/code/verify', { email: cleanEmail(email), code: digits });
        await enter('email-code');
      }
    } catch (x) { setErr(x instanceof ApiError ? x.message : t('Something went wrong. Try again.', 'حدث خطأ، حاول مجدداً.')); }
    finally { setBusy(false); }
  };
  const next = (e: React.FormEvent) => {
    if (connected) { void nextLive(e); return; }
    e.preventDefault(); setErr('');
    if (step === 'email') {
      if (!/^\S+@\S+\.\S+$/.test(email)) { setErr(t('Enter a valid email address.', 'اكتب إيميلاً صحيحاً.')); return; }
      setStep(known ? 'password' : 'create');
    } else if (step === 'password') {
      if (pw.length < 6) { setErr(t('That password is too short. Try again, or get a code by email.', 'كلمة المرور قصيرة. حاول مجدداً أو اطلب رمزاً على الإيميل.')); return; }
      done('email');
    } else if (step === 'code') {
      if (code.join('').length < 6) { setErr(t('Enter all 6 digits.', 'اكتب الأرقام الستة.')); return; }
      done('email-code');
    } else {
      if (name.trim().length < 2) { setErr(t('Tell us your name.', 'اكتب اسمك.')); return; }
      if (pw.length < 8) { setErr(t('Use at least 8 characters.', 'استخدم 8 أحرف على الأقل.')); return; }
      done('email');
    }
  };
  useEffect(() => { if (step === 'code') boxes.current[0]?.focus(); }, [step]);
  const setDigit = (i: number, v: string) => {
    const d = v.replace(/\D/g, '');
    if (d.length > 1) { const arr = d.slice(0, 6).split(''); setCode([...arr, ...Array(6 - arr.length).fill('')]); boxes.current[Math.min(5, arr.length)]?.focus(); return; }
    setCode(c => c.map((x, k) => (k === i ? d : x)));
    if (d && i < 5) boxes.current[i + 1]?.focus();
  };

  const titles: Record<Step, [string, string]> = {
    email: [t('Sign in or create an account', 'سجّل الدخول أو أنشئ حساباً'), t('Track your orders and reorder in one tap.', 'تابع طلباتك وأعد الطلب بضغطة.')],
    password: [t('Welcome back', 'أهلاً بعودتك'), email],
    code: [t('Check your inbox', 'تفقّد بريدك'), t(`We sent a 6-digit code to ${email}`, `أرسلنا رمزاً من 6 أرقام إلى ${email}`)],
    create: [t('Create your account', 'أنشئ حسابك'), email],
  };

  const back = to ?? (fromCheckout ? 'checkout' : 'account'), onApple = /iPhone|iPad|Macintosh/.test(navigator.userAgent), both = google && apple;   // side by side the names alone fit; screen readers still hear the full sentence
  const appleFull = t('Continue with Apple', 'المتابعة باستخدام Apple'), googleFull = t('Continue with Google', 'المتابعة باستخدام Google'), appleText = <><AppleMark />{both ? 'Apple' : appleFull}</>;
  const googleBtn = google && <a key="g" className="btn google" aria-label={googleFull} href={`/auth/google/start?lang=${lang}&back=${back}`}><GoogleMark />{both ? 'Google' : googleFull}</a>;
  const appleBtn = apple && (inApp() ? <button key="a" type="button" className="btn apple" aria-label={appleFull} disabled={busy} onClick={() => void appleInApp()}>{appleText}</button> : <a key="a" className="btn apple" aria-label={appleFull} href={`/auth/apple/start?back=${back}`}>{appleText}</a>);

  return (
    <div className={`auth ${to ? 'bare' : ''}`}>
      {!to && <div className="auth-art" aria-hidden>
        {['cat-stickers.jpg', 'luxury-box.jpg', 'cat-stationery.jpg'].map((s, i) => <motion.img key={s} src={img(s)} alt="" initial={{ opacity: 0, rotate: 0, y: 30 }} animate={{ opacity: 1, rotate: (i - 1) * 8, y: 0 }} transition={{ delay: .1 * i, type: 'spring', stiffness: 120, damping: 16 }} />)}
      </div>}
      <form className="auth-card" onSubmit={next} noValidate>
        {step !== 'email' && <button type="button" className="linkbtn back" onClick={() => { setStep('email'); setErr(''); }}><ArrowLeft size={16} className="flip" />{t('Change email', 'تغيير الإيميل')}</button>}
        <AnimatePresence mode="wait">
          <motion.div key={step} initial={{ opacity: 0, x: 18 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -18 }} transition={{ duration: .25 }} className="auth-step">
            <h1>{titles[step][0]}</h1>
            <p className="muted" dir={step === 'password' || step === 'create' ? 'ltr' : undefined}>{titles[step][1]}</p>

            {step === 'email' && (
              <>
                {!connected && <>
                <button type="button" className="btn apple block lg" onClick={() => { setEmail('noura@privaterelay.appleid.com'); done('apple'); }}><Apple size={18} />{t('Continue with Apple', 'المتابعة باستخدام Apple')}</button>
                <div className="or"><span>{t('or with email', 'أو بالإيميل')}</span></div>
                </>}
                {(google || apple) && <>
                <div className="sso">{(onApple ? [appleBtn, googleBtn] : [googleBtn, appleBtn])}</div>
                <div className="or"><span>{t('or with email', 'أو بالإيميل')}</span></div>
                </>}
                <div className="field"><label htmlFor="au-email">{t('Email', 'الإيميل')}</label>
                  <div className="field-in"><Mail size={17} /><input id="au-email" type="email" autoComplete="email" dir="ltr" value={email} onChange={e => setEmail(e.target.value)} placeholder="name@example.com" aria-invalid={!!err} /></div></div>
                {!connected && <p className="hint">{t('Demo: any email signs in; new@example.com shows sign-up.', 'للنموذج: أي إيميل يدخل مباشرة، و new@example.com يعرض إنشاء الحساب.')}</p>}
              </>
            )}
            {(step === 'password' || step === 'create') && (
              <>
                {step === 'create' && <div className="field"><label htmlFor="au-name">{t('Full name', 'الاسم الكامل')}</label><input id="au-name" value={name} onChange={e => setName(e.target.value)} autoComplete="name" /></div>}
                <div className="field"><label htmlFor="au-pw">{step === 'create' ? t('Choose a password', 'اختر كلمة مرور') : t('Password', 'كلمة المرور')}</label>
                  <div className="field-in"><input id="au-pw" type={show ? 'text' : 'password'} value={pw} onChange={e => setPw(e.target.value)} autoComplete={step === 'create' ? 'new-password' : 'current-password'} dir="ltr" aria-invalid={!!err} />
                    <button type="button" className="icon-btn ghostless" onClick={() => setShow(!show)} aria-label={show ? t('Hide password', 'إخفاء كلمة المرور') : t('Show password', 'إظهار كلمة المرور')}>{show ? <EyeOff size={17} /> : <Eye size={17} />}</button></div>
                  {step === 'create' && <div className="pw-meter" aria-hidden><i style={{ width: `${Math.min(100, pw.length * 10)}%`, background: pw.length >= 10 ? 'var(--ok)' : pw.length >= 8 ? 'var(--sky-ink)' : 'var(--warn)' }} /></div>}
                </div>
                {step === 'password' && <button type="button" className="linkbtn" onClick={() => { setStep('code'); setErr(''); }}>{t('Email me a sign-in code instead', 'أرسلوا لي رمز دخول على الإيميل بدلاً من ذلك')}</button>}
              </>
            )}
            {step === 'code' && (
              <div className="otp" dir="ltr" role="group" aria-label={t('6-digit code', 'رمز من 6 أرقام')}>
                {code.map((d, i) => <input key={i} ref={el => { boxes.current[i] = el; }} value={d} inputMode="numeric" autoComplete={i === 0 ? 'one-time-code' : 'off'} maxLength={6} aria-label={`${i + 1}`}
                  onChange={e => setDigit(i, e.target.value)} onKeyDown={e => { if (e.key === 'Backspace' && !d && i > 0) boxes.current[i - 1]?.focus(); }} />)}
              </div>
            )}
          </motion.div>
        </AnimatePresence>
        {err && <p className="field-err" role="alert"><AlertCircle size={15} />{err}</p>}
        <button type="submit" className="btn primary block lg" disabled={busy}>{busy ? <span className="spinner" /> : step === 'create' ? t('Create account', 'إنشاء الحساب') : step === 'email' ? t('Continue', 'متابعة') : t('Sign in', 'تسجيل الدخول')}</button>
        {step === 'create' && <p className="muted xsmall center">{t('By creating an account you agree to the', 'بإنشاء الحساب فإنك توافق على')} <PolicyLink id="terms">{t('terms', 'الشروط')}</PolicyLink> {t('and the ', 'و')}<PolicyLink id="privacy">{t('privacy policy', 'سياسة الخصوصية')}</PolicyLink>.</p>}
      </form>
    </div>
  );
}

/* ============================== ORDERS ============================== */
const CUSTOMER_STEPS: Stage[] = ['new', 'proof', 'production', 'delivered'];
const custLabel = (s: Stage, t: (e: string, a: string) => string) => ({
  new: t('Received', 'تم الاستلام'), artwork: t('Checking file', 'مراجعة الملف'), proof: t('Proof ready', 'البروفة جاهزة'), approved: t('Approved', 'تمت الموافقة'),
  production: t('In production', 'قيد الإنتاج'), ready: t('Ready', 'جاهز'), delivery: t('On the way', 'في الطريق'), delivered: t('Completed', 'مكتمل'), cancelled: t('Cancelled', 'ملغي'), failed: t('Payment failed', 'فشل الدفع'),
}[s]);
/** The proof step exists only for orders that have a proof. */
const stepsFor = (o: Order): Stage[] => (o.proof === 'none' && o.stage !== 'proof' ? CUSTOMER_STEPS.filter(s => s !== 'proof') : CUSTOMER_STEPS);
const stepIndex = (s: Stage, steps: Stage[]) => steps.indexOf(s === 'approved' || s === 'ready' || s === 'delivery' ? 'production' : s === 'artwork' ? 'new' : s);

function Pill({ s }: { s: Stage }) {
  const { t } = useLang();
  const tone = s === 'delivered' || s === 'ready' ? 'ok' : s === 'proof' ? 'warn' : s === 'cancelled' ? 'muted' : s === 'failed' ? 'danger' : 'info';
  return <span className={`pill-s ${tone}`}>{custLabel(s, t)}</span>;
}

function Tracker({ o }: { o: Order }) {
  const { t } = useLang();
  const steps = stepsFor(o);
  const idx = stepIndex(o.stage, steps);
  return (
    <ol className="tracker" aria-label={t('Order progress', 'تقدّم الطلب')} style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
      {steps.map((s, i) => (
        <li key={s} className={i < idx ? 'done' : i === idx ? 'now' : ''}>
          <span className="tr-dot">{i < idx ? <Check size={13} strokeWidth={3} /> : null}</span>
          <span className="tr-l">{custLabel(s, t)}</span>
          {i < steps.length - 1 && <span className="tr-line"><motion.i initial={{ scaleX: 0 }} animate={{ scaleX: i < idx ? 1 : 0 }} transition={{ delay: .1 * i, duration: .5 }} /></span>}
        </li>
      ))}
    </ol>
  );
}

function OrderDetail({ o, onBack, onCancel, onApprove }: { o: Order; onBack: () => void; onCancel: () => void; onApprove: (ok: boolean) => void }) {
  const { t, tx, lang } = useLang();
  const money = useMoney();
  const date = useDate();
  const [confirm, setConfirm] = useState(false);
  const [changes, setChanges] = useState(false);
  const [note, setNote] = useState('');
  return (
    <motion.div initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 24 }}>
      <button type="button" className="linkbtn back" onClick={onBack}><ArrowLeft size={16} className="flip" />{t('All orders', 'كل الطلبات')}</button>
      <div className="od-h"><div><h2 className="num">{o.number}</h2><p className="muted small">{t('Placed', 'تاريخ الطلب')} {date(o.created)}</p></div><Pill s={o.stage} /></div>
      {o.stage !== 'cancelled' && o.stage !== 'failed' && <Tracker o={o} />}

      {o.stage === 'proof' && o.proof !== 'approved' && (
        <section className="proof-card">
          <div className="proof-img"><img src={img(o.items[0].img)} alt="" /><span className="proof-stamp">PROOF</span></div>
          <div>
            <h3>{t('Your proof is ready', 'البروفة جاهزة')}</h3>
            <p className="muted small">{t('Check spelling, colours and layout. We print exactly what you approve.', 'راجع الإملاء والألوان والتنسيق. نطبع تماماً ما توافق عليه.')}</p>
            {!changes ? (
              <div className="btns"><button type="button" className="btn primary" onClick={() => onApprove(true)}><Check size={16} />{t('Approve and print', 'موافق، ابدأ الطباعة')}</button><button type="button" className="btn ghost" onClick={() => setChanges(true)}>{t('Request changes', 'طلب تعديل')}</button></div>
            ) : (
              <div className="field"><label htmlFor="chg">{t('What should we change?', 'ما الذي تريد تعديله؟')}</label><textarea id="chg" rows={3} value={note} onChange={e => setNote(e.target.value)} />
                <div className="btns"><button type="button" className="btn primary" disabled={!note.trim()} onClick={() => { onApprove(false); setChanges(false); }}>{t('Send to the studio', 'أرسل للاستوديو')}</button><button type="button" className="btn ghost" onClick={() => setChanges(false)}>{t('Cancel', 'إلغاء')}</button></div></div>
            )}
          </div>
        </section>
      )}

      {o.stage === 'delivery' && (
        <section className="track-map">
          <svg viewBox="0 0 400 180" role="img" aria-label={t('Driver on the way', 'المندوب في الطريق')}>
            <rect width="400" height="180" fill="var(--sky-wash)" />
            <path d="M0 120 Q100 80 200 110 T400 70" stroke="#fff" strokeWidth="14" fill="none" />
            <path d="M60 0 L90 180 M250 0 L300 180" stroke="#fff" strokeWidth="9" />
            <path id="route" d="M40 132 Q120 92 200 112 T350 74" stroke="var(--navy)" strokeWidth="3" strokeDasharray="6 6" fill="none" />
            <circle cx="350" cy="74" r="9" fill="var(--navy)" /><circle cx="350" cy="74" r="4" fill="#fff" />
            <circle r="8" fill="var(--sky-ink)"><animateMotion dur="9s" repeatCount="indefinite" path="M40 132 Q120 92 200 112 T350 74" /></circle>
          </svg>
          <div className="track-info"><Truck size={20} /><div><b>{t(`Arriving in about ${o.shipping.eta ?? 30} minutes`, `يصل خلال ${o.shipping.eta ?? 30} دقيقة تقريباً`)}</b><p className="muted small">{t('Your driver', 'المندوب')} · {o.shipping.driver} · <span className="num">{o.shipping.tracking}</span></p></div></div>
        </section>
      )}

      <section className="od-items">{o.items.map((it, i) => (
        <div key={i} className="mini-line"><img src={img(it.img)} alt="" /><span><b>{tx(it.name)}</b><small className="muted">{[...it.spec.map(s => tx(s)), qtyText(lang, products.find(p => p.id === it.productId), it.qty)].filter(Boolean).join(' · ')}</small></span><b className="num">{money(it.total)}</b></div>
      ))}</section>
      <dl className="totals">
        <div><dt>{t('Subtotal', 'المجموع الفرعي')}</dt><dd className="num">{money(o.subtotal)}</dd></div>
        {o.discount > 0 && <div className="disc"><dt>{t('Discount', 'الخصم')}</dt><dd className="num">−{money(o.discount)}</dd></div>}
        <div><dt>{t('Delivery', 'التوصيل')}</dt><dd className="num">{o.delivery ? money(o.delivery) : t('Free', 'مجاناً')}</dd></div>
        <div className="grand"><dt>{t('Total', 'الإجمالي')}</dt><dd className="num">{money(o.total)}</dd></div>
      </dl>
      <div className="btns">
        <A to={o.items[0] ? `product/${products.find(x => x.id === o.items[0].productId)?.slug ?? ''}` : 'shop'} className="btn ghost">{t('Order again', 'اطلب مرة أخرى')}</A>
        {o.stage === 'new' && <button type="button" className="btn danger-ghost" onClick={() => setConfirm(true)}>{t('Cancel order', 'إلغاء الطلب')}</button>}
      </div>
      {o.stage === 'new' && <p className="muted xsmall">{t('You can cancel until we start checking your file. Refunds go back to the original payment method.', 'يمكنك الإلغاء قبل بدء مراجعة الملف، ويُعاد المبلغ لنفس وسيلة الدفع.')}</p>}

      <AnimatePresence>
        {confirm && (
          <>
            <motion.div className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setConfirm(false)} />
            <motion.div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="cx-h" initial={{ opacity: 0, scale: .94, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: .96 }}>
              <h3 id="cx-h">{t(`Cancel ${o.number}?`, `إلغاء الطلب ${o.number}؟`)}</h3>
              <p className="muted">{t(`${money(o.total)} will be refunded to your ${o.payment.method === 'deema' ? 'Deema plan' : 'card or KNET account'} within 3 to 5 working days.`, `سيُعاد ${money(o.total)} إلى ${o.payment.method === 'deema' ? 'خطة ديما' : 'بطاقتك أو حساب كي نت'} خلال 3 إلى 5 أيام عمل.`)}</p>
              <div className="btns end"><button type="button" className="btn ghost" onClick={() => setConfirm(false)}>{t('Keep order', 'إبقاء الطلب')}</button><button type="button" className="btn danger" onClick={() => { setConfirm(false); onCancel(); }}>{t('Yes, cancel', 'نعم، ألغِ الطلب')}</button></div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

type LiveOrder = { deliveryMethod?: string; number: string; stage: string; total: number; placedAt: string; items: { name: { en: string; ar: string }; qty: number; image: string | null }[] };

type LiveQuote = { number: string; token: string; state: 'open' | 'quoted' | 'expired' | 'paid' | 'declined'; product: { en: string; ar: string }; image: string | null; qty: number; total: number | null; validUntil: string | null; createdAt: string; order: string | null };
/** One quote. A paid one opens its order; the others open the quote page (the price and "Accept and pay"). */
function QuoteCard({ q }: { q: LiveQuote }) {
  const { t, tx } = useLang();
  const money = useMoney();
  const date = useDate();
  const [label, tone] = { open: [t('Preparing the price', 'نجهّز السعر'), 'info'], quoted: [t('Price ready', 'السعر جاهز'), 'ok'], expired: [t('Expired', 'انتهت صلاحيته'), 'muted'], paid: [t('Paid', 'مدفوع'), 'ok'], declined: [t('Not available', 'غير متاح'), 'muted'] }[q.state];
  return (
    <div className="ocard-w">
      <A to={q.state === 'paid' && q.order ? `track/${q.order}/-` : `quote/${q.token}`} className="ocard">
        <div className="ocard-imgs"><img src={img(q.image ?? 'logo-navy.png')} alt="" /></div>
        <div className="ocard-b">
          <div className="ocard-top"><b className="num">{q.number}</b><span className={`pill-s ${tone}`}>{label}</span></div>
          <p className="muted small clamp1" dir="auto">{tx(q.product)} × {q.qty.toLocaleString('en-US')}</p>
          <p className="small"><span className="muted">{q.state === 'quoted' && q.validUntil ? `${t('Valid until', 'صالح حتى')} ${date(`${q.validUntil}T12:00:00Z`)}` : date(q.createdAt)}</span>{q.total != null && <> · <b className="num">{money(q.total)}</b></>}</p>
        </div>
        <ChevronRight size={18} className="flip muted" />
      </A>
      {q.state === 'quoted' && <button type="button" className="btn primary sm" onClick={() => go(`quote/${q.token}`)}>{t('Open and pay', 'افتح العرض وادفع')}</button>}
    </div>
  );
}

/** The signed-in customer's real orders, each with "Order again". */
function LiveOrders() {
  const { t, lang } = useLang();
  const money = useMoney();
  const date = useDate();
  const [list, setList] = useState<LiveOrder[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { api.get<{ orders: LiveOrder[] }>('/me/orders').then(r => setList(r.orders)).catch(e => setErr(e instanceof ApiError ? e.message : t('Could not load your orders.', 'تعذّر تحميل طلباتك.'))); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <p className="field-err" role="alert"><AlertCircle size={14} />{err}</p>;
  if (!list) return <p className="muted">{t('Loading…', 'جارٍ التحميل…')}</p>;
  if (!list.length) return <p className="muted">{t('No orders yet. When you order, it shows here and you can order again in one tap.', 'لا توجد طلبات بعد. عند أول طلب يظهر هنا ويمكنك إعادته بضغطة.')}</p>;
  return (
    <div className="ocards">
      {list.map(o => (
        <div key={o.number} className="ocard-w">
          <A to={`track/${o.number}/-`} className="ocard">
            <div className="ocard-imgs">{o.items.slice(0, 2).map((it, i) => <img key={i} src={img(it.image ?? 'logo-navy.png')} alt="" />)}</div>
            <div className="ocard-b">
              <div className="ocard-top"><b className="num">{o.number}</b><Pill s={o.stage as Stage} /></div>
              <p className="muted small clamp1" dir="auto">{o.items.map(i => (lang === 'ar' ? i.name.ar : i.name.en)).join(' · ')}</p>
              <p className="small"><span className="muted">{date(o.placedAt)}</span> · <b className="num">{money(o.total)}</b></p>
            </div>
            <ChevronRight size={18} className="flip muted" />
          </A>
          {o.deliveryMethod === 'digital' && o.stage === 'delivered' && <button type="button" className="btn primary sm" onClick={() => go(`downloads/${o.number}/-`)}><Download size={15} />{t('Download', 'تحميل')}</button>}
          <button type="button" className="btn ghost sm" onClick={() => go(`reorder/${o.number}/-`)}><RefreshCw size={15} />{t('Order again', 'أعد الطلب')}</button>
        </div>
      ))}
    </div>
  );
}

function Orders({ openId }: { openId?: string }) {
  const { t, tx } = useLang();
  const money = useMoney();
  const date = useDate();
  const { lastOrder, showToast } = useStore();
  const [list, setList] = useState<Order[]>(() => {
    const mine = allOrders.filter(o => [1, 2, 3].includes(o.customerId)).slice(0, 7);
    if (!lastOrder) return mine;
    const fresh: Order = { ...mine[0], id: 1, number: lastOrder.number, stage: 'new', total: lastOrder.total, created: new Date().toISOString(), proof: 'none' };
    return [fresh, ...mine];
  });
  const open = list.find(o => o.number === openId);
  const update = (n: string, patch: Partial<Order>) => setList(l => l.map(o => (o.number === n ? { ...o, ...patch } : o)));
  const active = list.filter(o => !['delivered', 'cancelled', 'failed'].includes(o.stage));
  const past = list.filter(o => ['delivered', 'cancelled', 'failed'].includes(o.stage));
  if (open) return <OrderDetail o={open} onBack={() => go('account/orders')}
    onCancel={() => { update(open.number, { stage: 'cancelled', payment: { ...open.payment, status: 'refunded' } }); showToast(t('Order cancelled. Refund on its way.', 'تم إلغاء الطلب، والمبلغ في طريقه إليك.')); }}
    onApprove={ok => { update(open.number, ok ? { stage: 'production', proof: 'approved' } : { proof: 'changes' }); showToast(ok ? t('Approved. Printing starts now.', 'تمت الموافقة، وبدأت الطباعة.') : t('Sent. We will update the proof.', 'تم الإرسال، وسنعدّل البروفة.')); }} />;
  const card = (o: Order) => (
    <A key={o.number} to={`account/orders/${o.number}`} className="ocard">
      <div className="ocard-imgs">{o.items.slice(0, 2).map((it, i) => <img key={i} src={img(it.img)} alt="" />)}</div>
      <div className="ocard-b">
        <div className="ocard-top"><b className="num">{o.number}</b><Pill s={o.stage} /></div>
        <p className="muted small clamp1">{o.items.map(i => tx(i.name)).join(' · ')}</p>
        <p className="small"><span className="muted">{date(o.created)}</span> · <b className="num">{money(o.total)}</b></p>
        {o.stage === 'proof' && <span className="nudge"><Bell size={14} />{t('Proof waiting for your approval', 'بروفة بانتظار موافقتك')}</span>}
        {o.stage === 'delivery' && <span className="nudge"><Truck size={14} />{t('Driver on the way', 'المندوب في الطريق')}</span>}
      </div>
      <ChevronRight size={18} className="flip muted" />
    </A>
  );
  return (
    <div>
      <h2 className="acc-h">{t('Active orders', 'طلبات جارية')}</h2>
      {active.length ? <div className="ocards">{active.map(card)}</div> : <p className="muted">{t('Nothing in progress.', 'لا توجد طلبات جارية.')}</p>}
      <h2 className="acc-h">{t('Order history', 'سجل الطلبات')}</h2>
      <div className="ocards">{past.map(card)}</div>
    </div>
  );
}

/* ============================== ADDRESSES ============================== */
function Addresses() {
  const { t, tx } = useLang();
  const { addresses, saveAddress, removeAddress, user, showToast } = useStore();
  const [edit, setEdit] = useState<Address | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const blank: Address = { id: '', label: t('Home', 'المنزل'), governorate: '', area: '', block: '', street: '', house: '', recipient: user?.name ?? '', phone: user?.phone ?? '' };
  const run = async (job: () => Promise<void>, done?: string) => {
    setBusy(true); setErr('');
    try { await job(); if (done) showToast(done); return true; }
    catch (x) { const m = x instanceof Error ? x.message : t('Something went wrong. Try again.', 'حدث خطأ، حاول مجدداً.'); if (edit) setErr(m); else showToast(m); return false; }
    finally { setBusy(false); }
  };
  const open = (a: Address) => { setErr(''); setEdit(a); };
  const gov = governorates.find(g => g.id === edit?.governorate);
  const areaAr = (en: string) => governorates.flatMap(g => g.areas).find(a => a.en === en);
  return (
    <div>
      <div className="acc-hrow"><h2 className="acc-h">{t('Saved addresses', 'العناوين المحفوظة')}</h2><button type="button" className="btn ghost sm" onClick={() => open({ ...blank, id: `a${Date.now()}` })}><Plus size={16} />{t('Add address', 'إضافة عنوان')}</button></div>
      <div className="addr-grid">
        {addresses.map(a => (
          <div key={a.id} className={`addr ${a.isDefault ? 'def' : ''}`}>
            <div className="addr-top"><b><MapPin size={16} /> {a.label}</b>{a.isDefault && <span className="pill-s info">{t('Default', 'الافتراضي')}</span>}</div>
            <p className="muted small">{tx(governorates.find(g => g.id === a.governorate)?.name ?? '')} · {areaAr(a.area) ? tx(areaAr(a.area)!) : a.area}<br />{t('Block', 'قطعة')} {a.block} · {t('Street', 'شارع')} {a.street}{a.avenue ? ` · ${t('Avenue', 'جادة')} ${a.avenue}` : ''} · {t('House', 'منزل')} {a.house}{a.floor ? ` · ${t('Floor', 'دور')} ${a.floor}` : ''}{a.apartment ? ` · ${t('Apt', 'شقة')} ${a.apartment}` : ''}</p>
            <div className="addr-act">
              <button type="button" className="linkbtn" onClick={() => open({ recipient: user?.name ?? '', phone: user?.phone ?? '', ...a })}><Pencil size={14} />{t('Edit', 'تعديل')}</button>
              {!a.isDefault && <button type="button" className="linkbtn" disabled={busy} onClick={() => { void run(() => saveAddress({ ...a, isDefault: true })); }}><Star size={14} />{t('Make default', 'اجعله افتراضياً')}</button>}
              <button type="button" className="linkbtn danger" disabled={busy} onClick={() => { if (window.confirm(t('Delete this address?', 'حذف هذا العنوان؟'))) void run(() => removeAddress(a.id), t('Address deleted', 'تم حذف العنوان')); }}><Trash2 size={14} />{t('Delete', 'حذف')}</button>
            </div>
          </div>
        ))}
        {!addresses.length && <p className="muted">{t('No saved addresses yet. Tick “Remember this address” at checkout.', 'لا توجد عناوين محفوظة. فعّل «احفظ هذا العنوان» عند الدفع.')}</p>}
      </div>
      <AnimatePresence>
        {edit && (
          <>
            <motion.div className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setEdit(null)} />
            <motion.form className="dialog wide" role="dialog" aria-modal="true" initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 20 }}
              onSubmit={e => { e.preventDefault(); if (busy || !(edit.governorate && edit.area && edit.block && edit.street && edit.house)) return; void run(() => saveAddress(edit), t('Address saved', 'تم حفظ العنوان')).then(ok => { if (ok) setEdit(null); }); }}>
              <div className="bsheet-h"><h3>{t('Address', 'العنوان')}</h3><button type="button" className="icon-btn" onClick={() => setEdit(null)} aria-label={t('Close', 'إغلاق')}><X size={20} /></button></div>
              <div className="fgrid addr">
                <div className="field span2"><label htmlFor="ad-l">{t('Label', 'اسم العنوان')}</label><input id="ad-l" value={edit.label} onChange={e => setEdit({ ...edit, label: e.target.value })} /></div>
                <div className="field"><label htmlFor="ad-g">{t('Governorate', 'المحافظة')}</label><select id="ad-g" required value={edit.governorate} onChange={e => setEdit({ ...edit, governorate: e.target.value, area: '' })}><option value="">{t('Select…', 'اختر…')}</option>{governorates.map(g => <option key={g.id} value={g.id}>{tx(g.name)}</option>)}</select></div>
                <div className="field"><label htmlFor="ad-a">{t('Area', 'المنطقة')}</label><select id="ad-a" required value={edit.area} disabled={!gov} onChange={e => setEdit({ ...edit, area: e.target.value })}><option value="">{t('Select…', 'اختر…')}</option>{gov?.areas.map(a => <option key={a.en} value={a.en}>{tx(a)}</option>)}</select></div>
                {([['block', t('Block', 'القطعة')], ['street', t('Street', 'الشارع')], ['avenue', t('Avenue', 'الجادة')], ['house', t('House / building', 'المنزل / المبنى')], ['floor', t('Floor', 'الدور')], ['apartment', t('Apartment', 'الشقة')]] as const).map(([k, l]) => (
                  <div className="field" key={k}><label htmlFor={`ad-${k}`}>{l}</label><input id={`ad-${k}`} required={['block', 'street', 'house'].includes(k)} value={edit[k] ?? ''} onChange={e => setEdit({ ...edit, [k]: e.target.value })} /></div>
                ))}
              </div>
              {connected && <div className="fgrid addr">
                <div className="field"><label htmlFor="ad-r">{t('Recipient name', 'اسم المستلم')}</label><input id="ad-r" autoComplete="name" value={edit.recipient ?? ''} onChange={e => setEdit({ ...edit, recipient: e.target.value })} /></div>
                <div className="field"><label htmlFor="ad-p">{t('Mobile', 'الجوال')}</label><div className="field-in"><span className="muted" dir="ltr">+965</span><input id="ad-p" type="tel" inputMode="numeric" autoComplete="tel-national" dir="ltr" required maxLength={8} value={edit.phone ?? ''} onChange={e => setEdit({ ...edit, phone: e.target.value.replace(/\D/g, '').slice(0, 8) })} /></div></div>
              </div>}
              <LocationPin value={edit.lat != null && edit.lng != null ? { lat: edit.lat, lng: edit.lng } : undefined} onChange={p => setEdit(x => (x ? { ...x, lat: p?.lat, lng: p?.lng } : x))} />
              {err && <p className="field-err" role="alert">{err}</p>}
              <label className="check"><input type="checkbox" checked={!!edit.isDefault} onChange={e => setEdit({ ...edit, isDefault: e.target.checked })} /><span>{t('Use as my default address', 'اجعله عنواني الافتراضي')}</span></label>
              <button type="submit" className="btn primary block" disabled={busy}>{busy ? t('Saving…', 'جارٍ الحفظ…') : t('Save address', 'حفظ العنوان')}</button>
            </motion.form>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ============================== PROFILE ============================== */
function Profile() {
  const { t, lang, setLang } = useLang();
  const { user, signOut, showToast } = useStore();
  const [push, setPush] = useState(true);
  const [wa, setWa] = useState(true);
  const [askDel, setAskDel] = useState(false);
  const [delBusy, setDelBusy] = useState(false);
  const [delErr, setDelErr] = useState('');
  if (!user) return null;
  const deleteAccount = async () => {
    setDelBusy(true); setDelErr('');
    try {
      await api.post('/me/delete', { confirm: 'DELETE' });
      signOut(); showToast(t('Your account was deleted', 'تم حذف حسابك'));
    } catch (x) { setDelErr(x instanceof ApiError ? x.message : t('Something went wrong. Try again.', 'حدث خطأ، حاول مجدداً.')); }
    finally { setDelBusy(false); }
  };
  return (
    <div className="profile">
      <div className="prof-card"><span className="avatar lg">{user.name[0]}</span><div><b>{user.name}</b><p className="muted small" dir="ltr">{user.email}</p><p className="muted xsmall">{user.via === 'apple' ? t('Signed in with Apple', 'مسجّل بحساب Apple') : t('Signed in with email', 'مسجّل بالإيميل')}</p></div></div>
      <div className="set-list">
        {connected && inApp() && <AppPushRow />}
        {!connected && <>
        <label className="switch row"><span><Bell size={17} /> {t('Push notifications', 'الإشعارات')}<small className="muted">{t('Order updates, out for delivery', 'تحديثات الطلب وخروجه للتوصيل')}</small></span><input type="checkbox" checked={push} onChange={e => setPush(e.target.checked)} /><span className="sw" /></label>
        <label className="switch row"><span>{t('WhatsApp updates', 'تحديثات واتساب')}<small className="muted">{t('Order and delivery messages', 'رسائل الطلب والتوصيل')}</small></span><input type="checkbox" checked={wa} onChange={e => setWa(e.target.checked)} /><span className="sw" /></label>
        </>}
        <button type="button" className="row-btn" onClick={() => setLang(lang === 'en' ? 'ar' : 'en')}><span>{t('Language', 'اللغة')}</span><span className="muted">{lang === 'en' ? 'English' : 'العربية'}</span></button>
      </div>
      <button type="button" className="btn danger-ghost block" onClick={signOut}><LogOut size={16} />{t('Sign out', 'تسجيل الخروج')}</button>
      {connected ? (askDel ? (
        <div className="del-confirm" role="alertdialog" aria-label={t('Delete my account', 'حذف حسابي')}>
          <p><b>{t('Delete your account?', 'حذف حسابك؟')}</b></p>
          <p className="muted small">{t('Your sign-in and personal details are removed for good. Past orders stay in our records for accounting, without your name, phone, email or address. Orders still in progress must be finished first.', 'يُحذف حسابك وبياناتك الشخصية نهائياً. تبقى الطلبات السابقة في سجلاتنا للمحاسبة بدون اسمك وجوالك وإيميلك وعنوانك. يجب أن تكتمل الطلبات الجارية أولاً.')}</p>
          {delErr && <p className="field-err" role="alert">{delErr}</p>}
          <div className="row-btns"><button type="button" className="btn ghost" disabled={delBusy} onClick={() => { setAskDel(false); setDelErr(''); }}>{t('Keep my account', 'إبقاء حسابي')}</button><button type="button" className="btn danger" disabled={delBusy} onClick={() => { void deleteAccount(); }}>{delBusy ? t('Deleting…', 'جارٍ الحذف…') : t('Delete for good', 'حذف نهائي')}</button></div>
        </div>
      ) : <button type="button" className="linkbtn danger center-block" onClick={() => setAskDel(true)}>{t('Delete my account', 'حذف حسابي')}</button>)
        : <button type="button" className="linkbtn danger center-block">{t('Delete my account', 'حذف حسابي')}</button>}
    </div>
  );
}

export default function AccountPage({ tab, id }: { tab?: string; id?: string }) {
  const { t } = useLang();
  const { user } = useStore();
  const [quotes, setQuotes] = useState<LiveQuote[] | null>(null);
  const [qErr, setQErr] = useState(false);
  const email = user?.email;
  useEffect(() => { if (!connected || !email) return; setQErr(false); api.get<{ quotes: LiveQuote[] }>('/me/quotes').then(r => setQuotes(r.quotes)).catch(() => setQErr(true)); }, [email, tab]);   // asked again on each tab, so a new price shows without a reload
  if (!user) return <div className="wrap page"><Auth /></div>;
  const ready = (quotes ?? []).filter(q => q.state === 'quoted');
  const tabs = [
    { id: 'orders', icon: <Package size={17} />, l: t('Orders', 'الطلبات') },
    ...(connected ? [{ id: 'quotes', icon: <FileText size={17} />, l: t('Quotes', 'عروض الأسعار'), n: ready.length }] : []),
    { id: 'addresses', icon: <MapPin size={17} />, l: t('Addresses', 'العناوين') },
    { id: 'profile', icon: <UserIcon size={17} />, l: t('Profile', 'بياناتي') },
  ];
  const cur = tab ?? 'orders';
  return (
    <div className="wrap page">
      <div className="page-h"><h1>{t(`Hi, ${user.name}`, `أهلاً ${user.name}`)}</h1></div>
      <div className={`acc-tabs ${connected ? 'four' : ''}`} role="tablist">
        {tabs.map(x => <A key={x.id} to={`account/${x.id}`} className={cur === x.id ? 'on' : ''} role="tab" aria-selected={cur === x.id}>{x.icon}{x.l}{'n' in x && !!x.n && <span className="acc-n num">{x.n}</span>}{cur === x.id && <motion.i layoutId="acc-u" className="acc-u" />}</A>)}
      </div>
      <AnimatePresence mode="wait">
        <motion.div key={cur + (id ?? '')} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: .25 }}>
          {cur === 'orders' && (connected ? <>{ready.length > 0 && <section><h2 className="acc-h">{t('Quotes ready to pay', 'عروض أسعار جاهزة للدفع')}</h2><div className="ocards">{ready.map(q => <QuoteCard key={q.token} q={q} />)}</div><h2 className="acc-h">{t('Orders', 'الطلبات')}</h2></section>}<LiveOrders /></> : <Orders openId={id} />)}
          {cur === 'quotes' && (quotes?.length ? <div className="ocards">{quotes.map(q => <QuoteCard key={q.token} q={q} />)}</div>
            : qErr ? <p className="field-err" role="alert"><AlertCircle size={14} />{t('Could not load your quotes. Try again.', 'تعذّر تحميل عروض الأسعار. حاول مرة أخرى.')}</p>
            : !quotes ? <p className="muted">{t('Loading…', 'جارٍ التحميل…')}</p>
            : <p className="muted">{t('No quotes yet.', 'لا توجد عروض أسعار بعد.')} <A to="contact/quote" className="link">{t('Request a quote', 'اطلب عرض سعر')}</A></p>)}
          {cur === 'addresses' && <Addresses />}
          {cur === 'profile' && <Profile />}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

/** Inside the Prime app: order notifications on this phone, and a way to turn them on. */
function AppPushRow() {
  const { t } = useLang();
  const [st, setSt] = useState<string>('…');
  const [busy, setBusy] = useState(false);
  useEffect(() => { void pushState().then(setSt); }, []);
  if (st === 'unavailable') return null;
  const on = st === 'granted';
  return (
    <div className="row-btn" style={{ cursor: 'default' }}>
      <span><Bell size={17} /> {t('Order notifications', 'إشعارات الطلبات')}<small className="muted block">{on ? t('On for this phone', 'مفعّلة على هذا الجوال') : st === 'denied' ? t('Turned off in iPhone Settings > Prime Printing > Notifications', 'مغلقة من إعدادات الآيفون ← Prime Printing ← الإشعارات') : t('Know when your order is received and complete', 'اعرف متى استُلم طلبك ومتى اكتمل')}</small></span>
      {!on && st !== 'denied' && <button type="button" className="btn primary sm" disabled={busy} onClick={() => { setBusy(true); void enablePush().then(() => pushState()).then(setSt).finally(() => setBusy(false)); }}>{t('Turn on', 'تفعيل')}</button>}
    </div>
  );
}
