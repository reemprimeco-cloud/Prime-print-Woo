/**
 * PUBLIC geometry for stickers and UV DTF: sheet and roll sizes, spacing, and where the pieces sit.
 * Nothing here is a cost or a margin, so the storefront preview may import it. Prices and cost rates are in
 * stickers.ts, which is server only.
 */
import { bleedFor, cardLayout } from '../print/cardLayout.ts';

export const PAPER_SHEET = { w: 26, h: 62, spacing: 0.2 };   // usable printing area, cm
/** Paper stickers ordered as ready sheets (A4, A5, A6) use the whole 33 × 70 cm sheet, with 1 cm kept free on every side (Reem, December 2026). Single pieces keep the area above. */
export const PAPER_SET_SHEET = { w: 31, h: 68, fullW: 33, fullH: 70 };
export const PP_SHEET = { w: 82, h: 32, spacing: 0.2 };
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
  const c = model === 'paper_sticker' ? PAPER_SHEET : PP_SHEET;
  const cols = Math.floor(c.w / (w + c.spacing)), rows = Math.floor(c.h / (h + c.spacing));
  const slots = cols * rows;
  return { kind: 'sheet', fits: slots >= 1, w, h, spacing: c.spacing, qty: q, sheetW: c.w, sheetH: c.h, cols, rows, slots, sheets: slots >= 1 ? Math.ceil(q / slots) : 0 };
}

/** Sheets the customer sends ready, each with a group of stickers (kiss-cut on paper and PP, not cut on UV DTF). Finished size in cm, standing. */
export const SET_SIZES = { A4: { w: 21, h: 29.7 }, A5: { w: 14.8, h: 21 }, A6: { w: 10.5, h: 14.8 } } as const;
export type SetSize = keyof typeof SET_SIZES;
export const isSetSize = (v: unknown): v is SetSize => v === 'A4' || v === 'A5' || v === 'A6';

export type SetLay = 'up' | 'side';   // standing or lying along the roll, when the customer chooses (UV DTF)
/** How the customer's sheets sit on the printing sheet or the roll: standing or lying, whichever needs fewer printing sheets (or less film) for this quantity. */
export function nestSet(model: 'paper_sticker' | 'pp_sticker' | 'uv_dtf', size: SetSize, qty: number, turn?: SetLay): Nesting {
  const s = SET_SIZES[size], k = PAPER_SET_SHEET, q = Math.max(1, Math.floor(qty) || 1);
  const lay = (w: number, h: number): Nesting => {
    if (model === 'uv_dtf') {
      const sp = UV_ROLL.spacing, cols = Math.floor((UV_ROLL.printW + sp) / (w + sp) + 1e-9), rows = Math.ceil(q / cols);
      return { kind: 'roll', fits: true, w, h, spacing: sp, qty: q, sheetW: UV_ROLL.w, sheetH: Math.ceil(rows * h + (rows - 1) * sp), cols, rows, slots: cols * rows, sheets: 1 };
    }
    if (model === 'pp_sticker') return nestSticker(model, w, h, q);
    const cols = Math.floor(k.w / (w + PAPER_SHEET.spacing)), rows = Math.floor(k.h / (h + PAPER_SHEET.spacing)), slots = cols * rows;
    return { kind: 'sheet', fits: slots >= 1, w, h, spacing: PAPER_SHEET.spacing, qty: q, sheetW: k.fullW, sheetH: k.fullH, cols, rows, slots, sheets: slots ? Math.ceil(q / slots) : 0 };
  };
  const up = lay(s.w, s.h), side = lay(s.h, s.w);
  if (model === 'uv_dtf' && turn) return turn === 'side' ? { ...side, rotated: true } : { ...up, rotated: false };
  if (!side.fits) return { ...up, rotated: false };
  if (!up.fits) return { ...side, rotated: true };
  const better = up.kind === 'roll' ? side.sheetH < up.sheetH : side.slots > up.slots;
  return better ? { ...side, rotated: true } : { ...up, rotated: false };
}

/** A price that falls with every printing sheet: the first costs `first`, each one after it `step` less, down to `min`, where it stays. */
export type SheetSteps = { first: number; step: number; min: number };
export const nthSheet = (s: SheetSteps, n: number) => Math.round(Math.max(s.min, s.first - s.step * (n - 1)) * 1000) / 1000;
export function stepTotal(s: SheetSteps, sheets: number): number {
  const falling = Math.min(sheets, Math.max(0, Math.ceil((s.first - s.min) / s.step)));   // the sheets that cost more than the lowest price
  return Math.round((falling * s.first - s.step * falling * (falling - 1) / 2 + (sheets - falling) * s.min) * 1000) / 1000;
}
