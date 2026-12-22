import { StrictMode, useEffect } from 'react';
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
import { CartPage, CheckoutPage, ConfirmationPage } from './pages/Checkout';
import AccountPage from './pages/Account';
import AboutPage, { DesignerPage } from './pages/About';
import TrackPage from './pages/Track';
import ReorderPage from './pages/Reorder';
import { connected } from '../shared/api';
import { hydrateCatalog } from './catalog';
import PaymentResultPage from './pages/PaymentResult';
import DownloadsPage from './pages/Downloads';
import PolicyPage from './pages/Policies';
import QuotePage from './pages/Quote';
import { initTracking, trackPage } from '../shared/track';
import { ConsentBanner } from './ui';
import { initApp } from './nativeApp';
import { dropBase, syncShareUrl } from './shareUrl';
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
      <main id="main" key={key}>{page}</main>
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
boot.then(() => start(), () => { document.getElementById('root')!.innerHTML = '<p style="font:16px system-ui;padding:32px">The store could not load. Please try again in a moment.</p>'; });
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
