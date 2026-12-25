import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { AlertCircle, AlignCenterHorizontal, AlignCenterVertical, Check, Copy, Minus, Plus, Trash2, Info, Upload, FileUp, Maximize2, Move, RotateCw } from 'lucide-react';
import { api, ApiError } from '../shared/api';
import { img } from '../shared/data';
import { useLang } from '../shared/i18n';
import { CARD_GOOD_DPI, CARD_MIN_DPI } from '../../../backend/src/print/cardDesign.ts';
import { CUP_CM, CUP_MAX_DESIGNS, CUP_PHOTO, cupDx, cupDy, cupsText, cupWidths, inkEdges, renderCup, shareCups, type CupDesign, type CupFace, type CupSide } from '../../../backend/src/print/cupMock.ts';
import { limitLabel, UPLOAD_MAX_MB } from './uploadArtwork';
import { beginUpload, UploadBar, useUploads } from './uploads';
import { HandHint, Stage, Tools } from './Studio';
import { Turn } from './Turn';
import Visual from './Visual';
import { Segmented } from './ui';

type Pix = { data: Uint8ClampedArray; w: number; h: number };
type Cut = { px: Pix; w: number; h: number };
type Art = { vector: boolean; clear: boolean; cut: Cut; /** the cut-out design, for the small pictures */ pic: string };
type Side = { file: File; uploadId: string; same?: boolean; error?: boolean; art?: Art; w: number; x: number; y: number; /** turned clockwise, degrees, and the size to keep while it turns: cm for one pixel */ rot: number; keep?: number };
export type CupArt = { ready: boolean; error: string; file?: string; uploadId?: string; back?: { file: string; uploadId: string }; /** the files of design 2 and up */ more?: CupMore[]; cup?: CupDesign };
export type CupMore = { file: string; uploadId: string; side: 'front' | 'back'; design: number };
type Sides = Partial<Record<CupSide, Side>>;
type Design = { id: number; sides: Sides; count: number };
let nextId = 1;
const blank = (sides: Sides = {}): Design => ({ id: nextId++, sides, count: 1 });
const even = (list: Design[], pieces: number) => { const n = shareCups(pieces, list.map(() => 1)); return list.map((d, i) => ({ ...d, count: n[i] })); };
type Reply = { vector: boolean; image: string; w: number; h: number; clear: boolean };

const TYPES = ['png', 'jpg', 'jpeg', 'pdf', 'ai'], SIDES: CupSide[] = ['outside', 'inside'];
async function pixels(src: string): Promise<Pix> {
  const i = await new Promise<HTMLImageElement>((ok, no) => { const p = new Image(); p.onload = () => ok(p); p.onerror = () => no(new Error('decode')); p.src = src; });
  const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(i, 0, 0);
  return { data: g.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height };
}
let photo: Promise<Pix> | null = null;
const loadPhoto = () => (photo ??= pixels(img('cup-mock.webp')).catch(e => { photo = null; throw e; }));
const spun = new WeakMap<Cut, Map<number, Cut>>();
/** The sticker turned and cut to its new edges, like the print file. A copy of 1000 px is enough for the picture; w and h stay the size of the real one. */
function turnCut(c: Cut, rot: number): Cut {
  if (!rot) return c;
  let had = spun.get(c); if (!had) spun.set(c, had = new Map()); const was = had.get(rot); if (was) return was;
  const el = (w: number, h: number) => { const x = document.createElement('canvas'); x.width = Math.max(1, Math.ceil(w)); x.height = Math.max(1, Math.ceil(h)); return x; };
  const a = rot * Math.PI / 180, k = Math.min(1, 1000 / Math.max(c.px.w, c.px.h)), w = c.px.w * k, h = c.px.h * k, co = Math.abs(Math.cos(a)), si = Math.abs(Math.sin(a)), src = el(c.px.w, c.px.h), out = el(w * co + h * si, w * si + h * co);
  const sg = src.getContext('2d')!, img = sg.createImageData(c.px.w, c.px.h); img.data.set(c.px.data); sg.putImageData(img, 0, 0);
  const g = out.getContext('2d', { willReadFrequently: true })!; g.imageSmoothingQuality = 'high'; g.translate(out.width / 2, out.height / 2); g.rotate(a); g.drawImage(src, -w / 2, -h / 2, w, h);
  const b = inkEdges(g.getImageData(0, 0, out.width, out.height).data, out.width, out.height) ?? { x: 0, y: 0, w: out.width, h: out.height }, real = c.w / w;
  const n: Cut = { px: { data: g.getImageData(b.x, b.y, b.w, b.h).data, w: b.w, h: b.h }, w: b.w * real, h: b.h * real };
  if (had.size > 8) had.clear(); had.set(rot, n); return n;
}
const cutOf = (s: Side) => turnCut(s.art!.cut, s.rot), ratioOf = (s: Side) => cutOf(s).w / cutOf(s).h;
const faceOf = (s: Side): CupFace => { const r2 = (n: number) => Math.round(n * 100) / 100; return { w: r2(s.w), h: Math.max(0.1, r2(s.w / ratioOf(s))), x: r2(s.x), y: r2(s.y), ...(s.rot ? { rot: s.rot } : {}), ...(s.same ? { same: true } : {}) }; };

