/** Where cards sit on the shop's 33 x 48 cm sheet. Geometry only (no costs, no Node modules): the price, the print file and the product page all use this one. */
export const SHEET = { w: 330, h: 480, margin: 10 };   // mm; the press prints inside the margin
export const CARD_BLEED = 1.5;                         // mm on every side
export const MARK_ROOM = 17;                           // a free band this wide, on the sides or at top and bottom, for the registration marks
export type SheetLayout = { cols: number; rows: number; perSheet: number; sheets: number; rotated: boolean; x: number; y: number; cellW: number; cellH: number };

/** As many as fit, upright or turned, each with its full bleed, leaving one free band for the registration marks. */
export function cardLayout(s: { w: number; h: number; bleed: number }, qty: number): SheetLayout | null {
  const aw = SHEET.w - 2 * SHEET.margin, ah = SHEET.h - 2 * SHEET.margin;
  const best = (rotated: boolean) => {
    const cw = (rotated ? s.h : s.w) + 2 * s.bleed, ch = (rotated ? s.w : s.h) + 2 * s.bleed;
    const C = Math.floor(aw / cw + 1e-9), R = Math.floor(ah / ch + 1e-9); let top: SheetLayout | null = null;
    for (const [cols, rows] of [[C, R], [C - 1, R], [C, R - 1]]) {
      if (cols < 1 || rows < 1) continue;
      const x = (SHEET.w - cols * cw) / 2, y = (SHEET.h - rows * ch) / 2;
      if (x < MARK_ROOM && y < MARK_ROOM) continue;
      if (!top || cols * rows > top.perSheet) top = { cols, rows, perSheet: cols * rows, sheets: Math.ceil(Math.max(1, qty) / (cols * rows)), rotated, x, y, cellW: cw, cellH: ch };
    }
    return top;
  };
  const a = best(false), b = best(true);
  return a && (!b || b.perSheet <= a.perSheet) ? a : b;
}

