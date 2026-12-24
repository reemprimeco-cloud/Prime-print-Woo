import { haptic } from './nativeApp';
import { DEEMA_MIN } from '../shared/config';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import useEmblaCarousel from 'embla-carousel-react';
import { ArrowRight, ArrowUp, ChevronLeft, ChevronRight, Home, LayoutGrid, Menu, Package, Search, ShoppingBag, User, X, MessageCircle, Instagram } from 'lucide-react';
import { waUrl, INSTAGRAM_URL, SHOP_INSTAGRAM } from '../shared/contact';
import { getConsent, needsConsent, setConsent, subscribe, track, needsNotice, noticeSeen } from '../shared/track';
import { useLang, useMoney } from '../shared/i18n';
import { go } from '../shared/router';
import { plural } from '../shared/plural';
import { categories, fromPrice, img, type Product, normalFrom, saleBubble } from '../shared/data';
import { useStore } from './state';
import SearchBox from './SearchBox';

/* ---------- primitives ---------- */
export function A({ to, children, className, onClick, ...rest }: { to: string; children: ReactNode; className?: string; onClick?: () => void } & Record<string, unknown>) {
  return <a href={`#/${to}`} className={className} onClick={e => { e.preventDefault(); onClick?.(); go(to); }} {...rest}>{children}</a>;
}

export function Arrow({ size = 18 }: { size?: number }) {
  return <ArrowRight size={size} className="flip" aria-hidden />;
}

export function Logo({ white = false }: { white?: boolean }) {
  return <img className="logo" src={img(white ? 'logo-white.png' : 'logo-navy.png')} alt="Prime Printing Co." width={120} height={52} />;
}

export function Reveal({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.div className={className} initial={reduce ? false : { y: 16 }} whileInView={{ y: 0 }} viewport={{ once: true, margin: '-60px' }} transition={{ duration: .5, ease: [0.22, 1, 0.36, 1], delay }}>
      {children}
    </motion.div>
  );
}

