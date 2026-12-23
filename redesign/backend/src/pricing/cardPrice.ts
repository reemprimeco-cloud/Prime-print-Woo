import { bleedFor, cardLayout } from '../print/cardLayout.ts';

/**
 * Tags and bookmarks: one fixed size, sold by the printed sheet, or by the piece (Reem's price lists, December 2026). SELLING prices only, so the product page may
 * import this file and show exactly what the server charges. The list itself is on the product: pricing_config.card.
 */
export type CardConfig = {
  shape: 'tag' | 'bookmark'; w: number; h: number;                       // mm, finished size
  minQty: number;
  upTo: number[];                                                        // last sheet count of each price band; above the last one: ask for a quote
  perSheet: { single: { none: number[]; lam: number[] }; double: { none: number[]; lam: number[] } };   // KWD for one sheet, one price per band
  /** Priced by the piece instead (bookmarks): [pieces, KWD for one piece], smallest first. Between two points the total rises evenly; above the last its piece price stays. */
  byPiece?: [number, number][];
};
/** Every total is a whole number of dinars, rounded up. */
const whole = (kwd: number) => Math.ceil(kwd - 1e-6);
/** One side without lamination, for a product priced by the piece. */
function pieces(points: [number, number][], qty: number): number {
  const i = points.findIndex(([q]) => qty <= q), [q1, u1] = points[i < 0 ? points.length - 1 : i];
  if (i <= 0) return qty * u1;
  const [q0, u0] = points[i - 1];
  return q0 * u0 + (qty - q0) * (q1 * u1 - q0 * u0) / (q1 - q0);
}
export type CardChoice = { qty: number; sides: 'single' | 'double'; lamination: boolean };
export type CardPrice = { ok: true; total: number; sheets: number; perSheet: number } | { ok: false; code: 'QTY' | 'MIN_QTY' | 'TOO_MANY' };

export const cardsPerSheet = (c: Pick<CardConfig, 'shape' | 'w' | 'h'>) => cardLayout({ w: c.w, h: c.h, bleed: bleedFor(c.shape) }, 1)?.perSheet ?? 0;
export const maxCards = (c: CardConfig) => cardsPerSheet(c) * c.upTo[c.upTo.length - 1];

/** The same price per sheet for a card of any size (die-cut cards): only how many fit one sheet changes. */
export type SheetList = Pick<CardConfig, 'minQty' | 'upTo' | 'perSheet'>;
export const SHEET_LIST_MIN = 5;                                          // KWD, the smallest order (what 50 tags cost)
export function priceSheets(c: SheetList, perSheet: number, i: CardChoice): CardPrice {
  const r = priceCard({ ...c, shape: 'tag', w: 0, h: 0 }, i, perSheet);
  return r.ok ? { ...r, total: Math.max(r.total, SHEET_LIST_MIN) } : r;
}

export function priceCard(c: CardConfig, i: CardChoice, perSheet?: number): CardPrice {
  if (!Number.isInteger(i.qty) || i.qty < 1) return { ok: false, code: 'QTY' };
  if (i.qty < c.minQty) return { ok: false, code: 'MIN_QTY' };
  const per = perSheet ?? cardsPerSheet(c), sheets = Math.ceil(i.qty / per), rates = c.perSheet[i.sides][i.lamination ? 'lam' : 'none'], band = c.upTo.findIndex(n => sheets <= n);
  if (band < 0) return { ok: false, code: 'TOO_MANY' };
  if (c.byPiece?.length) {   // both sides and lamination add what they add for each sheet in the price list
    const total = pieces(c.byPiece, i.qty) + sheets * (rates[band] - c.perSheet.single.none[band]);
    return { ok: true, total: whole(total), sheets, perSheet: per };
  }
  // a bigger order never costs less than a smaller one: just under a cheaper band, the customer pays what the first order of that band costs
  let total = sheets * rates[band];
  for (let b = band + 1; b < rates.length; b++) total = Math.min(total, (c.upTo[b - 1] + 1) * rates[b]);
  return { ok: true, total: whole(total), sheets, perSheet: per };
}
