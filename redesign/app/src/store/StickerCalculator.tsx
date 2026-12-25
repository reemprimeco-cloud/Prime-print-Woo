import NumberInput from '../shared/NumberInput';
import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Layers, Ruler } from 'lucide-react';
import { img } from '../shared/data';
import { useLang, useMoney } from '../shared/i18n';
import { isSetSize, nestSet, PP_BIG, PP_SHEET, nestSticker, SET_SIZES, setSize, type Nesting, type SetLay, type SetSize } from '../../../backend/src/pricing/geometry.ts';
import { DIECUT_MIN_QTY, nextSheet, PAPER_STEPS, previewPrice, sameTotal, setCurve, type CalcModel } from './previewPricing';
import type { SheetList } from '../../../backend/src/pricing/cardPrice.ts';
import { Num } from './BagCalculator';
import Visual from './Visual';
import { Segmented } from './ui';

export type StickerModel = CalcModel;
export type StickerResult = {
  valid: boolean; error: string; total: number; unit: number; qty: number;
  spec: string[]; rows: { l: string; v: string }[];
  /** The choices in the form the server takes them (no prices). */
  api: Record<string, unknown>;
};

const SHAPES = [
  { id: 'rectangle', en: 'Rectangle', ar: 'مستطيل' }, { id: 'square', en: 'Square', ar: 'مربع' },
  { id: 'round', en: 'Round', ar: 'دائري' }, { id: 'custom', en: 'Custom shape', ar: 'شكل خاص' },
] as const;
const DIE_SHAPES = [
  { id: 'circle', en: 'Circle', ar: 'دائرة' }, { id: 'star', en: 'Star', ar: 'نجمة' }, { id: 'heart', en: 'Heart', ar: 'قلب' },
  { id: 'square', en: 'Square', ar: 'مربع' }, { id: 'rectangle', en: 'Rectangle', ar: 'مستطيل' }, { id: 'hexagon', en: 'Hexagon', ar: 'سداسي' },
  { id: 'triangle', en: 'Triangle', ar: 'مثلث' }, { id: 'custom', en: 'Custom shape', ar: 'شكل خاص' },
] as const;
type ShapeId = string;

const num = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 1 });

/** One piece, drawn at w × h. Shapes are indicative: the die-cut line is made from the customer's file. */
function Piece({ shape, w, h, cls }: { shape: ShapeId; w: number; h: number; cls: string }) {
  const pts = (list: [number, number][]) => list.map(([x, y]) => `${x * w},${y * h}`).join(' ');
  switch (shape) {
    case 'round': case 'circle': return <ellipse cx={w / 2} cy={h / 2} rx={w / 2} ry={h / 2} className={cls} />;
    case 'star': return <polygon className={cls} points={pts([[.5, 0], [.62, .36], [1, .38], [.7, .6], [.81, 1], [.5, .76], [.19, 1], [.3, .6], [0, .38], [.38, .36]])} />;
    case 'hexagon': return <polygon className={cls} points={pts([[.25, 0], [.75, 0], [1, .5], [.75, 1], [.25, 1], [0, .5]])} />;
    case 'triangle': return <polygon className={cls} points={pts([[.5, 0], [1, 1], [0, 1]])} />;
    case 'heart': return <path className={cls} d={`M${w * .5} ${h} C${w * .1} ${h * .68} 0 ${h * .42} 0 ${h * .27} C0 ${h * .1} ${w * .12} 0 ${w * .27} 0 C${w * .4} 0 ${w * .47} ${h * .08} ${w * .5} ${h * .2} C${w * .53} ${h * .08} ${w * .6} 0 ${w * .73} 0 C${w * .88} 0 ${w} ${h * .1} ${w} ${h * .27} C${w} ${h * .42} ${w * .9} ${h * .68} ${w * .5} ${h}Z`} />;
    case 'custom': return <rect width={w} height={h} rx={Math.min(w, h) * .3} className={`${cls} dash`} />;
    default: return <rect width={w} height={h} rx={Math.min(w, h) * .06} className={cls} />;
  }
}