export function Price({ value, className }: { value: number; className?: string }) {
  const money = useMoney();
  return (
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.span key={value.toFixed(3)} className={`num ${className ?? ''}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: .28 }}>
        {money(value)}
      </motion.span>
    </AnimatePresence>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: string; hint?: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(o => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id} className={value === o.id ? 'on' : ''} onClick={() => onChange(o.id)}>
          {value === o.id && <motion.span layoutId={`seg-${label}`} className="seg-pill" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
          <span className="seg-t">{o.label}</span>
          {o.hint && <span className="seg-h">{o.hint}</span>}
        </button>
      ))}
    </div>
  );
}

/* ---------- Deema instalment widget (product, cart, checkout) ---------- */
export function Deema({ total, compact = false }: { total: number; compact?: boolean }) {
  const { t } = useLang();
  const money = useMoney();
  const part = Math.round((total / 4) * 1000) / 1000;
  if (total < DEEMA_MIN) return null;
  return (
    <div className={`deema ${compact ? 'compact' : ''}`}>
      <div className="deema-row">
        <span>{t('Or 4 interest-free payments of', 'أو 4 دفعات بدون فوائد بقيمة')} <b className="num">{money(part)}</b></span>
        <img src={img('deema.png')} alt="Deema" height={18} />
      </div>
      {!compact && (
        <div className="deema-steps" aria-hidden>
          {[0, 1, 2, 3].map(i => <span key={i}><i style={{ ['--p' as string]: (i + 1) / 4 }} /><small>{i === 0 ? t('Today', 'اليوم') : t(`${i} mo`, `بعد ${i} شهر`)}</small></span>)}
        </div>
      )}
    </div>
  );
}

/* ---------- Embla carousel with RTL support ---------- */
export function Carousel({ children, label, className = '' }: { children: ReactNode[]; label: string; className?: string }) {
  const { lang, t } = useLang();
  const [ref, api] = useEmblaCarousel({ direction: lang === 'ar' ? 'rtl' : 'ltr', align: 'start', containScroll: 'trimSnaps', dragFree: false });
  const [state, setState] = useState({ prev: false, next: true, idx: 0, count: 0 });
  const sync = useCallback(() => {
    if (!api) return;
    setState({ prev: api.canScrollPrev(), next: api.canScrollNext(), idx: api.selectedScrollSnap(), count: api.scrollSnapList().length });
  }, [api]);
  useEffect(() => { if (!api) return; sync(); api.on('select', sync).on('reInit', sync); }, [api, sync]);
  useEffect(() => { api?.reInit({ direction: lang === 'ar' ? 'rtl' : 'ltr' }); }, [api, lang]);
  const onKey = (e: React.KeyboardEvent) => {
    const fwd = lang === 'ar' ? 'ArrowLeft' : 'ArrowRight';
    const back = lang === 'ar' ? 'ArrowRight' : 'ArrowLeft';
    if (e.key === fwd) api?.scrollNext();
    if (e.key === back) api?.scrollPrev();
  };
  return (
    <div className={`carousel ${className}`} role="region" aria-roledescription="carousel" aria-label={label} onKeyDown={onKey}>
      <div className="embla" ref={ref} tabIndex={0}>
        <div className="embla-track">{children.map((c, i) => <div className="embla-slide" key={i}>{c}</div>)}</div>
      </div>
      <div className="carousel-ctrl">
        <div className="dots" aria-hidden>{Array.from({ length: state.count }).map((_, i) => <i key={i} className={i === state.idx ? 'on' : ''} />)}</div>
        <button type="button" className="icon-btn" disabled={!state.prev} onClick={() => api?.scrollPrev()} aria-label={t('Previous', 'السابق')}><ChevronLeft size={18} className="flip" /></button>
        <button type="button" className="icon-btn" disabled={!state.next} onClick={() => api?.scrollNext()} aria-label={t('Next', 'التالي')}><ChevronRight size={18} className="flip" /></button>
      </div>
    </div>
  );
}

/** A row that scrolls the phone's own way: it follows the finger and glides on after a quick swipe. It moves by itself only until someone touches it. */
export function Rail({ children, label, className = '', autoplay = 0 }: { children: ReactNode[]; label: string; className?: string; autoplay?: number }) {
  const { lang, t } = useLang();
  const reduce = useReducedMotion();
  const box = useRef<HTMLDivElement>(null), touched = useRef(false);
  const [at, setAt] = useState({ prev: false, next: false });
  const stop = () => { touched.current = true; };
  const move = useCallback((dir: 1 | -1, part: number) => {
    const b = box.current; if (!b) return;
    b.scrollBy({ left: dir * (lang === 'ar' ? -1 : 1) * b.clientWidth * part, behavior: reduce ? 'auto' : 'smooth' });
  }, [lang, reduce]);
  useEffect(() => {
    const b = box.current; if (!b) return;
    const sync = () => { const x = Math.abs(b.scrollLeft), n = { prev: x > 4, next: x + b.clientWidth < b.scrollWidth - 4 }; setAt(o => (o.prev === n.prev && o.next === n.next ? o : n)); };
    sync(); b.addEventListener('scroll', sync, { passive: true });
    const size = new ResizeObserver(sync); size.observe(b);
    return () => { b.removeEventListener('scroll', sync); size.disconnect(); };
  }, [lang, children.length]);
  useEffect(() => {
    const b = box.current; if (!b || !autoplay || reduce) return;
    let seen = false;
    const eye = new IntersectionObserver(e => { seen = e[0].isIntersecting; }); eye.observe(b);
    const id = window.setInterval(() => {
      if (touched.current) { window.clearInterval(id); return; }
      if (!seen) return;
      if (Math.abs(b.scrollLeft) + b.clientWidth < b.scrollWidth - 4) move(1, .5); else b.scrollTo({ left: 0, behavior: 'smooth' });
    }, autoplay);
    return () => { window.clearInterval(id); eye.disconnect(); };
  }, [autoplay, reduce, move]);
  return (
    <div className={`carousel ${className}`} role="region" aria-label={label}>
      <div className="rail" ref={box} tabIndex={0} onPointerDown={stop} onTouchStart={stop} onWheel={stop} onKeyDown={stop}>{children}</div>
      {(at.prev || at.next) && <div className="carousel-ctrl">
        <button type="button" className="icon-btn" disabled={!at.prev} onClick={() => { stop(); move(-1, .8); }} aria-label={t('Previous', 'السابق')}><ChevronLeft size={18} className="flip" /></button>
        <button type="button" className="icon-btn" disabled={!at.next} onClick={() => { stop(); move(1, .8); }} aria-label={t('Next', 'التالي')}><ChevronRight size={18} className="flip" /></button>
      </div>}
    </div>
  );
}

/* ---------- sale ---------- */
export function SaleBubble({ p }: { p: Product }) {
  const { t } = useLang(); const n = saleBubble(p);
  return n ? <span className="sale-b" aria-label={t(`${n}% off`, `خصم ${n}%`)}><b className="num" dir="ltr">{n}%</b><small>{t('off', 'خصم')}</small></span> : null;
}

/* ---------- product card ---------- */
export function ProductCard({ p }: { p: Product }) {
  const { t, tx } = useLang();
  const money = useMoney();
  return (
    <A to={`product/${p.slug}`} className="pcard">
      <div className="pcard-ph">
        <img src={img(p.images[0])} alt="" loading="lazy" />
        {p.images[1] && <img className="alt" src={img(p.images[1])} alt="" loading="lazy" />}
        {p.badge && <span className="badge">{tx(p.badge)}</span>}
        <SaleBubble p={p} />
      </div>
      <div className="pcard-b">
        <h3>{tx(p.name)}</h3>
        <p className="muted clamp2">{tx(p.short)}</p>
        <div className="pcard-f">
          {p.noPrice ? <span><b>{t('Ask for price', 'اطلب السعر')}</b></span> : <span><small className="muted">{t('From', 'يبدأ من')}</small> <b className="num">{money(fromPrice(p))}</b>{saleBubble(p) > 0 && fromPrice(p) < normalFrom(p) && <> <s className="num was">{money(normalFrom(p), { bare: true })}</s></>}</span>}
          <span className="go" aria-hidden><Arrow size={16} /></span>
        </div>
      </div>
    </A>
  );
}

export function CategoryTile({ c }: { c: typeof categories[number] }) {
  const { tx, lang } = useLang();
  return (
    <A to={`shop/${c.id}`} className="ctile">
      <img src={img(c.img)} alt="" loading="lazy" />
      <span className="ctile-l"><b>{tx(c.name)}</b><small>{plural(lang, c.count, ['product', 'products'], { one: 'منتج واحد', two: 'منتجان', few: 'منتجات', many: 'منتجاً' })}</small></span>
    </A>
  );
}

/* ---------- header, mobile menu, tab bar, footer ---------- */
export function Header({ route }: { route: string[] }) {
  const { t, lang, setLang } = useLang();
  const { cart, user } = useStore();
  const [open, setOpen] = useState(false);
  const [find, setFind] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on(); addEventListener('scroll', on, { passive: true });
    return () => removeEventListener('scroll', on);
  }, []);
  useEffect(() => { setOpen(false); }, [route.join('/')]);
  useEffect(() => { document.body.style.overflow = open || find ? 'hidden' : ''; }, [open, find]);
  const nav = [
    { to: 'shop', l: t('Shop', 'المتجر') },
    { to: 'shop/packaging', l: t('Packaging', 'التغليف') },
    { to: 'shop/stickers', l: t('Stickers', 'الملصقات') },
    { to: 'designer', l: t('Design online', 'صمّم أونلاين') },
    { to: 'about', l: t('About', 'من نحن') },
  ];
  const cur = route.join('/');
  return (
    <>
      <header className={`hdr ${scrolled ? 'scrolled' : ''}`}>
        <div className="wrap hdr-in">
          <div className="hdr-start">
          {['', 'shop', 'cart', 'account', 'account/orders', 'about'].includes(cur) || cur.startsWith('shop/') ? <button type="button" className="icon-btn only-m" onClick={() => setOpen(true)} aria-label={t('Menu', 'القائمة')} aria-expanded={open}><Menu size={20} /></button>
              : <button type="button" className="icon-btn only-m hdr-back" onClick={() => { if (window.history.length > 1) window.history.back(); else location.hash = '#/'; }} aria-label={t('Back', 'رجوع')}><ChevronLeft size={26} className="flip" /></button>}
            <button type="button" className="icon-btn" onClick={() => setFind(true)} aria-label={t('Search', 'بحث')}><Search size={20} /></button>
          </div>
          <A to="" className="hdr-logo" aria-label="Prime Printing Co."><Logo /></A>
          <nav className="hdr-nav only-d" aria-label={t('Main', 'الرئيسية')}>
            {nav.map(n => <A key={n.to} to={n.to} className={cur === n.to ? 'on' : ''}>{n.l}</A>)}
          </nav>
          <div className="hdr-act">
            <button type="button" className="icon-btn only-d" onClick={() => setFind(true)} aria-label={t('Search', 'بحث')} aria-haspopup="dialog"><Search size={19} /></button>
            <button type="button" className="lang-btn" onClick={() => setLang(lang === 'en' ? 'ar' : 'en')} aria-label={t('Switch to Arabic', 'التبديل إلى الإنجليزية')}>{lang === 'en' ? 'ع' : 'EN'}</button>
            <A to="account" className="icon-btn only-d" aria-label={t('Account', 'الحساب')}>{user ? <span className="avatar">{user.name[0]}</span> : <User size={19} />}</A>
            <A to="cart" className="icon-btn cart-btn" aria-label={t('Cart', 'السلة')}>
              <ShoppingBag size={19} />
              <AnimatePresence>{cart.length > 0 && <motion.span key={cart.length} className="cart-n num" initial={{ scale: .4 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 600, damping: 20 }}>{cart.length}</motion.span>}</AnimatePresence>
            </A>
          </div>
        </div>
      </header>

      <AnimatePresence>{find && <SearchBox key="find" onClose={() => setFind(false)} />}</AnimatePresence>
      <AnimatePresence>
        {open && (
          <>
            <motion.div className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setOpen(false)} />
            <motion.aside className="mmenu" role="dialog" aria-modal="true" aria-label={t('Menu', 'القائمة')}
              initial={{ x: lang === 'ar' ? '100%' : '-100%' }} animate={{ x: 0 }} exit={{ x: lang === 'ar' ? '100%' : '-100%' }} transition={{ type: 'spring', stiffness: 380, damping: 38 }}>
              <div className="mmenu-top"><Logo /><button type="button" className="icon-btn" onClick={() => setOpen(false)} aria-label={t('Close', 'إغلاق')}><X size={20} /></button></div>
              <button type="button" className="mm-search" onClick={() => { setOpen(false); setFind(true); }}><Search size={18} /> {t('Search products', 'ابحث عن منتج')}</button>
              <nav className="mm-list">
                {nav.map((n, i) => (
                  <motion.div key={n.to} initial={{ opacity: 0, x: lang === 'ar' ? 16 : -16 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: .05 + i * .04 }}>
                    <A to={n.to}>{n.l}<Arrow size={16} /></A>
                  </motion.div>
                ))}
              </nav>
              <div className="mm-cats">
                {categories.filter(c => !c.parent).slice(0, 4).map(c => <A key={c.id} to={`shop/${c.id}`}><img src={img(c.img)} alt="" /><span>{t(c.name.en, c.name.ar)}</span></A>)}
              </div>
              <div className="mm-foot">
                <A to="account" className="btn ghost block">{user ? t('My account', 'حسابي') : t('Sign in or create account', 'سجّل الدخول أو أنشئ حساباً')}</A>
                <div className="mm-row">
                  <button type="button" className="btn ghost" onClick={() => setLang(lang === 'en' ? 'ar' : 'en')}>{lang === 'en' ? 'العربية' : 'English'}</button>
                  <a className="btn ghost" href={waUrl()} target="_blank" rel="noreferrer"><MessageCircle size={16} /> WhatsApp</a>
                </div>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  );
}

/** App-style bottom tab bar on phones (and inside the iOS app shell). */
export function TabBar({ route }: { route: string[] }) {
  const { t } = useLang();
  const { cart } = useStore();
  const r = route[0] ?? '';
  const tabs = [
    { to: '', on: r === '', icon: <Home size={21} />, l: t('Home', 'الرئيسية') },
    { to: 'shop', on: r === 'shop' || r === 'product', icon: <LayoutGrid size={21} />, l: t('Shop', 'المتجر') },
    { to: 'account/orders', on: r === 'account' && route[1] === 'orders', icon: <Package size={21} />, l: t('Orders', 'طلباتي') },
    { to: 'cart', on: r === 'cart' || r === 'checkout', icon: <ShoppingBag size={21} />, l: t('Cart', 'السلة'), n: cart.length },
    { to: 'account', on: r === 'account' && route[1] !== 'orders', icon: <User size={21} />, l: t('Account', 'حسابي') },
  ];
  return (
    <nav className="tabbar only-m" aria-label={t('App navigation', 'تنقّل التطبيق')}>
      {tabs.map(x => (
        <A key={x.l} to={x.to} className={x.on ? 'on' : ''} aria-current={x.on ? 'page' : undefined} onClick={() => haptic()}>
          <span className="tb-i">{x.icon}{x.n ? <span className="tb-n num">{x.n}</span> : null}</span>
          <span>{x.l}</span>
          {x.on && <motion.i layoutId="tab-dot" className="tb-dot" />}
        </A>
      ))}
    </nav>
  );
}

export function Footer() {
  const { t } = useLang();
  return (
    <footer className="ftr">
      <div className="wrap ftr-in">
        <div className="ftr-brand">
          <Logo white />
          <p className="ftr-tag">{t('Quality with Integrity', 'الجودة بنزاهة')}</p>
          <p>{t('Your Printing, Made Simple. A creative printing studio in Kuwait.', 'طباعتك، ببساطة. استوديو طباعة إبداعي في الكويت.')}</p>
          <div className="pay-logos"><span className="knet">KNET</span><span>VISA</span><span>Mastercard</span><span>Apple Pay</span><img src={img('deema.png')} alt="Deema" /></div>
        </div>
        <div><h4>{t('Shop', 'المتجر')}</h4>{categories.filter(c => !c.parent).slice(0, 5).map(c => <A key={c.id} to={`shop/${c.id}`}>{t(c.name.en, c.name.ar)}</A>)}</div>
        <div><h4>{t('Help', 'المساعدة')}</h4><A to="account/orders">{t('Track an order', 'تتبّع طلبك')}</A><A to="contact">{t('Contact us', 'تواصل معنا')}</A><A to="faq">{t('FAQ', 'الأسئلة الشائعة')}</A><A to="artwork">{t('Artwork guidelines', 'إرشادات الملفات')}</A><A to="delivery">{t('Delivery and refunds', 'التوصيل والاسترجاع')}</A><A to="terms">{t('Terms and conditions', 'الشروط والأحكام')}</A><A to="privacy">{t('Privacy policy', 'سياسة الخصوصية')}</A></div>
        <div><h4>{t('Get the app', 'حمّل التطبيق')}</h4><p className="muted-w">{t('Order and track delivery from your phone.', 'اطلب وتابع التوصيل من جوالك.')}</p><a href="https://apps.apple.com/app/id6809028470" target="_blank" rel="noopener" aria-label={t('Download on the App Store', 'حمّل من App Store')} className="appstore-link"><img src={img('app-store-badge.png')} alt="App Store" className="appstore" /></a><a href={INSTAGRAM_URL} target="_blank" rel="noreferrer" className="soc"><Instagram size={18} /> <bdi>@{SHOP_INSTAGRAM}</bdi></a></div>
      </div>
      <div className="wrap ftr-b"><span>© 2026 Prime Printing Co.</span><span>{t('Prices in KWD · Delivery across Kuwait', 'الأسعار بالدينار الكويتي · توصيل لجميع مناطق الكويت')}</span></div>
    </footer>
  );
}

export function Toast() {
  const { toast } = useStore();
  return (
    <div className="toast-wrap" aria-live="polite">
      <AnimatePresence>{toast && <motion.div className="toast" initial={{ opacity: 0, y: 20, scale: .96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 10 }}>{toast}</motion.div>}</AnimatePresence>
    </div>
  );
}

export function Empty({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return <div className="empty"><div className="empty-art" aria-hidden><span /><span /><span /></div><h3>{title}</h3><p className="muted">{body}</p>{action}</div>;
}

export function useOnClickOutside(cb: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) cb(); };
    document.addEventListener('mousedown', on);
    return () => document.removeEventListener('mousedown', on);
  }, [cb]);
  return ref;
}

/** Prefilled WhatsApp help link. Opens in a new tab; label stays visible unless `icon` is set. */
export function WaLink({ text, className = 'btn ghost block', icon, children }: { text: string; className?: string; icon?: boolean; children?: ReactNode }) {
  const { t } = useLang();
  const label = t('Ask us on WhatsApp', 'اسألنا عبر واتساب');
  return (
    <a className={className + (icon ? ' wa-icon' : '')} href={waUrl(text)} target="_blank" rel="noreferrer" onClick={() => track('Contact', { content_name: 'whatsapp' })} aria-label={icon ? label : undefined}>
      <MessageCircle size={icon ? 20 : 16} aria-hidden="true" />{!icon && (children ?? label)}
    </a>
  );
}

/** Cookie choice for ads measurement. Shown only on the connected site and only when a Meta pixel is configured. */
/** Told once, in one line that leaves by itself. The switch is on the privacy page. */
function CookieNotice() {
  const { t } = useLang();
  useEffect(() => { const n = window.setTimeout(noticeSeen, 8000); return () => window.clearTimeout(n); }, []);
  return <p className="cookie-line" role="status">{t('We use cookies to measure our ads.', 'نستخدم ملفات تعريف الارتباط لقياس إعلاناتنا.')} <a href="#/privacy" onClick={noticeSeen}>{t('Details', 'التفاصيل')}</a></p>;
}

export function ConsentBanner() {
  const { t } = useLang();
  const [, tick] = useState(0);
  useEffect(() => subscribe(() => tick(n => n + 1)), []);
  if (needsNotice()) return <CookieNotice />;
  if (!needsConsent() || getConsent() !== null) return null;
  return (
    <div className="consent" role="dialog" aria-label={t('Cookies', 'ملفات تعريف الارتباط')}>
      <p>{t('We use cookies to measure our ads and improve the store. You choose.', 'نستخدم ملفات تعريف الارتباط لقياس إعلاناتنا وتحسين المتجر، والخيار لك.')}</p>
      <div className="consent-b">
        <button type="button" className="btn ghost sm" onClick={() => setConsent('denied')}>{t('No thanks', 'لا، شكراً')}</button>
        <button type="button" className="btn primary sm" onClick={() => setConsent('granted')}>{t('Accept', 'موافق')}</button>
      </div>
    </div>
  );
}

export type DownloadItem = { name: { en: string; ar: string }; file: string | null; /** false: the shop has not added the file yet */ ready?: boolean; url: string; remaining: number; expiresAt: string; expired: boolean };
/** Download links of paid digital products. The link itself is the credential, so it is shown only on the order page of the buyer. */
export function DownloadList({ items }: { items: DownloadItem[] }) {
  const { t, lang } = useLang();
  return (
    <section className="co-sec dl" aria-label={t('Your downloads', 'تحميلاتك')}>
      <h2>{t('Your downloads', 'تحميلاتك')}</h2>
      {items.map(d => {
        const dead = d.expired || d.remaining < 1;
        return (
          <div key={d.url} className="dl-row">
            <span><b>{lang === 'ar' ? d.name.ar : d.name.en}</b>
              <small className="muted">{d.ready === false ? t('We are preparing your file. We will email it to you as soon as it is ready.', 'نجهّز ملفك الآن، وسنرسله إلى بريدك فور جاهزيته.') : dead ? t('This link has ended. Contact us on WhatsApp and we will renew it.', 'انتهى هذا الرابط. راسلنا على واتساب لنجدّده.') : t(`${d.remaining} downloads left · until ${new Date(d.expiresAt).toLocaleDateString('en-GB')}`, `متبقي ${d.remaining} تحميلات · حتى ${new Date(d.expiresAt).toLocaleDateString('en-GB')}`)}</small></span>
            {dead || d.ready === false ? null : <a className="btn primary" href={d.url} download>{t('Download', 'تحميل')}</a>}
          </div>
        );
      })}
    </section>
  );
}

/** Small "back to top" button, bottom right. Shows only after the visitor has scrolled well down the page. */
export function ToTop() {
  const { t } = useLang();
  const [on, setOn] = useState(false);
  useEffect(() => {
    const f = () => setOn(window.scrollY > Math.max(600, window.innerHeight));
    f(); window.addEventListener('scroll', f, { passive: true });
    return () => window.removeEventListener('scroll', f);
  }, []);
  if (!on) return null;
  return <button type="button" className="totop" aria-label={t('Back to top', 'العودة لأعلى الصفحة')} onClick={() => window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}><ArrowUp size={20} /></button>;
}
