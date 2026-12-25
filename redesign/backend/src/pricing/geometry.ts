/**
 * PUBLIC geometry for stickers and UV DTF: sheet and roll sizes, spacing, and where the pieces sit.
 * Nothing here is a cost or a margin, so the storefront preview may import it. Prices and cost rates are in
 * stickers.ts, which is server only.
 */
import { bleedFor, cardLayout } from '../print/cardLayout.ts';

export const PAPER_SHEET = { w: 26, h: 62, spacing: 0.2 };   // usable printing area, cm
/** Paper stickers ordered as ready sheets (A4, A5, A6) use the whole 33 × 70 cm sheet, with 1 cm kept free on every side (Reem, December 2026). Single pieces keep the area above. */
export const PAPER_SET_SHEET = { w: 31, h: 68, fullW: 33, fullH: 70 };
export const PP_SHEET = { w: 82, h: 32, spacing: 0.2, label: '91.4 × 40' };
export const PP_BIG = { w: 80.5, h: 109.1, spacing: 0.2, label: '91.4 × 120' };   // the large cutter sheet, inside its marks
/** Selling prices of one PP sheet, KWD (Reem, December 2026): the small one 5, the large one 7, and 10% off from ten sheets of a kind. */
export const PP_RATES = { small: 5, big: 7, bulkQty: 10, bulkPct: 0.1 };
export type PpRates = typeof PP_RATES;
/** The cheapest way to print `qty` pieces: one small sheet when they fit on it, else large sheets, with one small sheet for the rest when that costs less. More pieces never cost less. */
export function ppPlan(perSmall: number, perBig: number, qty: number, r: PpRates = PP_RATES): { big: number; small: number; base: number; discount: number } | null {
  if (perSmall < 1 && perBig < 1) return null;
  const cost = (big: number, small: number) => { const off = (n: number, p: number) => (n >= r.bulkQty ? n * p * r.bulkPct : 0); return { big, small, base: big * r.big + small * r.small, discount: off(big, r.big) + off(small, r.small) }; };
  if (perBig < 1) return cost(0, Math.ceil(qty / perSmall));
  const all = Math.ceil(qty / perBig), ways = [cost(all, 0)];
  if (perSmall >= 1 && qty - (all - 1) * perBig <= perSmall) ways.push(cost(all - 1, 1));
  return ways.sort((a, b) => (a.base - a.discount) - (b.base - b.discount) || a.big - b.big)[0];
}
export const UV_ROLL = { w: 60, spacing: 0.5, printW: 59 };   // roll width, cm; printW: what may be printed of it (1 cm safe margin), used for ready sheets
export const DIECUT_SHEET = { w: 31, h: 46, gap: 0.3, fullW: 33, fullH: 48 };   // printable area of the 33 × 48 sheet (1 cm margin), cm

/**
 * Where the pieces sit. Same maths as the prices above (the preview and the charge cannot disagree).
 * 'sheet': a fixed printing sheet, as many sheets as the run needs. 'roll': UV DTF film, 60 cm wide, as long as the run needs.
 */
export type Nesting = {
  kind: 'sheet' | 'roll';
  fits: boolean;
  w: number; h: number; spacing: number; qty: number;
  sheetW: number;     // width of the sheet or roll, cm
  sheetH: number;     // height of one sheet, or the roll length the run needs, cm
  cols: number;       // pieces across
  rows: number;       // rows on one sheet, or on the whole roll
  slots: number;      // cols × rows
  sheets: number;     // sheets needed (always 1 for a roll)
  /** how many pieces these sheets hold: up to so many cost the same */ room?: number;
  /** PP: which sheets. The picture shows the large one when there is any. */ pp?: { big: number; small: number; perBig: number; perSmall: number; base: number; discount: number };
  rotated?: boolean;  // die-cut: the pieces are turned 90° because that fits more on the sheet (w and h above are already swapped)
};

/**
 * Die-cut cards: how many really come out of one sheet, upright or turned, with the bleed around each piece and the shop's cutting marks. The price,
 * the picture on the product page, the job ticket and the print file all count the same sheet.
 */
