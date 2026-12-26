import { useCallback, useEffect, useId, useMemo, useRef, useState, type PointerEvent } from 'react';
import { AlertCircle, AlignCenterHorizontal, AlignCenterVertical, Check, Copy, Info, Palette, Upload, FileUp, Maximize2, Move, RotateCw } from 'lucide-react';
import { api } from '../shared/api';
import { useLang } from '../shared/i18n';
import { TRACE_PX, traceDesign, type Trace } from '../../../backend/src/print/cardTrace.ts';
import {
  CARD_GOOD_DPI, CARD_MIN_DPI, cardOutline, covers, fillZoom, fitDy, fitZoom, fromBack, isFlat, place, readEdge, safeTransform, specFor, startZoom, stickerMinDpi, stickerSpec, stripFlat, svgPath, toRgb,
  type CardDesign, type CardSpec, type Edge, type FacePlan, type Pixels,
} from '../../../backend/src/print/cardDesign.ts';
import { limitLabel, UPLOAD_MAX_MB } from './uploadArtwork';
import { beginUpload, UploadBar, useUploads } from './uploads';
import { HandHint, Stage, Tools } from './Studio';
import { Turn } from './Turn';
import Visual from './Visual';
import { Segmented } from './ui';

type Which = 'front' | 'back';
export type Art = { url: string; clear?: string; w: number; h: number; vector: boolean; pages: number; edge: Edge; /** small copy without its background, for a cut line that follows the drawing */ shape?: Pixels };
type Side = { file: File; uploadId: string; page: number; same?: boolean; art?: Art; asked?: boolean; error?: string; zoom: number; dx: number; dy: number; /** turned clockwise, degrees */ rot: number; bg: 'auto' | string; recolour: boolean };
export type CardArt = { ready: boolean; error: string; file?: string; uploadId?: string; back?: { file: string; uploadId: string }; sides?: { file: string; uploadId: string }; top?: { file: string; uploadId: string }; base?: { file: string; uploadId: string }; design?: CardDesign };

export const TYPES = ['pdf', 'ai', 'png', 'jpg', 'jpeg', 'tif', 'tiff'], LOCAL = ['png', 'jpg', 'jpeg'];
export const extOf = (n: string) => n.split('.').pop()?.toLowerCase() ?? '';
const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const link = (c: HTMLCanvasElement) => new Promise<string>((ok, no) => c.toBlob(b => (b ? ok(URL.createObjectURL(b)) : no(new Error('blob'))), 'image/png'));
const picture = (src: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('decode')); i.src = src; });

/** A screen-sized copy of the design, its colours, and (on a flat background) a copy with that background taken out. */
export async function read(src: string, real?: { w: number; h: number; vector: boolean; pages: number }): Promise<Art> {
  const i = await picture(src), w = i.naturalWidth, h = i.naturalHeight; if (!w || !h) throw new Error('empty');
  const k = Math.min(1, 1500 / Math.max(w, h)), big = canvas(w * k, h * k), g = big.getContext('2d', { willReadFrequently: true })!; g.drawImage(i, 0, 0, big.width, big.height);
  const s = 120 / Math.max(w, h), small = canvas(Math.max(4, w * s), Math.max(4, h * s)), sg = small.getContext('2d')!; sg.drawImage(big, 0, 0, small.width, small.height);
  const edge = readEdge({ data: sg.getImageData(0, 0, small.width, small.height).data, w: small.width, h: small.height }), url = await link(big);
  let clear: string | undefined, shape: Pixels | undefined;
  if (edge.clear || isFlat(edge)) {
    const m = TRACE_PX / Math.max(w, h), c = canvas(Math.max(4, w * m), Math.max(4, h * m)), cg = c.getContext('2d')!; cg.drawImage(big, 0, 0, c.width, c.height);
    const d = cg.getImageData(0, 0, c.width, c.height).data; if (!edge.clear) stripFlat(d, edge.c); shape = { data: d, w: c.width, h: c.height };
  }
  if (isFlat(edge)) { const px = g.getImageData(0, 0, big.width, big.height); stripFlat(px.data, edge.c); g.putImageData(px, 0, 0); clear = await link(big); }
  return { url, clear, w: real?.w ?? w, h: real?.h ?? h, vector: real?.vector ?? false, pages: real?.pages ?? 1, edge, shape };
}
export const drop = (a?: Art) => { if (a) { URL.revokeObjectURL(a.url); if (a.clear) URL.revokeObjectURL(a.clear); } };

