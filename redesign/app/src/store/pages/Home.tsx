import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Check, Clock, FileUp, Palette, ShieldCheck, Truck, ChevronLeft, ChevronRight } from 'lucide-react';
import { useLang } from '../../shared/i18n';
import { waUrl } from '../../shared/contact';
import { categories, img, products } from '../../shared/data';
import { A, Arrow, Carousel, CategoryTile, ProductCard, Reveal } from '../ui';

const deck = [
  { img: 'stickers.jpg', en: 'Stickers', ar: 'ملصقات', to: 'product/stickers-labels' },
  { img: 'luxury-box.jpg', en: 'Rigid boxes', ar: 'علب فاخرة', to: 'product/rigid-boxes' },
  { img: 'stationery-printing.jpg', en: 'Business cards', ar: 'بطاقات أعمال', to: 'product/business-cards' },
  { img: 'bags-printing.jpg', en: 'Paper bags', ar: 'أكياس ورقية', to: 'product/paper-bags' },
  { img: 'notebooks.jpg', en: 'Notepads', ar: 'نوت باد', to: 'product/notepads' },
];

function PaperDeck() {
  const { lang, t } = useLang();
  const reduce = useReducedMotion();
  const [order, setOrder] = useState(deck.map((_, i) => i));
  const next = () => setOrder(o => [...o.slice(1), o[0]]);
  const prev = () => setOrder(o => [o[o.length - 1], ...o.slice(0, -1)]);
  useEffect(() => {
    if (reduce) return;
    const id = window.setInterval(next, 4200);
    return () => window.clearInterval(id);
  }, [reduce]);
  const r = lang === 'ar' ? -1 : 1;
  return (
    <div className="deck" aria-roledescription="carousel" aria-label={t('Featured products', 'منتجات مختارة')}>
      {order.map((idx, pos) => {
        const d = deck[idx];
        return (
          <motion.button type="button" key={d.img} className="sheet" onClick={() => (pos === 0 ? (location.hash = `#/${d.to}`) : next())}
            aria-label={pos === 0 ? t(`Open ${d.en}`, `افتح ${d.ar}`) : t('Next', 'التالي')} tabIndex={pos === 0 ? 0 : -1}
            animate={{ x: r * pos * 30, y: pos * -8, rotate: r * (pos * 5 - 4), scale: 1 - pos * .055, opacity: pos > 3 ? 0 : 1, zIndex: 10 - pos }}
            transition={{ type: 'spring', stiffness: 160, damping: 22 }}>
            <img src={`./img/${d.img}`} alt="" />
            <span className="sheet-l">{lang === 'ar' ? d.ar : d.en}</span>
          </motion.button>
        );
      })}
      <div className="deck-ctrl">
        <button type="button" className="icon-btn soft" onClick={prev} aria-label={t('Previous', 'السابق')}><ChevronLeft size={18} className="flip" /></button>
        <button type="button" className="icon-btn soft" onClick={next} aria-label={t('Next', 'التالي')}><ChevronRight size={18} className="flip" /></button>
      </div>
    </div>
  );
}

