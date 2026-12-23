import { useEffect, useMemo, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Play, RotateCw } from 'lucide-react';
import { useLang } from '../shared/i18n';
import { categories, img } from '../shared/data';

/**
 * A 3D wheel of categories. Drag or swipe to turn it, tap a side card to bring it to the front, tap the front card to open the category.
 * Cards sit on a ring; the one facing the visitor grows and glows. Motion is written straight to the cards (no re-render per frame).
 * The wheel is laid out the same in both languages so it always follows the finger. Reduced motion: no spinning, no inertia.
 */
export function CategoryWheel({ onOpen, onAll, active }: { onOpen: (id: string) => void; onAll?: () => void; active?: string }) {
  const { t, tx, lang } = useLang();
  const reduce = useReducedMotion();
  const rtl = lang === 'ar';
  const items = useMemo(() => {
    // every category with products: Occasions is followed by its own Ramadan, Eid and Gergeaan, and so on
    const all = categories.filter(c => c.count > 0 && c.img), tops = all.filter(c => !c.parent || !all.some(p => p.id === c.parent));
    return tops.flatMap(c => [c, ...all.filter(x => x.parent === c.id)]);
  }, [categories.length]);   // eslint-disable-line react-hooks/exhaustive-deps
  const n = items.length;
  const step = 360 / Math.max(n, 1), spread = Math.max(1, 23 / step);   // many categories: the cards keep their distance, and the ones further round wait behind
  const stage = useRef<HTMLDivElement>(null);
  const cards = useRef<(HTMLAnchorElement | null)[]>([]);
  const st = useRef({ angle: 0, target: 0, vel: 0, drag: false, lastX: 0, lastT: 0, moved: 0, auto: false, w: 800, raf: 0, hold: 0 });
  const [front, setFront] = useState(0);
  useEffect(() => { const i = items.findIndex(c => c.id === active); if (i > 0) { st.current.angle = st.current.target = i * step; } }, [n]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [auto, setAuto] = useState(false);

  const layout = () => {
    const s = st.current, w = s.w, narrow = w < 640;
    const cw = narrow ? Math.min(w * .46, 190) : Math.min(w * .2, 250);       // card width
    const rx = narrow ? w * .52 : Math.min(w * .42, 520);                       // ring half-width
    const rz = narrow ? w * .5 : Math.min(w * .3, 340);                         // ring depth
    stage.current?.style.setProperty('--cw', `${cw}px`);
    let best = 0, bestD = 1e9;
    for (let i = 0; i < n; i++) {
      let th = i * step - s.angle; th = (((th + 540) % 360 + 360) % 360) - 180;            // -180..180, 0 = facing the visitor
      const far = Math.abs(th); th = Math.max(-180, Math.min(180, th * spread));
      const r = th * Math.PI / 180, d = Math.abs(th);
      if (far < bestD) { bestD = far; best = i; }
      const x = Math.sin(r) * rx, z = (Math.cos(r) - 1) * rz + Math.max(0, 1 - d / 23) * 60, scale = 1 + .1 * Math.max(0, 1 - d / 40);   // the front card stands clear of its neighbours, so their edges never cut through it
      const el = cards.current[i]; if (!el) continue;
      el.style.transform = `translate3d(${x}px, ${-Math.max(0, 1 - d / 40) * 14}px, ${z}px) rotateY(${-th * .62}deg) scale(${scale})`;
      el.style.opacity = String(Math.max(0, 1 - Math.max(0, d - 70) / 40));
      el.style.zIndex = String(Math.round(1000 - d));
      el.style.filter = d > 20 ? `brightness(${Math.max(.55, 1 - d / 260)})` : 'none';
      el.style.pointerEvents = d > 112 ? 'none' : 'auto';
      el.classList.toggle('on', far < step / 2);
    }
    setFront(f => (f === best ? f : best));
  };

  useEffect(() => {
    const s = st.current, el = stage.current; if (!el || !n) return;
    const measure = () => { s.w = el.clientWidth; layout(); };
    measure();
    const ro = new ResizeObserver(measure); ro.observe(el);
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(48, now - last) / 16.67; last = now;
      if (!s.drag) {
        if (Math.abs(s.vel) > .02) { s.angle += s.vel * dt; s.vel *= Math.pow(.93, dt); s.target = Math.round(s.angle / step) * step; }
        else {
          if (s.auto && now > s.hold && document.visibilityState === 'visible') s.target += .08 * dt;
          const diff = s.target - s.angle;
          if (Math.abs(diff) > .01) s.angle += diff * (reduce ? 1 : Math.min(1, .14 * dt));
          if (!s.auto || now < s.hold) { if (Math.abs(s.vel) <= .02 && Math.abs(diff) < .6) s.target = Math.round(s.target / step) * step; }
        }
      }
      layout();
      s.raf = requestAnimationFrame(tick);
    };
    s.raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(s.raf); ro.disconnect(); };
  }, [n, step, reduce]);   // eslint-disable-line react-hooks/exhaustive-deps

  const turnTo = (i: number) => { const s = st.current; let d = i * step - (s.target % 360); d = ((d + 540) % 360) - 180; s.target += d; s.vel = 0; s.hold = performance.now() + 6000; };
  const turnBy = (k: number) => { const s = st.current; s.target = Math.round(s.target / step) * step + k * step; s.vel = 0; s.hold = performance.now() + 6000; };
  const toggleAuto = () => { st.current.auto = !st.current.auto; st.current.hold = 0; setAuto(st.current.auto); };

  // The drag is followed on the window (not with pointer capture, which would take the tap away from the card).
  const move = (e: PointerEvent) => {
    const s = st.current; if (!s.drag) return;
    const dx = e.clientX - s.lastX, now = performance.now(), dtm = Math.max(8, now - s.lastT);
    s.moved += Math.abs(dx); s.lastX = e.clientX; s.lastT = now;
    const deg = -dx * (s.w < 640 ? .32 : .16) / spread;
    s.angle += deg; s.target = s.angle; s.vel = deg / (dtm / 16.67);
  };
  const up = () => {
    const s = st.current; if (!s.drag) return;
    s.drag = false; s.hold = performance.now() + 6000;
    window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
    if (Math.abs(s.vel) < .3) { s.vel = 0; s.target = Math.round(s.angle / step) * step; } else s.vel = Math.max(-9, Math.min(9, s.vel));
  };
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const s = st.current; s.drag = true; s.lastX = e.clientX; s.lastT = performance.now(); s.moved = 0; s.vel = 0; s.hold = performance.now() + 6000;
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  };
  useEffect(() => () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  const open = (e: React.MouseEvent, i: number, id: string) => {
    e.preventDefault();
    if (st.current.moved > 8) return;                           // it was a drag, not a tap
    if (i === front) onOpen(id); else turnTo(i);
  };
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); turnBy(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); turnBy(-1); }
    else if (e.key === 'Enter' && items[front]) onOpen(items[front].id);
  };
  if (!n) return null;
  const cur = items[front];

  return (
    <section className="wheel-sec" aria-label={t('Categories', 'الأقسام')}>
      <div ref={stage} className="wheel" tabIndex={0} role="group" aria-roledescription="carousel" aria-label={t('Category wheel. Use the arrow keys to turn it and Enter to open.', 'عجلة الأقسام. استخدم الأسهم للتدوير وEnter للفتح.')}
        onPointerDown={down} onKeyDown={key} dir="ltr">
        {items.map((c, i) => (
          <a key={c.id} ref={el => { cards.current[i] = el; }} href={`#/shop/${c.id}`} className="wcard" onClick={e => open(e, i, c.id)} draggable={false} aria-label={tx(c.name)}>
            <span className="wcard-ph"><img src={img(c.img)} alt="" draggable={false} loading="lazy" onError={e => { (e.target as HTMLImageElement).style.visibility = 'hidden'; }} /></span>
            <span className="wcard-l"><b>{rtl ? c.name.ar : c.name.en}</b><small>{rtl ? c.name.en : c.name.ar}</small></span>
          </a>
        ))}
      </div>
      <div className="wheel-base" aria-hidden />
      <div className="wheel-ctl" dir="ltr">
        <button type="button" className="wbtn" onClick={() => turnBy(-1)} aria-label={t('Previous', 'السابق')}><ChevronLeft size={20} /></button>
        <button type="button" className="btn primary wgo" onClick={() => cur && onOpen(cur.id)}>{t('Explore category', 'اكتشف القسم')}</button>
        <button type="button" className="wbtn" onClick={() => turnBy(1)} aria-label={t('Next', 'التالي')}><ChevronRight size={20} /></button>
      </div>
      <div className="wheel-foot">
        <span className="muted xsmall">{t('Swipe or drag to choose', 'اسحب لاختيار القسم')}</span>
        <button type="button" className={`linkbtn wauto${auto ? ' on' : ''}`} onClick={toggleAuto} aria-pressed={auto}>{auto ? <RotateCw size={14} /> : <Play size={14} />}{auto ? t('Stop turning', 'إيقاف الدوران') : t('Turn automatically', 'دوران تلقائي')}</button>
        {onAll && <button type="button" className="linkbtn" onClick={onAll}>{t('View all categories', 'عرض كل الأقسام')}</button>}
      </div>
    </section>
  );
}