/** Follows the drawing: the front of a custom shape sits where its own cut line puts it. */
const traced = new WeakMap<Side, Trace>();
const boxOf = (s: CardSpec, d: Side, a: Art) => traced.get(d)?.box ?? place(s, a.w, a.h, d.zoom, d.dx, d.dy);
const bgOf = (d: Side, a: Art) => (d.bg === 'auto' ? a.edge.c : d.bg);
const recoloured = (d: Side, a: Art) => d.bg !== 'auto' && d.recolour && !!a.clear;
const startDy = (s: CardSpec, a: Art) => (a.edge.even >= 0.7 ? fitDy(s) : 0);
const dpiOf = (s: CardSpec, d: Side, a: Art) => (a.vector ? null : Math.round(a.w / (boxOf(s, d, a).w / 25.4)));
const planOf = (s: CardSpec, d: Side, a: Art): FacePlan => {
  const b = boxOf(s, d, a), r = (n: number) => Math.round(n * 1000) / 1000;
  return { x: r(b.x), y: r(b.y), w: r(b.w), h: r(b.h), bg: bgOf(d, a), ...(recoloured(d, a) ? { strip: a.edge.c } : {}), ...(d.page > 1 ? { page: d.page } : {}), ...(d.rot ? { rot: d.rot } : {}) };
};

/** The card on its cut line, or as it looks once cut. Drawn from the same outline as the cut file. */
function View({ spec, side, final, label, onMove }: { spec: CardSpec; side: Side; final: boolean; label: string; onMove: (dx: number, dy: number) => void }) {
  const id = useId().replace(/[^a-z0-9]/gi, ''), a = side.art!, { w: W, h: H, bleed: B, hole } = spec, M = final ? 14 : 7;
  const u = Math.max(0.6, Math.min(1.6, Math.max(W, H) / 89)), d = svgPath(cardOutline(spec)), b = boxOf(spec, side, a), from = useRef<{ x: number; y: number; dx: number; dy: number } | null>(null);
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const f = from.current; if (!f) return;
    const q = e.currentTarget.getBoundingClientRect(), k = Math.max((W + 2 * M) / q.width, (H + 2 * M) / q.height);   // mm for one pixel: the card is fitted inside the box
    onMove(f.dx + (e.clientX - f.x) * k, f.dy + (e.clientY - f.y) * k);
  };
  const face = <><rect x={-B} y={-B} width={W + 2 * B} height={H + 2 * B} fill={bgOf(side, a)} /><image href={recoloured(side, a) ? a.clear : a.url} x={b.x} y={b.y} width={b.w} height={b.h} preserveAspectRatio="none" transform={side.rot ? `rotate(${side.rot} ${b.x + b.w / 2} ${b.y + b.h / 2})` : undefined} /></>;
  const ring = hole && <circle cx={W / 2} cy={hole.top} r={hole.d / 2} />;
  return (
    <svg className="cp-svg" viewBox={`${-M} ${-M} ${W + 2 * M} ${H + 2 * M}`} role="img" aria-label={label}
      onPointerDown={e => { if (e.button) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); from.current = { x: e.clientX, y: e.clientY, dx: side.dx, dy: side.dy }; }}
      onPointerMove={move} onPointerUp={() => { from.current = null; }} onPointerCancel={() => { from.current = null; }}>
      <defs>
        <clipPath id={`${id}c`}><path d={d} /></clipPath><clipPath id={`${id}b`}><rect x={-B} y={-B} width={W + 2 * B} height={H + 2 * B} /></clipPath>
        <mask id={`${id}m`} maskUnits="userSpaceOnUse" x={-M} y={-M} width={W + 2 * M} height={H + 2 * M}><path d={d} fill="#fff" stroke="#fff" strokeWidth={2 * B} /></mask>
      </defs>
      {final ? <>
        <path d={d} fill="#10254a" opacity=".2" transform="translate(1 1.6)" /><g clipPath={`url(#${id}c)`}>{face}</g>
        {hole && <><g className="cp-hole">{ring}</g><path d={`M${W / 2} ${hole.top}q-3-9-9-22M${W / 2} ${hole.top}q3-9 9-22`} fill="none" stroke="#a8845a" strokeWidth="1.1" /></>}
      </> : <>
        <g clipPath={`url(#${id}b)`}><g opacity=".28">{face}</g><g mask={`url(#${id}m)`}>{face}</g></g>
        {spec.shape !== 'custom' && <><path d={d} transform={safeTransform(spec)} fill="none" stroke="#fff" strokeWidth={.8 * u} opacity=".65" /><path d={d} transform={safeTransform(spec)} fill="none" stroke="#10254a" strokeWidth={.5 * u} strokeDasharray={`${2 * u} ${1.4 * u}`} /></>}
        <path d={d} fill="none" stroke="#e0245e" strokeWidth={.8 * u} />{hole && <g fill="#fff" stroke="#e0245e" strokeWidth=".8">{ring}</g>}
      </>}
    </svg>
  );
}

