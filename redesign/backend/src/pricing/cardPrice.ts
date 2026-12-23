import { bleedFor, cardLayout } from '../print/cardLayout.ts';

/**
 * Tags and bookmarks: one fixed size, sold by the printed sheet (Reem's price list, December 2026). SELLING prices only, so the product page may
 * import this file and show exactly what the server charges. The list itself is on the product: pricing_config.card.
 */
export type CardConfig = {
  shape: 'tag' | 'bookmark'; w: number; h: number;                       // mm, finished size
  minQty: number;
  upTo: number[];                                                        // last sheet count of each price band; above the last one: ask for a quote
  perSheet: { single: { none: number[]; lam: number[] }; double: { none: number[]; lam: number[] } };   // KWD for one sheet, one price per band
};
export type CardChoice = { qty: number; sides: 'single' | 'double'; lamination: boolean };
export type CardPrice = { ok: true; total: number; sheets: number; perSheet: number } | { ok: false; code: 'QTY' | 'MIN_QTY' | 'TOO_MANY' };

export const cardsPerSheet = (c: Pick<CardConfig, 'shape' | 'w' | 'h'>) => cardLayout({ w: c.w, h: c.h, bleed: bleedFor(c.shape) }, 1)?.perSheet ?? 0;
export const maxCards = (c: CardConfig) => cardsPerSheet(c) * c.upTo[c.upTo.length - 1];

export function priceCard(c: CardConfig, i: CardChoice): CardPrice {
  if (!Number.isInteger(i.qty) || i.qty < 1) return { ok: false, code: 'QTY' };
  if (i.qty < c.minQty) return { ok: false, code: 'MIN_QTY' };
  const per = cardsPerSheet(c), sheets = Math.ceil(i.qty / per), rates = c.perSheet[i.sides][i.lamination ? 'lam' : 'none'], band = c.upTo.findIndex(n => sheets <= n);
  if (band < 0) return { ok: false, code: 'TOO_MANY' };
  // a bigger order never costs less than a smaller one: just under a cheaper band, the customer pays what the first order of that band costs
  let total = sheets * rates[band];
  for (let b = band + 1; b < rates.length; b++) total = Math.min(total, (c.upTo[b - 1] + 1) * rates[b]);
  return { ok: true, total: Math.round(total * 1000) / 1000, sheets, perSheet: per };
}
