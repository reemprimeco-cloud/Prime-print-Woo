import { PricingError, kwd, type CatalogProduct, type LineInput, type PricedLine } from './types.ts';
import { isSetSize, nestSet, nestPp, PAPER_SHEET, PP_RATES, PP_SET_RATES, stepTotal, UV_ROLL, type SheetSteps } from './geometry.ts';

/**
 * Ported from the live theme's inc/paper-sticker-calculator.php, inc/pp-sticker-calculator.php and
 * inc/uv-dtf-calculator.php. The figures are Reem's own and decide what a customer is charged, so
 * they stay on the server: the browser only ever receives the resulting price (the old theme sent
 * the UV DTF cost rates and margin to the page; this does not).
 * Any of them can be overridden per product through products.pricing_config.
 *
 * SERVER ONLY. UV_DTF holds Reem's costs and margin. Never import this file from the storefront or the admin bundle:
 * the browser may only receive prices. Public geometry (sheet sizes, spacing) lives in geometry.ts.
 */
export type PaperStickerConfig = {
  sheetW: number; sheetH: number; spacing: number; lamination: number; minOrder: number;
  tiers: { min: number; max: number; price: number }[]; tierAbove: number;
  setSteps: SheetSteps;
};
export const PAPER_STICKER: PaperStickerConfig = {
  sheetW: PAPER_SHEET.w, sheetH: PAPER_SHEET.h, spacing: PAPER_SHEET.spacing, lamination: 0.05, minOrder: 5,   // Reem, December 2026: one order is never below 5 KWD (the old site had no minimum)
  tiers: [{ min: 1, max: 5, price: 3 }, { min: 6, max: 10, price: 2 }, { min: 11, max: 20, price: 1.5 }, { min: 21, max: 50, price: 1 }],
  tierAbove: 0.8,
  setSteps: { first: 5, step: 0.5, min: 1 },   // ready sheets (A4, A5, A6): 5 for the first printing sheet, half a dinar less for each one after it, down to 1 (Reem, December 2026)
};
export type PpStickerConfig = {
  /** lamination of one small and one large cutter sheet, for single stickers and for ready sheets */ lamination: number; laminationBig: number; setLamination: number; setLaminationBig: number;
  /** the least one single sticker costs, whatever the quantity, before lamination */ minPiece: number;
  /** the least an order costs */ minOrder: number; largeOrderQty: number;
};
export const PP_STICKER: PpStickerConfig = { lamination: 0.32, laminationBig: 0.96, setLamination: 0.256, setLaminationBig: 0.768, minPiece: 0.05, minOrder: 5, largeOrderQty: 1000 };
/** The shop's TX-3100 calculator (KWD): PP and lamination by the metre of roll, ink by the cutter sheet, two minutes of cutting. Costs: never sent to the browser. */
export const PP_COST = { materialPerM: 0.53, laminationPerM: 0.32, inkPerSheet: 0.65, cutMinutes: 2, cutPerHour: 465 / (26 * 8), markup: { piece: 1.5, set: 1 } };
export const ppSell = (kind: 'piece' | 'set', metres: number, k = PP_COST) => ({
  sheet: (metres * k.materialPerM + k.inkPerSheet + k.cutMinutes * k.cutPerHour / 60) * (1 + k.markup[kind]), lamination: metres * k.laminationPerM * (1 + k.markup[kind]),
});
export type UvDtfConfig = {
  rollW: number; filmPerCm: number; inkPerCm: number; shippingPerCm: number; fixedPerCm: number;
  margin: number; minOrder: number; spacing: number; cuttingPerPiece: number;
};
export const UV_DTF: UvDtfConfig = {
  rollW: UV_ROLL.w, filmPerCm: 0.0034615, inkPerCm: 0.0006821, shippingPerCm: 0.0021176, fixedPerCm: 0.1171982,
  margin: 0.5, minOrder: 5, spacing: UV_ROLL.spacing, cuttingPerPiece: 0.02,
};

const MAX_QTY = 1_000_000;   // server-side sanity limit, not part of the live formulas

function inputs(input: LineInput, model: 'paper_sticker' | 'pp_sticker' | 'uv_dtf') {
  let s = input.sticker, slots: number | undefined, cols: number | undefined;
  if (!s) throw new PricingError('BAD_SIZE', 'Size is required', 'sticker');
  if (s.set !== undefined) {   // a sheet with a group of stickers: priced as one piece of that size, laid the way that fits most. Cutting is part of it.
    if (!isSetSize(s.set)) throw new PricingError('BAD_SIZE', 'Choose the sheet size', 'size');
    const n = nestSet(model, s.set, input.qty, s.lay); slots = n.slots; cols = n.cols; s = { w: n.w, h: n.h, lamination: s.lamination };
  }
  if (!(Number.isFinite(s.w) && s.w >= 0.1) || !(Number.isFinite(s.h) && s.h >= 0.1)) throw new PricingError('BAD_SIZE', 'Enter a width and height of at least 0.1 cm', 'size');
  if (!Number.isInteger(input.qty) || input.qty < 1 || input.qty > MAX_QTY) throw new PricingError('BAD_QTY', 'Enter how many pieces you need', 'qty');
  return { w: s.w, h: s.h, qty: input.qty, lamination: !!s.lamination, cutting: !!s.cutting, shape: s.shape, slots, cols };
}
const cfg = <T>(p: CatalogProduct, base: T): T => ({ ...base, ...(p.pricingConfig as Partial<T>) });

