import { HomeReviews } from '../reviewBlocks';
import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Check, Clock, FileUp, Palette, ShieldCheck, Truck } from 'lucide-react';
import { useLang } from '../../shared/i18n';
import { waUrl } from '../../shared/contact';
import { categories, img, products } from '../../shared/data';
import { A, Arrow, CategoryTile, ProductCard, Rail, Reveal } from '../ui';
import { CatalogBook } from '../CatalogBook';
import { api, connected } from '../../shared/api';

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
  return (
    <div className="steps">
      <div className="steps-tabs" role="tablist">
        {steps.map((s, k) => (
          <button key={k} type="button" role="tab" aria-selected={i === k} className={i === k ? 'on' : ''} onClick={() => setI(k)}>
            <span className="st-n num">{k + 1}</span><span className="st-h">{s.h}</span>
            <span className="st-bar"><motion.i key={`${k}-${i}`} initial={{ scaleX: 0 }} animate={{ scaleX: i >= k ? 1 : 0 }} transition={{ duration: reduce ? 0 : .25 }} /></span>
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
        <img className="steps-img" src={img(['cat-stationery.jpg', 'desk-set.jpg', 'notebooks.jpg', 'bags-printing.jpg'][i])} alt="" />
      </div>
    </div>
  );
}

export default function HomePage() {
  const { t } = useLang();
  const best = products.filter(p => p.status === 'published').sort((a, b) => b.sold - a.sold);
  return (
    <>
      <section className="hero wrap">
        <div className="hero-card">
          <div className="hero-copy">
            <Reveal><span className="pill"><span className="mark" />{t('Delivery across Kuwait', 'توصيل لجميع مناطق الكويت')}</span></Reveal>
            <Reveal delay={.05}><h1>{t('You Design. We Print.', 'أنت تصمّم. ونحن نطبع.')}</h1></Reveal>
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
          <div className="deck cbk-slot"><CatalogBook /></div>
        </div>
      </section>

      <section className="sec wrap">
        <Reveal className="sec-h"><h2>{t('Shop by category', 'تسوّق حسب الفئة')}</h2><A to="shop" className="link">{t('All products', 'كل المنتجات')}<Arrow size={16} /></A></Reveal>
        <Rail label={t('Categories', 'الفئات')} className="cats">{categories.filter(c => !c.parent).map(c => <CategoryTile key={c.id} c={c} />)}</Rail>
      </section>

      <section className="sec wrap">
        <Reveal className="sec-h"><h2>{t('Best sellers', 'الأكثر مبيعاً')}</h2><A to="shop" className="link">{t('See all', 'عرض الكل')}<Arrow size={16} /></A></Reveal>
        <Rail label={t('Best sellers', 'الأكثر مبيعاً')} className="prods">{best.slice(0, 8).map(p => <ProductCard key={p.id} p={p} />)}</Rail>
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


      <ClientLogos />

      <HomeReviews />

      <section className="sec wrap">
        <Reveal className="cta">
          <div><h2>{t('Printing for a big event or a launch?', 'تطبع لفعالية كبيرة أو افتتاح؟')}</h2><p className="muted">{t('Send us the brief and we will quote within the day.', 'أرسل لنا التفاصيل ونرد عليك بعرض سعر في نفس اليوم.')}</p></div>
          <div className="btns"><a className="btn primary" href={waUrl()} target="_blank" rel="noreferrer">{t('Chat on WhatsApp', 'تواصل عبر واتساب')}</a><A to="contact" className="btn ghost">{t('Contact', 'تواصل معنا')}</A></div>
        </Reveal>
      </section>
    </>
  );
}

/** "Trusted by": the owner's client logos as swipeable cards. Nothing is shown until there are logos. */
function ClientLogos() {
  const { t } = useLang();
  const [logos, setLogos] = useState<{ id: number; name: string; image: string }[]>([]);
  useEffect(() => {
    if (!connected) return;
    api.get<{ logos: { id: number; name: string; image: string }[] }>('/client-logos').then(r => setLogos(r.logos)).catch(() => undefined);
  }, []);
  if (!logos.length) return null;
  return (
    <section className="sec wrap clients">
      <Reveal className="sec-h"><h2>{t('Trusted by', 'عملاء نفخر بهم')}</h2></Reveal>
      <Rail label={t('Our clients', 'عملاؤنا')} className="logos" autoplay={3200}>
        {logos.map(l => <figure key={l.id} className="logo-card"><img src={l.image} alt={l.name} draggable={false} decoding="async" /></figure>)}
      </Rail>
    </section>
  );
}
