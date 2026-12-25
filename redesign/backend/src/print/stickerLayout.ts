/** Where the customer's ready sheets sit on the shop's own cutter sheets. Millimetres. Pure: the production text and the print files count the same. */
import { ppPlan, SET_SIZES, type SetSize } from '../pricing/geometry.ts';

export type CutterSheet = 'pp40' | 'pp120' | 'paper';
export const SHEET_GAP = 4;   // mm between two customer sheets
/** x, y, w, h: where stickers may go. PP: 15 mm inside the registration marks. Paper: 15 mm from the edge of the sheet. */
export const CUTTER: Record<CutterSheet, { w: number; h: number; x: number; y: number; aw: number; ah: number; label: string; name: string }> = {
  pp40: { w: 400, h: 914, x: 44.55, y: 44.55, aw: 310.9, ah: 824.9, label: '91.4 × 40', name: 'PP_91.4x40' },
  pp120: { w: 914, h: 1200, x: 54.5, y: 54.5, aw: 805, ah: 1091, label: '91.4 × 120', name: 'PP_91.4x120' },
  paper: { w: 330, h: 700, x: 15, y: 15, aw: 300, ah: 670, label: '33 × 70', name: 'Paper_33x70' },
};
export type CutterJob = { sheet: CutterSheet; copies: number; per: number; cols: number; rows: number; /** the customer's sheets lie on their side */ turned: boolean; w: number; h: number; x: number; y: number };

export function fitCutter(sheet: CutterSheet, size: SetSize): Omit<CutterJob, 'copies'> {
  const c = CUTTER[sheet], s = SET_SIZES[size], g = SHEET_GAP;
  const lay = (turned: boolean) => { const w = (turned ? s.h : s.w) * 10, h = (turned ? s.w : s.h) * 10, cols = Math.floor((c.aw + g) / (w + g) + 1e-6), rows = Math.floor((c.ah + g) / (h + g) + 1e-6); return { sheet, per: cols * rows, cols, rows, turned, w, h, x: c.x + (c.aw - cols * (w + g) + g) / 2, y: c.y + (c.ah - rows * (h + g) + g) / 2 }; };
  const up = lay(false), side = lay(true); return side.per > up.per ? side : up;
}
/** The sheets the customer paid for. Paper: 33 × 70. PP: large sheets, small ones, or both, as the price was worked out. */
export function cutterJobs(model: 'paper_sticker' | 'pp_sticker', size: SetSize, qty: number): CutterJob[] {
  if (model === 'paper_sticker') { const f = fitCutter('paper', size); return [{ ...f, copies: Math.ceil(qty / f.per) }]; }
  const s = fitCutter('pp40', size), b = fitCutter('pp120', size), p = ppPlan(s.per, b.per, qty)!;
  return [...(p.big ? [{ ...b, copies: p.big }] : []), ...(p.small ? [{ ...s, copies: p.small }] : [])];
}
