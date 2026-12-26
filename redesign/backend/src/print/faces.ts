/**
 * Straight-cut cards sold from a price table (business cards): the choices on the product page say the size, which way the card lies and whether the back is
 * printed. Pure, no Node modules: the product page and the print file read the choices with the same function.
 */
export type Faces = {
  /** the choice that holds the size, and the finished size of each of its values, mm */ size: string; sizes: Record<string, { w: number; h: number }>;
  /** the choice for upright or lying down, and its upright value */ turn?: string; tall?: string;
  /** the choice that says what is printed, and its values with a printed back */ print: string; both: string[];
};
export type FacesNow = { w: number; h: number; both: boolean };

/** Null when a choice is missing or no longer known (renamed in the back office): the page then takes a plain file. `first`: the value used when none was sent. */
export function facesOf(f: Faces | null | undefined, chosen: Record<string, unknown> | null | undefined, first: (group: string) => string | undefined = () => undefined): FacesNow | null {
  if (!f?.size || !f.print || !f.sizes) return null;
  const of = (g: string) => String(chosen?.[g] ?? first(g) ?? ''), s = Object.hasOwnProperty.call(f.sizes, of(f.size)) ? f.sizes[of(f.size)] : null, print = of(f.print);
  if (!s || !(s.w >= 20) || !(s.h >= 20) || !print) return null;
  const tall = !!f.turn && of(f.turn) === f.tall;
  return { w: tall ? s.h : s.w, h: tall ? s.w : s.h, both: Array.isArray(f.both) && f.both.includes(print) };
}

/** The shop's 33 x 23 cm sheet, standing: 12 cards of 9 x 5 or 8.5 x 4.5 cm, cut on the guillotine. */
export const FLAT_SHEET = { w: 230, h: 330, margin: 5 };
export function flatLayout(s: { w: number; h: number; bleed: number }, qty: number) {
  const best = (rotated: boolean) => {
    const cw = (rotated ? s.h : s.w) + 2 * s.bleed, ch = (rotated ? s.w : s.h) + 2 * s.bleed;
    const cols = Math.floor((FLAT_SHEET.w - 2 * FLAT_SHEET.margin) / cw + 1e-9), rows = Math.floor((FLAT_SHEET.h - 2 * FLAT_SHEET.margin) / ch + 1e-9), n = cols * rows;
    return n ? { cols, rows, perSheet: n, sheets: Math.ceil(Math.max(1, qty) / n), rotated, x: (FLAT_SHEET.w - cols * cw) / 2, y: (FLAT_SHEET.h - rows * ch) / 2, cellW: cw, cellH: ch } : null;
  };
  const a = best(false), b = best(true);
  if (!a || !b) return a ?? b;
  const room = (l: typeof a) => Math.min(l.x, l.y);   // as many either way: the one with more free paper around it, for the press grippers
  return b.perSheet > a.perSheet || (b.perSheet === a.perSheet && room(b) > room(a)) ? b : a;
}
