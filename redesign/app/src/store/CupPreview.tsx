import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { AlertCircle, AlignCenterHorizontal, AlignCenterVertical, Check, Copy, Info, Upload, FileUp, Maximize2, Move, RotateCw } from 'lucide-react';
import { api } from '../shared/api';
import { img } from '../shared/data';
import { useLang } from '../shared/i18n';
import { CARD_GOOD_DPI, CARD_MIN_DPI } from '../../../backend/src/print/cardDesign.ts';
import { CUP_CM, CUP_PHOTO, cupDx, cupDy, cupWidths, inkEdges, renderCup, type CupDesign, type CupFace, type CupSide } from '../../../backend/src/print/cupMock.ts';
import { limitLabel, UPLOAD_MAX_MB } from './uploadArtwork';
import { beginUpload, UploadBar, useUploads } from './uploads';
import { HandHint, Stage, Tools } from './Studio';
import { Turn } from './Turn';
import { Segmented } from './ui';

type Pix = { data: Uint8ClampedArray; w: number; h: number };
type Cut = { px: Pix; w: number; h: number };
type Art = { vector: boolean; clear: boolean; cut: Cut };
type Side = { file: File; uploadId: string; same?: boolean; asked?: boolean; error?: boolean; art?: Art; w: number; x: number; y: number; /** turned clockwise, degrees, and the size to keep while it turns: cm for one pixel */ rot: number; keep?: number };
export type CupArt = { ready: boolean; error: string; file?: string; uploadId?: string; back?: { file: string; uploadId: string }; cup?: CupDesign };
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

