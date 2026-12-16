import { useEffect, useMemo, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import { Volume2, VolumeX } from 'lucide-react';
import { useLang } from '../shared/i18n';
import { categories, img } from '../shared/data';
import { A } from './ui';
import { flipSound, setSoundEnabled, soundEnabled, unlockAudio } from './pageSound';

/**
 * The home page's open catalogue: every page is one category photo, shown whole. Tap a photo to open the category.
 * The book turns by itself; a swipe on either side turns it by hand. While a page is moving it is drawn as a row of thin
 * strips, each bent a little further than the one before, so it curves like paper instead of swinging like a door.
 * In Arabic the whole book is mirrored.
 */
type Page = { key: string; kind: 'cat'; to: string; img: string; label: { en: string; ar: string } } | { key: string; kind: 'link'; to: string; label: { en: string; ar: string } } | { key: string; kind: 'logo' };

const N = 10;                                          // strips per moving page
const ease = (t: number) => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const BEND = .14;                                      // how far the free edge runs ahead of the spine while the page lifts

type Curl = { leaf: HTMLDivElement; root: HTMLDivElement; strips: HTMLDivElement[]; fronts: HTMLDivElement[]; backs: HTMLDivElement[]; shades: HTMLDivElement[]; w: number; raf: number };

export function CatalogBook() {
  const { t, tx, lang } = useLang();
  const reduce = useReducedMotion();
  const rtl = lang === 'ar';
  const s = rtl ? 1 : -1;                              // a turned page rests at -180° (LTR) or +180° (RTL)
  const pages = useMemo<Page[]>(() => {
    const list: Page[] = categories.filter(c => c.count > 0 && c.img).slice(0, 8).map(c => ({ key: c.id, kind: 'cat', to: `shop/${c.id}`, img: c.img, label: c.name }));
    list.push({ key: 'all', kind: 'link', to: 'shop', label: { en: 'All products', ar: 'كل المنتجات' } });
    list.push({ key: 'design', kind: 'link', to: 'designer', label: { en: 'Design online', ar: 'صمّم أونلاين' } });
    if (list.length % 2) list.splice(list.length - 2, 0, { key: 'logo', kind: 'logo' });
    return list;
  }, [categories.length]);   // eslint-disable-line react-hooks/exhaustive-deps
  const L = pages.length / 2 - 1;                      // pages that can turn
  const [flipped, setFlipped] = useState<boolean[]>(() => Array(L).fill(false));
  const pos = useRef(0);                               // how many have been turned (the moment a turn starts)
  const leaves = useRef<(HTMLDivElement | null)[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const curls = useRef<Map<number, Curl>>(new Map());
  const drag = useRef<{ x: number; w: number; k: number; dir: 'next' | 'prev'; p: number; curl: Curl } | null>(null);
  const moved = useRef(false);
  const lastTouch = useRef(0);
  const onScreen = useRef(true);
  const [sound, setSound] = useState(soundEnabled());

  useEffect(() => { setFlipped(Array(L).fill(false)); pos.current = 0; }, [L]);
  useEffect(() => {                                    // browsers allow sound only after a touch: the first tap anywhere unlocks it
    const un = () => unlockAudio();
    window.addEventListener('pointerdown', un, { once: true, capture: true }); window.addEventListener('keydown', un, { once: true, capture: true });
    return () => { window.removeEventListener('pointerdown', un, true); window.removeEventListener('keydown', un, true); };
  }, []);
  useEffect(() => () => { curls.current.forEach(c => { cancelAnimationFrame(c.raf); c.root.remove(); }); }, []);

  // ---- the curved page ----
  const build = (k: number): Curl | null => {
    const leaf = leaves.current[k]; const host = box.current; if (!leaf || !host) return null;
    curls.current.get(k)?.root.remove();
    const W = leaf.clientWidth, w = W / N;
    const front = leaf.querySelector('.cb-front .cb-page')?.cloneNode(true) as HTMLElement | undefined, back = leaf.querySelector('.cb-back .cb-page')?.cloneNode(true) as HTMLElement | undefined;
    const root = document.createElement('div'); root.className = 'cs-root';
    root.style.width = `${W}px`; root.style.insetInlineStart = '50%';
    const strips: HTMLDivElement[] = [], fronts: HTMLDivElement[] = [], backs: HTMLDivElement[] = [], shades: HTMLDivElement[] = [];
    for (let i = 0; i < N; i++) {
      // every strip is a sibling placed by its own transform (no nesting: nested 3D layers break up on iPhones)
      const st = document.createElement('div'); st.className = 'cs'; st.style.width = `${w + .8}px`;
      st.style[rtl ? 'right' : 'left'] = '0'; st.style.transformOrigin = rtl ? 'right center' : 'left center';
      const fromSpine = i * w;
      for (const side of ['f', 'b'] as const) {
        const face = document.createElement('div'); face.className = `cs-face cs-${side}`;
        const src = side === 'f' ? front : back; const inner = document.createElement('div'); inner.className = 'cs-in';
        // which part of the page this strip shows (a page seen from behind is read from the other end)
        const left = side === 'f' ? (rtl ? -(W - fromSpine - w) : -fromSpine) : (rtl ? -fromSpine : -(W - fromSpine - w));
        inner.style.width = `${W}px`; inner.style.left = `${left}px`;
        if (src) { const c = src.cloneNode(true) as HTMLElement; c.setAttribute('aria-hidden', 'true'); c.removeAttribute('href'); c.tabIndex = -1; inner.appendChild(c); }
        face.style.backgroundPosition = `${left}px 0`; face.style.backgroundSize = `${W}px 100%`;
        face.appendChild(inner);
        const sh = document.createElement('div'); sh.className = 'cs-sh'; face.appendChild(sh); if (side === 'f') shades.push(sh);
        st.appendChild(face); (side === 'f' ? fronts : backs).push(face);
      }
      root.appendChild(st); strips.push(st);
    }
    host.appendChild(root); leaf.style.visibility = 'hidden';
    const c: Curl = { leaf, root, strips, fronts, backs, shades, w, raf: 0 }; curls.current.set(k, c); return c;
  };
  /** Draw the page at progress p (0 = flat on the right, 1 = flat on the left). dir says which way it is travelling. */
  const draw = (c: Curl, p: number, dir: 1 | -1) => {
    const dx = rtl ? -1 : 1;
    let x = 0, z = 0;
    for (let i = 0; i < N; i++) {
      const f = (i + .5) / N;
      const pi = Math.max(0, Math.min(1, p + dir * BEND * f * Math.sin(Math.PI * p)));
      const ang = 180 * pi, phi = s * ang * Math.PI / 180;
      c.strips[i].style.transform = `translate3d(${x.toFixed(2)}px, 0, ${z.toFixed(2)}px) rotateY(${(s * ang).toFixed(2)}deg)`;
      const facing = Math.cos(phi) > 0;                         // which side of the paper looks at us
      c.fronts[i].style.visibility = facing ? 'visible' : 'hidden'; c.backs[i].style.visibility = facing ? 'hidden' : 'visible';
      c.shades[i].style.opacity = String((1 - Math.abs(Math.cos(phi))) * .3);   // bright when it faces us, darker when edge-on
      x += c.w * dx * Math.cos(phi); z += -c.w * dx * Math.sin(phi);
    }
    // the strips on the far side must also darken a little as they lift away
    for (let i = 0; i < N; i++) c.backs[i].querySelector<HTMLElement>('.cs-sh')!.style.opacity = c.shades[i].style.opacity;
  };
  const settle = (k: number, flippedNow: boolean) => {
    const c = curls.current.get(k); if (c) { cancelAnimationFrame(c.raf); c.root.remove(); curls.current.delete(k); }
    const leaf = leaves.current[k]; if (leaf) { leaf.style.transform = `rotateY(${flippedNow ? s * 180 : 0}deg)`; leaf.style.visibility = 'visible'; leaf.style.zIndex = String(flippedNow ? k + 1 : L - k + 1); }
    setFlipped(f => { if (f[k] === flippedNow) return f; const n = f.slice(); n[k] = flippedNow; return n; });
  };
  const run = (k: number, from: number, to: number, ms: number, curl?: Curl) => {
    const c = curl ?? build(k); if (!c) { settle(k, to >= .5); return; }
    const dir: 1 | -1 = to > from ? 1 : -1; const t0 = performance.now();
    const step = (now: number) => {
      const u = Math.min(1, (now - t0) / ms); draw(c, from + (to - from) * ease(u), dir);
      if (u < 1) c.raf = requestAnimationFrame(step); else settle(k, to >= .5);
    };
    c.raf = requestAnimationFrame(step);
  };
  const turn = (dir: 'next' | 'prev', ms = reduce ? 1 : 820, quiet = false) => {
    lastTouch.current = Date.now();
    if (dir === 'next' && pos.current < L) { const k = pos.current++; if (!quiet) flipSound(.9); run(k, 0, 1, ms); }
    else if (dir === 'prev' && pos.current > 0) { const k = --pos.current; if (!quiet) flipSound(.6); run(k, 1, 0, ms); }
  };

  // ---- by itself: slowly, and from the start again after the last page. A touch pauses it; it waits while off screen ----
  useEffect(() => {
    const el = box.current; if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => { onScreen.current = !!e?.isIntersecting; }, { threshold: .4 });
    io.observe(el); return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (reduce || L < 1) return;
    const timers: number[] = [];
    const tick = () => {
      const idle = Date.now() - lastTouch.current > 7000;
      if (idle && onScreen.current && !document.hidden && !drag.current) {
        if (pos.current < L) turn('next');
        else for (let i = 0; i < L; i++) timers.push(window.setTimeout(() => { if (Date.now() - lastTouch.current > 7000) turn('prev', 560, i > 0); }, i * 260));   // leaf back through the book
      }
      timers.push(window.setTimeout(tick, pos.current >= L ? 3800 + L * 260 : 3600));
    };
    timers.push(window.setTimeout(tick, 2600));
    return () => timers.forEach(window.clearTimeout);
  }, [reduce, L]);   // eslint-disable-line react-hooks/exhaustive-deps

  // ---- by hand: the page follows the finger ----
  const onDown = (e: React.PointerEvent) => { lastTouch.current = Date.now(); drag.current = null; moved.current = false; start.current = { x: e.clientX, w: box.current?.clientWidth ?? 300 }; };
  const start = useRef<{ x: number; w: number } | null>(null);
  const onMove = (e: React.PointerEvent) => {
    const st = start.current; if (!st) return;
    const dx = e.clientX - st.x;
    if (!drag.current) {
      if (Math.abs(dx) < 8) return;
      const forward = rtl ? dx > 0 : dx < 0;
      const k = forward ? pos.current : pos.current - 1;
      if (k < 0 || k >= L || curls.current.has(k)) return;
      const curl = build(k); if (!curl) return;
      drag.current = { x: st.x, w: st.w, k, dir: forward ? 'next' : 'prev', p: forward ? 0 : 1, curl };
      moved.current = true; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
    const d = drag.current; const q = Math.min(1, Math.abs(dx) / (d.w * .55));
    const p = d.dir === 'next' ? q : 1 - q; d.p = p; lastTouch.current = Date.now();
    draw(d.curl, p, d.dir === 'next' ? 1 : -1);
  };
  const onUp = () => {
    start.current = null; const d = drag.current; drag.current = null; if (!d) return;
    lastTouch.current = Date.now();
    const toEnd = d.dir === 'next' ? d.p > .3 : d.p > .7;        // turned far enough: finish it; otherwise let it fall back
    const to = toEnd ? 1 : 0;
    if (to === 1 && d.dir === 'next') pos.current++; else if (to === 0 && d.dir === 'prev') pos.current--;
    if ((d.dir === 'next') === (to === 1)) flipSound(.7);
    run(d.k, d.p, to, Math.max(240, 620 * Math.abs(to - d.p)), d.curl);
    window.setTimeout(() => { moved.current = false; }, 0);
  };
  const onKey = (e: React.KeyboardEvent) => { if (e.key === 'ArrowRight') turn(rtl ? 'prev' : 'next'); if (e.key === 'ArrowLeft') turn(rtl ? 'next' : 'prev'); };

  const page = (p: Page, no: number) => {
    if (p.kind === 'cat') return (
      <A to={p.to} className="cb-page cb-photo" aria-label={tx(p.label)}>
        <span className="cb-print"><img src={img(p.img)} alt="" draggable={false} /></span>
        <span className="cb-tag">{tx(p.label)}</span><i className="cb-no num">{no}</i>
      </A>
    );
    if (p.kind === 'link') return (
      <A to={p.to} className="cb-page cb-linkpage"><b>{tx(p.label)}</b><i className="cb-no num">{no}</i></A>
    );
    return <div className="cb-page cb-linkpage cb-logo"><img src={img('logo-navy.png')} alt="Prime Printing Co." draggable={false} /><i className="cb-no num">{no}</i></div>;
  };
  if (pages.length < 2) return null;
  const turned = flipped.filter(Boolean).length, left = Math.min(1, turned / Math.max(1, L)), right = 1 - left;
  return (
    <div className="cbook-wrap" aria-roledescription="carousel" aria-label={t('Product catalogue', 'كتالوج المنتجات')} onKeyDown={onKey}>
      <button type="button" className="cb-sound" aria-pressed={sound} aria-label={sound ? t('Mute page sound', 'كتم صوت الصفحات') : t('Turn page sound on', 'تشغيل صوت الصفحات')}
        onClick={() => { const v = !sound; setSound(v); setSoundEnabled(v); if (v) flipSound(.8); }}>{sound ? <Volume2 size={15} /> : <VolumeX size={15} />}</button>
      <div className={`cbook ${rtl ? 'rtl' : ''}`} ref={box} dir={rtl ? 'rtl' : 'ltr'} tabIndex={0} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
        onClickCapture={e => { if (moved.current) { e.preventDefault(); e.stopPropagation(); } }}
        style={{ ['--tl' as string]: `${2 + 7 * left}px`, ['--tr' as string]: `${2 + 7 * right}px` }}>
        <div className="cb-cover" aria-hidden><i className="cb-ribbon" /></div>
        <div className="cb-stack cb-stack-l" aria-hidden /><div className="cb-stack cb-stack-r" aria-hidden />
        <div className="cb-base cb-left">{page(pages[0], 1)}</div>
        <div className="cb-base cb-right">{page(pages[pages.length - 1], pages.length)}</div>
        {Array.from({ length: L }, (_, k) => (
          <div key={k} className="cb-leaf" ref={el => { leaves.current[k] = el; }} style={{ zIndex: flipped[k] ? k + 1 : L - k + 1, transform: `rotateY(${flipped[k] ? s * 180 : 0}deg)` }}>
            <div className="cb-face cb-front">{page(pages[k * 2 + 1], k * 2 + 2)}</div>
            <div className="cb-face cb-back">{page(pages[k * 2 + 2], k * 2 + 3)}</div>
          </div>
        ))}
        <div className="cb-spine" aria-hidden />
      </div>
    </div>
  );
}
