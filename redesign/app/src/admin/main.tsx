import { api } from '../shared/api';
import QuotesPage from './pages/Quotes';
import { AdminReviews } from '../shared/reviews/AdminReviews';
import { reviewsApi } from '../shared/reviews/reviewsApi';
import NewVersion from './NewVersion';
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { FileQuestion, BarChart3, Bell, Home, Lock, Menu, Monitor, Moon, Package, Plug, Plus, Search, Settings, ShoppingCart, Star, Sun, Tag, Users, X, Eye, EyeOff } from 'lucide-react';
import '../shared/tokens.css';
import './admin.css';
import { LangProvider, useLang } from '../shared/i18n';
import { initDigits } from '../shared/digits';
initDigits();
import { go, useRoute } from '../shared/router';
import { img } from '../shared/data';
import { A, AdminProvider, Field, Toast, useAdmin, useTheme } from './ui';
import { FormEvent } from 'react';
import Overview from './pages/Overview';
import { OrdersPage, OrderDetail } from './pages/Orders';
import { ProductsPage, ProductEditor } from './pages/Products';
import { CustomersPage, CustomerProfile, OffersPage } from './pages/People';
import Reports from './pages/Reports';
import { IntegrationsPage, SettingsPage } from './pages/Setup';
import { LiveIntegrationsPage } from './pages/LiveIntegrations';
import { LiveSettingsPage } from './pages/LiveSettings';
import { AlertsPanel, usePush } from './push';

function Login() {
  const { t } = useLang();
  const { signIn } = useAdmin();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const [remember, setRemember] = useState(() => { try { return localStorage.getItem('prime-admin-remember') !== '0'; } catch { return true; } });
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try { await signIn(email.trim(), password, remember); try { localStorage.setItem('prime-admin-remember', remember ? '1' : '0'); } catch { /* private mode */ } }
    catch (x) { setErr(x instanceof Error ? x.message : t('Could not sign in', 'تعذّر تسجيل الدخول')); }
    finally { setBusy(false); }
  };
  return (
    <main className="login">
      <form className="login-card" onSubmit={submit} method="post" action="#" autoComplete="on">
        <img src={img('logo-navy.png')} alt="Prime" className="logo-l" /><img src={img('logo-white.png')} alt="" className="logo-d" />
        <h1>{t('Back office', 'لوحة التحكم')}</h1>
        <Field label={t('Email', 'البريد الإلكتروني')}><input className="inp" id="username" name="username" type="email" inputMode="email" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required value={email} onChange={e => setEmail(e.target.value)} dir="ltr" /></Field>
        <Field label={t('Password', 'كلمة المرور')}>
          <div className="pw-wrap">
            <input className="inp" id="password" name="password" type={show ? 'text' : 'password'} autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} required value={password} onChange={e => setPassword(e.target.value)} dir="ltr" />
            <button type="button" className="pw-eye" onClick={() => setShow(v => !v)} aria-label={show ? t('Hide password', 'إخفاء كلمة المرور') : t('Show password', 'إظهار كلمة المرور')} aria-pressed={show}>{show ? <EyeOff size={18} /> : <Eye size={18} />}</button>
          </div>
        </Field>
        <label className="login-remember"><input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} /><span>{t('Keep me signed in on this device (60 days)', 'أبقني مسجّلاً على هذا الجهاز (60 يوماً)')}</span></label>
        {err && <p className="login-err" role="alert">{err}</p>}
        <button type="submit" className="btn primary block" disabled={busy}>{busy ? t('Signing in…', 'جارٍ الدخول…') : t('Sign in', 'دخول')}</button>
      </form>
    </main>
  );
}

function Gate() {
  const { session } = useAdmin();
  if (session === 'loading') return <main className="login"><p className="muted" role="status">…</p></main>;
  if (session === 'out') return <Login />;
  return <><Shell /><NewVersion /></>;
}

