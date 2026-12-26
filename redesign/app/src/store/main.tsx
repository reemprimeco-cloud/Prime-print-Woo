import { lazy, StrictMode, Suspense, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'framer-motion';
import '../shared/tokens.css';
import './store.css';
import './ios.css';
import './catalog-book.css';
document.documentElement.style.setProperty('--paper', `url(${new URL('./img/paper.jpg', document.baseURI).href})`);
document.documentElement.style.setProperty('--paper-bg', `url(${new URL('./img/paper-bg.webp', document.baseURI).href})`);
import { LangProvider } from '../shared/i18n';
import { useRoute } from '../shared/router';
import { initRadioKeys } from '../shared/radioKeys';
import { initDigits } from '../shared/digits';
import { StoreProvider } from './state';
import { Footer, Header, TabBar, Toast, ToTop } from './ui';
import HomePage from './pages/Home';
import ShopPage from './pages/Shop';
import ProductPage from './pages/Product';
import AboutPage, { ContactPage, DesignerPage } from './pages/About';
import { connected } from '../shared/api';
import { hydrateCatalog } from './catalog';
import PolicyPage from './pages/Policies';
import { FaqPage } from './Faq';
import QuotePage from './pages/Quote';
import { initTracking, trackPage } from '../shared/track';
import { ConsentBanner } from './ui';
import { initApp } from './nativeApp';
import { dropBase, syncShareUrl } from './shareUrl';
// What a first visit needs (home, shop, product) comes at once; the rest follows while the visitor reads.
const later = () => import('./later');
/** Opening one of those pages: tried again once, and if its code is gone (a tab left open across a release) the new page is loaded, once. Fetching ahead never reloads anything. */
const open = <T,>(f: () => Promise<T>) => (): Promise<T> => f().catch(() => new Promise<T>((ok, no) => { window.setTimeout(() => f().then(ok, e => {
  try { if (Date.now() - Number(sessionStorage.getItem('reloaded') ?? 0) > 60_000) { sessionStorage.setItem('reloaded', String(Date.now())); location.reload(); return; } } catch { /* private mode: the error shows */ }
  no(e);
}), 800); }));
type Later = Awaited<ReturnType<typeof later>>;
const page = <K extends keyof Later>(k: K) => lazy(open(() => later().then(m => ({ default: m[k] }))));
const CartPage = page('CartPage'), CheckoutPage = page('CheckoutPage'), ConfirmationPage = page('ConfirmationPage'), AccountPage = page('AccountPage'), TrackPage = page('TrackPage'), ReorderPage = page('ReorderPage'), PaymentResultPage = page('PaymentResultPage'), DownloadsPage = page('DownloadsPage'), ReviewFormPage = page('ReviewFormPage'), ReviewsPage = page('ReviewsPage');
if (connected) dropBase();

function Router() {
  const r = useRoute();
  const key = r.slice(0, 2).join('/');
  // Task pages (product, checkout) drop the tab bar: one bottom bar at a time. The product page keeps only its price + Add to cart bar.
  const chrome = r[0] === 'product' ? 'buybar' : r[0] === 'checkout' ? 'none' : 'tabs';
  useEffect(() => { if (connected) syncShareUrl(r); }, [r.join('/')]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { document.body.dataset.chrome = chrome; return () => { delete document.body.dataset.chrome; }; }, [chrome]);
  // The page title comes from the HTML (home page, or a product/category page's own title for search engines); the app leaves it alone.
  // Count the visit (no cookies, nothing that identifies the visitor). Only the page and, for shop and product pages, the slug are sent: never tokens or order numbers.
  useEffect(() => {
    if (!connected || (navigator as Navigator & { webdriver?: boolean }).webdriver) return;
    const page = r[0] || 'home';
    const slug = page === 'product' || page === 'shop' ? (r[1] ?? null) : null;
    const ref = document.referrer || null;
    void fetch('/visit', { method: 'POST', keepalive: true, credentials: 'omit', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ page, slug, ref }) }).catch(() => undefined);
  }, [key]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (r.length) trackPage(); }, [r.join('/')]);   // eslint-disable-line react-hooks/exhaustive-deps
  let page;
  switch (r[0]) {
    case 'shop': page = <ShopPage cat={r[1]} key={r[1] ?? 'all'} />; break;
    case 'product': page = <ProductPage slug={r[1]} design={r[2] === 'design'} />; break;
    case 'cart': page = <CartPage />; break;
    case 'checkout': page = <CheckoutPage />; break;
    case 'order-received': page = <ConfirmationPage />; break;
    case 'payment': page = <PaymentResultPage number={r[1]} token={r[2]} result={r[3]} key={r[1]} />; break;
    case 'downloads': page = <DownloadsPage number={r[1]} token={r[2]} key={r[1]} />; break;
    case 'track': page = <TrackPage number={r[1]} token={r[2]} key={r[1]} />; break;
    case 'reorder': page = <ReorderPage number={r[1]} token={r[2]} key={r[1]} />; break;
    case 'account': page = <AccountPage tab={r[1]} id={r[2]} />; break;
    case 'about': page = <AboutPage />; break;
    case 'contact': page = <ContactPage tab={r[1]} slug={r[2]} />; break;
    case 'faq': page = <FaqPage />; break;
    case 'review': page = <ReviewFormPage token={r[1] ?? ''} />; break;
    case 'reviews': page = <ReviewsPage />; break;
    case 'designer': page = <DesignerPage />; break;
    case 'quote': page = <QuotePage token={r[1] ?? ''} key={r[1]} />; break;
    case 'terms': case 'delivery': case 'privacy': case 'artwork': page = <PolicyPage id={r[0]} key={r[0]} />; break;
    default: page = <HomePage />;
  }
  return (
    <>
      <a href="#main" className="skip">Skip to content</a>
      <Header route={r} />
      {/* the next page replaces this one at once: no fade through an empty screen */}
      <main id="main" key={key}><Suspense fallback={<div className="wrap page page-wait" role="status"><span className="spinner" /></div>}>{page}</Suspense></main>
      {r[0] !== 'checkout' && <Footer />}
      <ToTop />
      {chrome === 'tabs' && <TabBar route={r} />}
      <Toast />
    </>
  );
}

initRadioKeys();
initDigits();
// Connected site: load the real catalogue first. If the server is unreachable, say so instead of showing sample data as if it were real.
void initTracking();
initApp();
const boot = connected ? hydrateCatalog() : Promise.resolve();
boot.then(() => { start(); window.setTimeout(() => { void later().catch(() => undefined); }, 2500); }, () => {
  const ar = (() => { try { return (localStorage.getItem('prime-proto-lang') ?? navigator.language).startsWith('ar'); } catch { return true; } })();
  document.getElementById('root')!.innerHTML = `<div style="font:16px system-ui;padding:40px 24px;text-align:center"><p>${ar ? 'تعذّر فتح المتجر. تأكد من الاتصال وحاول مرة أخرى.' : 'The store could not load. Check your connection and try again.'}</p><button onclick="location.reload()" style="font:inherit;padding:12px 28px;border-radius:12px;border:0;background:#10254A;color:#fff">${ar ? 'حاول مرة أخرى' : 'Try again'}</button></div>`;
});
function start() {
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <LangProvider>
        <StoreProvider>
          <Router />
          <ConsentBanner />
        </StoreProvider>
      </LangProvider>
    </MotionConfig>
  </StrictMode>,
);
}

// No pinch or double-tap zoom: the page behaves like an app screen. (Safari ignores the viewport flag for pinch, so it is stopped here too.)
