import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { AlertCircle, AlignCenterHorizontal, AlignCenterVertical, Check, Info, Palette, Repeat, RotateCw, Upload, FileUp, Maximize2, Move } from 'lucide-react';
import { api } from '../shared/api';
import { useLang } from '../shared/i18n';
import { CARD_GOOD_DPI, CARD_MIN_DPI, spin, toRgb, type FacePlan } from '../../../backend/src/print/cardDesign.ts';
import { BOXES, boxFill, boxFrame, boxPlace, boxSpots, boxStart, clipOf, facesOf, sidesOf, inkBox, shareOut, type BoxFace, type BoxKind, type BoxModel, type BoxSide, type BoxTurn, type Ink } from '../../../backend/src/print/box.ts';
import { boxHit, flatOf, looksOf, boxLook, renderBox, sleeveSize, type BoxLook, type BoxView } from '../../../backend/src/print/box3d.ts';
import { TYPES, drop, extOf, read, type Art, type CardArt } from './CardPreview';
import { picture, pixels } from './PaperCupPreview';
import { limitLabel, UPLOAD_MAX_MB } from './uploadArtwork';
import { beginUpload, UploadBar, useUploads } from './uploads';
import { HandHint, Stage, Tools } from './Studio';
import { Turn } from './Turn';
import { Segmented } from './ui';

type Design = { file: File; uploadId: string; art?: Art; ink: Ink; full?: HTMLImageElement; clear?: HTMLImageElement; asked?: boolean; error?: boolean; zoom: number; dx: number; dy: number; /** turned clockwise, degrees */ rot: number; tile: boolean; /** one file shared out: the page and the part of it that this face takes */ page?: number; crop?: Ink; shared?: boolean };
type Opened = Partial<Design>;
const LOCAL = ['png', 'jpg', 'jpeg'], [W, H] = matchMedia('(min-width: 901px)').matches ? [1100, 880] : [800, 640];
const LOOK_OF: Record<BoxSide, BoxLook> = { base: 'open', front: 'open', sides: 'side1', back: 'back', top: 'front' };

async function open(M: BoxModel, side: BoxSide, turn: BoxTurn, src: string, real?: { w: number; h: number; vector: boolean; pages: number }): Promise<Opened> {
  const art = await read(src, real), full = await picture(art.url), k = 400 / Math.max(full.naturalWidth, full.naturalHeight);
  const ink = inkBox(pixels(full, Math.max(4, Math.round(full.naturalWidth * k)), Math.max(4, Math.round(full.naturalHeight * k))), art.edge);
  return { art, full, ink, clear: art.clear ? await picture(art.clear) : undefined, ...boxStart(M, side, turn, art.edge, art.w, art.h, ink) };
}

const WHOLE: Ink = { x: 0, y: 0, w: 1, h: 1 };
/** A part of an opened file as a design of its own. */
async function part(M: BoxModel, side: BoxSide, turn: BoxTurn, a: Opened, crop: Ink): Promise<Opened> {
  const i = a.full!, c = document.createElement('canvas'), W0 = i.naturalWidth, H0 = i.naturalHeight; c.width = Math.max(1, Math.round(W0 * crop.w)); c.height = Math.max(1, Math.round(H0 * crop.h));
  c.getContext('2d')!.drawImage(i, -Math.round(W0 * crop.x), -Math.round(H0 * crop.y)); const r = a.art!;
  return { ...await open(M, side, turn, c.toDataURL('image/png'), { w: r.w * crop.w, h: r.h * crop.h, vector: r.vector, pages: r.pages }), crop };
}