/** How many pieces fit one sheet, laid out in a grid with spacing. 0 means the design does not fit. */
const perSheet = (w: number, h: number, sw: number, sh: number, sp: number) =>
  Math.floor(sw / (w + sp)) * Math.floor(sh / (h + sp));

export function pricePaperSticker(p: CatalogProduct, input: LineInput): PricedLine {
  const c = cfg(p, PAPER_STICKER), i = inputs(input, 'paper_sticker');
  const pieces = i.slots ?? perSheet(i.w, i.h, c.sheetW, c.sheetH, c.spacing);
  if (pieces < 1) throw new PricingError('BAD_SIZE', `That size is bigger than the printing area (${c.sheetW} × ${c.sheetH} cm). Try a smaller sticker, or ask for a custom quote.`, 'size');
  const sheets = Math.ceil(i.qty / pieces);
  const tier = c.tiers.find(t => sheets >= t.min && sheets <= t.max)?.price ?? c.tierAbove;
  const sheetCost = i.slots ? stepTotal(c.setSteps, sheets) : sheets * tier;
  const sheetPrice = i.slots ? kwd(sheetCost / sheets) : tier;   // for ready sheets: the average
  const lamination = i.lamination ? sheets * c.lamination : 0;
  const raw = sheetCost + lamination;
  const total = kwd(Math.max(raw, c.minOrder));
  return { productId: p.id, qty: i.qty, total, unit: total / i.qty, lines: [], detail: { piecesPerSheet: pieces, sheets, sheetPrice, sheetCost: kwd(sheetCost), laminationCost: kwd(lamination), minApplied: raw < c.minOrder, shape: i.shape } };
}

export function pricePpSticker(p: CatalogProduct, input: LineInput): PricedLine {
  const c = cfg(p, PP_STICKER), i = inputs(input, 'pp_sticker'), set = !!input.sticker?.set, n = nestPp(i.w, i.h, i.qty, set ? PP_SET_RATES : PP_RATES);
  if (!n.pp) throw new PricingError('BAD_SIZE', 'That size is bigger than our largest sheet (80 × 109 cm to print). Try a smaller sticker, or ask for a custom quote.', 'size');
  const { big, small } = n.pp, base = set ? n.pp.base : Math.max(n.pp.base, i.qty * c.minPiece), pieces = n.slots, sheets = big + small;
  const lamination = !i.lamination ? 0 : set ? big * c.setLaminationBig + small * c.setLamination : big * c.laminationBig + small * c.lamination, raw = base + lamination;
  const total = Math.max(c.minOrder, kwd(Math.round(raw * 100) / 100));   // to 10 fils, like the calculator
  // Above the reference's "large order" size the live site shows a notice, not a block: same here.
  return { productId: p.id, qty: i.qty, total, unit: total / i.qty, lines: [], detail: { piecesPerSheet: pieces, sheets, bigSheets: big, smallSheets: small, baseCost: kwd(base), laminationCost: kwd(lamination), minApplied: raw < c.minOrder, largeOrder: i.qty > c.largeOrderQty, shape: i.shape } };
}

export function priceUvDtf(p: CatalogProduct, input: LineInput): PricedLine {
  const c = cfg(p, UV_DTF), i = inputs(input, 'uv_dtf');
  let across = 1;
  for (let n = 1; n <= 100; n++) {
    const needed = n * i.w + (n - 1) * c.spacing;
    if (needed <= c.rollW + 0.5) across = n; else break;
  }
  if (i.cols) across = i.cols;   // ready sheets: inside the 59 cm that may be printed
  const rows = Math.ceil(i.qty / across);
  const sheetLength = Math.ceil(rows * i.h + (rows - 1) * c.spacing);
  const ratePerCm = (c.filmPerCm + c.inkPerCm + c.shippingPerCm + c.fixedPerCm) / (1 - c.margin);
  const rawSheet = sheetLength * ratePerCm;
  const sheetTotal = kwd(Math.max(rawSheet, c.minOrder));
  const cutting = i.cutting ? kwd(i.qty * c.cuttingPerPiece) : 0;   // added after the minimum, never absorbed by it
  const total = kwd(sheetTotal + cutting);
  return { productId: p.id, qty: i.qty, total, unit: total / i.qty, lines: [], detail: { sheetLengthCm: sheetLength, sheetTotal, cuttingCost: cutting, minApplied: rawSheet < c.minOrder } };
}

