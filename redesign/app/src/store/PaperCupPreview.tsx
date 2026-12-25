import { useCallback, useEffect, useId, useMemo, useRef, useState, type PointerEvent } from 'react';
import { AlertCircle, AlignCenterHorizontal, AlignCenterVertical, Check, Info, Palette, Upload, FileUp, Maximize2, Move, RotateCw } from 'lucide-react';
import { api } from '../shared/api';
import { img } from '../shared/data';
import { useLang } from '../shared/i18n';
import { CARD_GOOD_DPI, CARD_MIN_DPI, toRgb, type FacePlan, type Pixels } from '../../../backend/src/print/cardDesign.ts';
import { FLAT, PAPER_CUPS, cupCovers, cupFill, cupPath, cupPlace, cupStart, flatSize, inkBox, renderPaperCup, type CupSize, type Ink, type PaperCup } from '../../../backend/src/print/paperCup.ts';
import { TYPES, drop, extOf, read, type Art, type CardArt } from './CardPreview';
import { limitLabel, UPLOAD_MAX_MB } from './uploadArtwork';
import { beginUpload, UploadBar, useUploads } from './uploads';
import { HandHint, Stage, Tools } from './Studio';
import { Turn } from './Turn';
import Visual from './Visual';
import { Segmented } from './ui';

type Design = { file: File; uploadId: string; art?: Art; ink: Ink; full?: HTMLImageElement; clear?: HTMLImageElement; asked?: boolean; error?: boolean; zoom: number; dx: number; dy: number; /** turned clockwise, degrees */ rot: number; bg: 'auto' | string; recolour: boolean };
type Opened = Pick<Design, 'art' | 'ink' | 'full' | 'clear' | 'zoom' | 'dx' | 'dy'>;
const LOCAL = ['png', 'jpg', 'jpeg'], WHOLE: Ink = { x: 0, y: 0, w: 1, h: 1 };

export const picture = (src: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('decode')); i.src = src; });
export const pixels = (i: HTMLImageElement, w = i.naturalWidth, h = i.naturalHeight): Pixels => {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(i, 0, 0, w, h);
  return { data: g.getImageData(0, 0, w, h).data, w, h };
};
const photos = new Map<CupSize, Promise<Uint8ClampedArray>>();
const loadPhoto = (c: PaperCup) => {
  let p = photos.get(c.size);
  if (!p) { p = picture(img(c.photo.file)).then(i => pixels(i).data as Uint8ClampedArray).catch(e => { photos.delete(c.size); throw e; }); photos.set(c.size, p); }
  return p;
};
const bgOf = (d: Design) => (d.bg === 'auto' ? d.art!.edge.c : d.bg);
const recoloured = (d: Design) => d.bg !== 'auto' && d.recolour && !!d.clear;
const boxOf = (c: PaperCup, d: Design) => cupPlace(c, d.art!.w, d.art!.h, d.ink, d.zoom, d.dx, d.dy, d.rot);
const planOf = (c: PaperCup, d: Design): FacePlan => {
  const b = boxOf(c, d), r = (n: number) => Math.round(n * 1000) / 1000;
  return { x: r(b.x), y: r(b.y), w: r(b.w), h: r(b.h), bg: bgOf(d), ...(recoloured(d) ? { strip: d.art!.edge.c } : {}), ...(d.rot ? { rot: d.rot } : {}) };
};
async function open(c: PaperCup, src: string, real?: { w: number; h: number; vector: boolean; pages: number }): Promise<Opened> {
  const art = await read(src, real), full = await picture(art.url), k = 400 / Math.max(full.naturalWidth, full.naturalHeight);
  const ink = inkBox(pixels(full, Math.max(4, Math.round(full.naturalWidth * k)), Math.max(4, Math.round(full.naturalHeight * k))), art.edge);
  return { art, full, ink, clear: art.clear ? await picture(art.clear) : undefined, ...cupStart(c, art.edge, art.w, art.h, ink) };
}