export function diecutFit(w: number, h: number) {
  const l = cardLayout({ w: w * 10, h: h * 10, bleed: bleedFor('') }, 1);
  if (l) return { cols: l.cols, rows: l.rows, yield: l.perSheet, rotated: l.rotated };
  // a card nearly as big as the sheet leaves no room for the marks: one or two to a sheet, prepared by hand
  const k = DIECUT_SHEET, tryIt = (a: number, b: number) => { const cols = Math.floor(k.w / (a + k.gap)), rows = Math.floor(k.h / (b + k.gap)); return cols < 1 || rows < 1 ? null : { cols, rows, yield: cols * rows }; };
  const normal = tryIt(w, h), turned = tryIt(h, w);
  if (normal && (!turned || turned.yield <= normal.yield)) return { ...normal, rotated: false };
  return turned ? { ...turned, rotated: true } : null;
}

/** How PP pieces sit on the small and on the large sheet, standing or turned, whichever fits more. */
export function ppGrids(w: number, h: number) {
  const best = (c: { w: number; h: number; spacing: number }) => {
    const lay = (a: number, b: number, turned: boolean) => { const cols = Math.floor(c.w / (a + c.spacing) + 1e-9), rows = Math.floor(c.h / (b + c.spacing) + 1e-9); return { w: a, h: b, cols, rows, per: cols * rows, turned }; };
    const up = lay(w, h, false), side = lay(h, w, true); return side.per > up.per ? side : up;
  };
  return { small: best(PP_SHEET), big: best(PP_BIG) };
}
export function nestPp(w: number, h: number, qty: number, r: PpRates = PP_RATES): Nesting {
  const { small: s, big: b } = ppGrids(w, h), plan = ppPlan(s.per, b.per, qty, r), on = plan && plan.big ? b : s, c = plan && plan.big ? PP_BIG : PP_SHEET;
  return { kind: 'sheet', fits: !!plan, w: on.w, h: on.h, spacing: c.spacing, qty, sheetW: c.w, sheetH: c.h, cols: on.cols, rows: on.rows, slots: on.per, rotated: on.turned, sheets: plan ? plan.big + plan.small : 0,
    ...(plan ? { room: plan.big * b.per + plan.small * s.per, pp: { ...plan, perBig: b.per, perSmall: s.per } } : {}) };
}

export function nestSticker(model: 'paper_sticker' | 'pp_sticker' | 'uv_dtf' | 'diecut_cards', w: number, h: number, qty: number): Nesting {
  const q = Math.max(1, Math.floor(qty) || 1);
  if (model === 'diecut_cards') {
    const f = diecutFit(w, h), k = DIECUT_SHEET;
    const dw = f?.rotated ? h : w, dh = f?.rotated ? w : h;
    return { kind: 'sheet', fits: !!f, w: dw, h: dh, spacing: k.gap, qty: q, sheetW: k.w, sheetH: k.h, cols: f?.cols ?? 0, rows: f?.rows ?? 0, slots: f?.yield ?? 0, sheets: f ? Math.ceil(q / f.yield) : 0, rotated: f?.rotated ?? false };
  }
  if (model === 'uv_dtf') {
    const c = { rollW: UV_ROLL.w, spacing: UV_ROLL.spacing };
    let across = 1;
    for (let n = 1; n <= 100; n++) { if (n * w + (n - 1) * c.spacing <= c.rollW + 0.5) across = n; else break; }
    const rows = Math.ceil(q / across);
    const length = Math.ceil(rows * h + (rows - 1) * c.spacing);
    return { kind: 'roll', fits: true, w, h, spacing: c.spacing, qty: q, sheetW: c.rollW, sheetH: length, cols: across, rows, slots: across * rows, sheets: 1 };
  }
  if (model === 'pp_sticker') return nestPp(w, h, q);
  const c = PAPER_SHEET;
  const cols = Math.floor(c.w / (w + c.spacing)), rows = Math.floor(c.h / (h + c.spacing));
  const slots = cols * rows;
  return { kind: 'sheet', fits: slots >= 1, w, h, spacing: c.spacing, qty: q, sheetW: c.w, sheetH: c.h, cols, rows, slots, sheets: slots >= 1 ? Math.ceil(q / slots) : 0, room: slots * Math.ceil(q / Math.max(1, slots)) };
}