/** The place of a side that has no design yet: the empty shape. */
function Empty({ spec, final }: { spec: CardSpec; final: boolean }) {
  const M = final ? 14 : 7, d = svgPath(cardOutline(spec));
  return <svg className="cp-svg cp-none" viewBox={`${-M} ${-M} ${spec.w + 2 * M} ${spec.h + 2 * M}`} aria-hidden><path d={d} fill="#fff" stroke="#8b98ab" strokeWidth=".6" strokeDasharray="2 1.6" />{spec.hole && <circle cx={spec.w / 2} cy={spec.hole.top} r={spec.hole.d / 2} fill="none" stroke="#8b98ab" strokeWidth=".6" />}</svg>;
}

/** Tags and bookmarks: the customer's file on the real shape, with the cut line, before it goes in the cart. What is approved here is what the print and cut files are made from. */
export default function CardPreview({ card, both, hole = false, sticker = false, onChange }: { /** a sticker sold by the piece: less bleed, and big ones need fewer DPI */ sticker?: boolean; card: { shape: string; w: number; h: number }; both: boolean; hole?: boolean; onChange: (a: CardArt) => void }) {
  const { t } = useLang();
  const base = useMemo(() => (sticker ? stickerSpec(card.shape, card.w, card.h) : specFor(card.shape, card.w, card.h, hole)), [card.shape, card.w, card.h, hole, sticker]), own = base.shape === 'custom';
  const [sides, setSides] = useState<Partial<Record<Which, Side>>>({});
  const [on, setOn] = useState<Which>('front');
  const [view, setView] = useState<'cut' | 'final'>('cut');
  const [ok, setOk] = useState(false);
  const [err, setErr] = useState('');
  const input = useRef<HTMLInputElement>(null), latest = useRef(sides); latest.current = sides;
  const get = useUploads(), which: Which = both ? on : 'front', side = sides[which];
  useEffect(() => () => { drop(latest.current.front?.art); drop(latest.current.back?.art); }, []);
  useEffect(() => { setOk(false); if (!both) setOn('front'); }, [both, hole]);
  const sized = useRef(base);
  useEffect(() => {   // another size or shape: the design is placed afresh on it
    const was = sized.current; sized.current = base; if (was === base || (was.w === base.w && was.h === base.h && was.shape === base.shape)) return;
    setOk(false); setSides(s => Object.fromEntries(Object.entries(s).map(([k, x]) => [k, x?.art ? { ...x, zoom: startZoom(base, x.art.edge, x.art.w, x.art.h), dx: 0, dy: startDy(base, x.art), rot: 0 } : x])));
  }, [base]);
  // a custom shape: the cut line comes from the drawing on the front, and the back is cut on the same line
  const front = sides.front, cut = useMemo(() => (own && front?.art?.shape ? traceDesign(front.art.shape, base.w, base.h) : null), [own, front?.art, base]);
  if (front) { if (cut) traced.set(front, cut); else traced.delete(front); }
  const spec = useMemo(() => (cut ? { ...base, points: cut.points } : base), [base, cut]), byHand = own && !!front?.art && !cut;

  /** Only the side that still holds this file and page is changed: a slow file never lands on the one that replaced it. */
  const settle = useCallback((k: Which, uploadId: string, page: number, p: Partial<Side>) => setSides(s => { const x = s[k]; if (!x || x.uploadId !== uploadId || x.page !== page) { drop(p.art); return s; } return { ...s, [k]: { ...x, ...p } }; }), []);
  const opened = useCallback((k: Which, x: Side, art: Art) => settle(k, x.uploadId, x.page, { art, error: undefined, zoom: startZoom(base, art.edge, art.w, art.h), dy: startDy(base, art) }), [settle, base]);
  const put = (k: Which, x: Side | undefined) => { setOk(false); setSides(s => { drop(s[k]?.art); const n = { ...s, [k]: x }; if (k === 'front' && s.back?.same) { drop(s.back.art); delete n.back; } return n; }); };
  const start = (file: File, uploadId: string, page = 1, same = false): Side => ({ file, uploadId, page, same, zoom: 1, dx: 0, dy: 0, rot: 0, bg: 'auto', recolour: true });

  const choose = (f: File) => {
    const ext = extOf(f.name);
    if (!TYPES.includes(ext)) { setErr(t('We can’t preview this type. Use PDF, PNG or JPG, or choose “Upload it later”.', 'لا يمكن معاينة هذا النوع. استخدم PDF أو PNG أو JPG، أو اختر «أرفعه لاحقاً».')); return; }
    if (f.size > UPLOAD_MAX_MB * 1048576) { setErr(t(`The file is larger than ${limitLabel()}. Choose “Upload it later”.`, `الملف أكبر من ${limitLabel()}. اختر «أرفعه لاحقاً».`)); return; }
    setErr('');
    const k = which, x = start(f, beginUpload(f)); put(k, x);
    if (LOCAL.includes(ext)) { const u = URL.createObjectURL(f); void read(u).then(a => opened(k, x, a)).catch(() => settle(k, x.uploadId, 1, { error: 'read' })).finally(() => URL.revokeObjectURL(u)); }
  };
  const copyFront = (page: number) => {
    const f = sides.front; if (!f) return;
    const x = start(f.file, f.uploadId, page, true); put('back', x);
    if (LOCAL.includes(extOf(f.file.name))) { const u = URL.createObjectURL(f.file); void read(u).then(a => opened('back', x, a)).catch(() => settle('back', x.uploadId, page, { error: 'read' })).finally(() => URL.revokeObjectURL(u)); }
  };
  // PDF, AI and TIFF: the server draws them once they are up, with the code that draws the print file
  useEffect(() => {
    for (const k of ['front', 'back'] as const) {
      const x = sides[k], u = x && get(x.uploadId);
      if (!x || x.art || x.asked || x.error || LOCAL.includes(extOf(x.file.name)) || u?.status !== 'done' || !u.key) continue;
      settle(k, x.uploadId, x.page, { asked: true });
      void api.post<{ w: number; h: number; vector: boolean; pages: number; image: string }>('/uploads/card-preview', { key: u.key, token: u.token, page: x.page })
        .then(async r => opened(k, x, await read(r.image, r))).catch(() => settle(k, x.uploadId, x.page, { error: 'read' }));
    }
  });
  // a PDF with two pages holds the back too
  const paged = useRef('');
  useEffect(() => { const f = sides.front; if (both && f?.art && f.art.pages >= 2 && !sides.back && paged.current !== f.uploadId) { paged.current = f.uploadId; copyFront(2); } });

  const minDpi = sticker ? stickerMinDpi(base.w, base.h) : CARD_MIN_DPI, goodDpi = sticker ? minDpi * 2 : CARD_GOOD_DPI;
  const need: Which[] = both ? ['front', 'back'] : ['front'];
  const low = (k: Which) => { const x = sides[k]; if (!x?.art) return false; const d = dpiOf(spec, x, x.art); return d != null && d < minDpi; };
  const missing = need.find(k => !sides[k]?.art), blurry = byHand ? undefined : need.find(low), can = !missing && !blurry;
  const nameOf = (k: Which) => (k === 'front' ? t('the front', 'الوجه') : t('the back', 'الظهر'));
  const error = missing ? (both ? t(`Upload the design for ${nameOf(missing)}, or choose “Upload it later”.`, `ارفع تصميم ${nameOf(missing)}، أو اختر «أرفعه لاحقاً».`) : t('Upload your design, or choose “Upload it later”.', 'ارفع تصميمك، أو اختر «أرفعه لاحقاً».'))
    : blurry ? t('The picture is too small for this size and would print blurry. Make it smaller or upload a larger file.', 'الصورة صغيرة على هذا المقاس وستُطبع مشوشة. صغّر التصميم أو ارفع ملفاً أكبر.')
    : ok ? '' : t('Look at the final shape, then tick the approval box.', 'راجع الشكل النهائي ثم ضع علامة الموافقة.');
  useEffect(() => {
    const f = sides.front, b = both ? sides.back : undefined;
    onChange({ ready: can && ok, error, file: f?.file.name, uploadId: f?.uploadId, ...(b && !b.same ? { back: { file: b.file.name, uploadId: b.uploadId } } : {}),
      ...(can && ok && f?.art && !byHand ? { design: { front: planOf(spec, f, f.art), ...(b?.art ? { back: { ...planOf(spec, b, b.art), ...(b.same ? { same: true } : {}) } } : {}), approved: true as const, ...(cut ? { cut: cut.points } : {}) } } : {}) });
  }, [sides, both, ok, can, error, spec, byHand]);   // eslint-disable-line react-hooks/exhaustive-deps

  const patch = (p: Partial<Side>, k: Which = which) => { setOk(false); setSides(s => (s[k] ? { ...s, [k]: { ...s[k]!, ...p } } : s)); };
  const snap = (v: number) => (Math.abs(v) < 0.8 ? 0 : v);   // within 0.8 mm of the centre a dragged design settles on it
  const clamp = (v: number, m: number) => Math.min(m, Math.max(-m, v));
  const art = side?.art, up = side && get(side.uploadId), fit = art ? fitZoom(spec, art.w, art.h, side.rot) : 1, fill = art ? fillZoom(spec, art.w, art.h, side.rot) : 1, midY = fitDy(base), near = (a: number, b: number, e = 0.01) => Math.abs(a - b) < e, follows = which === 'front' && !!cut;

  const checks: { k: 'ok' | 'warn' | 'bad'; m: string }[] = [];
  if (side && art) {
    const d = dpiOf(spec, side, art), box = boxOf(spec, side, art), c = toRgb(bgOf(side, art));
    checks.push(d == null ? { k: 'ok', m: t('PDF file: text and shapes print sharp. Pictures inside it print at their own quality.', 'ملف PDF: النصوص والأشكال تُطبع بوضوح، والصور داخله تُطبع بدقتها الأصلية.') }
      : d < minDpi ? { k: 'bad', m: t(`${d} DPI: it would print blurry. Make the design smaller or upload a larger file.`, `الدقة ${d} DPI وستُطبع الصورة مشوشة. صغّر التصميم أو ارفع ملفاً أكبر.`) }
      : d < goodDpi ? { k: 'warn', m: t(`${d} DPI: acceptable.${goodDpi > 200 ? ' 300 is best.' : ''}`, `الدقة ${d} DPI، مقبولة.${goodDpi > 200 ? ' الأفضل 300.' : ''}`) } : { k: 'ok', m: t(`${d} DPI: sharp.`, `الدقة ${d} DPI، ممتازة.`) });
    if (!follows) checks.push(covers(spec, box, side.rot) ? { k: 'ok', m: t('The design runs past the cut line on every side.', 'التصميم يمتد خارج خط القص من كل الجهات.') }
      : side.bg === 'auto' && art.edge.even < 0.7 ? { k: 'warn', m: t('The edges of the design have several colours, so a line may show against the background. Enlarge it or pick another colour.', 'أطراف التصميم فيها أكثر من لون، وقد يظهر حد بينه وبين الخلفية. كبّر التصميم أو اختر لوناً آخر.') }
      : { k: 'ok', m: t('The background colour continues past the cut line.', 'أكملنا لون الخلفية إلى ما بعد خط القص.') });
    if (recoloured(side, art)) checks.push(art.edge.colours.some(x => Math.hypot(...toRgb(x).map((v, i) => v - c[i])) < 60) ? { k: 'warn', m: t('The background is close to a colour in the design, so part of it may disappear. Pick another colour.', 'لون الخلفية قريب من لون في التصميم، فقد يختفي جزء منه. اختر لوناً أبعد.') }
      : { k: 'warn', m: t('Only the background colour of the design was changed. Check the text and drawings on it.', 'غيّرنا لون خلفية التصميم فقط. راجع النص والرسومات على اللون الجديد.') });
    if (spec.hole) checks.push({ k: 'warn', m: t('Make sure the hole does not cross text or a face.', 'تأكد أن الثقب لا يمر على نص أو وجه.') });
  }
  const dots = art ? [['auto', art.edge.c, t('The colour of the design’s edges', 'لون أطراف التصميم')], ...art.edge.colours.map((c, i) => [c, c, t(`Colour ${i + 1} of the design`, `لون ${i + 1} من التصميم`)])] : [];
  const slider = (label: string, value: number, min: number, max: number, step: number, set: (v: number) => void, centre?: { text: string; icon: JSX.Element }) => (
    <div className="cp-range">
      <div className="cp-range-h"><span>{label}</span>
        {centre && <button type="button" className={`chip ${Math.abs(value) < 0.01 ? 'on' : ''}`} aria-pressed={Math.abs(value) < 0.01} onClick={() => set(0)}>{centre.icon}{centre.text}</button>}</div>
      <input type="range" dir="ltr" aria-label={label} min={min} max={max} step={step} value={value} onChange={e => set(Number(e.target.value))} />
    </div>);

  const most = Math.max(2.5, fill * 1.3);
  const file = side && (
        <div className="cp-file">
          <div><b className="clamp1"><bdi>{side.file.name}</bdi></b>{side.same ? <small className="muted">{side.page > 1 ? t(`Page ${side.page} of the front file`, `الصفحة ${side.page} من ملف الوجه`) : t('Same file as the front', 'نفس ملف الوجه')}</small> : <UploadBar id={side.uploadId} compact />}</div>
          <button type="button" className="linkbtn" onClick={() => (side.same ? put(which, undefined) : input.current?.click())}>{t('Replace', 'استبدال')}</button>
        </div>
  );

  return (
    <div className="cp">
      {!byHand && need.some(k => sides[k]?.art) && <Visual kind="design">
        <Segmented label={t('Preview', 'المعاينة')} value={view} onChange={setView} options={[{ id: 'cut', label: t('Cut lines', 'خطوط القص') }, { id: 'final', label: t('Final shape', 'الشكل النهائي') }]} />
        <Stage design={side && art && !follows ? side : null} min={Math.min(0.2, fit / 2)} max={most} onEdit={p => patch(p)}>
        <div className={`cp-stage ${view} ${both ? 'pair' : ''} ${both && spec.w > spec.h * 1.2 ? 'stack' : ''}`}>
          {need.map(k => { const x = sides[k], name = k === 'front' ? t('Front', 'الوجه') : t('Back', 'الظهر'); return (
            <div key={k} className={`cp-piece ${both && k === which ? 'on' : ''}`} onPointerDown={() => { if (both) setOn(k); }}>
              {x?.art ? <View spec={k === 'back' ? fromBack(spec) : spec} side={x} final={view === 'final'} label={`${both ? `${name}: ` : ''}${view === 'final' ? sticker ? t('The sticker after cutting', 'الملصق بعد القص') : t('The card after cutting', 'البطاقة بعد القص') : t('Your design with the cut lines', 'تصميمك مع خطوط القص')}`}
                onMove={(dx, dy) => patch({ dx: snap(clamp(dx, spec.w / 2)), dy: snap(clamp(dy, spec.h / 2)) }, k)} /> : <Empty spec={k === 'back' ? fromBack(spec) : spec} final={view === 'final'} />}
              {both && <button type="button" className="cp-name" aria-pressed={k === which} onClick={() => setOn(k)}>{x?.art ? name : k === 'front' ? t('Upload the front', 'ارفع الوجه') : t('Upload the back', 'ارفع الظهر')}</button>}
            </div>); })}
        </div>
        </Stage>
        {side && art && !follows && <HandHint />}
        {view === 'final' && spec.hole && <p className="cp-note"><Info size={15} aria-hidden />{t('The string is not included with the card.', 'الكرت لا يشمل الحبل.')}</p>}
        {view === 'cut' && <ul className="cp-key"><li><i className="cut" />{t('Cut line', 'خط القص')}</li>{!own && <li><i className="safe" />{t('Keep text inside', 'حدود الأمان للنص')}</li>}<li><i className="off" />{t('Pale part is cut off', 'الجزء الباهت يُقص')}</li></ul>}
      </Visual>}
      {both && <Segmented label={t('Side of the card', 'جهة البطاقة')} value={which} onChange={setOn} options={[{ id: 'front', label: t('Front', 'الوجه'), hint: sides.front?.art ? '✓' : undefined }, { id: 'back', label: t('Back', 'الظهر'), hint: sides.back?.art ? '✓' : undefined }]} />}
      <input ref={input} type="file" hidden accept={TYPES.map(x => '.' + x).join(',')} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) choose(f); }} />
      {!side ? (
        <div className={`drop ${err ? 'bad' : ''}`} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) choose(f); }}>
          <Upload size={22} aria-hidden />
          <b>{which === 'back' ? t('Upload the back and see it on the card.', 'ارفع تصميم الظهر وشاهده على الشكل.') : t('Upload your design and see it on the shape before you order.', 'ارفع تصميمك وشاهده على الشكل قبل الطلب.')}</b>
          <button type="button" className="btn ghost sm" onClick={() => input.current?.click()}>{t('Choose file', 'اختر الملف')}</button>
          <small className="muted">{sticker ? t('PNG, JPG or PDF. For a custom shape: a clear or one-colour background.', 'PNG أو JPG أو PDF. للشكل الخاص: خلفية شفافة أو بلون واحد.') : t('PNG, JPG or PDF. Best: 300 DPI at the card’s size.', 'PNG أو JPG أو PDF. الأفضل: دقة 300 بمقاس البطاقة.')}</small>
          {which === 'back' && sides.front?.art && <button type="button" className="linkbtn" onClick={() => copyFront(1)}><Copy size={15} />{t('Use the front design on the back', 'استخدم تصميم الوجه للظهر')}</button>}
        </div>
      ) : (!art || byHand) && file}
      {err && <p className="field-err" role="alert"><AlertCircle size={14} />{err}</p>}
      {side?.error && <p className="field-err" role="alert"><AlertCircle size={14} />{t('We could not open this file. Export it as PDF or PNG and upload it again.', 'تعذّر فتح هذا الملف. صدّره بصيغة PDF أو PNG وارفعه مرة أخرى.')}</p>}
      {side && !art && !side.error && up?.status !== 'failed' && up?.status !== 'toobig' && <p className="muted small" role="status">{t('Preparing the preview…', 'جارٍ تجهيز المعاينة…')}</p>}

      {side && art && <>
        {byHand && <p className="cp-hand"><Info size={16} aria-hidden /><span>{t('We can’t draw the cut line here: the picture needs a clear background or one flat colour. Upload a PNG with a clear background to see it, or go on and our team will prepare the cut line from your file.', 'تعذّر رسم خط القص هنا لأن الصورة تحتاج خلفية شفافة أو بلون واحد. ارفع PNG بخلفية شفافة لتشاهده، أو أكمل الطلب وسيجهّز فريقنا خط القص حسب ملفك.')}</span></p>}
        {!byHand && <><Tools tools={[
          !follows && { id: 'size', label: t('Size', 'الحجم'), icon: <Maximize2 size={18} aria-hidden />, body: <><div className="cp-row">
            <button type="button" className={`chip ${near(side.zoom, fit, 0.005) && near(side.dx, 0) && near(side.dy, midY) ? 'on' : ''}`} onClick={() => patch({ zoom: fit, dx: 0, dy: midY })}>{t('Whole design', 'التصميم كامل')}</button>
            <button type="button" className={`chip ${near(side.zoom, fill, 0.005) && near(side.dx, 0) && near(side.dy, 0) ? 'on' : ''}`} onClick={() => patch({ zoom: fill, dx: 0, dy: 0 })}>{t('Fill the shape', 'املأ الشكل')}</button>
          </div>
          {slider(t('Design size', 'حجم التصميم'), side.zoom, Math.min(0.2, fit / 2), most, 0.005, zoom => patch({ zoom }))}
</> },
          !follows && { id: 'turn', label: t('Rotate', 'التدوير'), icon: <RotateCw size={18} aria-hidden />, body: <><Turn rot={side.rot} onTurn={rot => patch({ rot, ...(near(side.zoom, fit, 0.005) ? { zoom: fitZoom(spec, art.w, art.h, rot) } : near(side.zoom, fill, 0.005) ? { zoom: fillZoom(spec, art.w, art.h, rot) } : {}) })} /></> },
          !follows && { id: 'place', label: t('Position', 'المكان'), icon: <Move size={18} aria-hidden />, body: <>
          {slider(t('Left and right', 'يمين ويسار'), side.dx, -spec.w / 2, spec.w / 2, 0.25, dx => patch({ dx }), { text: t('Center', 'توسيط أفقي'), icon: <AlignCenterVertical size={16} aria-hidden /> })}
          {slider(t('Up and down', 'فوق وتحت'), side.dy, -spec.h / 2, spec.h / 2, 0.25, dy => patch({ dy }), { text: t('Middle', 'توسيط عمودي'), icon: <AlignCenterHorizontal size={16} aria-hidden /> })}</> },
          { id: 'colour', label: t('Colour', 'اللون'), icon: <Palette size={18} aria-hidden />, body: <>
          {follows && <p className="muted small">{t('The cut follows your drawing, 2 mm around it, at the size you entered.', 'خط القص يتبع رسمتك بمسافة 2 مم حولها، وبالمقاس الذي أدخلته.')}</p>}
          <div className="cp-bg" role="group" aria-label={t('Background colour around the design', 'لون الخلفية حول التصميم')}>
            <span>{t('Background colour around the design', 'لون الخلفية حول التصميم')}</span>
            <div className="cp-row">
              {dots.map(([v, c, l]) => <button key={v} type="button" className="cp-dot" aria-pressed={side.bg === v} aria-label={l} title={l} style={{ background: c }} onClick={() => patch({ bg: v })} />)}
              <label className={`cp-pick ${side.bg !== 'auto' && !art.edge.colours.includes(side.bg) ? 'on' : ''}`}><Palette size={16} aria-hidden /><span>{t('Pick a colour', 'اختيار لون')}</span><input type="color" value={bgOf(side, art)} onChange={e => patch({ bg: e.target.value })} /></label>
            </div>
            <small className="muted">{t('The circles are colours from your design.', 'الدوائر ألوان مأخوذة من تصميمك.')}</small>
            {art.clear && side.bg !== 'auto' && <label className="check"><input type="checkbox" checked={side.recolour} onChange={e => patch({ recolour: e.target.checked })} /><span>{t('Change the design’s own background too', 'غيّر لون خلفية التصميم نفسه أيضاً')}</span></label>}
          </div>
</> },
          { id: 'file', label: t('File', 'الملف'), icon: <FileUp size={18} aria-hidden />, body: <>{file}</> },
        ]} />
        <ul className="cp-checks">{checks.map((c, i) => <li key={i} className={c.k}>{c.k === 'ok' ? <Check size={16} aria-hidden /> : c.k === 'bad' ? <AlertCircle size={16} aria-hidden /> : <Info size={16} aria-hidden />}<span>{c.m}</span></li>)}</ul></>}
        {missing && <button type="button" className="btn ghost sm" onClick={() => setOn(missing)}>{missing === 'back' ? t('Next: the back', 'التالي: الظهر') : t('Next: the front', 'التالي: الوجه')}</button>}
        <label className="check-row cp-ok"><input type="checkbox" checked={ok} disabled={!can} onChange={e => setOk(e.target.checked)} /><span>{byHand ? t('Prepare the cut line from my file.', 'أوافق على أن يجهّز فريقكم خط القص حسب ملفي.') : both ? t('This is the final shape of the front and the back. Cut and print it like this.', 'هذا هو الشكل النهائي للوجه والظهر، وأوافق على القص والطباعة.') : t('This is the final shape. Cut and print it like this.', 'هذا هو الشكل النهائي، وأوافق على القص والطباعة.')}</span></label>
      </>}
    </div>
  );
}
