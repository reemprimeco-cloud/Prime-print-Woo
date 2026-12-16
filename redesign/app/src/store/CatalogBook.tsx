import { useEffect, useMemo, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useLang } from '../shared/i18n';
import { categories, img } from '../shared/data';
import { A, Arrow } from './ui';

/**
 * The home page's open catalogue. Each category is a spread: a photo on one page, its name and a button on the other.
 * Swipe a page, tap its half, or use the arrows. A page turns around the spine in the middle; in Arabic the book is mirrored.
 */
const FALLBACK = ['stationery-printing.jpg', 'luxury-box.jpg', 'stickers.jpg', 'bags-printing.jpg', 'notebooks.jpg', 'occasions.jpg'];

export function CatalogBook() {
  const { t, tx, lang } = useLang();
  const reduce = useReducedMotion();
  const rtl = lang === 'ar';
  const spreads = useMemo(() => categories.slice(0, 6).map((c, i) => ({ id: c.id, name: c.name, count: c.count, img: c.img || FALLBACK[i % FALLBACK.length] })), [categories.length]);   // eslint-disable-line react-hooks/exhaustive-deps
  const n = spreads.length;
  const [cur, setCur] = useState(0);                 // how many leaves have turned
  const leaves = useRef<(HTMLDivElement | null)[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; w: number; leaf: HTMLDivElement | null; turning: 'next' | 'prev' | null; p: number; moved: boolean } | null>(null);
  const s = rtl ? 1 : -1;                            // turned leaves sit at -180° (LTR) or +180° (RTL)
  const go = (k: number) => setCur(Math.max(0, Math.min(n, k)));

  useEffect(() => { if (cur > n) setCur(n); }, [n, cur]);
  // a short "peek" once, to show that the page is alive
  useEffect(() => {
    if (reduce || !leaves.current[0]) return;
    const el = leaves.current[0]!; let off: number;
    const id = window.setTimeout(() => { el.style.transform = `rotateY(${s * 14}deg)`; off = window.setTimeout(() => { el.style.transform = ''; }, 520); }, 1400);
    return () => { window.clearTimeout(id); window.clearTimeout(off); };
  }, [reduce, s]);
  useEffect(() => { leaves.current.forEach(l => { if (l) l.style.transform = ''; }); }, [cur, rtl]);

  const onDown = (e: React.PointerEvent) => {
    const w = box.current?.clientWidth ?? 300;
    drag.current = { x: e.clientX, w, leaf: null, turning: null, p: 0, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current; if (!d) return;
    const dx = e.clientX - d.x;
    if (!d.leaf) {
      if (Math.abs(dx) < 8) return;
      const forward = rtl ? dx > 0 : dx < 0;
      if (forward && cur < n) { d.leaf = leaves.current[cur]; d.turning = 'next'; }
      else if (!forward && cur > 0) { d.leaf = leaves.current[cur - 1]; d.turning = 'prev'; }
      else return;
      d.moved = true; d.leaf!.classList.add('drag');
    }
    const p = Math.min(1, Math.abs(dx) / (d.w * .5));
    d.p = p;
    d.leaf!.style.transform = `rotateY(${d.turning === 'next' ? s * 180 * p : s * 180 * (1 - p)}deg)`;
    const sh = d.leaf!.querySelector<HTMLElement>('.cb-shade'); if (sh) sh.style.opacity = String(Math.sin(Math.PI * (d.turning === 'next' ? p : 1 - p)));
  };
  const onUp = (e: React.PointerEvent) => {
    const d = drag.current; drag.current = null; if (!d) return;
    if (!d.leaf) {   // a tap: left half goes back, right half goes forward (mirrored in Arabic); links keep working
      if ((e.target as HTMLElement).closest('a,button')) return;
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); const rightHalf = e.clientX > r.left + r.width / 2;
      go(cur + ((rightHalf !== rtl) ? 1 : -1)); return;
    }
    d.leaf.classList.remove('drag');
    const sh = d.leaf.querySelector<HTMLElement>('.cb-shade'); if (sh) sh.style.opacity = '0';
    const done = d.p > .3;
    const target = d.turning === 'next' ? cur + (done ? 1 : 0) : cur - (done ? 1 : 0);
    d.leaf.style.transform = '';
    setCur(target);
  };
  const onKey = (e: React.KeyboardEvent) => { if (e.key === 'ArrowRight') go(cur + (rtl ? -1 : 1)); if (e.key === 'ArrowLeft') go(cur + (rtl ? 1 : -1)); };

  const photo = (i: number) => (
    <div className="cb-page cb-photo">
      <img src={img(spreads[i].img)} alt="" draggable={false} />
      <span className="cb-tag">{tx(spreads[i].name)}</span>
      <i className="cb-no num">{i * 2 + 1}</i>
    </div>
  );
  const info = (i: number) => (
    <div className="cb-page cb-info">
      <small className="cb-kicker">{t('Catalogue', 'الكتالوج')} · <span className="num">{i + 1}/{n}</span></small>
      <h3>{tx(spreads[i].name)}</h3>
      <p>{t(`${spreads[i].count} products to choose from. Prices update live as you pick.`, `${spreads[i].count} منتجات للاختيار. يتحدث السعر مباشرة حسب اختيارك.`)}</p>
      <A to={`shop/${spreads[i].id}`} className="btn primary">{t('Open', 'افتح')}<Arrow /></A>
      <i className="cb-no num">{i * 2 + 2}</i>
    </div>
  );
  const endLeft = (
    <div className="cb-page cb-info cb-end"><small className="cb-kicker">{t('That is the whole book', 'هذا كل الكتالوج')}</small><h3>{t('Need something else?', 'تحتاج شيئاً آخر؟')}</h3><p>{t('Browse every product, or design your own online.', 'تصفّح كل المنتجات، أو صمّم بنفسك أونلاين.')}</p></div>
  );
  const endRight = (
    <div className="cb-page cb-info cb-end"><A to="shop" className="btn primary">{t('All products', 'كل المنتجات')}<Arrow /></A><A to="designer" className="btn ghost">{t('Design online', 'صمّم أونلاين')}</A></div>
  );
  if (!n) return null;
  return (
    <div className="cbook-wrap" aria-roledescription="carousel" aria-label={t('Product catalogue', 'كتالوج المنتجات')} onKeyDown={onKey}>
      <div className={`cbook ${rtl ? 'rtl' : ''}`} ref={box} dir={rtl ? 'rtl' : 'ltr'} tabIndex={0} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        <div className="cb-cover" aria-hidden />
        <div className="cb-base cb-left">{cur === 0 ? photo(0) : cur >= n ? endLeft : photo(cur)}</div>
        <div className="cb-base cb-right">{endRight}</div>
        {spreads.map((_, k) => (
          <div key={k} className="cb-leaf" ref={el => { leaves.current[k] = el; }} style={{ zIndex: k < cur ? k + 1 : n - k + 1, transform: k < cur ? `rotateY(${s * 180}deg)` : undefined }}>
            <div className="cb-face cb-front">{info(k)}<div className="cb-shade" /></div>
            <div className="cb-face cb-back">{k + 1 < n ? photo(k + 1) : endLeft}</div>
          </div>
        ))}
        <div className="cb-spine" aria-hidden />
      </div>
      <div className="cb-ctrl">
        <button type="button" className="icon-btn soft" onClick={() => go(cur - 1)} disabled={cur === 0} aria-label={t('Previous page', 'الصفحة السابقة')}><ChevronLeft size={18} className="flip" /></button>
        <span className="cb-dots" aria-hidden>{Array.from({ length: n + 1 }, (_, k) => <b key={k} className={k === cur ? 'on' : ''} />)}</span>
        <button type="button" className="icon-btn soft" onClick={() => go(cur + 1)} disabled={cur >= n} aria-label={t('Next page', 'الصفحة التالية')}><ChevronRight size={18} className="flip" /></button>
      </div>
    </div>
  );
}
