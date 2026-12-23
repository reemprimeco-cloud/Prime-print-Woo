import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { AlertCircle, AlignCenterHorizontal, AlignCenterVertical, Check, Info, Palette, Repeat, RotateCw, Upload } from 'lucide-react';
import { api } from '../shared/api';
import { useLang } from '../shared/i18n';
import { CARD_GOOD_DPI, CARD_MIN_DPI, toRgb, type FacePlan } from '../../../backend/src/print/cardDesign.ts';
import { BACK, BOX_CREASE, BOX_CUT, FRONT, LEFT, RIGHT, SLEEVE, TRAY, boxFill, boxFrame, boxPlace, boxSpots, boxStart, clipOf, inkBox, type BoxSide, type BoxTurn, type Ink } from '../../../backend/src/print/box.ts';
import { BOX_FLAT, BOX_LOOKS, boxLook, renderBox, sleeveSize, type BoxLook, type BoxView } from '../../../backend/src/print/box3d.ts';
import { TYPES, drop, extOf, read, type Art, type CardArt } from './CardPreview';
import { picture, pixels } from './PaperCupPreview';
import { limitLabel, UPLOAD_MAX_MB } from './uploadArtwork';
import { beginUpload, UploadBar, useUploads } from './uploads';
import { Segmented } from './ui';

type Design = { file: File; uploadId: string; art?: Art; ink: Ink; full?: HTMLImageElement; clear?: HTMLImageElement; asked?: boolean; error?: boolean; zoom: number; dx: number; dy: number; tile: boolean };
type Opened = Partial<Design>;
const LOCAL = ['png', 'jpg', 'jpeg'], SIDES: BoxSide[] = ['front', 'sides', 'back'], W = 800, H = 640, FK = 4, FX = 12, FY = 23, FW = 306, FH = 423;
const LOOK_OF: Record<BoxSide, BoxLook> = { front: 'open', sides: 'side1', back: 'back' };

async function open(side: BoxSide, turn: BoxTurn, src: string, real?: { w: number; h: number; vector: boolean; pages: number }): Promise<Opened> {
  const art = await read(src, real), full = await picture(art.url), k = 400 / Math.max(full.naturalWidth, full.naturalHeight);
  const ink = inkBox(pixels(full, Math.max(4, Math.round(full.naturalWidth * k)), Math.max(4, Math.round(full.naturalHeight * k))), art.edge);
  return { art, full, ink, clear: art.clear ? await picture(art.clear) : undefined, ...boxStart(side, turn, art.edge, art.w, art.h, ink) };
}

