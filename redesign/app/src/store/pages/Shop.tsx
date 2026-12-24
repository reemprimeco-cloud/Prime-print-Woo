import { useEffect, useMemo, useRef, useState } from 'react';
import { cameBack, go } from '../../shared/router';
import { AnimatePresence, motion } from 'framer-motion';
import { SlidersHorizontal, X, Search } from 'lucide-react';
import { useLang } from '../../shared/i18n';
import { categories, fromPrice, products } from '../../shared/data';
import { searchProducts } from '../search';
import { A, CategoryTile, Empty, ProductCard } from '../ui';
import { CategoryWheel } from '../CategoryWheel';

type Sort = 'popular' | 'low' | 'high' | 'fast';

/** The words searched for from the header: #/shop?q=… */
const asked = () => new URLSearchParams(location.hash.split('?')[1] ?? '').get('q') ?? '';

/**
 * The shop, one level at a time: the main categories; a main category shows its sub-categories; a sub-category (or a main one without any) shows its
 * products. Each level has its own address, so Back goes up one step. Searching or filtering looks through all the products of the level.
 */
export default function ShopPage({ cat }: { cat?: string }) {
  const { t, tx } = useLang();
  const [q, setQ] = useState(asked);
  const cats = useMemo(() => (cat ? [cat] : []), [cat]);
  const typed = useRef(false);   // typing in the first level's search box moves to the list: the cursor goes along
  const [all, setAll] = useState(false);   // "show all products" on the first level
  // the price slider reaches the dearest product, and "any" (its far end) hides nothing
  const MAXP = Math.max(60, Math.ceil(Math.max(0, ...products.filter(p => p.status === 'published').map(fromPrice)) / 10) * 10);
  const [maxSel, setMax] = useState<number | null>(null);
  const max = maxSel ?? MAXP;
  const [fast, setFast] = useState(false);
  const [designer, setDesigner] = useState(false);
  const [sort, setSort] = useState<Sort>('popular');
  const [sheet, setSheet] = useState(false);
  const [listMode, setListMode] = useState(false);

  const current = categories.find(c => c.id === cat), parent = current?.parent ? categories.find(c => c.id === current.parent) : undefined;
  useEffect(() => { const on = () => { const w = asked(); if (w) setQ(w); }; addEventListener('hashchange', on); return () => removeEventListener('hashchange', on); }, []);   // searching again while already in the shop
  // Back returns to the same place on the page: the scroll position is kept per address for this visit
  useEffect(() => {
    const key = () => `shop-y:${location.hash.split('?')[0]}`;
    if (cameBack()) {
      let y = 0; try { y = Number(sessionStorage.getItem(key())) || 0; } catch { /* private mode */ }
      if (y > 0) { let n = 0; const tryIt = () => { window.scrollTo({ top: y, behavior: 'instant' as ScrollBehavior }); if (Math.abs(window.scrollY - y) > 4 && n++ < 20) setTimeout(tryIt, 50); }; requestAnimationFrame(tryIt); }
    }
    let t = 0;
    const save = () => { window.clearTimeout(t); t = window.setTimeout(() => { try { sessionStorage.setItem(key(), String(Math.round(window.scrollY))); } catch { /* private mode */ } }, 120); };
    addEventListener('scroll', save, { passive: true });
    return () => { removeEventListener('scroll', save); window.clearTimeout(t); };
  }, []);
  const list = useMemo(() => {
    const s = q.trim(), live = products.filter(p => p.status === 'published');
    const r = (s ? searchProducts(live, categories, s) : live)
      .filter(p => !cats.length || cats.includes(p.cat) || cats.some(id => categories.find(c => c.id === p.cat)?.parent === id))
      .filter(p => max >= MAXP || fromPrice(p) <= max)
      .filter(p => !fast || p.turnaround <= 2)
      .filter(p => !designer || p.designer);
    if (s && sort === 'popular') return r;   // the closest match first
    return r.sort((a, b) => sort === 'low' ? fromPrice(a) - fromPrice(b) : sort === 'high' ? fromPrice(b) - fromPrice(a) : sort === 'fast' ? a.turnaround - b.turnaround : b.sold - a.sold);
  }, [q, cats, max, MAXP, fast, designer, sort]);

  const kids = (id: string) => categories.filter(c => c.parent === id && c.count > 0);
  const reset = () => { setMax(null); setFast(false); setDesigner(false); setQ(''); };
  const active = (max < MAXP ? 1 : 0) + (fast ? 1 : 0) + (designer ? 1 : 0);

  const looking = !!q.trim() || active > 0;
  const tops = categories.filter(c => !c.parent && c.count > 0), subs = current ? kids(current.id) : [], beside = parent ? kids(parent.id) : [];
  const level = looking ? 'products' : !current ? (all ? 'products' : 'main') : subs.length ? 'subs' : 'products';
  const loose = level === 'subs' ? list.filter(p => p.cat === current!.id) : [];   // products put straight in the main category: still shown, after its sub-categories

  const filters = (
    <div className="filters">
      <fieldset><legend>{t('Starting price', 'السعر الابتدائي')}</legend>
        <input type="range" min={5} max={MAXP} step={MAXP > 100 ? 5 : 1} value={max} onChange={e => setMax(+e.target.value)} aria-label={t('Maximum starting price', 'أعلى سعر ابتدائي')} />
        <div className="range-l muted"><span>{t('Up to', 'حتى')} <b className="num">{max === MAXP ? t('any', 'الكل') : `${max}.000`}</b> {max < MAXP && t('KWD', 'د.ك')}</span></div>
      </fieldset>
      <fieldset><legend>{t('Options', 'خيارات')}</legend>
        <label className="switch"><input type="checkbox" checked={fast} onChange={e => setFast(e.target.checked)} /><span className="sw" /><span>{t('Ready in 2 days', 'جاهز خلال يومين')}</span></label>
        <label className="switch"><input type="checkbox" checked={designer} onChange={e => setDesigner(e.target.checked)} /><span className="sw" /><span>{t('Design online available', 'متاح التصميم أونلاين')}</span></label>
      </fieldset>
      {active > 0 && <button type="button" className="btn ghost block" onClick={reset}>{t('Clear filters', 'مسح الفلاتر')}</button>}
    </div>
  );

  return (
    <div className="wrap page">
      <nav className="crumbs" aria-label="Breadcrumb"><A to="">{t('Home', 'الرئيسية')}</A><span>/</span><A to="shop">{t('Shop', 'المتجر')}</A>{parent && <><span>/</span><A to={`shop/${parent.id}`}>{tx(parent.name)}</A></>}{current && <><span>/</span><span>{tx(current.name)}</span></>}</nav>
      <div className="page-h">
        <h1>{current ? tx(current.name) : level === 'main' ? t('Categories', 'الأقسام') : t('All products', 'كل المنتجات')}</h1>
        <p className="muted">{level === 'main' ? t('Choose a category to see what is inside.', 'اختر القسم لتشاهد ما بداخله.') : level === 'subs' ? t('Choose a section to see its products.', 'اختر القسم الفرعي لتشاهد منتجاته.') : t('Every price is calculated live from your options. No surprises at checkout.', 'كل سعر يُحسب مباشرة من اختياراتك، بلا مفاجآت عند الدفع.')}</p>
      </div>

      {level === 'main' && <>
        {listMode ? <div className="cat-grid">{tops.map(c => <CategoryTile key={c.id} c={c} />)}</div> : <CategoryWheel onOpen={id => go(`shop/${id}`)} onAll={() => setListMode(true)} />}
        <div className="shop-all">
          <label className="search"><Search size={17} /><input value={q} onChange={e => { typed.current = true; setQ(e.target.value); }} placeholder={t('Search products', 'ابحث عن منتج')} aria-label={t('Search products', 'ابحث عن منتج')} /></label>
          <button type="button" className="btn ghost" onClick={() => setAll(true)}>{t('Show all products', 'عرض كل المنتجات')}</button>
        </div>
      </>}
      {level === 'subs' && <>
        <div className="cat-grid">{subs.map(c => <CategoryTile key={c.id} c={c} />)}</div>
        {loose.length > 0 && <section className="sec"><div className="sec-h"><h2>{t(`More in ${current!.name.en}`, `منتجات أخرى في ${current!.name.ar}`)}</h2></div><div className="grid">{loose.map(p => <ProductCard key={p.id} p={p} />)}</div></section>}
      </>}
      {level === 'products' && beside.length > 1 && <div className="cat-chips sub" role="list" aria-label={tx(parent!.name)}>
        {beside.map(c => <button key={c.id} type="button" className={c.id === cat ? 'chip on' : 'chip'} aria-current={c.id === cat} onClick={() => { if (c.id !== cat) go(`shop/${c.id}`); }}>{tx(c.name)}</button>)}
      </div>}

      {level === 'products' && <div className="shop">
        <aside className="only-d">{filters}</aside>
        <div>
          <div className="toolbar">
            <label className="search"><Search size={17} /><input autoFocus={typed.current} value={q} onChange={e => setQ(e.target.value)} placeholder={t('Search products', 'ابحث عن منتج')} aria-label={t('Search products', 'ابحث عن منتج')} /></label>
            <button type="button" className="btn ghost only-m" onClick={() => setSheet(true)}><SlidersHorizontal size={16} />{t('Filters', 'الفلاتر')}{active > 0 && <span className="cnt num">{active}</span>}</button>
            <select value={sort} onChange={e => setSort(e.target.value as Sort)} aria-label={t('Sort', 'الترتيب')}>
              <option value="popular">{t('Most popular', 'الأكثر طلباً')}</option>
              <option value="low">{t('Price: low to high', 'السعر: من الأقل')}</option>
              <option value="high">{t('Price: high to low', 'السعر: من الأعلى')}</option>
              <option value="fast">{t('Fastest turnaround', 'الأسرع تجهيزاً')}</option>
            </select>
          </div>
          <p className="muted small"><span className="num">{list.length}</span> {t('products', 'منتج')}</p>
          {list.length ? (
            <motion.div key={`${cats.join(',')}|${sort}|${q}`} className="grid" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .22 }}>
              {list.map(p => <ProductCard key={p.id} p={p} />)}
            </motion.div>
          ) : (
            <Empty title={t('Nothing matches those filters', 'لا توجد منتجات تطابق الفلاتر')} body={t('Try a wider price or fewer options.', 'جرّب نطاق سعر أوسع أو خيارات أقل.')} action={<button type="button" className="btn ghost" onClick={reset}>{t('Clear filters', 'مسح الفلاتر')}</button>} />
          )}
        </div>
      </div>}

      <AnimatePresence>
        {sheet && (
          <>
            <motion.div className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setSheet(false)} />
            <motion.div className="bsheet" role="dialog" aria-modal="true" aria-label={t('Filters', 'الفلاتر')} initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', stiffness: 380, damping: 40 }}
              drag="y" dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: .6 }} onDragEnd={(_, i) => { if (i.offset.y > 120) setSheet(false); }}>
              <span className="grab" aria-hidden />
              <div className="bsheet-h"><h3>{t('Filters', 'الفلاتر')}</h3><button type="button" className="icon-btn" onClick={() => setSheet(false)} aria-label={t('Close', 'إغلاق')}><X size={20} /></button></div>
              {filters}
              <button type="button" className="btn primary block" onClick={() => setSheet(false)}>{t(`Show ${list.length} products`, `عرض ${list.length} منتج`)}</button>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