/** What the page says for a bag, and for a cube when that is different. By the words for the sliding boxes. */
const WORDS: Record<string, [[string, string], [string, string]?]> = {
  'Your file is on our template, so we put it on the box exactly as it is.': [['Your file is on our template, so we put it on the bag exactly as it is.', 'ملفك مرتب على قالبنا، فوضعناه على الكيس كما هو.'], ['Your file is on our template, so we put it on the box exactly as it is.', 'ملفك مرتب على قالبنا، فوضعناه على العلبة كما هو.']],
  'Your picture goes all round the sleeve. Add a logo or your contact details if you like.': [['Your picture goes all round the bag. Add a name or a logo if you like.', 'جعلنا صورتك تلف الكيس بالكامل. يمكنك إضافة اسم أو شعار.'], ['Your picture goes all round the box. Add a name or a logo if you like.', 'جعلنا صورتك تلف العلبة بالكامل. يمكنك إضافة اسم أو شعار.']],
  'We put your design on the front and its colour over the whole box. Add a pattern or your contact details if you like.': [['We put your design on the front and its colour over the whole bag. Add more to the other sides if you like.', 'وضعنا تصميمك على الوجه ولونه على الكيس كاملاً. يمكنك إضافة تصميم لباقي الجهات.']],
  'We can’t show this type on the box. Use PNG, JPG or PDF, or choose “Upload it later”.': [['We can’t show this type on the bag. Use PNG, JPG or PDF, or choose “Upload it later”.', 'لا يمكن عرض هذا النوع على الكيس. استخدم PNG أو JPG أو PDF، أو اختر «أرفعه لاحقاً».'], ['We can’t show this type on the box. Use PNG, JPG or PDF, or choose “Upload it later”.', 'لا يمكن عرض هذا النوع على العلبة. استخدم PNG أو JPG أو PDF، أو اختر «أرفعه لاحقاً».']],
  'Wait for the design to show on the box.': [['Wait for the design to show on the bag.', 'انتظر ظهور التصميم على الكيس.'], ['Wait for the design to show on the box.', 'انتظر ظهور التصميم على العلبة.']],
  'Look at the box, then tick the approval box.': [['Look at the bag, then tick the approval box.', 'راجع شكل الكيس ثم ضع علامة الموافقة.'], ['Look at the box, then tick the approval box.', 'راجع شكل العلبة ثم ضع علامة الموافقة.']],
  'Closed': [['Front', 'الوجه']],
  'We share it out over the box': [['We share it out over the bag', 'ونحن نوزّعه على الكيس'], ['We share it out over the box', 'ونحن نوزّعه على العلبة']],
  'Logo, pattern, details, background': [['Front, sides, back, background', 'الوجه، الجوانب، الظهر، الخلفية'], ['Front, lid, sides, back, background', 'الوجه، الغطاء، الجوانب، الظهر، الخلفية']],
  'Finished box': [['Finished bag', 'الكيس 3D'], ['Finished box', 'العلبة 3D']],
  'The finished box with your design. Drag to turn it.': [['The finished bag with your design. Drag to turn it.', 'الكيس الجاهز بتصميمك. اسحب لتدويره.'], ['The finished box with your design. Drag to turn it.', 'العلبة الجاهزة بتصميمك. اسحب لتدويرها.']],
  'Part of the sleeve': [['Part of the bag', 'جزء الكيس'], ['Part of the box', 'جزء العلبة']],
  'Upload a picture or a pattern for the whole sleeve (optional)': [['Upload a picture or a pattern for the whole bag (optional)', 'ارفع صورة أو نقشة خلفية للكيس كاملاً (اختياري)'], ['Upload a picture or a pattern for the whole box (optional)', 'ارفع صورة أو نقشة خلفية للعلبة كاملة (اختياري)']],
  'Upload your logo for the front of the sleeve.': [['Upload the design for the front of the bag.', 'ارفع تصميم وجه الكيس.'], ['Upload the design for the front of the box.', 'ارفع تصميم وجه العلبة.']],
  'Upload a pattern for the two sides of the sleeve (optional)': [['Upload a design for the two sides of the bag (optional)', 'ارفع تصميم جانبي الكيس (اختياري)'], ['Upload a design for the two sides of the box (optional)', 'ارفع تصميم جانبي العلبة (اختياري)']],
  'Upload your contact details for the back of the sleeve (optional)': [['Upload a design for the back of the bag (optional)', 'ارفع تصميم ظهر الكيس (اختياري)'], ['Upload a design for the back of the box (optional)', 'ارفع تصميم ظهر العلبة (اختياري)']],
  'Placing your design on the box…': [['Placing your design on the bag…', 'جارٍ وضع تصميمك على الكيس…'], ['Placing your design on the box…', 'جارٍ وضع تصميمك على العلبة…']],
  'Cover the whole sleeve': [['Cover the whole bag', 'غطِّ الكيس بالكامل'], ['Cover the whole box', 'غطِّ العلبة بالكامل']],
  'Colour of the sleeve': [['Colour of the bag', 'لون الكيس'], ['Colour of the box', 'لون العلبة']],
  'The colour of the sleeve is close to a colour in the design, so part of it may disappear. Pick another colour.': [['The colour of the bag is close to a colour in the design, so part of it may disappear. Pick another colour.', 'لون الكيس قريب من لون في التصميم، فقد يختفي جزء منه. اختر لوناً أبعد.'], ['The colour of the box is close to a colour in the design, so part of it may disappear. Pick another colour.', 'لون العلبة قريب من لون في التصميم، فقد يختفي جزء منه. اختر لوناً أبعد.']],
  'This is the final shape of the box from every side. Print and cut it like this.': [['This is the final shape of the bag from every side. Print and cut it like this.', 'هذا هو الشكل النهائي للكيس من كل الجهات، وأوافق على الطباعة والقص.'], ['This is the final shape of the box from every side. Print and cut it like this.', 'هذا هو الشكل النهائي للعلبة من كل الجهات، وأوافق على الطباعة والقص.']],
};
/** The sliding boxes: the logo on the front of the sleeve, a pattern on its two narrow sides, the contact details on its back, over one colour, and a plain tray. What is approved here is what the sheet is printed from. */
export default function BoxPreview({ kind, onChange }: { kind: BoxKind; onChange: (a: CardArt) => void }) {
  const { t: say } = useLang(), M = BOXES[kind], stands = M.stands, SIDES = sidesOf(M), flatAt = { k: 1220 / M.sheet.w, x: 0, y: M.sleeve.y - 15, w: M.sheet.w, h: M.tray.y + M.tray.h - M.sleeve.y + 19 };
  /** The bag has words of its own; everywhere else the box and its sleeve are named. */
  const t = useCallback((en: string, ar: string) => { const w = stands && (WORDS[en]?.[stands === 'bag' ? 0 : 1] ?? WORDS[en]?.[0]); return w ? say(w[0], w[1]) : say(en, ar); }, [say, stands]);
  const [all, setAll] = useState<Partial<Record<BoxSide, Design>>>({});
  const [on, setOn] = useState<BoxSide>('front');
  const [one, setOne] = useState(false);   // one file, shared out over the box by us
  const [said, setSaid] = useState('');
  const [show, setShow] = useState<'box' | 'flat'>('box');
  const [turn, setTurn] = useState<BoxTurn>(M.first ?? 0);
  const [bg, setBg] = useState<'auto' | string>('auto');
  const [tray, setTray] = useState<'auto' | string>('auto');
  const [look, setLook] = useState<BoxLook | ''>(stands ? 'front' : 'open');
  const [view, setView] = useState<BoxView>(boxLook('open', M.first ?? 0, stands));
  const [ok, setOk] = useState(false);
  const [err, setErr] = useState('');
  const input = useRef<HTMLInputElement>(null), box = useRef<HTMLCanvasElement>(null), flat = useRef<HTMLCanvasElement>(null), strip = useRef<HTMLCanvasElement | null>(null), small = useRef<HTMLCanvasElement | null>(null);
  const drag = useRef<{ x: number; y: number; az: number; el: number; grab?: { face: BoxFace; u: number; v: number; dx: number; dy: number } } | null>(null), slow = useRef(false), latest = useRef(all); latest.current = all;
  const get = useUploads(), d = all[on], art = d?.art, up = d && get(d.uploadId), front = all.front?.art, main = front ?? all.base?.art;
  const paper = bg !== 'auto' ? bg : main ? main.edge.c : '#ffffff', inner = tray !== 'auto' ? tray : all.base?.art ? all.base.art.edge.c : paper, over = !!all.base?.art;
  useEffect(() => () => { for (const k of SIDES) drop(latest.current[k]?.art); }, []);
  const see = (l: BoxLook, tn = turn) => { const k = stands && l === 'open' ? 'front' : l; setLook(k); setView(boxLook(k, tn, stands)); };

  /** The design's own flat background goes when it is not the colour of the sleeve. */
  const cleared = useCallback((x: Design) => !!x.clear && (over || x.art!.edge.c.toLowerCase() !== paper.toLowerCase()), [paper, over]);   // over a background picture it always goes
  const planOf = useCallback((k: BoxSide, x: Design): FacePlan => {
    const b = boxPlace(M, k, turn, x.art!.w, x.art!.h, x.ink, x.zoom, x.dx, x.dy, x.rot), r = (n: number) => Math.round(n * 1000) / 1000;
    return { x: r(b.x), y: r(b.y), w: r(b.w), h: r(b.h), bg: paper, ...(cleared(x) && k !== 'base' ? { strip: x.art!.edge.c } : {}), ...(x.tile ? { tile: true } : {}), ...(x.rot ? { rot: x.rot } : {}), ...((x.page ?? 1) > 1 ? { page: x.page } : {}), ...(x.crop && x.crop !== WHOLE && (x.crop.w < 1 || x.crop.h < 1) ? { crop: [x.crop.x, x.crop.y, x.crop.w, x.crop.h].map(v => Math.round(v * 1e5) / 1e5) as [number, number, number, number] } : {}) };
  }, [turn, paper, cleared]);

  /** Only the file that is still chosen is changed: a slow one never lands on the one that replaced it. */
  const settle = useCallback((k: BoxSide, id: string, p: Partial<Design>) => setAll(s => { const x = s[k]; if (!x || x.uploadId !== id) { drop(p.art); return s; } return { ...s, [k]: { ...x, ...p } }; }), []);
  const put = (k: BoxSide, x: Design | undefined) => { setOk(false); setAll(s => { drop(s[k]?.art); const n = { ...s, [k]: x }; if (!x) delete n[k]; return n; }); };
  /** One file for the whole box: its pages, or its parts, each to the face they are for. */
  const share = async (f: File, id: string, src: string, real?: { w: number; h: number; vector: boolean; pages: number }, page?: (n: number) => Promise<Opened>) => {
    try {
      const a = await open(M, 'front', turn, src, real), base = { file: f, uploadId: id, zoom: 1, dx: 0, dy: 0, rot: 0, tile: false, ink: WHOLE }, next: Partial<Record<BoxSide, Design>> = {}; let kind: string, inside: string | undefined;
      if (page && (real?.pages ?? 1) > 1) { kind = 'pages'; next.front = { ...base, ...a }; next.back = { ...base, ...await page(2), page: 2 }; if (real!.pages > 2) next.sides = { ...base, ...await page(3), page: 3 }; }
      else {
        const k = 480 / Math.max(a.full!.naturalWidth, a.full!.naturalHeight), px = pixels(a.full!, Math.max(8, Math.round(a.full!.naturalWidth * k)), Math.max(8, Math.round(a.full!.naturalHeight * k))), s = shareOut(M, px, a.art!.edge); kind = s.kind; inside = s.tray;
        for (const p of s.parts) next[p.side] = { ...base, ...await part(M, p.side, turn, a, p.crop) };
      }
      if (latest.current.front?.uploadId !== id) { for (const k of SIDES) drop(next[k]?.art); return; }
      setAll(next); if (inside) setTray(inside); setOn(next.front ? 'front' : 'base');
      setSaid({
        sheet: t('Your file is on our template, so we put it on the box exactly as it is.', 'ملفك مرتب على قالبنا، فوضعناه على العلبة كما هو.'),
        strip: t('Your file has the shape of the sleeve, so it covers all of it.', 'ملفك بمقاس الغلاف، فجعلناه يغطيه بالكامل.'),
        photo: t('Your picture goes all round the sleeve. Add a logo or your contact details if you like.', 'جعلنا صورتك تلف الغلاف بالكامل. يمكنك إضافة شعار أو بيانات التواصل.'),
        split: t('We put the logo on the front and the details below it on the back. Move or change any part.', 'وضعنا الشعار على الوجه، والبيانات التي أسفله على الظهر. يمكنك تعديل أي جزء.'),
        pages: t('We put page 1 on the front, page 2 on the back, and page 3, if there is one, on the sides.', 'وضعنا الصفحة ١ على الوجه، والصفحة ٢ على الظهر، والصفحة ٣ إن وجدت على الجوانب.'),
        logo: t('We put your design on the front and its colour over the whole box. Add a pattern or your contact details if you like.', 'وضعنا تصميمك على الوجه ولونه على العلبة كاملة. يمكنك إضافة نقشة أو بيانات التواصل.'),
      }[kind] ?? '');
    } catch { settle('front', id, { error: true }); }
  };
  const choose = (f: File) => {
    const ext = extOf(f.name);
    if (!TYPES.includes(ext)) { setErr(t('We can’t show this type on the box. Use PNG, JPG or PDF, or choose “Upload it later”.', 'لا يمكن عرض هذا النوع على العلبة. استخدم PNG أو JPG أو PDF، أو اختر «أرفعه لاحقاً».')); return; }
    if (f.size > Math.min(60, UPLOAD_MAX_MB) * 1048576) { const l = UPLOAD_MAX_MB < 60 ? limitLabel() : '60 MB'; setErr(t(`The file is larger than ${l}. Choose “Upload it later”.`, `الملف أكبر من ${l}. اختر «أرفعه لاحقاً».`)); return; }
    setErr(''); setSaid(''); const id = beginUpload(f);
    if (one && (!used.length || d?.shared || d?.uploadId === all.front?.uploadId && on === 'front')) { setOk(false); setAll(s => { for (const k of SIDES) drop(s[k]?.art); return { front: { file: f, uploadId: id, ink: WHOLE, zoom: 1, dx: 0, dy: 0, rot: 0, tile: false, shared: true } }; }); setBg('auto'); setTray('auto'); setOn('front'); see('open'); if (LOCAL.includes(ext)) { const u = URL.createObjectURL(f); void share(f, id, u).finally(() => URL.revokeObjectURL(u)); } return; }
    const k = on; put(k, { file: f, uploadId: id, ink: { x: 0, y: 0, w: 1, h: 1 }, zoom: 1, dx: 0, dy: 0, rot: 0, tile: false }); see(LOOK_OF[k]);
    if (LOCAL.includes(ext)) { const u = URL.createObjectURL(f); void open(M, k, turn, u).then(a => settle(k, id, a)).catch(() => settle(k, id, { error: true })).finally(() => URL.revokeObjectURL(u)); }
  };
  // PDF, AI and TIFF: the server draws them once they are up, with the code that draws the print file
  useEffect(() => {
    for (const k of SIDES) {
      const x = all[k], u = x && get(x.uploadId); if (!x || x.art || x.asked || x.error || LOCAL.includes(extOf(x.file.name)) || u?.status !== 'done' || !u.key) continue;
      settle(k, x.uploadId, { asked: true });
      if (x.shared) { type R = { w: number; h: number; vector: boolean; pages: number; image: string }; const ask = (page: number) => api.post<R>('/uploads/card-preview', { key: u.key, token: u.token, page }); void ask(1).then(r => share(x.file, x.uploadId, r.image, r, async n => { const q = await ask(n); return open(M, n === 2 ? 'back' : 'sides', turn, q.image, q); })).catch(() => settle(k, x.uploadId, { error: true })); continue; }
      void api.post<{ w: number; h: number; vector: boolean; pages: number; image: string }>('/uploads/card-preview', { key: u.key, token: u.token })
        .then(async r => settle(k, x.uploadId, await open(M, k, turn, r.image, r))).catch(() => settle(k, x.uploadId, { error: true }));
    }
  });

  // the strip of the sleeve as it is printed; the box and the open template both take it from here
  const [drawn, setDrawn] = useState<{ data: Uint8ClampedArray; w: number; h: number } | null>(null);
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const s = sleeveSize(M), c = (strip.current ??= document.createElement('canvas')); if (c.width !== s.w) { c.width = s.w; c.height = s.h; }
      const g = c.getContext('2d', { willReadFrequently: true })!; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = paper; g.fillRect(0, 0, s.w, s.h); g.imageSmoothingQuality = 'high';
      for (const k of SIDES) {
        const x = all[k]; if (!x?.art || !x.full) continue; const im = cleared(x) && k !== 'base' ? x.clear! : x.full, p = planOf(k, x);
        for (const { face, at } of boxSpots(M, k, turn, p)) {
          const { m } = boxFrame(M, face, turn), r = clipOf(M, face), F = flatOf(M); g.save(); g.setTransform(F, 0, 0, F, -M.sleeve.x * F, -M.sleeve.y * F); g.beginPath(); g.rect(r.x, r.y, r.w, r.h); g.clip();
          g.transform(...m); g.translate(at.x + at.w / 2, at.y + at.h / 2); g.rotate(x.rot * Math.PI / 180); g.drawImage(im, -at.w / 2, -at.h / 2, at.w, at.h); g.restore();
        }
      }
      setDrawn({ data: g.getImageData(0, 0, s.w, s.h).data, w: s.w, h: s.h });
    });
    return () => cancelAnimationFrame(id);
  }, [all, paper, turn, planOf, cleared]);
  useEffect(() => {
    const c = box.current; if (!c || !drawn || show !== 'box') return;
    const draw = (w: number, h: number, fine: boolean) => {
      const g = c.getContext('2d')!, i = g.createImageData(w, h), t0 = performance.now(); renderBox(M, { view, sleeve: drawn, tray: inner, W: w, H: h, fine }, i.data); if (!fine) slow.current = (performance.now() - t0) * (W * H) / (w * h) > 260;
      if (w === W) { g.putImageData(i, 0, 0); return; }
      const s = (small.current ??= document.createElement('canvas')); s.width = w; s.height = h; s.getContext('2d')!.putImageData(i, 0, 0); g.imageSmoothingQuality = 'high'; g.drawImage(s, 0, 0, W, H);
    };
    const id = requestAnimationFrame(() => draw(W / 2, H / 2, false)), rest = window.setTimeout(() => draw(W, H, !slow.current), 170);   // quick while it turns, sharp once it rests
    return () => { cancelAnimationFrame(id); window.clearTimeout(rest); };
  }, [drawn, inner, view, show]);
  useEffect(() => {
    const c = flat.current; if (!c || !drawn || show !== 'flat') return;
    const g = c.getContext('2d')!, { k, x, y } = flatAt, S = M.sleeve, T = M.tray, u = M.sheet.w / 330; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.setTransform(k, 0, 0, k, -x * k, -y * k);
    const sleeve = () => g.drawImage(strip.current!, S.x, S.y, S.w, S.h), tint = () => { g.fillStyle = inner; if (M.trayShape) g.fill(new Path2D(M.trayShape)); else g.fillRect(T.x, T.y, T.w, T.h); };
    if (M.region) g.save(), g.clip(new Path2D(M.region));
    g.globalAlpha = .35; sleeve(); tint(); g.globalAlpha = 1;
    if (M.region) { sleeve(); g.restore(); } else { g.save(); g.clip(new Path2D(M.pieces.sleeve)); sleeve(); g.restore(); } g.save(); g.clip(new Path2D(M.pieces.tray)); tint(); g.restore();
    g.lineWidth = .7 * u; g.strokeStyle = '#1583c7'; g.setLineDash([3, 2]); g.stroke(new Path2D(M.crease)); g.setLineDash([]); g.strokeStyle = '#e0245e'; g.stroke(new Path2D(M.cut));
    const name = (cx: number, cy: number, l: string) => { g.font = '600 6.5px system-ui, sans-serif'; g.textAlign = 'center'; const w = g.measureText(l).width + 5; g.fillStyle = 'rgba(16,37,74,.86)'; g.beginPath(); g.roundRect(cx - w / 2, cy - 6.6, w, 9.4, 4.7); g.fill(); g.fillStyle = '#fff'; g.fillText(l, cx, cy); };
    for (const [p, l] of [[M.back, t('Back', 'الظهر')], [M.left, t('Side', 'الجانب')], [M.front, t('Front', 'الوجه')], [M.right, t('Side', 'الجانب')]] as const) name(p.x + p.w / 2, stands ? p.y + p.h + 14 : S.y - 4, l); if (M.lid) name(M.lid.x + M.lid.w / 2, M.lid.y + M.lid.h / 2, t('Lid', 'الغطاء')); if (!stands) name(M.trayAt[0], M.trayAt[1], t('Inner tray', 'الدرج الداخلي'));
  }, [drawn, inner, show, t, M]);   // eslint-disable-line react-hooks/exhaustive-deps

  /** Where the finger or the mouse is, in the frame of the part being edited: mm from its corner. */
  const under = (e: PointerEvent<HTMLCanvasElement>, only?: BoxFace) => {
    const r = e.currentTarget.getBoundingClientRect(), p = boxHit(M, view, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height); if (!p) return null;
    const face = only ?? facesOf(on).find(f => { const c = clipOf(M, f); return p.x >= c.x && p.x <= c.x + c.w && p.y >= c.y && p.y <= c.y + c.h; }); if (!face) return null;
    const { m } = boxFrame(M, face, turn); return { face, u: m[0] * (p.x - m[4]) + m[1] * (p.y - m[5]), v: m[2] * (p.x - m[4]) + m[3] * (p.y - m[5]) };
  };
  const press = (e: PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId); const h = d?.art ? under(e) : null, pad = e.pointerType === 'mouse' ? 1 : 5;
    const grab = h && on !== 'base' && boxSpots(M, on, turn, planOf(on, d!)).some(({ face, at: s }) => { if (face !== h.face) return false; const k = d!.tile ? WHOLE : d!.ink, [a, b] = spin(h.u - s.x - s.w / 2, h.v - s.y - s.h / 2, -d!.rot), x = a / s.w + .5, y = b / s.h + .5; return x >= k.x - pad / s.w && x <= k.x + k.w + pad / s.w && y >= k.y - pad / s.h && y <= k.y + k.h + pad / s.h; });
    drag.current = { x: e.clientX, y: e.clientY, az: view.az, el: view.el, ...(grab ? { grab: { ...h, dx: d!.dx, dy: d!.dy } } : {}) };
  };
  const turnBox = (e: PointerEvent<HTMLCanvasElement>) => {
    const f = drag.current; if (!f) return;
    if (f.grab) { const h = under(e, f.grab.face); if (h) { const fr0 = boxFrame(M, f.grab.face, turn), c = (n: number, m: number) => { const k = Math.min(m, Math.max(-m, n)); return Math.abs(k) < 0.8 ? 0 : Math.round(k * 4) / 4; }; patch({ dx: c(f.grab.dx + h.u - f.grab.u, fr0.w / 2), dy: c(f.grab.dy + h.v - f.grab.v, fr0.h / 2) }); } return; }
    const k = 260 / e.currentTarget.getBoundingClientRect().width; setLook(''); setView(v => ({ ...v, az: f.az - (e.clientX - f.x) * k, el: Math.min(80, Math.max(10, f.el + (e.clientY - f.y) * k * .7)) }));
  };
  const box1 = d && art ? boxPlace(M, on, turn, art.w, art.h, d.ink, d.zoom, d.dx, d.dy, d.rot) : null;
  const dpiOf = (k: BoxSide, x: Design) => (x.art!.vector ? null : Math.round(x.art!.w / (boxPlace(M, k, turn, x.art!.w, x.art!.h, x.ink, x.zoom).w / 25.4)));
  const used = SIDES.filter(k => all[k]), waiting = used.find(k => !all[k]!.art), low = used.find(k => all[k]!.art && (dpiOf(k, all[k]!) ?? 999) < CARD_MIN_DPI), can = !!main && !waiting && !low;
  const nameOf = (k: BoxSide) => (k === 'base' ? t('Background', 'الخلفية') : k === 'front' ? t('Front', 'الوجه') : k === 'top' ? t('Lid', 'الغطاء') : k === 'sides' ? t('Sides', 'الجوانب') : t('Back', 'الظهر'));
  const error = !all.front && !all.base ? t('Upload your logo or design, or choose “Upload it later”.', 'ارفع شعارك أو تصميمك، أو اختر «أرفعه لاحقاً».') : waiting ? (all[waiting]!.error ? t(`The file for “${nameOf(waiting)}” could not be opened. Replace it to continue.`, `تعذّر فتح ملف «${nameOf(waiting)}». استبدله للمتابعة.`) : t('Wait for the design to show on the box.', 'انتظر ظهور التصميم على العلبة.'))
    : low ? t(`The picture on “${nameOf(low)}” is too small for this size and would print blurry. Make it smaller or upload a larger file.`, `صورة «${nameOf(low)}» صغيرة على هذا المقاس وستُطبع مشوشة. صغّر التصميم أو ارفع ملفاً أكبر.`) : ok ? '' : t('Look at the box, then tick the approval box.', 'راجع شكل العلبة ثم ضع علامة الموافقة.');
  useEffect(() => {
    const lead: BoxSide = all.front ? 'front' : 'base', f = all[lead], rest = SIDES.filter(k => k !== lead && all[k]), own = rest.filter(k => all[k]!.uploadId !== f?.uploadId);
    onChange({ ready: can && ok, error, file: f?.file.name, uploadId: f?.uploadId, ...Object.fromEntries(own.map(k => [k, { file: all[k]!.file.name, uploadId: all[k]!.uploadId }])),
      ...(can && ok && f ? { design: { front: { ...planOf(lead, f), ...(lead === 'base' ? { flat: true } : {}) }, ...Object.fromEntries(rest.map(k => [k, { ...planOf(k, all[k]!), ...(own.includes(k) ? {} : { same: true }) }])), approved: true as const, tray: inner, turn } } : {}) });
  }, [all, ok, can, error, inner, turn, planOf]);   // eslint-disable-line react-hooks/exhaustive-deps

  const patch = (p: Partial<Design>) => { setOk(false); setAll(s => (s[on] ? { ...s, [on]: { ...s[on]!, ...p } } : s)); };
  const fills = useMemo(() => (art && d ? { face: boxFill(M, on, turn, 'face', art.w, art.h, d.ink, d.rot), sleeve: boxFill(M, on, turn, 'sleeve', art.w, art.h, d.ink, d.rot) } : null), [art, d?.ink, d?.rot, on, turn]);   // eslint-disable-line react-hooks/exhaustive-deps
  const near = (a: number, b: number) => Math.abs(a - b) < 0.02, at = (p: { zoom: number; dx: number; dy: number }, tile = false) => !!d && d.tile === tile && near(d.zoom, p.zoom) && near(d.dx, p.dx) && near(d.dy, p.dy), middle = { zoom: 1, dx: 0, dy: 0 };
  const flip = () => { const n: BoxTurn = turn ? 0 : 1; setOk(false); setTurn(n); see(look || 'open', n);   // a design that covers a face covers it again the other way round
    setAll(s => Object.fromEntries(SIDES.flatMap(k => { const x = s[k]; if (!x) return []; if (!x.art || k === 'sides' || k === 'base') return [[k, x]]; const is = (['face', 'sleeve'] as const).find(w => { const f = boxFill(M, k, turn, w, x.art!.w, x.art!.h, x.ink, x.rot); return near(f.zoom, x.zoom) && near(f.dx, x.dx) && near(f.dy, x.dy); }); return [[k, is ? { ...x, ...boxFill(M, k, n, is, x.art.w, x.art.h, x.ink, x.rot) } : { ...x, dx: 0, dy: 0 }]]; }))); };
  const fr = boxFrame(M, on === 'sides' ? 'left' : on === 'base' ? 'whole' : on, turn), q = d && art ? dpiOf(on, d) : null;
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

  const most = fills ? Math.max(2.5, (on === 'front' ? fills.sleeve : fills.face).zoom * 1.3) : 2.5;
  const [fw, fh] = [fr.w, fr.h].map(v => String(Math.round(v) / 10)), sizeText = `${on === 'base' ? t('Size of the whole sheet', 'مقاس الورقة كاملة') : say(`Size of ${on === 'front' ? 'the front' : on === 'back' ? 'the back' : on === 'top' ? 'the lid' : 'the side'}`, on === 'front' ? 'مقاس الوجه' : on === 'back' ? 'مقاس الظهر' : on === 'top' ? 'مقاس الغطاء' : 'مقاس الجانب')}: ${say(`${fw} × ${fh} cm (width × height)`, `\u2066${fw} × ${fh}\u2069 سم (العرض × الارتفاع)`)}`;
  const how = used.length === 0 && (
      <div className="cp-row box-how" role="radiogroup" aria-label={t('How will you send the design?', 'كيف سترسل التصميم؟')}>
        {([false, true] as const).map(v => <button key={String(v)} type="button" role="radio" aria-checked={one === v} className={one === v ? 'on' : ''} onClick={() => { setOne(v); setErr(''); }}><b>{v ? t('One file', 'ملف واحد') : t('A file for each part', 'ملف لكل جزء')}</b><small>{v ? t('We share it out over the box', 'ونحن نوزّعه على العلبة') : t('Logo, pattern, details, background', 'شعار، نقشة، بيانات تواصل، خلفية')}</small></button>)}
      </div>
      );
  const file = d && (
        <div className="cp-file"><div><b className="clamp1"><bdi>{d.file.name}</bdi></b><UploadBar id={d.uploadId} compact /></div>
          <button type="button" className="linkbtn" onClick={() => input.current?.click()}>{t('Replace', 'استبدال')}</button>
          <button type="button" className="linkbtn danger" onClick={() => put(on, undefined)}>{t('Remove', 'إزالة')}</button></div>
  );

  return (
    <div className="cp">
      {how}
      <div className="cp-top">
      <Segmented label={t('Preview', 'المعاينة')} value={show} onChange={setShow} options={[{ id: 'box', label: t('Finished box', 'العلبة 3D') }, { id: 'flat', label: t('Open template', 'القالب المفتوح') }]} />
      {show === 'box' && <div className="box3-looks" role="group" aria-label={t('View', 'زاوية العرض')}>{looksOf(M).map(l => <button key={l} type="button" className={`chip ${look === l ? 'on' : ''}`} aria-pressed={look === l} onClick={() => see(l)}>{looks[l]}</button>)}</div>}
      </div>
      <Stage design={d && art ? d : null} min={0.25} max={most} onEdit={p => patch(p)}>
        <div className="cp-stage box3" hidden={show !== 'box'}>
          <canvas ref={box} width={W} height={H} role="img" aria-label={t('The finished box with your design. Drag to turn it.', 'العلبة الجاهزة بتصميمك. اسحب لتدويرها.')}
            onPointerDown={press} onPointerMove={turnBox} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} />
        </div>
        <div className="cp-stage" hidden={show !== 'flat'}><canvas ref={flat} className="box-flat" width={Math.round(flatAt.w * flatAt.k)} height={Math.round(flatAt.h * flatAt.k)} role="img" aria-label={t('The template laid open with your design, the cut lines and the folds', 'القالب مفتوحاً مع تصميمك وخطوط القص والطي')} /></div>
      </Stage>
      {show === 'flat' ? <ul className="cp-key"><li><i className="cut" />{t('Cut line', 'خط القص')}</li><li><i className="fold" />{t('Fold', 'خط الطي')}</li><li><i className="off" />{t('Pale part is cut off', 'الجزء الباهت يُقص')}</li></ul> : d && art && <HandHint box={stands === 'bag' ? 'bag' : true} />}
      {(!one || used.length > 0) && <Segmented label={t('Part of the sleeve', 'جزء الغلاف')} value={on} onChange={k => { setErr(''); setOn(k); see(LOOK_OF[k]); }} options={SIDES.map(k => ({ id: k, label: nameOf(k), hint: all[k]?.art ? '✓' : undefined }))} />}
      {said && <p className="cp-note" role="status"><Check size={16} aria-hidden />{said}</p>}
      <input ref={input} type="file" hidden accept={TYPES.map(x => '.' + x).join(',')} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) choose(f); }} />
      {!d ? (
        <div className={`drop ${err ? 'bad' : ''}`} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) choose(f); }}>
          <Upload size={22} aria-hidden />
          <b>{one && !used.length ? t('Upload the whole design in one file. Put it on our template, or send the logo and the details together.', 'ارفع التصميم كاملاً في ملف واحد، مرتباً على قالبنا، أو الشعار والبيانات معاً.') : on === 'base' ? t('Upload a picture or a pattern for the whole sleeve (optional)', 'ارفع صورة أو نقشة خلفية للغلاف كاملاً (اختياري)') : on === 'front' ? t('Upload your logo for the front of the sleeve.', 'ارفع شعارك لوجه الغلاف.') : on === 'top' ? t('Upload a name or a design for the lid (optional)', 'ارفع اسماً أو تصميماً للغطاء (اختياري)') : on === 'sides' ? t('Upload a pattern for the two sides of the sleeve (optional)', 'ارفع نقشة لجانبي الغلاف (اختياري)') : t('Upload your contact details for the back of the sleeve (optional)', 'ارفع بيانات التواصل لظهر الغلاف (اختياري)')}</b>
          <button type="button" className="btn ghost sm" onClick={() => input.current?.click()}>{t('Choose file', 'اختر الملف')}</button>
          <small className="muted">{t('PDF, PNG or JPG. Best: PDF, or PNG with a clear background.', 'PDF أو PNG أو JPG. الأفضل: PDF، أو PNG بخلفية شفافة.')}</small>
          <small className="cp-size">{sizeText}</small>
        </div>
      ) : !art && file}
      {err && <p className="field-err" role="alert"><AlertCircle size={14} />{err}</p>}
      {d?.error && <p className="field-err" role="alert"><AlertCircle size={14} />{t('We could not open this file. Export it as PDF or PNG and upload it again.', 'تعذّر فتح هذا الملف. صدّره بصيغة PDF أو PNG وارفعه مرة أخرى.')}</p>}
      {d && !art && !d.error && up?.status !== 'failed' && up?.status !== 'toobig' && <p className="muted small" role="status">{t('Placing your design on the box…', 'جارٍ وضع تصميمك على العلبة…')}</p>}


      {d && art && box1 && fills && <Tools tools={[
        { id: 'size', label: t('Size', 'الحجم'), icon: <Maximize2 size={18} aria-hidden />, body: <>
        <div className="cp-row">
          <button type="button" hidden={on === 'base'} className={`chip ${at(middle) ? 'on' : ''}`} aria-pressed={at(middle)} onClick={() => patch({ ...middle, tile: false })}>{t('In the middle', 'بالمنتصف')}</button>
          {on === 'sides' && !stands && <button type="button" className={`chip ${d.tile ? 'on' : ''}`} aria-pressed={d.tile} onClick={() => patch({ tile: !d.tile })}><Repeat size={16} aria-hidden />{t('Repeat the pattern', 'تكرار النقشة')}</button>}
          <button type="button" className={`chip ${at(fills.face) ? 'on' : ''}`} aria-pressed={at(fills.face)} onClick={() => patch({ ...fills.face, tile: false })}>{on === 'sides' ? t('Fill the side', 'املأ الجانب') : on === 'back' ? t('Fill the back', 'املأ الظهر') : on === 'base' ? t('Cover the whole sleeve', 'غطِّ الغلاف بالكامل') : on === 'top' ? t('Fill the lid', 'املأ الغطاء') : t('Fill the front', 'املأ الوجه')}</button>
          {on === 'front' && <button type="button" className={`chip ${at(fills.sleeve) ? 'on' : ''}`} aria-pressed={at(fills.sleeve)} onClick={() => patch({ ...fills.sleeve, tile: false })}>{t('Cover the whole sleeve', 'غطِّ الغلاف بالكامل')}</button>}
        </div>
        {slider(t('Design size', 'حجم التصميم'), d.zoom, 0.25, most, 0.01, zoom => patch({ zoom }), <b className="num" dir="ltr">{cm(box1.w * d.ink.w)} × {cm(box1.h * d.ink.h)} cm</b>)}
</> },
        { id: 'turn', label: t('Rotate', 'التدوير'), icon: <RotateCw size={18} aria-hidden />, body: <><Turn rot={d.rot} onTurn={rot => { const is = d.tile ? undefined : (['face', 'sleeve'] as const).find(w => at(fills[w])); patch({ rot, ...(is ? boxFill(M, on, turn, is, art.w, art.h, d.ink, rot) : {}) }); }} /></> },
        { id: 'place', label: t('Position', 'المكان'), icon: <Move size={18} aria-hidden />, body: <>
        {slider(t('Left and right', 'يمين ويسار'), d.dx, -fr.w / 2, fr.w / 2, 0.25, dx => patch({ dx }), mid(d.dx, () => patch({ dx: 0 }), t('Center', 'توسيط أفقي'), <AlignCenterVertical size={16} aria-hidden />))}
        {slider(t('Up and down', 'فوق وتحت'), d.dy, -fr.h / 2, fr.h / 2, 0.25, dy => patch({ dy }), mid(d.dy, () => patch({ dy: 0 }), t('Middle', 'توسيط عمودي'), <AlignCenterHorizontal size={16} aria-hidden />))}
</> },
        { id: 'colour', label: t('Colours', 'الألوان'), icon: <Palette size={18} aria-hidden />, body: <>
        {colours(t('Colour of the sleeve', 'لون الغلاف'), bg, paper, t('From the design', 'من التصميم'), setBg)}
        {!stands && colours(t('Colour of the inner tray (plain)', 'لون الدرج الداخلي (سادة)'), tray, inner, t('Same as the sleeve', 'نفس لون الغلاف'), setTray)}
        {!stands && <div className="cp-bg" role="group" aria-label={t('How the tray opens', 'اتجاه فتح الدرج')}><span>{t('How the tray opens', 'اتجاه فتح الدرج')}</span><div className="cp-row">
          {([0, 1] as const).map(n => <button key={n} type="button" className={`chip ${turn === n ? 'on' : ''}`} aria-pressed={turn === n} onClick={() => { if (turn !== n) flip(); }}>{n ? t('Below the design', 'من أسفل التصميم') : t('Beside the design', 'من جانب التصميم')}</button>)}
        </div></div>}
</> },
        { id: 'file', label: t('File', 'الملف'), icon: <FileUp size={18} aria-hidden />, body: <>{file}</> },
      ]} />}
      {d && art && <ul className="cp-checks">
        <li className={q == null ? 'ok' : q < CARD_MIN_DPI ? 'bad' : q < CARD_GOOD_DPI ? 'warn' : 'ok'}>{q != null && q < CARD_MIN_DPI ? <AlertCircle size={16} aria-hidden /> : q != null && q < CARD_GOOD_DPI ? <Info size={16} aria-hidden /> : <Check size={16} aria-hidden />}<span>{q == null ? t('PDF file: text and shapes print sharp. Pictures inside it print at their own quality.', 'ملف PDF: النصوص والأشكال تُطبع بوضوح، والصور داخله تُطبع بدقتها الأصلية.') : q < CARD_MIN_DPI ? t(`${q} DPI: it would print blurry. Make the design smaller or upload a larger file.`, `الدقة ${q} DPI وستُطبع الصورة مشوشة. صغّر التصميم أو ارفع ملفاً أكبر.`) : q < CARD_GOOD_DPI ? t(`${q} DPI: acceptable. 300 is best.`, `الدقة ${q} DPI، مقبولة. الأفضل 300.`) : t(`${q} DPI: sharp.`, `الدقة ${q} DPI، ممتازة.`)}</span></li>
        {faint && <li className="warn"><Info size={16} aria-hidden /><span>{t('The colour of the sleeve is close to a colour in the design, so part of it may disappear. Pick another colour.', 'لون الغلاف قريب من لون في التصميم، فقد يختفي جزء منه. اختر لوناً أبعد.')}</span></li>}
      </ul>}
      {main && <label className="check-row cp-ok"><input type="checkbox" checked={ok} disabled={!can} onChange={e => setOk(e.target.checked)} /><span>{t('This is the final shape of the box from every side. Print and cut it like this.', 'هذا هو الشكل النهائي للعلبة من كل الجهات، وأوافق على الطباعة والقص.')}</span></label>}
    </div>
  );
}
