import { PricingError, kwd, type CatalogProduct, type LineInput, type PricedLine } from './types.ts';
import { priceCard, priceSheets, type CardConfig, type SheetList } from './cardPrice.ts';
import { DIECUT_SHEET, diecutFit } from './geometry.ts';

/**
 * Ported from the live theme's inc/diecut-cards-calculator.php (Reem's figures).
 * SERVER ONLY: this holds the sheet cost and the markup. The storefront never imports it; it only receives prices.
 */
export type DiecutConfig = {
  sheetCost: number; laminationCost: number; twoSideCost: number; minQty: number; minPrice: number;
  markups: { upTo: number; markup: number }[]; markupAbove: number;
};
export const DIECUT: DiecutConfig = {
  sheetCost: 0.5, laminationCost: 0.05, twoSideCost: 0.05, minQty: 50, minPrice: 5,
  markups: [{ upTo: 500, markup: 0.6 }, { upTo: 1000, markup: 0.45 }], markupAbove: 0.35,
};
const MAX_QTY = 1_000_000;

export function priceDiecut(p: CatalogProduct, input: LineInput): PricedLine {
  const c = { ...DIECUT, ...(p.pricingConfig as Partial<DiecutConfig>) };
  const d = input.diecut, card = (p.pricingConfig as { card?: CardConfig }).card;   // tags and bookmarks: fixed size, own price list
  if (!d) throw new PricingError('BAD_SIZE', 'Size is required', 'diecut');
  if (!(Number.isFinite(d.w) && d.w >= 0.1) || !(Number.isFinite(d.h) && d.h >= 0.1)) throw new PricingError('BAD_SIZE', 'Enter a width and height of at least 0.1 cm', 'size');
  if (card) {
    const lam = d.lamination ?? '', sides = d.sides ?? 'single';
    if (!['', 'matt', 'gloss'].includes(lam)) throw new PricingError('UNKNOWN_VALUE', `Unknown lamination "${lam}"`, 'lamination');
    if (!['single', 'double'].includes(sides)) throw new PricingError('UNKNOWN_VALUE', `Unknown sides "${sides}"`, 'sides');
    if (Math.abs(d.w * 10 - card.w) > 0.01 || Math.abs(d.h * 10 - card.h) > 0.01) throw new PricingError('BAD_SIZE', `This product is ${card.w} × ${card.h} mm`, 'size');
    const r = priceCard(card, { qty: input.qty, sides, lamination: !!lam });
    if (!r.ok) throw new PricingError('BAD_QTY', r.code === 'MIN_QTY' ? `Minimum order is ${card.minQty} pieces` : r.code === 'TOO_MANY' ? 'Ask us for a quote for this quantity' : 'Enter a whole number of pieces', 'qty');
    return { productId: p.id, qty: input.qty, total: r.total, unit: r.total / input.qty, lines: [], detail: { yield: r.perSheet, sheets: r.sheets, shape: card.shape } };
  }
  if (!Number.isInteger(input.qty) || input.qty > MAX_QTY) throw new PricingError('BAD_QTY', 'Enter a whole number of pieces', 'qty');
  if (input.qty < c.minQty) throw new PricingError('BAD_QTY', `Minimum order is ${c.minQty} pieces`, 'qty');
  const lam = d.lamination ?? '', sides = d.sides ?? 'single';
  if (!['', 'matt', 'gloss'].includes(lam)) throw new PricingError('UNKNOWN_VALUE', `Unknown lamination "${lam}"`, 'lamination');
  if (!['single', 'double'].includes(sides)) throw new PricingError('UNKNOWN_VALUE', `Unknown sides "${sides}"`, 'sides');
  const fit = diecutFit(d.w, d.h);
  if (!fit) throw new PricingError('BAD_SIZE', `That size is bigger than our ${DIECUT_SHEET.fullW} × ${DIECUT_SHEET.fullH} cm sheet. Ask us for a custom quote.`, 'size');

  const list = (p.pricingConfig as { sheets?: SheetList }).sheets;   // any size, on the same price per sheet as the tags
  if (list) {
    const r = priceSheets(list, fit.yield, { qty: input.qty, sides, lamination: !!lam });
    if (!r.ok) throw new PricingError('BAD_QTY', r.code === 'MIN_QTY' ? `Minimum order is ${list.minQty} pieces` : 'Ask us for a quote for this quantity', 'qty');
    return { productId: p.id, qty: input.qty, total: r.total, unit: r.total / input.qty, lines: [], detail: { yield: fit.yield, cols: fit.cols, rows: fit.rows, rotated: fit.rotated, sheets: r.sheets, shape: d.shape } };
  }
  const sheets = Math.ceil(input.qty / fit.yield);
  const perSheet = c.sheetCost + (lam ? c.laminationCost : 0) + (sides === 'double' ? c.twoSideCost : 0);
  const markup = c.markups.find(m => input.qty <= m.upTo)?.markup ?? c.markupAbove;
  const raw = sheets * perSheet * (1 + markup);
  const total = kwd(Math.max(raw, c.minPrice));
  return { productId: p.id, qty: input.qty, total, unit: total / input.qty, lines: [],
    detail: { yield: fit.yield, cols: fit.cols, rows: fit.rows, rotated: fit.rotated, sheets, minApplied: raw < c.minPrice, shape: d.shape } };
}