/** The square box: the logo on the front of the sleeve, a pattern on its two narrow sides, the contact details on its back, over one colour, and a plain tray. What is approved here is what the sheet is printed from. */
export default function BoxPreview({ onChange }: { onChange: (a: CardArt) => void }) {
  const { t } = useLang();
  const [all, setAll] = useState<Partial<Record<BoxSide, Design>>>({});
  const [on, setOn] = useState<BoxSide>('front');
  const [show, setShow] = useState<'box' | 'flat'>('box');
  const [turn, setTurn] = useState<BoxTurn>(0);
  const [bg, setBg] = useState<'auto' | string>('auto');
  const [tray, setTray] = useState<'auto' | string>('auto');
  const [look, setLook] = useState<BoxLook | ''>('open');
  const [view, setView] = useState<BoxView>(boxLook('open', 0));
  const [ok, setOk] = useState(false);
  const [err, setErr] = useState('');
  const input = useRef<HTMLInputElement>(null), box = useRef<HTMLCanvasElement>(null), flat = useRef<HTMLCanvasElement>(null), strip = useRef<HTMLCanvasElement | null>(null), small = useRef<HTMLCanvasElement | null>(null);
  const drag = useRef<{ x: number; y: number; az: number; el: number } | null>(null), slow = useRef(false), latest = useRef(all); latest.current = all;
  const get = useUploads(), d = all[on], art = d?.art, up = d && get(d.uploadId), front = all.front?.art;
  const paper = bg !== 'auto' ? bg : front ? front.edge.c : '#ffffff', inner = tray !== 'auto' ? tray : paper;
  useEffect(() => () => { for (const k of SIDES) drop(latest.current[k]?.art); }, []);
  const see = (l: BoxLook, tn = turn) => { setLook(l); setView(boxLook(l, tn)); };

  /** The design's own flat background goes when it is not the colour of the sleeve. */
  const cleared = useCallback((x: Design) => !!x.clear && x.art!.edge.c.toLowerCase() !== paper.toLowerCase(), [paper]);
  const planOf = useCallback((k: BoxSide, x: Design): FacePlan => {
    const b = boxPlace(k, turn, x.art!.w, x.art!.h, x.ink, x.zoom, x.dx, x.dy), r = (n: number) => Math.round(n * 1000) / 1000;
    return { x: r(b.x), y: r(b.y), w: r(b.w), h: r(b.h), bg: paper, ...(cleared(x) ? { strip: x.art!.edge.c } : {}), ...(x.tile ? { tile: true } : {}) };
  }, [turn, paper, cleared]);

  /** Only the file that is still chosen is changed: a slow one never lands on the one that replaced it. */
  const settle = useCallback((k: BoxSide, id: string, p: Partial<Design>) => setAll(s => { const x = s[k]; if (!x || x.uploadId !== id) { drop(p.art); return s; } return { ...s, [k]: { ...x, ...p } }; }), []);
  const put = (k: BoxSide, x: Design | undefined) => { setOk(false); setAll(s => { drop(s[k]?.art); const n = { ...s, [k]: x }; if (!x) delete n[k]; return n; }); };
  const choose = (f: File) => {
    const ext = extOf(f.name);
    if (!TYPES.includes(ext)) { setErr(t('We can’t show this type on the box. Use PNG, JPG or PDF, or choose “Upload it later”.', 'لا يمكن عرض هذا النوع على العلبة. استخدم PNG أو JPG أو PDF، أو اختر «أرفعه لاحقاً».')); return; }
    if (f.size > Math.min(60, UPLOAD_MAX_MB) * 1048576) { const l = UPLOAD_MAX_MB < 60 ? limitLabel() : '60 MB'; setErr(t(`The file is larger than ${l}. Choose “Upload it later”.`, `الملف أكبر من ${l}. اختر «أرفعه لاحقاً».`)); return; }
    setErr(''); const k = on, id = beginUpload(f); put(k, { file: f, uploadId: id, ink: { x: 0, y: 0, w: 1, h: 1 }, zoom: 1, dx: 0, dy: 0, tile: false }); see(LOOK_OF[k]);
    if (LOCAL.includes(ext)) { const u = URL.createObjectURL(f); void open(k, turn, u).then(a => settle(k, id, a)).catch(() => settle(k, id, { error: true })).finally(() => URL.revokeObjectURL(u)); }
  };
  // PDF, AI and TIFF: the server draws them once they are up, with the code that draws the print file
  useEffect(() => {
    for (const k of SIDES) {
      const x = all[k], u = x && get(x.uploadId); if (!x || x.art || x.asked || x.error || LOCAL.includes(extOf(x.file.name)) || u?.status !== 'done' || !u.key) continue;
      settle(k, x.uploadId, { asked: true });
      void api.post<{ w: number; h: number; vector: boolean; pages: number; image: string }>('/uploads/card-preview', { key: u.key, token: u.token })
        .then(async r => settle(k, x.uploadId, await open(k, turn, r.image, r))).catch(() => settle(k, x.uploadId, { error: true }));
    }
  });

  // the strip of the sleeve as it is printed; the box and the open template both take it from here
  const [drawn, setDrawn] = useState<{ data: Uint8ClampedArray; w: number; h: number } | null>(null);
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const s = sleeveSize(), c = (strip.current ??= document.createElement('canvas')); if (c.width !== s.w) { c.width = s.w; c.height = s.h; }
      const g = c.getContext('2d', { willReadFrequently: true })!; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = paper; g.fillRect(0, 0, s.w, s.h); g.imageSmoothingQuality = 'high';
      for (const k of SIDES) {
        const x = all[k]; if (!x?.art || !x.full) continue; const im = cleared(x) ? x.clear! : x.full, p = planOf(k, x);
        for (const { face, at } of boxSpots(k, turn, p)) {
          const { m } = boxFrame(face, turn), r = clipOf(face), F = BOX_FLAT; g.save(); g.setTransform(F, 0, 0, F, -SLEEVE.x * F, -SLEEVE.y * F); g.beginPath(); g.rect(r.x, r.y, r.w, r.h); g.clip();
          g.transform(...m); g.drawImage(im, at.x, at.y, at.w, at.h); g.restore();
        }
      }
      setDrawn({ data: g.getImageData(0, 0, s.w, s.h).data, w: s.w, h: s.h });
    });
    return () => cancelAnimationFrame(id);
  }, [all, paper, turn, planOf, cleared]);
  useEffect(() => {
    const c = box.current; if (!c || !drawn || show !== 'box') return;
    const draw = (w: number, h: number, fine: boolean) => {
      const g = c.getContext('2d')!, i = g.createImageData(w, h), t0 = performance.now(); renderBox({ view, sleeve: drawn, tray: inner, W: w, H: h, fine }, i.data); if (!fine) slow.current = (performance.now() - t0) * (W * H) / (w * h) > 260;
      if (w === W) { g.putImageData(i, 0, 0); return; }
      const s = (small.current ??= document.createElement('canvas')); s.width = w; s.height = h; s.getContext('2d')!.putImageData(i, 0, 0); g.imageSmoothingQuality = 'high'; g.drawImage(s, 0, 0, W, H);
    };
    const id = requestAnimationFrame(() => draw(W / 2, H / 2, false)), rest = window.setTimeout(() => draw(W, H, !slow.current), 170);   // quick while it turns, sharp once it rests
    return () => { cancelAnimationFrame(id); window.clearTimeout(rest); };
  }, [drawn, inner, view, show]);
  useEffect(() => {
    const c = flat.current; if (!c || !drawn || show !== 'flat') return;
    const g = c.getContext('2d')!; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.setTransform(FK, 0, 0, FK, -FX * FK, -FY * FK);
    const cut = new Path2D(BOX_CUT), crease = new Path2D(BOX_CREASE);
    g.globalAlpha = .35; g.drawImage(strip.current!, SLEEVE.x, SLEEVE.y, SLEEVE.w, SLEEVE.h); g.fillStyle = inner; g.fillRect(TRAY.x, TRAY.y, TRAY.w, TRAY.h); g.globalAlpha = 1;
    const line = [[[19.49, 44.74], [295.49, 44.74], [310.49, 47.74], [310.49, 147.74], [295.49, 150.74], [19.49, 150.74]], [[109.49, 177.13], [119.49, 177.13], [122.49, 167.13], [201.49, 167.13], [204.49, 177.13], [214.49, 177.13], [214.49, 217.13], [231.88, 229.74], [244.49, 247.13], [254.49, 257.13], [284.49, 257.13], [294.48, 260.13], [294.48, 339.13], [284.49, 342.13], [254.49, 342.13], [244.49, 352.13], [231.88, 369.52], [214.49, 382.13], [214.49, 422.13], [204.49, 422.13], [201.49, 432.13], [122.49, 432.13], [119.49, 422.13], [109.49, 422.13], [109.49, 382.13], [92.09, 369.52], [79.49, 352.13], [69.48, 342.13], [39.49, 342.13], [29.48, 339.13], [29.48, 260.13], [39.49, 257.13], [69.48, 257.13], [79.49, 247.13], [92.09, 229.74], [109.49, 217.13]]];
    line.forEach((p, n) => { g.save(); g.beginPath(); p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.clip(); if (n) { g.fillStyle = inner; g.fillRect(TRAY.x, TRAY.y, TRAY.w, TRAY.h); } else g.drawImage(strip.current!, SLEEVE.x, SLEEVE.y, SLEEVE.w, SLEEVE.h); g.restore(); });
    g.lineWidth = .7; g.strokeStyle = '#1583c7'; g.setLineDash([3, 2]); g.stroke(crease); g.setLineDash([]); g.strokeStyle = '#e0245e'; g.stroke(cut);
    const name = (x: number, y: number, s: string) => { g.font = '600 6.5px system-ui, sans-serif'; g.textAlign = 'center'; const w = g.measureText(s).width + 5; g.fillStyle = 'rgba(16,37,74,.86)'; g.beginPath(); g.roundRect(x - w / 2, y - 6.6, w, 9.4, 4.7); g.fill(); g.fillStyle = '#fff'; g.fillText(s, x, y); };
    for (const [p, l] of [[BACK, t('Back', 'الظهر')], [LEFT, t('Side', 'الجانب')], [FRONT, t('Front', 'الوجه')], [RIGHT, t('Side', 'الجانب')]] as const) name(p.x + p.w / 2, 34, l); name(162, 302, t('Inner tray', 'الدرج الداخلي'));
  }, [drawn, inner, show, t]);

  const turnBox = (e: PointerEvent<HTMLCanvasElement>) => {
    const f = drag.current; if (!f) return; const k = 260 / e.currentTarget.getBoundingClientRect().width;
    setLook(''); setView(v => ({ ...v, az: f.az - (e.clientX - f.x) * k, el: e.pointerType === 'mouse' ? Math.min(80, Math.max(10, f.el + (e.clientY - f.y) * k * .7)) : v.el }));
  };
  const box1 = d && art ? boxPlace(on, turn, art.w, art.h, d.ink, d.zoom, d.dx, d.dy) : null;
  const dpiOf = (k: BoxSide, x: Design) => (x.art!.vector ? null : Math.round(x.art!.w / (boxPlace(k, turn, x.art!.w, x.art!.h, x.ink, x.zoom).w / 25.4)));
  const used = SIDES.filter(k => all[k]), waiting = used.find(k => !all[k]!.art), low = used.find(k => all[k]!.art && (dpiOf(k, all[k]!) ?? 999) < CARD_MIN_DPI), can = !!front && !waiting && !low;
  const nameOf = (k: BoxSide) => (k === 'front' ? t('Front', 'الوجه') : k === 'sides' ? t('Sides', 'الجوانب') : t('Back', 'الظهر'));
  const error = !all.front ? t('Upload the design for the front of the box, or choose “Upload it later”.', 'ارفع تصميم وجه العلبة، أو اختر «أرفعه لاحقاً».') : waiting ? (all[waiting]!.error ? t(`The file for “${nameOf(waiting)}” could not be opened. Replace it to continue.`, `تعذّر فتح ملف «${nameOf(waiting)}». استبدله للمتابعة.`) : t('Wait for the design to show on the box.', 'انتظر ظهور التصميم على العلبة.'))
    : low ? t(`The picture on “${nameOf(low)}” is too small for this size and would print blurry. Make it smaller or upload a larger file.`, `صورة «${nameOf(low)}» صغيرة على هذا المقاس وستُطبع مشوشة. صغّر التصميم أو ارفع ملفاً أكبر.`) : ok ? '' : t('Look at the box, then tick the approval box.', 'راجع شكل العلبة ثم ضع علامة الموافقة.');
  useEffect(() => {
    const f = all.front, b = all.back, s = all.sides;
    onChange({ ready: can && ok, error, file: f?.file.name, uploadId: f?.uploadId, ...(b ? { back: { file: b.file.name, uploadId: b.uploadId } } : {}), ...(s ? { sides: { file: s.file.name, uploadId: s.uploadId } } : {}),
      ...(can && ok && f ? { design: { front: planOf('front', f), ...(b ? { back: planOf('back', b) } : {}), ...(s ? { sides: planOf('sides', s) } : {}), approved: true as const, tray: inner, turn } } : {}) });
  }, [all, ok, can, error, inner, turn, planOf]);   // eslint-disable-line react-hooks/exhaustive-deps

  const patch = (p: Partial<Design>) => { setOk(false); setAll(s => (s[on] ? { ...s, [on]: { ...s[on]!, ...p } } : s)); };
  const fills = useMemo(() => (art && d ? { face: boxFill(on, turn, 'face', art.w, art.h, d.ink), sleeve: boxFill(on, turn, 'sleeve', art.w, art.h, d.ink) } : null), [art, d?.ink, on, turn]);   // eslint-disable-line react-hooks/exhaustive-deps
  const near = (a: number, b: number) => Math.abs(a - b) < 0.02, at = (p: { zoom: number; dx: number; dy: number }, tile = false) => !!d && d.tile === tile && near(d.zoom, p.zoom) && near(d.dx, p.dx) && near(d.dy, p.dy), middle = { zoom: 1, dx: 0, dy: 0 };
  const flip = () => { const n: BoxTurn = turn ? 0 : 1; setOk(false); setTurn(n); see(look || 'open', n);   // a design that covers a face covers it again the other way round
    setAll(s => Object.fromEntries(SIDES.flatMap(k => { const x = s[k]; if (!x) return []; if (!x.art || k === 'sides') return [[k, x]]; const is = (['face', 'sleeve'] as const).find(w => { const f = boxFill(k, turn, w, x.art!.w, x.art!.h, x.ink); return near(f.zoom, x.zoom) && near(f.dx, x.dx) && near(f.dy, x.dy); }); return [[k, is ? { ...x, ...boxFill(k, n, is, x.art.w, x.art.h, x.ink) } : { ...x, dx: 0, dy: 0 }]]; }))); };
  const fr = boxFrame(on === 'sides' ? 'left' : on, turn), q = d && art ? dpiOf(on, d) : null;
  const slider = (label: string, value: number, min: number, max: number, step: number, set: (v: number) => void, end: JSX.Element) => (
    <div className="cp-range"><div className="cp-range-h"><span>{label}</span>{end}</div><input type="range" dir="ltr" aria-label={label} min={min} max={max} step={step} value={value} onChange={e => set(Number(e.target.value))} /></div>);
  const mid = (value: number, set: () => void, text: string, icon: JSX.Element) => <button type="button" className={`chip ${near(value, 0) ? 'on' : ''}`} aria-pressed={near(value, 0)} onClick={set}>{icon}{text}</button>;
  const cm = (mm: number) => (mm / 10).toFixed(1), found = [...new Set(SIDES.flatMap(k => { const e = all[k]?.art?.edge; return e ? [e.c, ...e.colours] : []; }))].slice(0, 6);
  const colours = (label: string, value: 'auto' | string, shown: string, auto: string, set: (v: string) => void) => (
    <div className="cp-bg" role="group" aria-label={label}><span>{label}</span><div className="cp-row">
      <button type="button" className={`chip ${value === 'auto' ? 'on' : ''}`} aria-pressed={value === 'auto'} onClick={() => { setOk(false); set('auto'); }}>{auto}</button>
      {found.map((x, i) => <button key={x} type="button" className="cp-dot" aria-pressed={value === x} aria-label={t(`Colour ${i + 1} of the design`, `لون ${i + 1} من التصميم`)} style={{ background: x }} onClick={() => { setOk(false); set(x); }} />)}
      <label className={`cp-pick ${value !== 'auto' && !found.includes(value) ? 'on' : ''}`}><Palette size={16} aria-hidden /><span>{t('Pick a colour', 'اختيار لون')}</span><input type="color" aria-label={label} value={shown} onChange={e => { setOk(false); set(e.target.value); }} /></label>
    </div></div>);
  const faint = d && art && cleared(d) && art.edge.colours.some(x => { const p = toRgb(paper); return Math.hypot(...toRgb(x).map((v, i) => v - p[i])) < 60; });
  const looks: Record<BoxLook, string> = { open: t('Open', 'مفتوحة'), front: t('Closed', 'مغلقة'), side1: t('Side 1', 'الجانب ١'), side2: t('Side 2', 'الجانب ٢'), back: t('Back', 'الظهر') };

  return (
    <div className="cp">
      <Segmented label={t('Preview', 'المعاينة')} value={show} onChange={setShow} options={[{ id: 'box', label: t('Finished box', 'العلبة 3D') }, { id: 'flat', label: t('Open template', 'القالب المفتوح') }]} />
      <div className="cp-stage box3" hidden={show !== 'box'}>
        <canvas ref={box} width={W} height={H} role="img" aria-label={t('The finished box with your design. Drag to turn it.', 'العلبة الجاهزة بتصميمك. اسحب لتدويرها.')}
          onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, az: view.az, el: view.el }; }} onPointerMove={turnBox} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} />
      </div>
      {show === 'box' && <div className="box3-looks" role="group" aria-label={t('View', 'زاوية العرض')}>{BOX_LOOKS.map(l => <button key={l} type="button" className={`chip ${look === l ? 'on' : ''}`} aria-pressed={look === l} onClick={() => see(l)}>{looks[l]}</button>)}<small className="muted"><RotateCw size={14} aria-hidden />{t('Drag the box to turn it', 'اسحب العلبة لتدويرها')}</small></div>}
      <div hidden={show !== 'flat'}><div className="cp-stage"><canvas ref={flat} className="box-flat" width={FW * FK} height={FH * FK} role="img" aria-label={t('The template laid open with your design, the cut lines and the folds', 'القالب مفتوحاً مع تصميمك وخطوط القص والطي')} /></div>
        <ul className="cp-key"><li><i className="cut" />{t('Cut line', 'خط القص')}</li><li><i className="fold" />{t('Fold', 'خط الطي')}</li><li><i className="off" />{t('Pale part is cut off', 'الجزء الباهت يُقص')}</li></ul></div>

      <Segmented label={t('Part of the sleeve', 'جزء الغلاف')} value={on} onChange={k => { setErr(''); setOn(k); see(LOOK_OF[k]); }} options={SIDES.map(k => ({ id: k, label: nameOf(k), hint: all[k]?.art ? '✓' : undefined }))} />
      <input ref={input} type="file" hidden accept={TYPES.map(x => '.' + x).join(',')} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) choose(f); }} />
      {!d ? (
        <div className={`drop ${err ? 'bad' : ''}`} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) choose(f); }}>
          <Upload size={22} aria-hidden />
          <b>{on === 'front' ? t('Upload your logo for the front of the sleeve.', 'ارفع شعارك لوجه الغلاف.') : on === 'sides' ? t('Upload a pattern for the two sides of the sleeve (optional)', 'ارفع نقشة لجانبي الغلاف (اختياري)') : t('Upload your contact details for the back of the sleeve (optional)', 'ارفع بيانات التواصل لظهر الغلاف (اختياري)')}</b>
          <button type="button" className="btn ghost sm" onClick={() => input.current?.click()}>{t('Choose file', 'اختر الملف')}</button>
          <small className="muted">{t('PDF, PNG or JPG. Best: PDF, or PNG with a clear background.', 'PDF أو PNG أو JPG. الأفضل: PDF، أو PNG بخلفية شفافة.')}</small>
        </div>
      ) : (
        <div className="cp-file"><div><b className="clamp1"><bdi>{d.file.name}</bdi></b><UploadBar id={d.uploadId} compact /></div>
          <button type="button" className="linkbtn" onClick={() => input.current?.click()}>{t('Replace', 'استبدال')}</button>
          <button type="button" className="linkbtn danger" onClick={() => put(on, undefined)}>{t('Remove', 'إزالة')}</button></div>
      )}
      {err && <p className="field-err" role="alert"><AlertCircle size={14} />{err}</p>}
      {d?.error && <p className="field-err" role="alert"><AlertCircle size={14} />{t('We could not open this file. Export it as PDF or PNG and upload it again.', 'تعذّر فتح هذا الملف. صدّره بصيغة PDF أو PNG وارفعه مرة أخرى.')}</p>}
      {d && !art && !d.error && up?.status !== 'failed' && up?.status !== 'toobig' && <p className="muted small" role="status">{t('Placing your design on the box…', 'جارٍ وضع تصميمك على العلبة…')}</p>}

      {d && art && box1 && fills && <div className="cp-tools">
        <div className="cp-row">
          <button type="button" className={`chip ${at(middle) ? 'on' : ''}`} aria-pressed={at(middle)} onClick={() => patch({ ...middle, tile: false })}>{t('In the middle', 'بالمنتصف')}</button>
          {on === 'sides' && <button type="button" className={`chip ${d.tile ? 'on' : ''}`} aria-pressed={d.tile} onClick={() => patch({ tile: !d.tile })}><Repeat size={16} aria-hidden />{t('Repeat the pattern', 'تكرار النقشة')}</button>}
          <button type="button" className={`chip ${at(fills.face) ? 'on' : ''}`} aria-pressed={at(fills.face)} onClick={() => patch({ ...fills.face, tile: false })}>{on === 'sides' ? t('Fill the side', 'املأ الجانب') : on === 'back' ? t('Fill the back', 'املأ الظهر') : t('Fill the front', 'املأ الوجه')}</button>
          {on === 'front' && <button type="button" className={`chip ${at(fills.sleeve) ? 'on' : ''}`} aria-pressed={at(fills.sleeve)} onClick={() => patch({ ...fills.sleeve, tile: false })}>{t('Cover the whole sleeve', 'غطِّ الغلاف بالكامل')}</button>}
        </div>
        {slider(t('Design size', 'حجم التصميم'), d.zoom, 0.25, Math.max(2.5, (on === 'front' ? fills.sleeve : fills.face).zoom * 1.3), 0.01, zoom => patch({ zoom }), <b className="num" dir="ltr">{cm(box1.w * d.ink.w)} × {cm(box1.h * d.ink.h)} cm</b>)}
        {slider(t('Left and right', 'يمين ويسار'), d.dx, -fr.w / 2, fr.w / 2, 0.25, dx => patch({ dx }), mid(d.dx, () => patch({ dx: 0 }), t('Center', 'توسيط أفقي'), <AlignCenterVertical size={16} aria-hidden />))}
        {slider(t('Up and down', 'فوق وتحت'), d.dy, -fr.h / 2, fr.h / 2, 0.25, dy => patch({ dy }), mid(d.dy, () => patch({ dy: 0 }), t('Middle', 'توسيط عمودي'), <AlignCenterHorizontal size={16} aria-hidden />))}
      </div>}
      {front && <div className="cp-tools">
        {colours(t('Colour of the sleeve', 'لون الغلاف'), bg, paper, t('From the design', 'من التصميم'), setBg)}
        {colours(t('Colour of the inner tray (plain)', 'لون الدرج الداخلي (سادة)'), tray, inner, t('Same as the sleeve', 'نفس لون الغلاف'), setTray)}
        <div className="cp-bg" role="group" aria-label={t('How the tray opens', 'اتجاه فتح الدرج')}><span>{t('How the tray opens', 'اتجاه فتح الدرج')}</span><div className="cp-row">
          {([0, 1] as const).map(n => <button key={n} type="button" className={`chip ${turn === n ? 'on' : ''}`} aria-pressed={turn === n} onClick={() => { if (turn !== n) flip(); }}>{n ? t('Below the design', 'من أسفل التصميم') : t('Beside the design', 'من جانب التصميم')}</button>)}
        </div></div>
      </div>}
      {d && art && <ul className="cp-checks">
        <li className={q == null ? 'ok' : q < CARD_MIN_DPI ? 'bad' : q < CARD_GOOD_DPI ? 'warn' : 'ok'}>{q != null && q < CARD_MIN_DPI ? <AlertCircle size={16} aria-hidden /> : q != null && q < CARD_GOOD_DPI ? <Info size={16} aria-hidden /> : <Check size={16} aria-hidden />}<span>{q == null ? t('PDF file: text and shapes print sharp. Pictures inside it print at their own quality.', 'ملف PDF: النصوص والأشكال تُطبع بوضوح، والصور داخله تُطبع بدقتها الأصلية.') : q < CARD_MIN_DPI ? t(`${q} DPI: it would print blurry. Make the design smaller or upload a larger file.`, `الدقة ${q} DPI وستُطبع الصورة مشوشة. صغّر التصميم أو ارفع ملفاً أكبر.`) : q < CARD_GOOD_DPI ? t(`${q} DPI: acceptable. 300 is best.`, `الدقة ${q} DPI، مقبولة. الأفضل 300.`) : t(`${q} DPI: sharp.`, `الدقة ${q} DPI، ممتازة.`)}</span></li>
        {faint && <li className="warn"><Info size={16} aria-hidden /><span>{t('The colour of the sleeve is close to a colour in the design, so part of it may disappear. Pick another colour.', 'لون الغلاف قريب من لون في التصميم، فقد يختفي جزء منه. اختر لوناً أبعد.')}</span></li>}
      </ul>}
      {front && <label className="check-row cp-ok"><input type="checkbox" checked={ok} disabled={!can} onChange={e => setOk(e.target.checked)} /><span>{t('This is the final shape of the box from every side. Print and cut it like this.', 'هذا هو الشكل النهائي للعلبة من كل الجهات، وأوافق على الطباعة والقص.')}</span></label>}
    </div>
  );
}