function Shell() {
  const r = useRoute();
  const { t, lang, setLang } = useLang();
  const { unseen, role, setRole, can, live, staffName, signOut } = useAdmin();
  const [theme, setTheme] = useTheme();
  const [nav, setNav] = useState(false);
  const push = usePush();
  const [alerts, setAlerts] = useState(false);
  const [hideAsk, setHideAsk] = useState(() => { try { return localStorage.getItem('pp-alerts-ask') === 'no'; } catch { return false; } });
  useEffect(() => { setNav(false); }, [r.join('/')]);
  const pending = unseen;
  const [quotes, setQuotes] = useState(0);
  useEffect(() => { if (live && can('offers')) api.get<{ quotes: { state: string }[] }>('/staff/quotes').then(x => setQuotes(x.quotes.filter(q => q.state === 'open').length)).catch(() => undefined); }, [live, role]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [reviews, setReviews] = useState(0);
  useEffect(() => { if (live && can('offers')) reviewsApi.adminList('pending').then(x => setReviews(x.counts.pending)).catch(() => undefined); }, [live, role]);   // eslint-disable-line react-hooks/exhaustive-deps
  const items = [
    { id: '', icon: <Home size={19} />, l: t('Home', 'الرئيسية') },
    { id: 'orders', icon: <ShoppingCart size={19} />, l: t('Orders', 'الطلبات'), n: pending },
    { id: 'quotes', icon: <FileQuestion size={19} />, l: t('Quotes', 'عروض الأسعار'), n: quotes },
    { id: 'reviews', icon: <Star size={19} />, l: t('Reviews', 'التقييمات'), n: reviews },
    { id: 'products', icon: <Package size={19} />, l: t('Products', 'المنتجات') },
    { id: 'customers', icon: <Users size={19} />, l: t('Customers', 'العملاء') },
    { id: 'offers', icon: <Tag size={19} />, l: t('Offers & coupons', 'العروض والكوبونات') },
    { id: 'reports', icon: <BarChart3 size={19} />, l: t('Reports', 'التقارير') },
    { id: 'integrations', icon: <Plug size={19} />, l: t('Integrations', 'الربط') },
    { id: 'settings', icon: <Settings size={19} />, l: t('Settings', 'الإعدادات') },
  ];
  const need: Record<string, Parameters<typeof can>[0]> = { quotes: 'offers', reviews: 'offers', products: 'products.edit', customers: 'customers', offers: 'offers', reports: 'reports', integrations: 'settings', settings: 'settings' };
  const navItems = items.filter(i => !need[i.id] || can(need[i.id]));
  const cur = r[0] ?? '';
  let page;
  switch (cur) {
    case 'orders': page = r[1] ? <OrderDetail id={+r[1]} /> : <OrdersPage />; break;
    case 'quotes': page = <QuotesPage onCount={setQuotes} />; break;
    case 'reviews': page = <AdminReviews locale={lang} onPending={setReviews} />; break;
    case 'products': page = r[1] ? <ProductEditor id={r[1]} /> : <ProductsPage />; break;
    case 'customers': page = r[1] ? <CustomerProfile id={+r[1]} /> : <CustomersPage />; break;
    case 'offers': page = <OffersPage />; break;
    case 'reports': page = <Reports />; break;
    case 'integrations': page = live ? <LiveIntegrationsPage /> : <IntegrationsPage />; break;
    case 'settings': page = live ? <LiveSettingsPage /> : <SettingsPage tab={r[1]} />; break;
    default: page = <Overview />;
  }
  if (need[cur] && !can(need[cur])) page = (
    <div className="noaccess"><Lock size={28} /><h1>{t('No access', 'لا توجد صلاحية')}</h1><p className="muted">{t('Your role can check and finalize orders only. Ask the owner if you need more.', 'صلاحيتك تقتصر على مراجعة الطلبات وإنهائها. اطلب من المالكة إن احتجت أكثر.')}</p><A to="orders" className="btn primary">{t('Go to orders', 'الذهاب للطلبات')}</A></div>
  );
  const themeNext = theme === 'system' ? 'light' : theme === 'light' ? 'dark' : 'system';
  return (
    <div className={`shell ${nav ? 'nav-open' : ''}`}>
      <aside className="side" aria-label={t('Main navigation', 'التنقل الرئيسي')}>
        <div className="side-top"><A to="" className="brand"><img src={img('logo-navy.png')} alt="Prime" className="logo-l" /><img src={img('logo-white.png')} alt="" className="logo-d" /><span>{t('Back office', 'لوحة التحكم')}</span></A>
          <button type="button" className="ibtn only-t" onClick={() => setNav(false)} aria-label={t('Close menu', 'إغلاق القائمة')}><X size={18} /></button></div>
        <nav>
          {navItems.map(i => (
            <A key={i.id} to={i.id} className={cur === i.id ? 'on' : ''} aria-current={cur === i.id ? 'page' : undefined}>
              {cur === i.id && <motion.span layoutId="side-on" className="side-on" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
              <span className="side-i">{i.icon}</span><span className="side-l">{i.l}</span>{i.n ? <span className="side-n num">{i.n}</span> : null}
            </A>
          ))}
        </nav>
        <div className="side-foot">
          <a href={live ? '/' : './'} target="_blank" rel="noopener" className="side-store" onClick={e => { if (!live) e.preventDefault(); }}>{t('View store', 'عرض المتجر')} ↗</a>
          <div className="me"><span className="av">{live ? staffName.slice(0, 1).toUpperCase() : role === 'owner' ? 'R' : 'A'}</span><span><b>{live ? staffName : role === 'owner' ? 'Reem' : 'Ahmad'}</b><small className="muted">{role === 'owner' ? t('Owner', 'المالكة') : t('Employee', 'موظف')}</small></span></div>
          {live && <button type="button" className="btn ghost sm" onClick={() => { void signOut(); }}>{t('Sign out', 'تسجيل الخروج')}</button>}
          {!live && <label className="viewas"><span className="xs muted">{t('Prototype: view as', 'للنموذج: العرض بصلاحية')}</span>
            <select className="inp" value={role} onChange={e => { setRole(e.target.value as typeof role); go(''); }}><option value="owner">{t('Owner', 'المالكة')}</option><option value="employee">{t('Employee', 'موظف')}</option></select></label>}
        </div>
      </aside>
      {nav && <div className="scrim side-scrim" onClick={() => setNav(false)} />}
      <div className="main">
        <header className="top">
          <button type="button" className="ibtn only-t" onClick={() => setNav(true)} aria-label={t('Open menu', 'فتح القائمة')}><Menu size={20} /></button>
          <label className="gsearch"><Search size={17} /><input placeholder={t('Search orders, customers, products…', 'ابحث عن طلب أو عميل أو منتج…')} aria-label={t('Search', 'بحث')} onKeyDown={e => { if (e.key === 'Enter') go('orders'); }} /><kbd>/</kbd></label>
          <div className="top-a">
            {can('products.edit') && <button type="button" className="btn primary sm hide-s" onClick={() => go('products/new')}><Plus size={16} />{t('Add product', 'إضافة منتج')}</button>}
            <button type="button" className="ibtn" onClick={() => setTheme(themeNext)} aria-label={t(`Theme: ${theme}`, `المظهر: ${theme === 'dark' ? 'داكن' : theme === 'light' ? 'فاتح' : 'حسب النظام'}`)} title={theme}>{theme === 'dark' ? <Moon size={18} /> : theme === 'light' ? <Sun size={18} /> : <Monitor size={18} />}</button>
            <button type="button" className="ibtn lang" onClick={() => setLang(lang === 'en' ? 'ar' : 'en')}>{lang === 'en' ? 'ع' : 'EN'}</button>
            <button type="button" className="ibtn" aria-label={t('Order alerts', 'تنبيهات الطلبات')} onClick={() => (live ? setAlerts(true) : go('orders'))}><Bell size={18} />{(!live || push.state === 'off' || push.state === 'install') && <span className="dot" />}</button>
          </div>
        </header>
        <AnimatePresence mode="wait">
          <motion.main key={r.slice(0, 2).join('/')} className="content" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: .22 }}>
            {live && cur === '' && !hideAsk && (push.state === 'off' || push.state === 'install') && (
              <div className="banner info alerts-ask"><Bell size={18} /><span>{push.state === 'install' ? t('Get a phone alert for every new order: add the back office to your Home Screen.', 'استلمي تنبيهاً على الجوال لكل طلب جديد: أضيفي لوحة التحكم إلى الشاشة الرئيسية.') : t('Get a phone alert for every new paid order.', 'استلمي تنبيهاً على الجوال لكل طلب جديد مدفوع.')}</span>
                <button type="button" className="btn primary sm" onClick={() => setAlerts(true)}>{push.state === 'install' ? t('Show me how', 'كيف؟') : t('Turn on', 'تفعيل')}</button>
                <button type="button" className="linkbtn xs" onClick={() => { setHideAsk(true); try { localStorage.setItem('pp-alerts-ask', 'no'); } catch { /* fine */ } }}>{t('Not now', 'ليس الآن')}</button></div>
            )}
            {page}
          </motion.main>
        </AnimatePresence>
      </div>
      {live && <AlertsPanel open={alerts} onClose={() => setAlerts(false)} push={push} />}
      <Toast />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <LangProvider>
        <AdminProvider>
          <Gate />
        </AdminProvider>
      </LangProvider>
    </MotionConfig>
  </StrictMode>,
);

// Same no-zoom behaviour as the store on phones.
for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, e => e.preventDefault());
document.addEventListener('touchmove', e => { if ((e as TouchEvent & { scale?: number }).scale && (e as TouchEvent & { scale?: number }).scale !== 1) e.preventDefault(); }, { passive: false });