/** The nesting picture: the pieces laid out on the sheet or roll exactly as the price assumes. Pattern fills keep it light for thousands of pieces. */
function NestingPreview({ n, shape, label, orig }: { n: Nesting; shape: ShapeId; label: string; orig: { w: number; h: number } }) {
  const id = useMemo(() => `nest-${Math.random().toString(36).slice(2, 8)}`, []);
  const { w, h, spacing: sp, cols, rows, sheetW: W } = n;
  const pw = w + sp, ph = h + sp;
  const gridW = cols * pw - sp, gridH = rows * ph - sp;
  const roll = n.kind === 'roll';
  const cap = W * 3;                                 // a very long roll is shown from the top, with a fade
  const H = roll ? Math.min(n.sheetH, cap) : n.sheetH;
  const cut = roll && n.sheetH > cap;
  const x0 = (W - gridW) / 2, y0 = roll ? 0 : (n.sheetH - gridH) / 2;
  const drawn = roll ? n.qty : Math.min(n.qty, n.slots);
  const fullRows = Math.floor(drawn / cols), rem = drawn % cols;
  const tile = (cls: string) => n.rotated
    ? <g transform={`translate(${w / 2} ${h / 2}) rotate(90) translate(${-orig.w / 2} ${-orig.h / 2})`}><Piece shape={shape} w={orig.w} h={orig.h} cls={cls} /></g>
    : <Piece shape={shape} w={w} h={h} cls={cls} />;
  return (
    <svg className={`nest ${roll ? 'is-roll' : 'is-sheet'}`} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} preserveAspectRatio="xMidYMin meet">
      <defs>
        <pattern id={`${id}-ghost`} width={pw} height={ph} patternUnits="userSpaceOnUse">{tile('nest-ghost')}</pattern>
        <pattern id={`${id}-fill`} width={pw} height={ph} patternUnits="userSpaceOnUse">{tile('nest-piece')}</pattern>
        {cut && <linearGradient id={`${id}-fade`} x1="0" y1="0" x2="0" y2="1"><stop offset="75%" stopColor="var(--nest-bg)" stopOpacity="0" /><stop offset="100%" stopColor="var(--nest-bg)" stopOpacity="1" /></linearGradient>}
      </defs>
      <rect x={0} y={0} width={W} height={H} className="nest-sheet" />
      <g transform={`translate(${x0} ${y0})`}>
        <rect width={gridW + sp} height={gridH + sp} fill={`url(#${id}-ghost)`} />
        {fullRows > 0 && <rect width={gridW + sp} height={fullRows * ph} fill={`url(#${id}-fill)`} />}
        {rem > 0 && <rect y={fullRows * ph} width={rem * pw} height={ph} fill={`url(#${id}-fill)`} />}
      </g>
      {cut && <rect x={0} y={0} width={W} height={H} fill={`url(#${id}-fade)`} />}
    </svg>
  );
}

type StickerInput = { w: number; h: number; qty: number; shape: ShapeId; extra: boolean; lamination: '' | 'matt' | 'gloss'; sides: 'single' | 'double'; /** ready sheets with a group of stickers, of this size; empty: single pieces */ set: '' | SetSize; /** UV DTF sheets: standing or lying on the roll; empty: whichever uses less film */ lay: '' | SetLay };
/** The calculator's fields from what an earlier order stored (order again). */
export function stickerInitial(model: StickerModel, api: Record<string, unknown>, qty: number): Partial<StickerInput> {
  const s = (api.sticker ?? api.diecut ?? {}) as { w?: number; h?: number; shape?: string; set?: string; lay?: string; cutting?: boolean; lamination?: boolean | '' | 'matt' | 'gloss'; sides?: 'single' | 'double' };
  const known = (model === 'diecut_cards' ? DIE_SHAPES : SHAPES).find(x => x.id === s.shape);
  return { qty, ...(isSetSize(s.set) ? { set: s.set, ...(s.lay === 'up' || s.lay === 'side' ? { lay: s.lay } : {}) } : {}), ...(s.w ? { w: Number(s.w) } : {}), ...(s.h ? { h: Number(s.h) } : {}), ...(isSetSize(s.set) ? setSize(model, s.set) : {}), ...(known ? { shape: known.id as ShapeId } : {}),
    ...(model === 'diecut_cards' ? { lamination: (s.lamination || '') as StickerInput['lamination'], sides: s.sides ?? 'single' } : { extra: model === 'uv_dtf' ? !!s.cutting : !!s.lamination }) };
}

