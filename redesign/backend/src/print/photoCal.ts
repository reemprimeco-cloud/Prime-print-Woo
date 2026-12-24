/**
 * The photo calendar: 12 pages of 12.7 x 17.78 cm, each with one of the customer's pictures over the month. The page and the sheets are the shop's own
 * files; this says where the picture goes on them. Shared by the product page (preview), the checkout and the print file. No Node code here.
 */
export const CAL = {
  page: { w: 127, h: 177.8 },   // mm
  /** The picture on the page, mm from its top left corner (the black frame in the shop's drawing, which is not printed). */
  frame: { x: 6, y: 5.3, w: 115, h: 79.9 },
  /** The shop's sheet: 33 x 48 cm, 2 x 2 pages with 5 mm between them. Sheet 1 holds months 1, 4, 7, 10 so the cut stacks are already in order. */
  sheet: { w: 330, h: 480, x: 35.5, y: 59.7, gap: 5 },
  sheets: [[1, 4, 7, 10], [2, 5, 8, 11], [3, 6, 9, 12]],
} as const;
export const CAL_MONTHS = 12, CAL_GOOD_DPI = 200, CAL_MIN_DPI = 72;
/** One month: which of the customer's files (1 = the first), its page in a PDF, the turn, and the part of the turned picture that shows [x, y, w, h], 0 to 1. */
export type CalMonth = { d: number; p?: number; r: 0 | 90 | 180 | 270; c: [number, number, number, number] };
export type CalPlan = { list: CalMonth[]; approved: true };

/** Where month `m` (1 to 12) sits: its sheet (0 to 2) and the page's top left corner on it, mm. */
export function calPlace(m: number) {
  const sheet = CAL.sheets.findIndex(s => (s as readonly number[]).includes(m)), i = (CAL.sheets[sheet] as readonly number[]).indexOf(m);
  return { sheet, x: CAL.sheet.x + (i % 2) * (CAL.page.w + CAL.sheet.gap), y: CAL.sheet.y + (i >> 1) * (CAL.page.h + CAL.sheet.gap) };
}
/** The part of a (turned) picture that fills the frame: `zoom` 1 shows as much as fits, `cx`/`cy` the middle of what shows, 0 to 1. Always inside the picture. */
export function calCrop(w: number, h: number, zoom = 1, cx = .5, cy = .5): [number, number, number, number] {
  const f = CAL.frame.w / CAL.frame.h, a = w / h, z = Math.max(1, zoom), cw = Math.min(1, f / a) / z, ch = Math.min(1, a / f) / z;
  const at = (c: number, s: number) => Math.min(1 - s, Math.max(0, c - s / 2)), r = (v: number) => Math.round(v * 1e5) / 1e5;
  return [r(at(cx, cw)), r(at(cy, ch)), r(cw), r(ch)];
}
/** Dots per inch of the picture in its frame. `w`: the turned picture's width in pixels. */
export const calDpi = (w: number, c: CalMonth['c']) => Math.round(w * c[2] / (CAL.frame.w / 25.4));
/** What the order, the cart and the job ticket say about it. */
export const calSpec = () => [
  { group: { en: 'Size', ar: 'المقاس' }, value: { en: '12.7 × 17.7 cm (5 × 7 in)', ar: '12.7 × 17.7 سم (5 × 7 إنش)' } },
  { group: { en: 'Pictures', ar: 'الصور' }, value: { en: '12, one for each month', ar: '12 صورة، لكل شهر صورة' } },
];