/** Printed cups: the customer's design on the shop's own cup, outside and inside, before it goes in the cart. The sizes approved here are the sizes that are printed. */
export default function CupPreview({ onChange }: { onChange: (a: CupArt) => void }) {
  const { t } = useLang();
  const [sides, setSides] = useState<Partial<Record<CupSide, Side>>>({});
  const [on, setOn] = useState<CupSide>('outside');
  const [ok, setOk] = useState(false);
  const [err, setErr] = useState('');
  const [base, setBase] = useState<Pix | null>(null);
  const input = useRef<HTMLInputElement>(null), canvas = useRef<HTMLCanvasElement>(null), frame = useRef(0), buffer = useRef<ImageData | null>(null);
  const get = useUploads(), side = sides[on], art = side?.art;
  useEffect(() => { let live = true; void loadPhoto().then(p => { if (live) setBase(p); }).catch(() => undefined); return () => { live = false; }; }, []);

  const settle = useCallback((k: CupSide, id: string, p: Partial<Side>) => setSides(s => (s[k]?.uploadId === id ? { ...s, [k]: { ...s[k]!, ...p } } : s)), []);
  const put = (k: CupSide, x: Side | undefined) => { setOk(false); setSides(s => { const n = { ...s, [k]: x }; if (k === 'outside' && s.inside?.same) delete n.inside; if (!x) delete n[k]; return n; }); };
  const fresh = (k: CupSide, a: Art) => ({ w: cupWidths(k, a.cut.w / a.cut.h).start, x: 0, y: 0, rot: 0, keep: undefined });
  const choose = (f: File) => {
    const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
    if (!TYPES.includes(ext)) { setErr(t('We can’t show this type on the cup. Use PNG, JPG or PDF, or choose “Upload it later”.', 'لا يمكن عرض هذا النوع على الفنجان. استخدم PNG أو JPG أو PDF، أو اختر «أرفعه لاحقاً».')); return; }
    if (f.size > Math.min(60, UPLOAD_MAX_MB) * 1048576) { setErr(t(`The file is larger than ${UPLOAD_MAX_MB < 60 ? limitLabel() : '60 MB'}. Choose “Upload it later”.`, `الملف أكبر من ${UPLOAD_MAX_MB < 60 ? limitLabel() : '60 MB'}. اختر «أرفعه لاحقاً».`)); return; }
    setErr(''); put(on, { file: f, uploadId: beginUpload(f), w: 3, x: 0, y: 0, rot: 0 });
  };
  // the server cuts the design out with the code that makes the print file, so what shows here is what is printed
  useEffect(() => {
    for (const k of SIDES) {
      const x = sides[k], u = x && get(x.uploadId); if (!x || x.art || x.asked || x.error || u?.status !== 'done' || !u.key) continue;
      settle(k, x.uploadId, { asked: true });
      void api.post<Reply>('/uploads/card-preview', { key: u.key, token: u.token, cup: true }).then(async r => {
        const a: Art = { vector: r.vector, clear: r.clear, cut: { px: await pixels(r.image), w: r.w, h: r.h } };
        settle(k, x.uploadId, { art: a, ...fresh(k, a) });
      }).catch(() => settle(k, x.uploadId, { error: true }));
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

  const dpi = (s: Side) => (s.art!.vector ? null : Math.round(cutOf(s).w / (s.w / 2.54))), used = SIDES.filter(k => sides[k]), waiting = used.find(k => !sides[k]!.art), low = used.find(k => sides[k]!.art && (dpi(sides[k]!) ?? 999) < CARD_MIN_DPI), full = used.find(k => sides[k]!.art && !sides[k]!.art!.clear), can = used.length > 0 && !waiting && !low && !full;
  const error = !used.length ? t('Upload your design, or choose “Upload it later”.', 'ارفع تصميمك، أو اختر «أرفعه لاحقاً».') : waiting ? (sides[waiting]!.error ? t('One file could not be opened. Replace it to continue.', 'تعذّر فتح أحد الملفات. استبدله للمتابعة.') : t('Wait for the design to show on the cup.', 'انتظر ظهور التصميم على الفنجان.'))
    : full ? t('The background of a picture could not be taken out. Upload a PNG with a clear background.', 'تعذّر تفريغ خلفية إحدى الصور. ارفع PNG بخلفية شفافة.') : low ? t('A picture is too small for this size and would print blurry. Make it smaller or upload a larger file.', 'إحدى الصور صغيرة على هذا المقاس وستُطبع مشوشة. صغّر التصميم أو ارفع ملفاً أكبر.') : ok ? '' : t('Look at the cup, then tick the approval box.', 'راجع شكل الفنجان ثم ضع علامة الموافقة.');
  useEffect(() => {
    const o = sides.outside, i = sides.inside, own = i && !i.same ? { file: i.file.name, uploadId: i.uploadId } : undefined;
    onChange({ ready: can && ok, error, file: o?.file.name ?? own?.file, uploadId: o?.uploadId ?? own?.uploadId, ...(o && own ? { back: own } : {}),
      ...(can && ok ? { cup: { ...(o?.art ? { outside: faceOf(o) } : {}), ...(i?.art ? { inside: faceOf(i) } : {}), approved: true as const } } : {}) });
  }, [sides, ok, can, error]);   // eslint-disable-line react-hooks/exhaustive-deps

  const patch = (p: Partial<Side>) => { setOk(false); setSides(s => {
    const x = s[on]; if (!x?.art) return s; const n = { ...x, ...p, ...(p.w != null ? { keep: undefined } : {}) }, c = (v: number, m: number) => Math.min(m, Math.max(-m, v));
    if (p.rot != null) { n.keep = p.keep ?? x.keep ?? x.w / cutOf(x).w; const r = cupWidths(on, ratioOf(n)); n.w = Math.min(r.max, Math.max(r.min, n.keep * cutOf(n).w)); if (p.keep != null) n.keep = n.w / cutOf(n).w; }   // the sticker keeps its size while it turns, as long as it still fits
    return { ...s, [on]: { ...n, x: c(n.x, cupDx(on, n.w)), y: c(n.y, cupDy(on, n.w / ratioOf(n))) } }; }); };
  const range = side && art ? cupWidths(on, ratioOf(side)) : null, face = side && art ? faceOf(side) : null, q = side && art ? dpi(side) : null, up = side && get(side.uploadId);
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
    <div className="cp">
      <Segmented label={t('Side of the cup', 'جهة الفنجان')} value={on} onChange={k => { setErr(''); setOn(k); }} options={[{ id: 'outside', label: t('Outside', 'من الخارج'), hint: sides.outside?.art ? '✓' : undefined }, { id: 'inside', label: t('Inside', 'من الداخل'), hint: sides.inside?.art ? '✓' : undefined }]} />
      <Stage design={side && art ? { zoom: side.keep ?? side.w / cutOf(side).w, rot: side.rot } : null} min={0} max={Infinity} onEdit={p => side && patch({ keep: p.zoom, rot: p.rot ?? side.rot })}>
        <div className="cp-stage cup"><canvas ref={canvas} width={1440} height={1160} className="cup-canvas" onPointerDown={press} onPointerMove={pull} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} role="img" aria-label={faces.length ? t('Your design on the cup', 'تصميمك على الفنجان') : t('A blank cup', 'فنجان بدون تصميم')} /></div>
      </Stage>
      {side && art && <HandHint />}
      <input ref={input} type="file" hidden accept={TYPES.map(x => '.' + x).join(',')} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) choose(f); }} />
      {!side ? (
        <div className={`drop ${err ? 'bad' : ''}`} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) choose(f); }}>
          <Upload size={22} aria-hidden />
          <b>{on === 'outside' ? t('Upload the design for the outside of the cup', 'ارفع التصميم للفنجان من الخارج') : t('Upload a word or a small design for the inside (optional)', 'ارفع كلمة أو تصميماً صغيراً للداخل (اختياري)')}</b>
          <button type="button" className="btn ghost sm" onClick={() => input.current?.click()}>{t('Choose file', 'اختر الملف')}</button>
          <small className="muted">{t('PNG, JPG or PDF. Best: PNG with a clear background.', 'PNG أو JPG أو PDF. الأفضل: PNG بخلفية شفافة.')}</small>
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
      {used.length > 0 && <label className="check-row cp-ok"><input type="checkbox" checked={ok} disabled={!can} onChange={e => setOk(e.target.checked)} /><span>{t('This is the shape I want. Print all the cups in the set like this.', 'هذا هو الشكل المطلوب، وأوافق على طباعة كل فناجين الطقم بهذا الشكل.')}</span></label>}
    </div>
  );
}
