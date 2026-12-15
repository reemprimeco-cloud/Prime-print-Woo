import { PricingError, kwd, type CatalogProduct, type LineInput, type PricedLine } from './types.ts';

/** Constants come from products.pricing_config. The defaults are the storefront's placeholders until Reem supplies the real ones. */
export type BagConfig = {
  limits: { w: [number, number]; h: [number, number]; d: [number, number] };
  construction: { glue: number; topFold: number; baseExtra: number; bleed: number };
  sheetPerM2: number; makingEach: number; setup: number; minOrder: number;
  tiers: [number, number, number][]; tierAbove: number; maxOnlineQty: number;
  papers: { id: string; mult: number }[];
  handles: { id: string; each: number }[];
};

export const DEFAULT_BAG_CONFIG: BagConfig = {
  limits: { w: [6, 50], h: [8, 60], d: [3, 25] },
  construction: { glue: 1.5, topFold: 3, baseExtra: 1.5, bleed: 0.3 },
  sheetPerM2: 1.2, makingEach: 0.15, setup: 5, minOrder: 10,
  tiers: [[1, 49, 1], [50, 99, 0.9], [100, 249, 0.8], [250, 499, 0.72]], tierAbove: 0.65, maxOnlineQty: 2000,
  papers: [{ id: 'p230', mult: 1 }, { id: 'p250', mult: 1.09 }],
  handles: [{ id: 'twisted', each: 0 }, { id: 'flat', each: 0 }, { id: 'ribbon', each: 0.06 }],
};

export function bagSheet(w: number, h: number, d: number, k = DEFAULT_BAG_CONFIG.construction) {
  return { w: Math.round((k.glue + 2 * w + 2 * d) * 10) / 10, h: Math.round((k.topFold + h + d / 2 + k.baseExtra) * 10) / 10 };
}

export function priceBag(p: CatalogProduct, input: LineInput): PricedLine {
  const c: BagConfig = { ...DEFAULT_BAG_CONFIG, ...(p.pricingConfig as Partial<BagConfig>) };
  const b = input.bag;
  if (!b) throw new PricingError('BAD_SIZE', 'Bag size is required', 'bag');
  if (!Number.isInteger(input.qty) || input.qty < 1) throw new PricingError('BAD_QTY', 'Quantity must be a whole number of at least 1', 'qty');
  for (const k of ['w', 'h', 'd'] as const) {
    const [lo, hi] = c.limits[k];
    if (!(Number.isFinite(b[k]) && b[k] >= lo && b[k] <= hi)) throw new PricingError('BAD_SIZE', `${k} must be between ${lo} and ${hi} cm`, k);
  }
  const paper = c.papers.find(x => x.id === b.paper);
  if (!paper) throw new PricingError('UNKNOWN_VALUE', `Unknown paper "${b.paper}"`, 'paper');
  const handle = c.handles.find(x => x.id === b.handle);
  if (!handle) throw new PricingError('UNKNOWN_VALUE', `Unknown handle "${b.handle}"`, 'handle');

  const qty = input.qty;
  if (qty > c.maxOnlineQty) return { productId: p.id, qty, unit: 0, total: 0, lines: [], quote: true };

  const k = c.construction;
  const sheet = bagSheet(b.w, b.h, b.d, k);
  const area = ((sheet.w + 2 * k.bleed) / 100) * ((sheet.h + 2 * k.bleed) / 100);
  const factor = c.tiers.find(([a, z]) => qty >= a && qty <= z)?.[2] ?? c.tierAbove;
  const fullEach = area * c.sheetPerM2 * paper.mult + c.makingEach + handle.each;
  const each = fullEach * factor;
  const raw = c.setup + each * qty;
  const total = kwd(Math.max(c.minOrder, raw));
  return {
    productId: p.id, qty, total, unit: total / qty, lines: [],
    detail: { sheet, factor, each: kwd(each), setup: c.setup, minApplied: raw < c.minOrder },
  };
}