export default function StickerCalculator({ model, onChange, initial, list }: { model: StickerModel; list?: SheetList; onChange: (r: StickerResult) => void; initial?: Partial<StickerInput> }) {
  const { t, lang } = useLang();
  const money = useMoney();
  const uv = model === 'uv_dtf', die = model === 'diecut_cards';
  const [i, setI] = useState<StickerInput>({
    w: uv ? 5 : die ? 6 : 10, h: uv ? 5 : die ? 6 : 10, qty: uv ? 10 : die ? 100 : 50,
    shape: (die ? 'circle' : 'rectangle') as ShapeId, extra: false, lamination: '' as '' | 'matt' | 'gloss', sides: 'single' as 'single' | 'double', set: '' as '' | SetSize, lay: '' as '' | SetLay, ...initial,
  });
  const set_ = die ? '' : i.set;   // the size of the ready sheet, when that is what is ordered
  const [piece, setPiece] = useState({ w: i.w, h: i.h, qty: i.qty });   // what was typed for single pieces, kept while looking at the sheets
  const fill = (size: SetSize, qty: number, extra = i.extra, lay = i.lay) => sameTotal(model, { w: 1, h: 1, qty, extra, set: size, lay: lay || undefined });
  /** Single pieces or ready sheets. Sheets start at as many as fit the first printing sheet: they cost the same as one. */
  const choose = (size: '' | SetSize) => setI(x => {
    if (!size) return { ...x, ...piece, set: '' };
    if (!x.set) setPiece({ w: x.w, h: x.h, qty: x.qty });
    return { ...x, set: size, ...setSize(model, size), lay: '', qty: fill(size, 1, x.extra, '') };
  });
  /** Circle, square, star and heart keep their ratio: width and height are one value (diameter, side, or overall size). */
  const locked = (sh: string) => ['circle', 'round', 'square', 'star', 'heart'].includes(sh);
  const set = (patch: Partial<typeof i>) => setI(x => {
    const n = { ...x, ...patch };
    if (locked(n.shape)) {
      if ('h' in patch && !('w' in patch)) n.w = n.h;               // edited the height: width follows
      else if ('shape' in patch && !locked(x.shape)) n.h = n.w;      // just chose a locked shape: use the width as its size
      else n.h = n.w;
    }
    return n;
  });
  const isCircle = locked(i.shape);                         // any ratio-locked shape
  const isSquare = i.shape === 'square';
  const isSized = i.shape === 'star' || i.shape === 'heart';   // star and heart: one overall size

  const sizeOk = Number.isFinite(i.w) && i.w >= 0.1 && Number.isFinite(i.h) && i.h >= 0.1;
  const qtyOk = Number.isInteger(i.qty) && i.qty >= 1 && i.qty <= 1_000_000;
  const [lastGood, setLastGood] = useState(() => ({ w: i.w, h: i.h, qty: i.qty }));
  useEffect(() => { if (sizeOk && qtyOk) setLastGood({ w: i.w, h: i.h, qty: i.qty }); }, [i.w, i.h, i.qty, sizeOk, qtyOk]);

  const res = useMemo(() => previewPrice(model, { w: i.w, h: i.h, qty: i.qty, extra: i.extra, sides: i.sides, lamination: i.lamination, list, set: set_ || undefined, lay: i.lay || undefined }), [model, i, list, set_]);
  const nest = useMemo(() => (set_ ? nestSet(model as 'uv_dtf', set_, lastGood.qty, i.lay || undefined) : nestSticker(model, lastGood.w, lastGood.h, lastGood.qty)), [model, lastGood, set_, i.lay]);
  // so many for the same price: the free places on the printing sheet, or the rest of the row on the film
  const free = !qtyOk ? 0 : set_ ? fill(set_, i.qty) : !die && sizeOk ? sameTotal(model, { w: i.w, h: i.h, qty: i.qty, extra: i.extra }) : 0;
  const film = (lay: SetLay) => previewPrice('uv_dtf', { w: 1, h: 1, qty: i.qty, set: set_ || undefined, lay });
  const turns = uv && set_ && qtyOk ? { up: film('up'), side: film('side') } : null, best = turns && turns.up.ok && turns.side.ok && Math.abs(turns.up.total - turns.side.total) > .0005 ? (turns.up.total < turns.side.total ? 'up' : 'side') : '';
  const bigMsg = model === 'pp_sticker' ? t('That size is bigger than our largest sheet (80 × 109 cm to print). Try a smaller sticker, or ask us for a custom quote.', 'هذا المقاس أكبر من أكبر شيت لدينا (منطقة الطباعة 80 × 109 سم). جرّب مقاساً أصغر، أو اطلب عرض سعر خاص.') : model === 'diecut_cards' ? t('That size is bigger than our 33 × 48 cm sheet. Ask us for a custom quote.', 'هذا المقاس أكبر من شيتنا 33 × 48 سم. اطلب عرض سعر خاص.')
    : t(`That size is bigger than the printing area (${nest.sheetW} × ${nest.sheetH} cm). Try a smaller sticker, or ask us for a custom quote.`, `هذا المقاس أكبر من منطقة الطباعة (${nest.sheetW} × ${nest.sheetH} سم). جرّب مقاساً أصغر، أو اطلب عرض سعر خاص.`);
  const lastSheet = list ? list.upTo[list.upTo.length - 1] : 0;
  const error = res.ok ? '' : res.code === 'SIZE' ? t('Enter a width and height of at least 0.1 cm.', 'أدخل عرضاً وارتفاعاً لا يقلان عن 0.1 سم.')
    : res.code === 'QTY' ? t('Enter how many pieces you need (a whole number).', 'أدخل عدد القطع المطلوبة (عدداً صحيحاً).')
    : res.code === 'MIN_QTY' ? t(`Minimum order is ${DIECUT_MIN_QTY} pieces.`, `الحد الأدنى للطلب ${DIECUT_MIN_QTY} قطعة.`)
    : res.code === 'TOO_MANY' ? t(`For more than ${(nest.slots * lastSheet).toLocaleString('en-US')} pieces at this size, request a quote below.`, `للكميات فوق ${(nest.slots * lastSheet).toLocaleString('en-US')} حبة بهذا المقاس، اطلب عرض سعر من الأسفل.`) : bigMsg;
  const shapeList = die ? DIE_SHAPES : SHAPES;
  const shapeEn = shapeList.find(s => s.id === i.shape)?.en ?? '';

  const steps = !!set_ && model === 'paper_sticker';   // each extra printing sheet costs less than the one before
  const d = res.ok ? res.d : {};
  const each = model === 'pp_sticker' && !!set_ && !!setCurve(set_);   // a price for each sheet, falling with the quantity
  const next = nextSheet(Number(d.sheets) || 1, i.extra);
  const perSheet = d.sheetPrice !== undefined ? Number(d.sheetPrice) : Number(d.baseCost) / Number(d.sheets);
  const rows: StickerResult['rows'] = res.ok ? (uv ? [
    { l: t('Film length', 'طول الفيلم'), v: `${d.lengthCm} ${t('cm', 'سم')}` },
    // the customer sees the total only: no separate cutting price, and no other amount it could be worked out from
    ...(d.minApplied && (!i.extra || set_) ? [{ l: t('Minimum order applies', 'يُطبَّق الحد الأدنى للطلب'), v: money(5) }] : []),
  ] : die ? [
    { l: t(`${d.sheets} sheet(s)`, `${d.sheets} شيت`), v: money(res.total) },
    ...(d.minApplied ? [{ l: t('Minimum order applies', 'يُطبَّق الحد الأدنى للطلب'), v: money(5) }] : []),
  ] : d.minApplied ? [
    // below the minimum: the sheet price would not add up to the total, so only what is charged is shown
    { l: set_ ? t(`${d.sheets} printing sheet(s)`, `${d.sheets} شيت طباعة`) : t(`${d.sheets} sheet(s)`, `${d.sheets} شيت`), v: money(res.total) },
    { l: t('Minimum order applies', 'يُطبَّق الحد الأدنى للطلب'), v: money(5) },
  ] : [
    // lamination has no price of its own on the page: it is part of the amount for the sheets
    d.each ? { l: `${i.qty.toLocaleString('en-US')} × ${set_}`, v: money(res.total) } :
    d.big !== undefined ? { l: [Number(d.big) > 0 && t(`${d.big} large sheet(s)`, `${d.big} شيت كبير`), Number(d.small) > 0 && t(`${d.small} small sheet(s)`, `${d.small} شيت صغير`)].filter(Boolean).join(' + '), v: money(res.total + Number(d.discount ?? 0)) } :
    steps || i.extra ? { l: set_ ? t(`${d.sheets} printing sheet(s)`, `${d.sheets} شيت طباعة`) : t(`${d.sheets} sheet(s)`, `${d.sheets} شيت`), v: money(res.total + Number(d.discount ?? 0)) } :
    { l: t(set_ ? `${d.sheets} printing sheet(s) × ${money(perSheet)}` : `${d.sheets} sheet(s) × ${money(perSheet)}`, set_ ? `${d.sheets} شيت طباعة × ${money(perSheet)}` : `${d.sheets} شيت × ${money(perSheet)}`), v: money(Number(d.sheetSum ?? d.baseCost)) },
    ...(Number(d.discount) > 0 ? [{ l: t('Bulk discount', 'خصم الكمية'), v: `−${money(Number(d.discount))}` }] : []),
  ]) : [];
  const spec = set_ ? [uv ? 'Sticker sheet, not cut' : 'Sticker sheet, kiss-cut', `${set_} (${num(i.w)} × ${num(i.h)} cm)`, ...(!uv && i.extra ? ['Lamination'] : [])] : [`${num(i.w)} × ${num(i.h)} cm`, ...(uv ? [] : [shapeEn]), ...(die ? [i.sides === 'double' ? 'Both sides' : 'One side', ...(i.lamination ? [`${i.lamination === 'matt' ? 'Matt' : 'Gloss'} lamination`] : [])] : i.extra ? [uv ? 'Cut each piece' : 'Lamination'] : [])];

  const [last, setLast] = useState({ total: 0, unit: 0 });
  useEffect(() => { if (res.ok) setLast({ total: res.total, unit: res.unit }); }, [res]);
  useEffect(() => {
    const apiInput = die ? { diecut: { w: i.w, h: i.h, lamination: i.lamination, sides: i.sides, shape: i.shape } } : set_ ? { sticker: { w: i.w, h: i.h, set: set_, ...(uv ? (i.lay ? { lay: i.lay } : {}) : { lamination: i.extra }) } } : { sticker: { w: i.w, h: i.h, ...(uv ? { cutting: i.extra } : { lamination: i.extra, shape: i.shape }) } };
    onChange({ api: apiInput, valid: res.ok, error, total: res.ok ? res.total : last.total, unit: res.ok ? res.unit : last.unit, qty: res.ok ? i.qty : lastGood.qty, spec, rows });
  }, [res, error, i, rows.length, lang, set_]); // eslint-disable-line

  const label = set_ && nest.kind === 'sheet' ? t(`${nest.slots} ${set_} sheets on a ${nest.sheetW} by ${nest.sheetH} cm printing sheet`, `${nest.slots} شيت ${set_} في شيت الطباعة ${nest.sheetW} × ${nest.sheetH} سم`) : nest.kind === 'roll'
    ? t(`${nest.cols} across, ${nest.rows} rows, ${nest.sheetH} cm of film on a ${nest.sheetW} cm roll`, `${nest.cols} بالعرض، ${nest.rows} صفوف، ${nest.sheetH} سم من الفيلم على رول ${nest.sheetW} سم`)
    : t(`${nest.slots} per sheet on a ${nest.sheetW} by ${nest.sheetH} cm sheet`, `${nest.slots} في الشيت الواحد على شيت ${nest.sheetW} × ${nest.sheetH} سم`);
  const one = set_ ? fill(set_, 1) : 0;
  const qtyChips = each ? [10, 25, 50, 100, 500] : set_ ? [1, 2, 5, 10].map(n => n * one) : uv ? [1, 10, 50, 100, 500] : die ? [50, 100, 250, 500, 1000] : [50, 100, 500, 1000];
  const step = set_ || uv ? 1 : 10;
  const orig = { w: lastGood.w, h: lastGood.h };

  return (
    <div className="stickercalc">
      {!die && <div className="opt">
        <div className="opt-h"><span>{t('How do you want them?', 'كيف تريد الملصقات؟')}</span></div>
        <div className="setpick" role="radiogroup" aria-label={t('How do you want them?', 'كيف تريد الملصقات؟')}>
          <button type="button" role="radio" aria-checked={!set_} className={set_ ? '' : 'on'} onClick={() => choose('')}><img src={img('sticker-piece.webp')} alt="" /><b>{t('By the piece', 'بالحبة')}</b><small>{t('One design, cut one by one', 'تصميم واحد، كل ملصق لوحده')}</small></button>
          <button type="button" role="radio" aria-checked={!!set_} className={set_ ? 'on' : ''} onClick={() => { if (!set_) choose('A5'); }}><img src={img('sticker-sheet.webp')} alt="" /><b>{t('Sticker sheet', 'شيت ملصقات')}</b><small>{t('A group of stickers on one sheet', 'مجموعة ملصقات في شيت واحد')}</small></button>
        </div>
      </div>}

      {set_ ? <div className="opt">
        <div className="opt-h"><span><Ruler size={16} /> {t('Sheet size', 'مقاس الشيت')}</span><small className="muted num">{num(i.w)} × {num(i.h)} {t('cm', 'سم')}</small></div>
        <Segmented label="sticker-set" value={set_} onChange={v => choose(v as SetSize)} options={(Object.keys(SET_SIZES) as SetSize[]).map(k => ({ id: k, label: k }))} />
        {turns && <>
          <div className="opt-h" style={{ marginTop: 14 }}><span>{t('Direction on the roll', 'اتجاه الشيت على الرول')}</span></div>
          <Segmented label="sticker-lay" value={nest.rotated ? 'side' : 'up'} onChange={lay => set({ lay: lay as SetLay })} options={[{ id: 'up', label: t('Vertical', 'طولي') }, { id: 'side', label: t('Horizontal', 'عرضي') }]} />
          {best && best !== (nest.rotated ? 'side' : 'up') && <button type="button" className="linkbtn set-free" onClick={() => set({ lay: best })}>{best === 'up' ? t(`Vertical uses less film and costs less for ${i.qty}`, `الطولي يستهلك فيلماً أقل وسعره أقل لعدد ${i.qty}`) : t(`Horizontal uses less film and costs less for ${i.qty}`, `العرضي يستهلك فيلماً أقل وسعره أقل لعدد ${i.qty}`)}</button>}
        </>}
        {uv ? <p className="size-note red" role="note"><AlertCircle size={18} aria-hidden /><span><b>{t('Important', 'مهم')}</b>
          <span>{t(`${set_} prints at ${num(i.w)} × ${num(i.h)} cm, in the same proportions, to fit the roll.`, `شيت ${set_} يُطبع بمقاس ${num(i.w)} × ${num(i.h)} سم بنفس النسبة ليناسب الرول.`)}</span>
          <span>{t('The design must have no background (transparent).', 'يجب أن يكون التصميم بدون خلفية (مفرّغ).')}</span>
          <span>{t('The stickers come uncut on the sheet: you cut each one and apply it yourself.', 'تصلك الملصقات داخل الشيت بدون قص: تقصّ كل ملصق وتلصقه بنفسك.')}</span>
          <span>{t('If the background cannot be removed, we will contact you before printing.', 'إذا تعذّرت إزالة الخلفية، سنتواصل معك قبل الطباعة.')}</span></span></p>
        : <p className="size-note"><AlertCircle size={16} aria-hidden /><span>{t('Upload the sheet ready at this size, with a white edge around every sticker and a little space between them. We kiss-cut around each one, so they peel off the sheet.', 'ارفع الشيت جاهزاً بهذا المقاس، مع حد أبيض حول كل ملصق ومسافة بسيطة بينها. نقص حول كل ملصق قصاً نصفياً ليُنزع من الشيت بسهولة.')}</span></p>}
      </div> : <div className="opt">
        <div className="opt-h"><span><Ruler size={16} /> {die ? t('Size of one card', 'مقاس البطاقة الواحدة') : t('Size of one piece', 'مقاس القطعة الواحدة')}</span><small className="muted">{isSized ? t('Overall size, in cm', 'الحجم الكلي بالسنتيمتر') : isSquare ? t('Side, in cm', 'الضلع بالسنتيمتر') : isCircle ? t('Diameter, in cm', 'القطر بالسنتيمتر') : t('Width × height, in cm', 'العرض × الارتفاع بالسنتيمتر')}</small></div>
        <div className={`bag-dims ${isCircle ? 'one' : 'two'}`}>
          <Num id="st-w" label={isSized ? t('Size', 'الحجم') : isSquare ? t('Side', 'الضلع') : isCircle ? t('Diameter', 'القطر') : t('Width', 'العرض')} value={i.w} onChange={w => set({ w })} lim={[0.1, 100]} step={0.5} err={!(i.w >= 0.1)} hint={isSized ? t('cm · keeps its ratio', 'سم · يحافظ على نسبته') : isSquare ? t('cm · a square keeps its ratio', 'سم · المربع يحافظ على نسبته') : isCircle ? t('cm · a circle keeps its ratio', 'سم · الدائرة تحافظ على نسبتها') : t('cm', 'سم')} />
          {!isCircle && <Num id="st-h" label={t('Height', 'الارتفاع')} value={i.h} onChange={h => set({ h })} lim={[0.1, 100]} step={0.5} err={!(i.h >= 0.1)} hint={t('cm', 'سم')} />}
        </div>
        <p className="size-note"><AlertCircle size={16} aria-hidden /><span>{t('We print at the size you enter here. Please make sure it is correct.', 'المقاس الذي تدخله هنا هو المقاس الذي سنطبعه. يرجى التأكد من إدخال المقاس الصحيح.')}</span></p>
        {!uv && (
          <>
            <div className="opt-h" style={{ marginTop: 14 }}><span>{t('Shape', 'الشكل')}</span></div>
            {die
              ? <select className="inp" aria-label={t('Shape', 'الشكل')} value={i.shape} onChange={e => set({ shape: e.target.value })}>{DIE_SHAPES.map(s => <option key={s.id} value={s.id}>{lang === 'ar' ? s.ar : s.en}</option>)}</select>
              : <Segmented label="sticker-shape" value={i.shape} onChange={shape => set({ shape })} options={SHAPES.map(s => ({ id: s.id, label: lang === 'ar' ? s.ar : s.en }))} />}
            <p className="hint">{t('The shape is recorded for production and does not change the price.', 'الشكل يُسجَّل للإنتاج ولا يغيّر السعر.')}</p>
          </>
        )}
      </div>}

      {die && (
        <div className="opt">
          <div className="opt-h"><span>{t('Printing', 'الطباعة')}</span></div>
          <Segmented label="die-sides" value={i.sides} onChange={sides => set({ sides })} options={[{ id: 'single', label: t('One side', 'وجه واحد') }, { id: 'double', label: t('Both sides', 'وجهان')}]} />
          <div className="opt-h" style={{ marginTop: 14 }}><span>{t('Lamination', 'التغليف')}</span></div>
          <Segmented label="die-lam" value={i.lamination} onChange={lamination => set({ lamination })} options={[{ id: '', label: t('None', 'بدون') }, { id: 'matt', label: t('Matt', 'مطفي') }, { id: 'gloss', label: t('Gloss', 'لامع') }]} />
        </div>
      )}

      <div className="opt">
        <div className="opt-h"><span>{t('Quantity', 'الكمية')}</span></div>
        <div className="bag-qty">
          <label className={`bag-num big ${!qtyOk || (die && i.qty < DIECUT_MIN_QTY) ? 'bad' : ''}`} htmlFor="st-q"><span className="sr">{set_ ? t('Number of sheets', 'عدد الشيتات') : t('Number of pieces', 'عدد القطع')}</span>
            <span className="bag-num-in" dir="ltr"><button type="button" onClick={() => set({ qty: Math.max(1, (i.qty || 1) - step) })} aria-label={`−${step}`}>−</button>
              <NumberInput id="st-q" keep inputMode="numeric" min={1} value={Number.isFinite(i.qty) ? i.qty : ''} onChange={e => set({ qty: parseInt(e.target.value, 10) })} aria-invalid={!qtyOk} />
              <button type="button" onClick={() => set({ qty: (i.qty || 0) + step })} aria-label={`+${step}`}>+</button></span></label>
          <div className="qchips">{qtyChips.map(q => <button key={q} type="button" className={i.qty === q ? 'chip on' : 'chip'} onClick={() => set({ qty: q })}><span className="num">{q}</span></button>)}</div>
        </div>
        {free > i.qty && <button type="button" className="linkbtn set-free" onClick={() => set({ qty: free })}>{t(`You pay the same for ${free}: make it ${free}`, `السعر نفسه حتى ${free}: زِد العدد إلى ${free}`)}</button>}
        {steps && res.ok && <p className="hint">{next.price > next.min
          ? t(`Print more, pay less: the next printing sheet is ${money(next.price)}, and each one after it costs ${money(PAPER_STEPS.step)} less, down to ${money(next.min)}.`, `كلما زاد العدد قلّ السعر: شيت الطباعة التالي بـ ${money(next.price)}، وكل شيت بعده أقل بـ ${money(PAPER_STEPS.step)} حتى يصل إلى ${money(next.min)}.`)
          : t(`Every extra printing sheet is now ${money(next.min)}.`, `كل شيت طباعة إضافي الآن بـ ${money(next.min)} فقط.`)}</p>}
        {each && <p className="hint">{(c => { const last = c[c.length - 1], mid = c.find(x => x[0] > i.qty); return mid
          ? t(`The more you print, the less each costs: ${money(mid[1])} each from ${mid[0]}${mid === last ? '' : `, and ${money(last[1])} each from ${last[0]}`}.`, `كلما زاد العدد قلّ سعر الحبة: ${money(mid[1])} للحبة عند ${mid[0]}${mid === last ? '' : `، و${money(last[1])} للحبة عند ${last[0]}`}.`)
          : t(`Lowest price: ${money(last[1])} each.`, `أقل سعر: ${money(last[1])} للحبة.`); })(setCurve(set_ as SetSize)!)}</p>}
        {!die && !(set_ && uv) && (
          <label className="check-row">
            <input type="checkbox" checked={i.extra} onChange={e => set({ extra: e.target.checked })} />
            <span>{uv ? t('I need cutting', 'أحتاج إلى قص كل قطعة') : t('Add lamination (protection)', 'إضافة لامنيشن (حماية)')}</span>
          </label>
        )}
      </div>

      {error && <p className="field-err" role="alert"><AlertCircle size={14} />{error}</p>}

      <Visual kind="sheet"><div className="opt nest-wrap">
        <div className="opt-h"><span><Layers size={16} /> {uv ? t('Nesting on the roll', 'توزيع القطع على الرول') : t('Nesting on the sheet', 'توزيع القطع على الشيت')}</span></div>
        <div className="nest-box">{nest.fits || nest.kind === 'roll' ? <NestingPreview n={nest} shape={set_ ? 'rectangle' : i.shape} label={label} orig={orig} /> : <p className="muted xsmall">{t('This size does not fit the sheet.', 'هذا المقاس لا يناسب الشيت.')}</p>}</div>
        <p className="nest-read" aria-live="polite">
          {nest.kind === 'roll'
            ? <><b className="num">{nest.cols}</b> {t('across', 'بالعرض')} · <b className="num">{nest.rows}</b> {t('rows', 'صفوف')} · <b className="num">{nest.sheetH}</b> {t('cm of film', 'سم من الفيلم')} <span className="muted">({t(`${nest.sheetW} cm roll`, `رول ${nest.sheetW} سم`)})</span></>
            : nest.pp ? <><b className="num">{nest.slots}</b> {nest.pp.big ? t('on a large sheet', 'في الشيت الكبير') : t('on a small sheet', 'في الشيت الصغير')} <span className="muted" dir="auto">({(nest.pp.big ? PP_BIG : PP_SHEET).label} {t('cm', 'سم')})</span> · {[nest.pp.big > 0 && t(`${nest.pp.big} large`, `${nest.pp.big} كبير`), nest.pp.small > 0 && t(`${nest.pp.small} small`, `${nest.pp.small} صغير`)].filter(Boolean).join(' + ')}</>
            : set_ ? <>{t(`One printing sheet fits ${nest.slots} × ${set_}`, `شيت الطباعة يتسع لـ ${nest.slots} × ${set_}`)} · <b className="num">{nest.sheets}</b> {t(nest.sheets === 1 ? 'printing sheet' : 'printing sheets', 'شيت طباعة')} <span className="muted">({nest.sheetW} × {nest.sheetH} {t('cm', 'سم')})</span></>
            : <><b className="num">{nest.slots}</b> {t('per sheet', 'في الشيت')} · <b className="num">{nest.sheets}</b> {nest.sheets === 1 ? t('sheet', 'شيت') : t('sheets', 'شيتات')} <span className="muted">({t(`usable area ${nest.sheetW} × ${nest.sheetH} cm`, `منطقة الطباعة ${nest.sheetW} × ${nest.sheetH} سم`)})</span></>}
        </p>
        {!!nest.pp?.big && !each && <small className="muted">{t('We moved you to the large sheet: it costs less for this size and quantity.', 'نقلناك إلى الشيت الكبير لأنه أوفر لهذا المقاس وهذه الكمية.')}</small>}
        {nest.rotated && !set_ && <small className="muted">{t('Turned 90° because more of them fit on the sheet.', 'مُدارة 90° ليتسع الشيت لعدد أكبر.')}</small>}
        {nest.kind === 'sheet' && nest.sheets > 1 && <small className="muted">{t('Showing the first sheet. The rest are laid out the same way.', 'نعرض الشيت الأول، وباقي الشيتات بنفس التوزيع.')}</small>}
        {nest.kind === 'roll' && nest.sheetH > nest.sheetW * 3 && <small className="muted">{t('Showing the start of the roll.', 'نعرض بداية الرول.')}</small>}
        <div className="nest-key"><span><i className="k-piece" />{set_ ? t('Your sheets', 'شيتاتك') : t('Your pieces', 'قطعك')}</span>{nest.kind === 'sheet' && <span><i className="k-ghost" />{t('Free space', 'مساحة فارغة')}</span>}</div>
      </div></Visual>

      {res.ok && <dl className="bag-break">
        {rows.map(r => <div key={r.l}><dt>{r.l}</dt><dd className="num">{r.v}</dd></div>)}
      </dl>}
    </div>
  );
}
