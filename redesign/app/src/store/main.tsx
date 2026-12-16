import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import '../shared/tokens.css';
import './store.css';
import './ios.css';
import './catalog-book.css';
document.documentElement.style.setProperty('--paper', `url(${new URL('./img/paper.jpg', document.baseURI).href})`);
import { LangProvider } from '../shared/i18n';
import { useRoute } from '../shared/router';
import { initRadioKeys } from '../shared/radioKeys';
import { StoreProvider } from './state';
import { Footer, Header, TabBar, Toast } from './ui';
import HomePage from './pages/Home';
import ShopPage from './pages/Shop';
import ProductPage from './pages/Product';
import { CartPage, CheckoutPage, ConfirmationPage } from './pages/Checkout';
import AccountPage from './pages/Account';
import AboutPage, { DesignerPage } from './pages/About';
import TrackPage from './pages/Track';
import { connected } from '../shared/api';
import { hydrateCatalog } from './catalog';
import PaymentResultPage from './pages/PaymentResult';
import DownloadsPage from './pages/Downloads';
import { initTracking, trackPage } from '../shared/track';
import { ConsentBanner } from './ui';

function Router() {
  const r = useRoute();
  const key = r.slice(0, 2).join('/');
  // Task pages (product, checkout) drop the tab bar: one bottom bar at a time. The product page keeps only its price + Add to cart bar.
  const chrome = r[0] === 'product' ? 'buybar' : r[0] === 'checkout' ? 'none' : 'tabs';
  useEffect(() => { document.body.dataset.chrome = chrome; return () => { delete document.body.dataset.chrome; }; }, [chrome]);
  useEffect(() => { document.title = 'Prime Printing Co.'; }, []);
  useEffect(() => { if (r.length) trackPage(); }, [r.join('/')]);   // eslint-disable-line react-hooks/exhaustive-deps
  let page;
  switch (r[0]) {
    case 'shop': page = <ShopPage cat={r[1]} key={r[1] ?? 'all'} />; break;
    case 'product': page = <ProductPage slug={r[1]} />; break;
    case 'cart': page = <CartPage />; break;
    case 'checkout': page = <CheckoutPage />; break;
    case 'order-received': page = <ConfirmationPage />; break;
    case 'payment': page = <PaymentResultPage number={r[1]} token={r[2]} result={r[3]} key={r[1]} />; break;
    case 'downloads': page = <DownloadsPage number={r[1]} token={r[2]} key={r[1]} />; break;
    case 'track': page = <TrackPage number={r[1]} token={r[2]} key={r[1]} />; break;
    case 'account': page = <AccountPage tab={r[1]} id={r[2]} />; break;
    case 'about': page = <AboutPage />; break;
    case 'designer': page = <DesignerPage />; break;
    default: page = <HomePage />;
  }
  return (
    <>
      <a href="#main" className="skip">Skip to content</a>
      <Header route={r} />
      <AnimatePresence mode="wait">
        <motion.main id="main" key={key} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: .32, ease: [0.22, 1, 0.36, 1] }}>
          {page}
        </motion.main>
      </AnimatePresence>
      {r[0] !== 'checkout' && <Footer />}
      {chrome === 'tabs' && <TabBar route={r} />}
      <Toast />
    </>
  );
}

initRadioKeys();
// Connected site: load the real catalogue first. If the server is unreachable, say so instead of showing sample data as if it were real.
void initTracking();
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
for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, e => e.preventDefault());
document.addEventListener('touchmove', e => { if ((e as TouchEvent & { scale?: number }).scale && (e as TouchEvent & { scale?: number }).scale !== 1) e.preventDefault(); }, { passive: false });