function Steps() {
  const { t } = useLang();
  const reduce = useReducedMotion();
  const steps = [
    { icon: <Palette size={22} />, h: t('Pick and price', 'اختر واحسب السعر'), p: t('Choose size, paper and finish. The price updates as you go, in KWD.', 'اختر المقاس والورق والتشطيب، ويتحدّث السعر مباشرة بالدينار.') },
    { icon: <FileUp size={22} />, h: t('Upload or design', 'ارفع ملفك أو صمّمه'), p: t('Send a print-ready PDF, or design it online with Prime Designer.', 'أرسل ملف PDF جاهزاً للطباعة، أو صمّمه أونلاين عبر Prime Designer.') },
    { icon: <ShieldCheck size={22} />, h: t('We check your file', 'نراجع ملفك'), p: t('We check the size, margins and colours before printing. When a proof helps, we send one for your OK.', 'نراجع المقاس والهوامش والألوان قبل الطباعة، وعند الحاجة نرسل لك بروفة لموافقتك.') },
    { icon: <Truck size={22} />, h: t('Delivered to your door', 'يصلك حتى الباب'), p: t('Ships within 48 hours of approval, anywhere in Kuwait.', 'يُشحن خلال 48 ساعة من الموافقة، لأي منطقة في الكويت.') },
  ];
  const [i, setI] = useState(0);
  useEffect(() => {
    if (reduce) return;
    const id = window.setTimeout(() => setI(x => (x + 1) % steps.length), 4500);
    return () => window.clearTimeout(id);
  }, [i, reduce, steps.length]);
  return (
    <div className="steps">
      <div className="steps-tabs" role="tablist">
        {steps.map((s, k) => (
          <button key={k} type="button" role="tab" aria-selected={i === k} className={i === k ? 'on' : ''} onClick={() => setI(k)}>
            <span className="st-n num">{k + 1}</span><span className="st-h">{s.h}</span>
            <span className="st-bar"><motion.i key={`${k}-${i}`} initial={{ scaleX: 0 }} animate={{ scaleX: i === k ? 1 : i > k ? 1 : 0 }} transition={{ duration: i === k && !reduce ? 4.5 : 0, ease: 'linear' }} /></span>
          </button>
        ))}
      </div>
      <div className="steps-stage">
        <AnimatePresence mode="wait">
          <motion.div key={i} className="steps-card" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }} transition={{ duration: .4 }}>
            <span className="st-icon">{steps[i].icon}</span>
            <h3>{steps[i].h}</h3>
            <p className="muted">{steps[i].p}</p>
          </motion.div>
        </AnimatePresence>
        <img className="steps-img" src={img(['stationery-printing.jpg', 'desk-set.jpg', 'notebooks.jpg', 'bags-printing.jpg'][i])} alt="" />
      </div>
    </div>
  );
}