/** The paper laid flat: the cut line, and the pale part that is cut off. */
function Flat({ c, d, label, onMove }: { c: PaperCup; d: Design; label: string; onMove: (dx: number, dy: number) => void }) {
  const id = useId().replace(/[^a-z0-9]/gi, ''), M = 6, b = boxOf(c, d), from = useRef<{ x: number; y: number; dx: number; dy: number } | null>(null);
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const f = from.current; if (!f) return; const k = (c.w + 2 * M) / e.currentTarget.getBoundingClientRect().width;
    onMove(f.dx + (e.clientX - f.x) * k, f.dy + (e.clientY - f.y) * k);
  };
  return (
    <svg className="cp-svg wrap" viewBox={`${-M} ${-M} ${c.w + 2 * M} ${c.h + 2 * M}`} role="img" aria-label={label}
      onPointerDown={e => { if (e.button) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); from.current = { x: e.clientX, y: e.clientY, dx: d.dx, dy: d.dy }; }}
      onPointerMove={move} onPointerUp={() => { from.current = null; }} onPointerCancel={() => { from.current = null; }}>
      <defs><clipPath id={`${id}p`}><path d={cupPath(c.print)} /></clipPath><clipPath id={`${id}c`}><path d={cupPath(c.cut)} /></clipPath></defs>
      {(['p', 'c'] as const).map(k => <g key={k} clipPath={`url(#${id}${k})`} opacity={k === 'p' ? 0.4 : 1}><rect x={-c.bleed} y={-c.bleed} width={c.w + 2 * c.bleed} height={c.h + 2 * c.bleed} fill={bgOf(d)} /><image href={recoloured(d) ? d.art!.clear : d.art!.url} x={b.x} y={b.y} width={b.w} height={b.h} preserveAspectRatio="none" transform={d.rot ? `rotate(${d.rot} ${b.x + b.w / 2} ${b.y + b.h / 2})` : undefined} /></g>)}
      <path d={cupPath(c.cut)} fill="none" stroke="#e0245e" strokeWidth=".9" strokeLinejoin="round" />
    </svg>
  );
}