/** Printed cups: the customer's design on the shop's own cup, outside and inside, before it goes in the cart. The sizes approved here are the sizes that are printed.
 * The cups (`pieces`) can be shared between several designs, each with its own files, place and number of cups. */
export default function CupPreview({ pieces, onChange }: { pieces: number; onChange: (a: CupArt) => void }) {
  const { t } = useLang();
  const [designs, setDesigns] = useState<Design[]>(() => even([blank()], pieces));
  const [cur, setCur] = useState(0);
  const at = Math.min(cur, designs.length - 1), sides = designs[at].sides, many = designs.length > 1, most = Math.min(CUP_MAX_DESIGNS, pieces);
  const setSides = (f: (s: Sides) => Sides) => setDesigns(ds => ds.map((d, i) => (i === at ? { ...d, sides: f(d.sides) } : d)));
  const [on, setOn] = useState<CupSide>('outside');
  const [ok, setOk] = useState(false);
  const [err, setErr] = useState('');
  const [base, setBase] = useState<Pix | null>(null);
  const input = useRef<HTMLInputElement>(null), canvas = useRef<HTMLCanvasElement>(null), frame = useRef(0), buffer = useRef<ImageData | null>(null);
  const get = useUploads(), side = sides[on], art = side?.art;
  useEffect(() => { let live = true; void loadPhoto().then(p => { if (live) setBase(p); }).catch(() => undefined); return () => { live = false; }; }, []);

  // another number of sets: the cups are shared again, and the customer looks at the numbers once more
  const was = useRef(pieces);
  useEffect(() => { if (was.current === pieces) return; was.current = pieces; if (designs.length > 1) setOk(false); setDesigns(ds => { const n = shareCups(pieces, ds.map(d => d.count)); return ds.map((d, i) => ({ ...d, count: n[i] })); }); }, [pieces]);   // eslint-disable-line react-hooks/exhaustive-deps
  const settle = useCallback((k: CupSide, id: string, p: Partial<Side>) => setDesigns(ds => ds.map(d => (d.sides[k]?.uploadId === id ? { ...d, sides: { ...d.sides, [k]: { ...d.sides[k]!, ...p } } } : d))), []);
  const show = (i: number) => { setErr(''); setOn('outside'); setCur(i); };
  const addDesign = () => { if (designs.length >= most) return; setOk(false); setDesigns(ds => even([...ds, blank()], pieces)); show(designs.length); };
  const removeDesign = (i: number) => { setOk(false); setDesigns(ds => { const left = ds.filter((_, k) => k !== i), n = shareCups(pieces, left.map(d => d.count)); return left.map((d, k) => ({ ...d, count: n[k] })); }); show(Math.max(0, i < at ? at - 1 : Math.min(at, designs.length - 2))); };
  /** One cup more or less for a design; the cup comes from, or goes to, another one, so every cup always has a design. */
  const move = (i: number, by: 1 | -1) => { setOk(false); setDesigns(ds => {
    const others = ds.map((d, k) => ({ k, n: d.count })).filter(x => x.k !== i && (by < 0 || x.n > 1)), other = others.reduce<{ k: number; n: number } | null>((a, b) => (!a || (by > 0 ? b.n > a.n : b.n < a.n) ? b : a), null);
    if (!other || ds[i].count + by < 1) return ds; return ds.map((d, k) => (k === i ? { ...d, count: d.count + by } : k === other.k ? { ...d, count: d.count - by } : d)); }); };
  const put = (k: CupSide, x: Side | undefined) => { setOk(false); setSides(s => { const n = { ...s, [k]: x }; if (k === 'outside' && s.inside?.same) delete n.inside; if (!x) delete n[k]; return n; }); };
  const fresh = (k: CupSide, a: Art) => ({ w: cupWidths(k, a.cut.w / a.cut.h).start, x: 0, y: 0, rot: 0, keep: undefined });
  const fits = (f: File) => {
    const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
    if (!TYPES.includes(ext)) { setErr(t('We can’t show this type on the cup. Use PNG, JPG or PDF, or choose “Upload it later”.', 'لا يمكن عرض هذا النوع على الفنجان. استخدم PNG أو JPG أو PDF، أو اختر «أرفعه لاحقاً».')); return false; }
    if (f.size > Math.min(60, UPLOAD_MAX_MB) * 1048576) { setErr(t(`The file is larger than ${UPLOAD_MAX_MB < 60 ? limitLabel() : '60 MB'}. Choose “Upload it later”.`, `الملف أكبر من ${UPLOAD_MAX_MB < 60 ? limitLabel() : '60 MB'}. اختر «أرفعه لاحقاً».`)); return false; }
    return true;
  };
  const start = (f: File): Side => ({ file: f, uploadId: beginUpload(f), w: 3, x: 0, y: 0, rot: 0 });
  /** Several files at once for the outside: the first is this design, each of the others becomes a design of its own. */
  const choose = (list: File[]) => {
    const files = list.slice(0, !side && on === 'outside' ? 1 + most - designs.length : 1); if (!files.length) return;
    setErr(''); if (!files.every(fits)) return;
    put(on, start(files[0]));
    if (files.length > 1) { const extra = files.slice(1).map(f => blank({ outside: start(f) })); setDesigns(ds => even([...ds, ...extra], pieces)); }
    if (!side && on === 'outside' && list.length > files.length) setErr(t(`Up to ${most} designs per order. The first ${files.length} files were taken.`, `حتى ${most} تصاميم في الطلب. أُخذت أول ${files.length} من الملفات.`));
  };
  // the server cuts the design out with the code that makes the print file, so what shows here is what is printed
  const asked = useRef(new Set<string>());   // each file is asked for once, however many files finish at the same moment
  useEffect(() => {
    for (const d of designs) for (const k of SIDES) {
      const x = d.sides[k], u = x && get(x.uploadId); if (!x || x.art || x.error || u?.status !== 'done' || !u.key) continue;
      if (asked.current.has(x.uploadId)) continue; asked.current.add(x.uploadId);
      const ask = (left: number): Promise<void> => api.post<Reply>('/uploads/card-preview', { key: u.key, token: u.token, cup: true }).then(async r => {
        const a: Art = { vector: r.vector, clear: r.clear, cut: { px: await pixels(r.image), w: r.w, h: r.h }, pic: r.image };
        settle(k, x.uploadId, { art: a, ...fresh(k, a) });
      }).catch(async e => {
        const refused = e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 429;   // the file itself: no use asking again
        if (refused || left < 1) { settle(k, x.uploadId, { error: true }); return; }
        await new Promise(r => window.setTimeout(r, 6000)); return ask(left - 1);
      });
      void ask(3);
    }
  });

  const faces = useMemo(() => SIDES.flatMap(k => { const s = sides[k]; return s?.art ? [{ side: k, face: faceOf(s), art: cutOf(s).px }] : []; }), [sides]);
  useEffect(() => {
    const c = canvas.current; if (!c || !base) return;
    cancelAnimationFrame(frame.current);
    const draw = (fine: boolean) => { const g = c.getContext('2d')!; buffer.current ??= g.createImageData(base.w, base.h); renderCup(base, faces, buffer.current.data, fine); g.putImageData(buffer.current, 0, 0); };
    frame.current = requestAnimationFrame(() => draw(false)); const rest = window.setTimeout(() => draw(true), 140);   // quick while a slider moves, smooth once it rests
    return () => { cancelAnimationFrame(frame.current); window.clearTimeout(rest); };
  }, [base, faces]);

  const dpi = (s: Side) => (s.art!.vector ? null : Math.round(cutOf(s).w / (s.w / 2.54)));
  /** What is still missing or wrong in one design; empty when it can be printed. */
  const issue = (d: Design) => {
    const x = d.sides, used = SIDES.filter(k => x[k]), waiting = used.find(k => !x[k]!.art);
    return !used.length ? (many ? t('upload its file, or remove it.', 'ارفع ملفه أو احذفه.') : t('Upload your design, or choose “Upload it later”.', 'ارفع تصميمك، أو اختر «أرفعه لاحقاً».'))
      : waiting ? (x[waiting]!.error ? t('One file could not be opened. Replace it to continue.', 'تعذّر فتح أحد الملفات. استبدله للمتابعة.') : t('Wait for the design to show on the cup.', 'انتظر ظهور التصميم على الفنجان.'))
        : used.some(k => !x[k]!.art!.clear) ? t('The background of a picture could not be taken out. Upload a PNG with a clear background.', 'تعذّر تفريغ خلفية إحدى الصور. ارفع PNG بخلفية شفافة.')
          : used.some(k => (dpi(x[k]!) ?? 999) < CARD_MIN_DPI) ? t('A picture is too small for this size and would print blurry. Make it smaller or upload a larger file.', 'إحدى الصور صغيرة على هذا المقاس وستُطبع مشوشة. صغّر التصميم أو ارفع ملفاً أكبر.') : '';
  };
  const label = (i: number) => t(`Design ${i + 1}`, `التصميم ${i + 1}`);
  const issues = designs.map(issue), bad = issues.findIndex(Boolean), can = bad < 0, any = designs.some(d => SIDES.some(k => d.sides[k]));
  const error = !can ? (many ? `${label(bad)}: ` : '') + issues[bad] : ok ? '' : t('Look at the cup, then tick the approval box.', 'راجع شكل الفنجان ثم ضع علامة الموافقة.');
  useEffect(() => {
    const files = designs.map(({ sides: x }) => { const o = x.outside, i = x.inside; return { front: o && { file: o.file.name, uploadId: o.uploadId }, back: i && !i.same ? { file: i.file.name, uploadId: i.uploadId } : undefined }; });
    const part = ({ sides: { outside: o, inside: i } }: Design) => ({ ...(o?.art ? { outside: faceOf(o) } : {}), ...(i?.art ? { inside: faceOf(i) } : {}) });
    const { front, back } = files[0], more = files.slice(1).flatMap((f, i) => (['front', 'back'] as const).flatMap(side => { const x = f[side]; return x ? [{ ...x, side, design: i + 2 }] : []; }));
    onChange({ ready: can && ok, error, ...(front ?? back), ...(front && back ? { back } : {}), ...(more.length ? { more } : {}),
      ...(can && ok ? { cup: { ...part(designs[0]), approved: true as const, ...(many ? { count: designs[0].count, more: designs.slice(1).map(d => ({ ...part(d), count: d.count })) } : {}) } } : {}) });
  }, [designs, ok, can, error]);   // eslint-disable-line react-hooks/exhaustive-deps

  const patch = (p: Partial<Side>) => { setOk(false); setSides(s => {
    const x = s[on]; if (!x?.art) return s; const n = { ...x, ...p, ...(p.w != null ? { keep: undefined } : {}) }, c = (v: number, m: number) => Math.min(m, Math.max(-m, v));
    if (p.rot != null) { n.keep = p.keep ?? x.keep ?? x.w / cutOf(x).w; const r = cupWidths(on, ratioOf(n)); n.w = Math.min(r.max, Math.max(r.min, n.keep * cutOf(n).w)); if (p.keep != null) n.keep = n.w / cutOf(n).w; }   // the sticker keeps its size while it turns, as long as it still fits
    return { ...s, [on]: { ...n, x: c(n.x, cupDx(on, n.w)), y: c(n.y, cupDy(on, n.w / ratioOf(n))) } }; }); };
  const range = side && art ? cupWidths(on, ratioOf(side)) : null, face = side && art ? faceOf(side) : null, q = side && art ? dpi(side) : null, up = side && get(side.uploadId);
  const amount = (n: number) => { const c = cupsText(n); return t(c.en, c.ar); };
  const slider = (label: string, value: number, min: number, max: number, step: number, set: (v: number) => void, end: JSX.Element) => (
    <div className="cp-range"><div className="cp-range-h"><span>{label}</span>{end}</div><input type="range" dir="ltr" aria-label={label} min={min} max={Math.max(min + step, max)} step={step} value={value} disabled={max <= min} onChange={e => set(Number(e.target.value))} /></div>);
  const mid = (value: number, set: () => void, text: string, icon: JSX.Element) => <button type="button" className={`chip ${Math.abs(value) < 0.01 ? 'on' : ''}`} aria-pressed={Math.abs(value) < 0.01} onClick={set}>{icon}{text}</button>;

  const drag = useRef<{ x: number; y: number; at: [number, number] } | null>(null);
  const press = (e: PointerEvent<HTMLCanvasElement>) => { if (e.button || !side?.art) return; e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, at: [side.x, side.y] }; };
  const pull = (e: PointerEvent<HTMLCanvasElement>) => { const f = drag.current; if (!f) return; const k = CUP_PHOTO.w / e.currentTarget.getBoundingClientRect().width / CUP_CM, s = (v: number) => (Math.abs(v) < 0.06 ? 0 : v); patch({ x: s(f.at[0] + (e.clientX - f.x) * k), y: s(f.at[1] + (e.clientY - f.y) * k) }); };
  const file = side && (
        <div className="cp-file">
          <div><b className="clamp1"><bdi>{side.file.name}</bdi></b>{side.same ? <small className="muted">{t('Same file as the outside', 'نفس ملف الخارج')}</small> : <UploadBar id={side.uploadId} compact />}</div>
          <button type="button" className="linkbtn" onClick={() => input.current?.click()}>{t('Replace', 'استبدال')}</button>
          <button type="button" className="linkbtn danger" onClick={() => put(on, undefined)}>{t('Remove', 'إزالة')}</button>
        </div>
  );

  return (
    <><div className="cp">
      {most > 1 && <div className="cp-designs" role="group" aria-label={t('Your designs', 'تصاميمك')}>
        {designs.map((d, i) => { const pic = (d.sides.outside ?? d.sides.inside)?.art?.pic; return (
          <button key={d.id} type="button" className={`cp-design ${i === at ? 'on' : ''}`} aria-pressed={i === at} onClick={() => show(i)}>
            <span className="cp-pic">{pic ? <img src={pic} alt="" /> : <Upload size={16} aria-hidden />}</span>
            <span><b>{label(i)}</b>{many && <small className="num">{amount(d.count)}</small>}</span>
          </button>); })}
        {designs.length < most && <button type="button" className="cp-design add" onClick={addDesign}><Plus size={18} aria-hidden /><b>{t('Add a design', 'أضف تصميماً')}</b></button>}
      </div>}
      <Segmented label={t('Side of the cup', 'جهة الفنجان')} value={on} onChange={k => { setErr(''); setOn(k); }} options={[{ id: 'outside', label: t('Outside', 'من الخارج'), hint: sides.outside?.art ? '✓' : undefined }, { id: 'inside', label: t('Inside', 'من الداخل'), hint: sides.inside?.art ? '✓' : undefined }]} />
      <Visual kind="design"><Stage design={side && art ? { zoom: side.keep ?? side.w / cutOf(side).w, rot: side.rot } : null} min={0} max={Infinity} onEdit={p => side && patch({ keep: p.zoom, rot: p.rot ?? side.rot })}>
        <div className="cp-stage cup"><canvas ref={canvas} width={1440} height={1160} className="cup-canvas" onPointerDown={press} onPointerMove={pull} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} role="img" aria-label={faces.length ? t('Your design on the cup', 'تصميمك على الفنجان') : t('A blank cup', 'فنجان بدون تصميم')} /></div>
      </Stage>
      {side && art && <HandHint />}</Visual>
      <input ref={input} type="file" hidden multiple={!side && on === 'outside' && designs.length < most} accept={TYPES.map(x => '.' + x).join(',')} onChange={e => { const f = [...(e.target.files ?? [])]; e.target.value = ''; choose(f); }} />
      {!side ? (
        <div className={`drop ${err ? 'bad' : ''}`} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); choose([...e.dataTransfer.files]); }}>
          <Upload size={22} aria-hidden />
          <b>{on === 'outside' ? t('Upload the design for the outside of the cup', 'ارفع التصميم للفنجان من الخارج') : t('Upload a word or a small design for the inside (optional)', 'ارفع كلمة أو تصميماً صغيراً للداخل (اختياري)')}</b>
          <button type="button" className="btn ghost sm" onClick={() => input.current?.click()}>{t('Choose file', 'اختر الملف')}</button>
          <small className="muted">{t('PNG, JPG or PDF. Best: PNG with a clear background.', 'PNG أو JPG أو PDF. الأفضل: PNG بخلفية شفافة.')}</small>
          {on === 'outside' && designs.length < most && <small className="muted">{t(`Different designs in the set? Choose up to ${1 + most - designs.length} files together.`, `تريد أكثر من تصميم في الطقم؟ اختر حتى ${1 + most - designs.length} ملفات معاً.`)}</small>}
          {on === 'inside' && sides.outside?.art && <button type="button" className="linkbtn" onClick={() => { const o = sides.outside!; put('inside', { ...o, same: true, ...fresh('inside', o.art!) }); }}><Copy size={15} />{t('Use the outside design inside too', 'استخدم تصميم الخارج في الداخل')}</button>}
        </div>
      ) : !art && file}
      {err && <p className="field-err" role="alert"><AlertCircle size={14} />{err}</p>}
      {side?.error && <p className="field-err" role="alert"><AlertCircle size={14} />{t('We could not open this file. Export it as PNG or PDF and upload it again.', 'تعذّر فتح هذا الملف. صدّره بصيغة PNG أو PDF وارفعه مرة أخرى.')}</p>}
      {side && !art && !side.error && up?.status !== 'failed' && up?.status !== 'toobig' && <p className="muted small" role="status">{t('Placing your design on the cup…', 'جارٍ وضع تصميمك على الفنجان…')}</p>}

      {side && art && range && face && <>
        <Tools tools={[
          { id: 'size', label: t('Size', 'الحجم'), icon: <Maximize2 size={18} aria-hidden />, body: <>{slider(t('Design size', 'حجم التصميم'), side.w, range.min, range.max, 0.1, w => patch({ w }), <b className="num" dir="ltr">{face.w.toFixed(1)} × {face.h.toFixed(1)} cm</b>)}</> },
          { id: 'turn', label: t('Rotate', 'التدوير'), icon: <RotateCw size={18} aria-hidden />, body: <><Turn rot={side.rot} onTurn={rot => patch({ rot })} /></> },
          { id: 'place', label: t('Position', 'المكان'), icon: <Move size={18} aria-hidden />, body: <>
          {slider(t('Left and right', 'يمين ويسار'), side.x, -cupDx(on, side.w), cupDx(on, side.w), 0.05, x => patch({ x }), mid(side.x, () => patch({ x: 0 }), t('Center', 'توسيط أفقي'), <AlignCenterVertical size={16} aria-hidden />))}
          {slider(t('Up and down', 'فوق وتحت'), side.y, -cupDy(on, face.h), cupDy(on, face.h), 0.05, y => patch({ y }), mid(side.y, () => patch({ y: 0 }), t('Middle', 'توسيط عمودي'), <AlignCenterHorizontal size={16} aria-hidden />))}
</> },
          { id: 'file', label: t('File', 'الملف'), icon: <FileUp size={18} aria-hidden />, body: <>{file}</> },
        ]} />
        <ul className="cp-checks">
          <li className={q == null ? 'ok' : q < CARD_MIN_DPI ? 'bad' : q < CARD_GOOD_DPI ? 'warn' : 'ok'}>{q != null && q < CARD_MIN_DPI ? <AlertCircle size={16} aria-hidden /> : q != null && q < CARD_GOOD_DPI ? <Info size={16} aria-hidden /> : <Check size={16} aria-hidden />}<span>{q == null ? t('PDF file: text and shapes print sharp.', 'ملف PDF: النصوص والأشكال تُطبع بوضوح.') : q < CARD_MIN_DPI ? t(`${q} DPI: it would print blurry. Make the design smaller or upload a larger file.`, `الدقة ${q} DPI وستُطبع الصورة مشوشة. صغّر التصميم أو ارفع ملفاً أكبر.`) : q < CARD_GOOD_DPI ? t(`${q} DPI: acceptable. 300 is best.`, `الدقة ${q} DPI، مقبولة. الأفضل 300.`) : t(`${q} DPI: sharp.`, `الدقة ${q} DPI، ممتازة.`)}</span></li>
          {!art.clear && <li className="bad"><AlertCircle size={16} aria-hidden /><span>{t('Cups are printed without a background, and this picture’s background could not be taken out. Upload a PNG with a clear background or on one flat colour.', 'الطباعة على الفنجان بدون خلفية، وتعذّر تفريغ خلفية هذه الصورة. ارفع PNG بخلفية شفافة أو بلون واحد.')}</span></li>}
          {art.clear && <li className="ok"><Check size={16} aria-hidden /><span>{t('Printed without a background, exactly as you see it.', 'يُطبع بدون خلفية، كما تراه بالضبط.')}</span></li>}
        </ul>
        {on === 'outside' && !sides.inside && <button type="button" className="btn ghost sm" onClick={() => setOn('inside')}>{t('Add something inside the cup', 'أضف كتابة أو تصميماً في الداخل')}</button>}
      </>}
    </div>
    <div className="cp">{/* outside the first block, so the pinned cup never covers it */}
      {many && <div className="cp-share" role="group" aria-label={t('Cups of each design', 'عدد الفناجين لكل تصميم')}>
        <div className="cp-range-h"><b>{t('How many cups of each design?', 'كم فنجاناً لكل تصميم؟')}</b><span className="muted small num">{t(`Total ${pieces}`, `المجموع ${pieces}`)}</span></div>
        {designs.map((d, i) => (
          <div key={d.id} className="cp-share-r">
            <button type="button" className="linkbtn" onClick={() => show(i)}>{label(i)}</button>
            <div className="stepper-q" role="group" aria-label={label(i)}><button type="button" className="btn ghost sm" aria-label={t('Less', 'أقل')} disabled={d.count <= 1} onClick={() => move(i, -1)}><Minus size={16} aria-hidden /></button><b className="num" aria-live="polite">{d.count}</b><button type="button" className="btn ghost sm" aria-label={t('More', 'أكثر')} disabled={d.count >= pieces - designs.length + 1} onClick={() => move(i, 1)}><Plus size={16} aria-hidden /></button></div>
            <button type="button" className="icon-btn" aria-label={t(`Remove design ${i + 1}`, `حذف التصميم ${i + 1}`)} onClick={() => removeDesign(i)}><Trash2 size={17} aria-hidden /></button>
          </div>))}
      </div>}
      {any && <label className="check-row cp-ok"><input type="checkbox" checked={ok} disabled={!can} onChange={e => setOk(e.target.checked)} /><span>{many ? t(`I checked all ${designs.length} designs. Print the cups with these shapes and numbers.`, `راجعت كل التصاميم (${designs.length})، وأوافق على طباعة الفناجين بهذه الأشكال والأعداد.`) : t('This is the shape I want. Print all the cups in the set like this.', 'هذا هو الشكل المطلوب، وأوافق على طباعة كل فناجين الطقم بهذا الشكل.')}</span></label>}
      {any && many && !can && <p className="muted small" role="status">{error}</p>}
    </div></>
  );
}