/** Sheets the customer sends ready, each with a group of stickers (kiss-cut on paper and PP, not cut on UV DTF). Finished size in cm, standing. */
export const SET_SIZES = { A4: { w: 21, h: 29.7 }, A5: { w: 14.8, h: 21 }, A6: { w: 10.5, h: 14.8 } } as const;
export type SetSize = keyof typeof SET_SIZES;
/** On UV DTF the sheets are a little smaller, in the same proportions, so they fill the 59 cm side by side with 0.5 cm between them: two A4 lying, four A5 standing, four A6 lying (Reem, December 2026). */
export const UV_SET_SIZES: Record<SetSize, { w: number; h: number }> = { A4: { w: 20.6, h: 29.2 }, A5: { w: 14.3, h: 20.2 }, A6: { w: 10.1, h: 14.3 } };
export const setSize = (model: string | null | undefined, size: SetSize): { w: number; h: number } => (model === 'uv_dtf' ? UV_SET_SIZES : SET_SIZES)[size];
export const isSetSize = (v: unknown): v is SetSize => v === 'A4' || v === 'A5' || v === 'A6';

export type SetLay = 'up' | 'side';   // standing or lying along the roll, when the customer chooses (UV DTF)
/** How the customer's sheets sit on the printing sheet or the roll: standing or lying, whichever needs fewer printing sheets (or less film) for this quantity. */
export function nestSet(model: 'paper_sticker' | 'pp_sticker' | 'uv_dtf', size: SetSize, qty: number, turn?: SetLay): Nesting {
  const s = setSize(model, size), k = PAPER_SET_SHEET, q = Math.max(1, Math.floor(qty) || 1);
  if (model === 'pp_sticker') return nestPp(s.w, s.h, q);
  const lay = (w: number, h: number): Nesting => {
    if (model === 'uv_dtf') {
      const sp = UV_ROLL.spacing, cols = Math.floor((UV_ROLL.printW + sp) / (w + sp) + 1e-9), rows = Math.ceil(q / cols);
      return { kind: 'roll', fits: true, w, h, spacing: sp, qty: q, sheetW: UV_ROLL.w, sheetH: Math.ceil(rows * h + (rows - 1) * sp), cols, rows, slots: cols * rows, sheets: 1 };
    }
    const cols = Math.floor(k.w / (w + PAPER_SHEET.spacing)), rows = Math.floor(k.h / (h + PAPER_SHEET.spacing)), slots = cols * rows;
    return { kind: 'sheet', fits: slots >= 1, w, h, spacing: PAPER_SHEET.spacing, qty: q, sheetW: k.fullW, sheetH: k.fullH, cols, rows, slots, sheets: slots ? Math.ceil(q / slots) : 0, room: slots * Math.ceil(q / Math.max(1, slots)) };
  };
  const up = lay(s.w, s.h), side = lay(s.h, s.w);
  if (model === 'uv_dtf' && turn) return turn === 'side' ? { ...side, rotated: true } : { ...up, rotated: false };
  if (!side.fits) return { ...up, rotated: false };
  if (!up.fits) return { ...side, rotated: true };
  const better = up.kind === 'roll' ? side.sheetH < up.sheetH : side.slots > up.slots;
  return better ? { ...side, rotated: true } : { ...up, rotated: false };
}

/** A price for each ready sheet that falls with the quantity: [from this many, KWD each], in a straight line from one point to the next and level after the last. */
export type UnitCurve = readonly (readonly [number, number])[];
export function curveTotal(c: UnitCurve, qty: number, least: number): number {
  let i = 0; while (i < c.length - 1 && qty >= c[i + 1][0]) i++;
  const [q0, p0] = c[i], next = c[i + 1], each = next ? p0 + (next[1] - p0) * (Math.max(q0, qty) - q0) / (next[0] - q0) : p0;
  return Math.max(least, Math.round(each * qty * 20) / 20);   // to the nearest 50 fils
}

/** A price that falls with every printing sheet: the first costs `first`, each one after it `step` less, down to `min`, where it stays. */
export type SheetSteps = { first: number; step: number; min: number };
export const nthSheet = (s: SheetSteps, n: number) => Math.round(Math.max(s.min, s.first - s.step * (n - 1)) * 1000) / 1000;
export function stepTotal(s: SheetSteps, sheets: number): number {
  const falling = Math.min(sheets, Math.max(0, Math.ceil((s.first - s.min) / s.step)));   // the sheets that cost more than the lowest price
  return Math.round((falling * s.first - s.step * falling * (falling - 1) / 2 + (sheets - falling) * s.min) * 1000) / 1000;
}