/** Printed paper cups: the customer's design on the real cup, at the size and place of the shop's example, before it goes in the cart. What is approved here is what the sheet is printed from. */
export default function PaperCupPreview({ size, onChange }: { size: CupSize; onChange: (a: CardArt) => void }) {
  const { t } = useLang(), c = PAPER_CUPS[size];
  const [d, setD] = useState<Design | null>(null);
  const [view, setView] = useState<'cup' | 'flat'>('cup');
  const [ok, setOk] = useState(false);
  const [err, setErr] = useState('');
  const [base, setBase] = useState<Uint8ClampedArray | null>(null);
  const input = useRef<HTMLInputElement>(null), canvas = useRef<HTMLCanvasElement>(null), paper = useRef<HTMLCanvasElement | null>(null), buffer = useRef<ImageData | null>(null), latest = useRef(d); latest.current = d;
  const get = useUploads(), art = d?.art, up = d && get(d.uploadId);
  useEffect(() => { let live = true; void loadPhoto(c).then(p => { if (live) setBase(p); }).catch(() => undefined); return () => { live = false; }; }, [c]);
  useEffect(() => () => drop(latest.current?.art), []);

  /** Only the file that is still chosen is changed: a slow one never lands on the one that replaced it. */
  const settle = useCallback((id: string, p: Partial<Design>) => setD(x => { if (!x || x.uploadId !== id) { drop(p.art); return x; } return { ...x, ...p }; }), []);
  const choose = (f: File) => {
    const ext = extOf(f.name);
    if (!TYPES.includes(ext)) { setErr(t('We can’t show this type on the cup. Use PNG, JPG or PDF, or choose “Upload it later”.', 'لا يمكن عرض هذا النوع على الكوب. استخدم PNG أو JPG أو PDF، أو اختر «أرفعه لاحقاً».')); return; }
    const max = Math.min(60, UPLOAD_MAX_MB);
    if (f.size > max * 1048576) { const l = UPLOAD_MAX_MB < 60 ? limitLabel() : '60 MB'; setErr(t(`The file is larger than ${l}. Choose “Upload it later”.`, `الملف أكبر من ${l}. اختر «أرفعه لاحقاً».`)); return; }
    setErr(''); setOk(false); const id = beginUpload(f);
    setD(x => { drop(x?.art); return { file: f, uploadId: id, ink: WHOLE, zoom: 1, dx: 0, dy: 0, rot: 0, bg: 'auto', recolour: true }; });
    if (LOCAL.includes(ext)) { const u = URL.createObjectURL(f); void open(c, u).then(a => settle(id, a)).catch(() => settle(id, { error: true })).finally(() => URL.revokeObjectURL(u)); }
  };
  // PDF, AI and TIFF: the server draws them once they are up, with the code that draws the print file
  useEffect(() => {
    if (!d || d.art || d.asked || d.error || LOCAL.includes(extOf(d.file.name)) || up?.status !== 'done' || !up.key) return;
    const id = d.uploadId; settle(id, { asked: true });
    void api.post<{ w: number; h: number; vector: boolean; pages: number; image: string }>('/uploads/card-preview', { key: up.key, token: up.token })
      .then(async r => settle(id, await open(c, r.image, r))).catch(() => settle(id, { error: true }));
  });

  useEffect(() => {
    const el = canvas.current; if (!el || !base) return;
    const id = requestAnimationFrame(() => {
      const g = el.getContext('2d')!, f = flatSize(c); buffer.current ??= g.createImageData(c.photo.w, c.photo.h); let flat: Pixels | null = null;
      if (d?.art && d.full) {
        const p = (paper.current ??= document.createElement('canvas')); if (p.width !== f.w) { p.width = f.w; p.height = f.h; }
        const q = p.getContext('2d', { willReadFrequently: true })!, b = boxOf(c, d); q.imageSmoothingQuality = 'high'; q.fillStyle = bgOf(d); q.fillRect(0, 0, f.w, f.h);
        q.save(); q.translate((b.x + b.w / 2 + c.bleed) * FLAT, (b.y + b.h / 2 + c.bleed) * FLAT); q.rotate(d.rot * Math.PI / 180); q.drawImage(recoloured(d) ? d.clear! : d.full, -b.w / 2 * FLAT, -b.h / 2 * FLAT, b.w * FLAT, b.h * FLAT); q.restore(); flat = { data: q.getImageData(0, 0, f.w, f.h).data, w: f.w, h: f.h };
      }
      renderPaperCup(c, base, flat, buffer.current.data); g.putImageData(buffer.current, 0, 0);
    });
    return () => cancelAnimationFrame(id);
  }, [c, base, d]);

  const box = d && art ? boxOf(c, d) : null, dpi = art && box && !art.vector ? Math.round(art.w / (box.w / 25.4)) : null, low = dpi != null && dpi < CARD_MIN_DPI, can = !!art && !low;
  const error = !d ? t('Upload your design, or choose “Upload it later”.', 'ارفع تصميمك، أو اختر «أرفعه لاحقاً».') : !art ? (d.error ? t('The file could not be opened. Replace it to continue.', 'تعذّر فتح الملف. استبدله للمتابعة.') : t('Wait for the design to show on the cup.', 'انتظر ظهور التصميم على الكوب.'))
    : low ? t('The picture is too small for this size and would print blurry. Make it smaller or upload a larger file.', 'الصورة صغيرة على هذا المقاس وستُطبع مشوشة. صغّر التصميم أو ارفع ملفاً أكبر.') : ok ? '' : t('Look at the cup, then tick the approval box.', 'راجع شكل الكوب ثم ضع علامة الموافقة.');
  useEffect(() => { onChange({ ready: can && ok, error, file: d?.file.name, uploadId: d?.uploadId, ...(can && ok && d ? { design: { front: planOf(c, d), approved: true as const } } : {}) }); }, [c, d, ok, can, error]);   // eslint-disable-line react-hooks/exhaustive-deps

  const patch = (p: Partial<Design>) => { setOk(false); setD(x => (x ? { ...x, ...p } : x)); };
  const snap = (v: number, m: number) => { const n = Math.min(m, Math.max(-m, v)); return Math.abs(n) < 0.8 ? 0 : n; };
  const fill = useMemo(() => (art && d ? cupFill(c, art.w, art.h, d.ink, d.rot) : null), [c, art, d?.ink, d?.rot]);   // eslint-disable-line react-hooks/exhaustive-deps
  const near = (a: number, b: number) => Math.abs(a - b) < 0.02, at = (p: { zoom: number; dx: number; dy: number }) => !!d && near(d.zoom, p.zoom) && near(d.dx, p.dx) && near(d.dy, p.dy), example = { zoom: 1, dx: 0, dy: 0 };
  const checks: { k: 'ok' | 'warn' | 'bad'; m: string }[] = [];
  if (d && art && box) {
    checks.push(dpi == null ? { k: 'ok', m: t('PDF file: text and shapes print sharp. Pictures inside it print at their own quality.', 'ملف PDF: النصوص والأشكال تُطبع بوضوح، والصور داخله تُطبع بدقتها الأصلية.') }
      : low ? { k: 'bad', m: t(`${dpi} DPI: it would print blurry. Make the design smaller or upload a larger file.`, `الدقة ${dpi} DPI وستُطبع الصورة مشوشة. صغّر التصميم أو ارفع ملفاً أكبر.`) }
      : dpi < CARD_GOOD_DPI ? { k: 'warn', m: t(`${dpi} DPI: acceptable. 300 is best.`, `الدقة ${dpi} DPI، مقبولة. الأفضل 300.`) } : { k: 'ok', m: t(`${dpi} DPI: sharp.`, `الدقة ${dpi} DPI، ممتازة.`) });
    checks.push(cupCovers(c, box, d.rot) ? { k: 'ok', m: t('The design covers the whole cup.', 'التصميم يغطي الكوب بالكامل.') }
      : d.bg === 'auto' && art.edge.even < 0.7 ? { k: 'warn', m: t('The edges of the design have several colours, so a line may show against the background. Cover the cup with it or pick another colour.', 'أطراف التصميم فيها أكثر من لون، وقد يظهر حد بينه وبين الخلفية. اجعله يغطي الكوب أو اختر لوناً آخر.') }
      : { k: 'ok', m: t('The background colour covers the whole cup.', 'لون الخلفية يغطي الكوب بالكامل.') });
    if (recoloured(d) && art.edge.colours.some(x => { const q = toRgb(bgOf(d)); return Math.hypot(...toRgb(x).map((v, i) => v - q[i])) < 60; })) checks.push({ k: 'warn', m: t('The background is close to a colour in the design, so part of it may disappear. Pick another colour.', 'لون الخلفية قريب من لون في التصميم، فقد يختفي جزء منه. اختر لوناً أبعد.') });
  }
  const dots = art ? [['auto', art.edge.c, t('The colour of the design’s edges', 'لون أطراف التصميم')], ...art.edge.colours.map((x, i) => [x, x, t(`Colour ${i + 1} of the design`, `لون ${i + 1} من التصميم`)])] : [];
  const slider = (label: string, value: number, min: number, max: number, step: number, set: (v: number) => void, end: JSX.Element) => (
    <div className="cp-range"><div className="cp-range-h"><span>{label}</span>{end}</div><input type="range" dir="ltr" aria-label={label} min={min} max={max} step={step} value={value} onChange={e => set(Number(e.target.value))} /></div>);
  const mid = (value: number, set: () => void, text: string, icon: JSX.Element) => <button type="button" className={`chip ${near(value, 0) ? 'on' : ''}`} aria-pressed={near(value, 0)} onClick={set}>{icon}{text}</button>;
  const cm = (mm: number) => (mm / 10).toFixed(1);

  const most = fill ? Math.max(2.5, fill.zoom * 1.3) : 2.5, drag = useRef<{ x: number; y: number; dx: number; dy: number } | null>(null);
  const press = (e: PointerEvent<HTMLCanvasElement>) => { if (e.button || !d?.art) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, dx: d.dx, dy: d.dy }; };
  const pull = (e: PointerEvent<HTMLCanvasElement>) => {   // the paper is bent round the cup: mm of paper for a pixel of the picture, at the front
    const f = drag.current; if (!f) return; const k = c.photo.h / e.currentTarget.getBoundingClientRect().height, h = c.photo, r = Math.hypot(c.logo.x - c.apex[0], c.logo.y - c.apex[1]);
    patch({ dx: snap(f.dx + (e.clientX - f.x) * k * 2 * c.half / 1.03 * r / (Math.PI * (h.rTop + h.rBottom)), c.w / 2), dy: snap(f.dy + (e.clientY - f.y) * k * (c.top[2] - c.bottom[2]) / Math.hypot(h.bottom[0] - h.top[0], h.bottom[1] - h.top[1]), c.h / 2) });
  };
  const file = d && (
        <div className="cp-file"><div><b className="clamp1"><bdi>{d.file.name}</bdi></b><UploadBar id={d.uploadId} compact /></div><button type="button" className="linkbtn" onClick={() => input.current?.click()}>{t('Replace', 'استبدال')}</button></div>
  );

  return (
    <div className="cp">
      <Visual kind="design">{art && <Segmented label={t('Preview', 'المعاينة')} value={view} onChange={setView} options={[{ id: 'cup', label: t('On the cup', 'على الكوب') }, { id: 'flat', label: t('Cut line', 'خط القص') }]} />}
      <Stage design={art && d ? d : null} min={0.4} max={most} onEdit={p => patch(p)}>
        <div className="cp-stage pcup" hidden={!!art && view !== 'cup'}><canvas ref={canvas} width={c.photo.w} height={c.photo.h} style={{ aspectRatio: `${c.photo.w} / ${c.photo.h}` }} onPointerDown={press} onPointerMove={pull} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} role="img" aria-label={art ? t('Your design on the cup', 'تصميمك على الكوب') : t('A blank cup', 'كوب بدون تصميم')} /></div>
        {d && art && view === 'flat' && <div className="cp-stage"><Flat c={c} d={d} label={t('The paper of the cup laid flat, with the cut line', 'ورق الكوب مفروداً مع خط القص')} onMove={(dx, dy) => patch({ dx: snap(dx, c.w / 2), dy: snap(dy, c.h / 2) })} /></div>}
      </Stage>
      {d && art && <HandHint />}
      {d && art && view === 'flat' && <ul className="cp-key"><li><i className="cut" />{t('Cut line', 'خط القص')}</li><li><i className="off" />{t('Pale part is cut off', 'الجزء الباهت يُقص')}</li></ul>}</Visual>
      <input ref={input} type="file" hidden accept={TYPES.map(x => '.' + x).join(',')} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) choose(f); }} />
      {!d ? (
        <div className={`drop ${err ? 'bad' : ''}`} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) choose(f); }}>
          <Upload size={22} aria-hidden />
          <b>{t('Upload your logo or design and see it on the cup.', 'ارفع شعارك أو تصميمك وشاهده على الكوب.')}</b>
          <button type="button" className="btn ghost sm" onClick={() => input.current?.click()}>{t('Choose file', 'اختر الملف')}</button>
          <small className="muted">{t('PDF, PNG or JPG. Best: PDF, or PNG with a clear background.', 'PDF أو PNG أو JPG. الأفضل: PDF، أو PNG بخلفية شفافة.')}</small>
        </div>
      ) : !art && file}
      {err && <p className="field-err" role="alert"><AlertCircle size={14} />{err}</p>}
      {d?.error && <p className="field-err" role="alert"><AlertCircle size={14} />{t('We could not open this file. Export it as PDF or PNG and upload it again.', 'تعذّر فتح هذا الملف. صدّره بصيغة PDF أو PNG وارفعه مرة أخرى.')}</p>}
      {d && !art && !d.error && up?.status !== 'failed' && up?.status !== 'toobig' && <p className="muted small" role="status">{t('Placing your design on the cup…', 'جارٍ وضع تصميمك على الكوب…')}</p>}

      {d && art && box && fill && <>
        <Tools tools={[
          { id: 'size', label: t('Size', 'الحجم'), icon: <Maximize2 size={18} aria-hidden />, body: <>
          <div className="cp-row">
            <button type="button" className={`chip ${at(example) ? 'on' : ''}`} aria-pressed={at(example)} onClick={() => patch(example)}>{t('Logo in the middle', 'الشعار بالمنتصف')}</button>
            <button type="button" className={`chip ${at(fill) ? 'on' : ''}`} aria-pressed={at(fill)} onClick={() => patch(fill)}>{t('Cover the whole cup', 'يغطي الكوب بالكامل')}</button>
          </div>
          {slider(t('Design size', 'حجم التصميم'), d.zoom, 0.4, most, 0.01, zoom => patch({ zoom }), <b className="num" dir="ltr">{cm(box.w * d.ink.w)} × {cm(box.h * d.ink.h)} cm</b>)}
</> },
          { id: 'turn', label: t('Rotate', 'التدوير'), icon: <RotateCw size={18} aria-hidden />, body: <><Turn rot={d.rot} onTurn={rot => patch({ rot, ...(at(fill) ? cupFill(c, art.w, art.h, d.ink, rot) : {}) })} /></> },
          { id: 'place', label: t('Position', 'المكان'), icon: <Move size={18} aria-hidden />, body: <>
          {slider(t('Left and right', 'يمين ويسار'), d.dx, -c.w / 2, c.w / 2, 0.25, dx => patch({ dx }), mid(d.dx, () => patch({ dx: 0 }), t('Center', 'توسيط أفقي'), <AlignCenterVertical size={16} aria-hidden />))}
          {slider(t('Up and down', 'فوق وتحت'), d.dy, -c.h / 2, c.h / 2, 0.25, dy => patch({ dy }), mid(d.dy, () => patch({ dy: 0 }), t('Middle', 'توسيط عمودي'), <AlignCenterHorizontal size={16} aria-hidden />))}
</> },
          { id: 'colour', label: t('Colour', 'اللون'), icon: <Palette size={18} aria-hidden />, body: <>
          <div className="cp-bg" role="group" aria-label={t('Colour of the cup', 'لون الكوب')}>
            <span>{t('Colour of the cup', 'لون الكوب')}</span>
            <div className="cp-row">
              {dots.map(([v, x, l]) => <button key={v} type="button" className="cp-dot" aria-pressed={d.bg === v} aria-label={l} title={l} style={{ background: x }} onClick={() => patch({ bg: v })} />)}
              <label className={`cp-pick ${d.bg !== 'auto' && !art.edge.colours.includes(d.bg) ? 'on' : ''}`}><Palette size={16} aria-hidden /><span>{t('Pick a colour', 'اختيار لون')}</span><input type="color" value={bgOf(d)} onChange={e => patch({ bg: e.target.value })} /></label>
            </div>
            <small className="muted">{t('The circles are colours from your design.', 'الدوائر ألوان مأخوذة من تصميمك.')}</small>
            {art.clear && d.bg !== 'auto' && <label className="check"><input type="checkbox" checked={d.recolour} onChange={e => patch({ recolour: e.target.checked })} /><span>{t('Change the design’s own background too', 'غيّر لون خلفية التصميم نفسه أيضاً')}</span></label>}
          </div>
</> },
          { id: 'file', label: t('File', 'الملف'), icon: <FileUp size={18} aria-hidden />, body: <>{file}</> },
        ]} />
        <ul className="cp-checks">{checks.map((x, i) => <li key={i} className={x.k}>{x.k === 'ok' ? <Check size={16} aria-hidden /> : x.k === 'bad' ? <AlertCircle size={16} aria-hidden /> : <Info size={16} aria-hidden />}<span>{x.m}</span></li>)}</ul>
        <label className="check-row cp-ok"><input type="checkbox" checked={ok} disabled={!can} onChange={e => setOk(e.target.checked)} /><span>{t('This is the shape I want. Print all the cups like this.', 'هذا هو الشكل المطلوب، وأوافق على طباعة كل الأكواب بهذا الشكل.')}</span></label>
      </>}
    </div>
  );
}
