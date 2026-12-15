/**
 * Paper bag pricing. Mirrors the live theme's inc/paper-bag-calculator.php
 * exactly (same construction, constants, tiers and minimum), plus a paper and
 * handle choice. The constants are PLACEHOLDERS until Prime supplies the real
 * formula (see PRODUCT.md); change them here and in the PHP together.
 */
export const BAG_LIMITS = { w: [6, 50], h: [8, 60], d: [3, 25] } as const;
export const BAG_CONSTRUCTION = { glue: 1.5, topFold: 3, baseExtra: 1.5, bleed: 0.3 };
export const BAG_CONSTANTS = {
  sheetPerM2: 1.2,      // paper + print per m² of flat sheet (bleed included)
  makingEach: 0.15,     // folding, gluing, handles, per bag
  setup: 5,             // one-off per order: plates / setup / die
  minOrder: 10,         // smallest charge for a run
  tiers: [[1, 49, 1], [50, 99, .9], [100, 249, .8], [250, 499, .72]] as [number, number, number][],
  tierAbove: .65,
  maxOnlineQty: 2000,   // bigger runs are quoted by hand
};
export const BAG_PAPERS = [
  // Paper bags are made on 230gsm or 250gsm only. The 250gsm step (+9%, about the weight ratio) is a placeholder rate like the rest.
  { id: 'p230', label: { en: '230gsm', ar: '230 غم' }, mult: 1 },
  { id: 'p250', label: { en: '250gsm', ar: '250 غم' }, mult: 1.09 },
];
export const BAG_HANDLES = [
  { id: 'twisted', label: { en: 'Twisted paper', ar: 'حبل ورقي ملفوف' }, each: 0 },
  { id: 'flat', label: { en: 'Flat paper', ar: 'مقبض ورقي مسطح' }, each: 0 },
  { id: 'ribbon', label: { en: 'Ribbon', ar: 'شريطة' }, each: .06 },
];
export const BAG_PRESETS = [
  { id: 's', label: { en: 'Small', ar: 'صغير' }, w: 18, h: 22, d: 8 },
  { id: 'm', label: { en: 'Medium', ar: 'وسط' }, w: 25, h: 32, d: 10 },
  { id: 'l', label: { en: 'Large', ar: 'كبير' }, w: 32, h: 42, d: 12 },
];

export type BagInput = { w: number; h: number; d: number; qty: number; paper: string; handle: string };

export const bagFactor = (q: number) => BAG_CONSTANTS.tiers.find(([a, b]) => q >= a && q <= b)?.[2] ?? BAG_CONSTANTS.tierAbove;

export function bagSheet(w: number, h: number, d: number) {
  const k = BAG_CONSTRUCTION;
  return { w: Math.round((k.glue + 2 * w + 2 * d) * 10) / 10, h: Math.round((k.topFold + h + d / 2 + k.baseExtra) * 10) / 10 };
}

export function bagErrors(i: BagInput) {
  const e: Partial<Record<'w' | 'h' | 'd' | 'qty', [number, number]>> = {};
  (['w', 'h', 'd'] as const).forEach(k => { const [lo, hi] = BAG_LIMITS[k]; if (!(i[k] >= lo && i[k] <= hi)) e[k] = [lo, hi]; });
  if (!(i.qty >= 1)) e.qty = [1, BAG_CONSTANTS.maxOnlineQty];
  return e;
}

export function bagPrice(i: BagInput) {
  const c = BAG_CONSTANTS, k = BAG_CONSTRUCTION;
  const qty = Math.max(1, Math.floor(i.qty));
  const sheet = bagSheet(i.w, i.h, i.d);
  const area = ((sheet.w + 2 * k.bleed) / 100) * ((sheet.h + 2 * k.bleed) / 100);
  const paper = BAG_PAPERS.find(p => p.id === i.paper) ?? BAG_PAPERS[0];
  const handle = BAG_HANDLES.find(h => h.id === i.handle) ?? BAG_HANDLES[0];
  const factor = bagFactor(qty);
  const sheetEach = area * c.sheetPerM2 * paper.mult;
  const fullEach = sheetEach + c.makingEach + handle.each;
  const each = fullEach * factor;
  const raw = c.setup + each * qty;
  const total = Math.round(Math.max(c.minOrder, raw) * 1000) / 1000;
  return {
    qty, sheet, area, factor, paper, handle,
    sheetEach, makingEach: c.makingEach, handleEach: handle.each,
    discount: (fullEach - each) * qty, setup: c.setup, minApplied: raw < c.minOrder,
    each: Math.round(each * 1000) / 1000, total, unit: total / qty,
    quote: qty > c.maxOnlineQty,
  };
}