export default function HomePage() {
  const { t, tx } = useLang();
  const best = products.filter(p => p.status === 'published').sort((a, b) => b.sold - a.sold);
  // Sample reviews: placeholders until real customer reviews are supplied.
  const reviews = [
    { q: t('They checked my file the same day and the foil cards look stunning.', 'راجعوا ملفي في نفس اليوم، وبطاقات التذهيب رائعة.'), n: t('Café owner, Salmiya', 'صاحبة مقهى، السالمية') },
    { q: t('Ordered bags for our opening in two minutes from my phone.', 'طلبت أكياس الافتتاح خلال دقيقتين من جوالي.'), n: t('Boutique, Shuwaikh', 'بوتيك، الشويخ') },
    { q: t('Paying with Deema in four parts made the packaging order easy.', 'الدفع بأربع دفعات عبر ديما سهّل طلب التغليف.'), n: t('Sweets shop, Mangaf', 'محل حلويات، المنقف') },
    { q: t('Tracking the driver on the map was a nice touch.', 'تتبّع المندوب على الخريطة كان لمسة جميلة.'), n: t('Event planner, Dasma', 'منظّمة فعاليات، الدسمة') },
  ];
  return (
    <>
      <section className="hero wrap">
        <div className="hero-card">
          <div className="hero-copy">
            <Reveal><span className="pill"><span className="mark" />{t('Delivery across Kuwait', 'توصيل لجميع مناطق الكويت')}</span></Reveal>
            <Reveal delay={.05}><h1>{t('If it can be printed, we already print it.', 'كل ما يُطبع… نطبعه.')}</h1></Reveal>
            <Reveal delay={.1}><p className="lead">{t('Business cards, boxes, bags and labels. Upload your file or design it online, and we print and deliver.', 'بطاقات أعمال وعلب وأكياس وملصقات. ارفع ملفك أو صمّمه أونلاين، ونطبعها ونوصلها لك.')}</p></Reveal>
            <Reveal delay={.15} className="btns">
              <A to="shop" className="btn primary">{t('Shop products', 'تسوّق المنتجات')}<Arrow /></A>
              <A to="designer" className="btn ghost">{t('Design online', 'صمّم أونلاين')}</A>
            </Reveal>
            <Reveal delay={.2}><ul className="hero-ticks">
              <li><Check size={16} />{t('Every file checked before printing', 'نراجع كل ملف قبل الطباعة')}</li>
              <li><Clock size={16} />{t('Ships 48h after approval', 'شحن خلال 48 ساعة من الموافقة')}</li>
            </ul></Reveal>
          </div>
          <PaperDeck />
        </div>
      </section>

      <section className="sec wrap">
        <Reveal className="sec-h"><h2>{t('Shop by category', 'تسوّق حسب الفئة')}</h2><A to="shop" className="link">{t('All products', 'كل المنتجات')}<Arrow size={16} /></A></Reveal>
        <Carousel label={t('Categories', 'الفئات')} className="cats">{categories.map(c => <CategoryTile key={c.id} c={c} />)}</Carousel>
      </section>

      <section className="sec wrap">
        <Reveal className="sec-h"><h2>{t('Best sellers', 'الأكثر مبيعاً')}</h2><A to="shop" className="link">{t('See all', 'عرض الكل')}<Arrow size={16} /></A></Reveal>
        <Carousel label={t('Best sellers', 'الأكثر مبيعاً')} className="prods">{best.slice(0, 8).map(p => <ProductCard key={p.id} p={p} />)}</Carousel>
      </section>

      <section className="sec band">
        <div className="wrap">
          <Reveal className="sec-h"><h2>{t('How it works', 'كيف يعمل')}</h2></Reveal>
          <Steps />
        </div>
      </section>

      <section className="sec wrap split">
        <Reveal className="promo navy">
          <span className="pill dark"><span className="mark" />{t('Prime Designer', 'Prime Designer')}</span>
          <h2>{t('No file? Design it in the browser.', 'ما عندك ملف؟ صمّمه في المتصفح.')}</h2>
          <p>{t('Templates for stickers, bags and binders. Exports a print-ready CMYK PDF with the dieline.', 'قوالب للملصقات والأكياس والملفات، ويُصدَّر ملف PDF جاهز للطباعة بألوان CMYK مع خط القص.')}</p>
          <A to="designer" className="btn light">{t('Open the designer', 'افتح المصمّم')}<Arrow /></A>
        </Reveal>
        <Reveal className="promo" delay={.08}>
          <img src={img('deema.png')} alt="Deema" className="promo-logo" />
          <h2>{t('Split any order into 4 payments.', 'قسّم أي طلب على 4 دفعات.')}</h2>
          <p className="muted">{t('Pay a quarter today with Deema, the rest over three months. No interest.', 'ادفع الربع اليوم عبر ديما، والباقي على ثلاثة أشهر بدون فوائد.')}</p>
          <div className="pay-logos dark"><span className="knet">KNET</span><span>VISA</span><span>Mastercard</span><span>Apple Pay</span></div>
        </Reveal>
      </section>

      <section className="sec wrap">
        <Reveal className="sec-h"><h2>{t('What customers say', 'آراء العملاء')}</h2><span className="sample">{t('Sample reviews, to be replaced with real ones', 'آراء تجريبية، تُستبدل بآراء حقيقية')}</span></Reveal>
        <Carousel label={t('Reviews', 'الآراء')} className="revs" autoplay={6000}>
          {reviews.map((r, i) => <figure key={i} className="rev"><blockquote>“{r.q}”</blockquote><figcaption>{r.n}</figcaption></figure>)}
        </Carousel>
      </section>

      <section className="sec wrap">
        <Reveal className="cta">
          <div><h2>{t('Printing for a big event or a launch?', 'تطبع لفعالية كبيرة أو افتتاح؟')}</h2><p className="muted">{t('Send us the brief and we will quote within the day.', 'أرسل لنا التفاصيل ونرد عليك بعرض سعر في نفس اليوم.')}</p></div>
          <div className="btns"><a className="btn primary" href={waUrl()} target="_blank" rel="noreferrer">{t('Chat on WhatsApp', 'تواصل عبر واتساب')}</a><A to="about" className="btn ghost">{t('Contact', 'تواصل معنا')}</A></div>
        </Reveal>
        <p className="sr">{tx('Business cards')}</p>
      </section>
    </>
  );
}
