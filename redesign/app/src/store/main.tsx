import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import '../shared/tokens.css';
import './store.css';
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

function Router() {
  const r = useRoute();
  const key = r.slice(0, 2).join('/');
  // Task pages (product, checkout) drop the tab bar: one bottom bar at a time. The product page keeps only its price + Add to cart bar.
  const chrome = r[0] === 'product' ? 'buybar' : r[0] === 'checkout' ? 'none' : 'tabs';
  useEffect(() => { document.body.dataset.chrome = chrome; return () => { delete document.body.dataset.chrome; }; }, [chrome]);
  useEffect(() => { document.title = 'Prime Printing Co.'; }, []);
  let page;
  switch (r[0]) {
    case 'shop': page = <ShopPage cat={r[1]} key={r[1] ?? 'all'} />; break;
    case 'product': page = <ProductPage slug={r[1]} />; break;
    case 'cart': page = <CartPage />; break;
    case 'checkout': page = <CheckoutPage />; break;
    case 'order-received': page = <ConfirmationPage />; break;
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
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <LangProvider>
        <StoreProvider>
          <Router />
        </StoreProvider>
      </LangProvider>
    </MotionConfig>
  </StrictMode>,
);
