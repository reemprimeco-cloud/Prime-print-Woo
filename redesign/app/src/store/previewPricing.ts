/**
 * Stands in for the pricing server in the preview. It knows SELL prices only (see previewPricing.generated.ts):
 * no costs, margins or markups ever reach the browser. In the real site this is one API call that returns the same numbers;
 * backend/test/preview.test.ts proves this file agrees with the real engine on every reference case.
 */
import { SELL } from './previewPricing.generated.ts';
import { priceSheets, type SheetList } from '../../../backend/src/pricing/cardPrice.ts';
import { curveTotal, diecutFit, nestSet, nestSticker, nthSheet, stepTotal, type SetLay, type SetSize, type UnitCurve } from '../../../backend/src/pricing/geometry.ts';

export type CalcModel = 'paper_sticker' | 'pp_sticker' | 'uv_dtf' | 'diecut_cards';
export type CalcInput = { w: number; h: number; qty: number; extra?: boolean; sides?: 'single' | 'double'; lamination?: '' | 'matt' | 'gloss'; list?: SheetList; /** each piece is a ready sheet with a group of stickers */ set?: SetSize; /** UV DTF sheets: standing or lying, when chosen */ lay?: SetLay };
export type CalcOut = { ok: true; total: number; unit: number; d: Record<string, number | boolean> } | { ok: false; code: 'SIZE' | 'QTY' | 'TOO_BIG' | 'MIN_QTY' | 'TOO_MANY' };

const kwd = (n: number) => Math.round(n * 1000) / 1000;
export const DIECUT_MIN_QTY = SELL.diecut.minQty;
/** PP sheets sold at a price each (A5). */
export const setCurve = (size: SetSize) => (SELL.pp.setUnit as Partial<Record<SetSize, UnitCurve>>)[size];
/** Ready paper sheets: the price of each printing sheet falls (see stepTotal). */
export const PAPER_STEPS = SELL.paper.setSteps;
/** What the next printing sheet costs, and the lowest it gets, with lamination in it when chosen. */
export const nextSheet = (sheets: number, lamination: boolean) => { const l = lamination ? SELL.paper.lamination : 0; return { price: kwd(nthSheet(PAPER_STEPS, sheets + 1) + l), min: kwd(PAPER_STEPS.min + l) }; };

export function previewPrice(model: CalcModel, i: CalcInput): CalcOut {
  const set = i.set && model !== 'diecut_cards' && Number.isInteger(i.qty) && i.qty >= 1 ? nestSet(model, i.set, i.qty, i.lay) : null;
  const curve = model === 'pp_sticker' && i.set ? setCurve(i.set) : undefined;
  if (set) { const n = set; i = { w: n.w, h: n.h, qty: i.qty, extra: model !== 'uv_dtf' && i.extra }; }
  if (!(Number.isFinite(i.w) && i.w >= 0.1 && Number.isFinite(i.h) && i.h >= 0.1)) return { ok: false, code: 'SIZE' };
  if (!(Number.isInteger(i.qty) && i.qty >= 1 && i.qty <= 1_000_000)) return { ok: false, code: 'QTY' };
  if (model === 'uv_dtf') {
    const n = set ?? nestSticker('uv_dtf', i.w, i.h, i.qty);
    const raw = n.sheetH * SELL.uv.ratePerCm;
    const sheetTotal = kwd(Math.max(raw, SELL.uv.minOrder));
    const cutting = i.extra ? kwd(i.qty * SELL.uv.cuttingPerPiece) : 0;
    const total = kwd(sheetTotal + cutting);
    return { ok: true, total, unit: total / i.qty, d: { lengthCm: n.sheetH, sheetTotal, cutting, minApplied: raw < SELL.uv.minOrder } };
  }
  if (model === 'diecut_cards') {
    if (i.qty < SELL.diecut.minQty) return { ok: false, code: 'MIN_QTY' };
    const fit = diecutFit(i.w, i.h);
    if (!fit) return { ok: false, code: 'TOO_BIG' };
    if (i.list) {
      const r = priceSheets(i.list, fit.yield, { qty: i.qty, sides: i.sides ?? 'single', lamination: !!i.lamination });
      return r.ok ? { ok: true, total: r.total, unit: r.total / i.qty, d: { sheets: r.sheets, minApplied: false } } : { ok: false, code: r.code };
    }
    const sheets = Math.ceil(i.qty / fit.yield);
    const band = SELL.diecut.bands.find(b => b.upTo === null || i.qty <= b.upTo)!;
    const sell = (band.sell as Record<string, number>)[`${i.lamination ? 1 : 0}${i.sides === 'double' ? 1 : 0}`];
    const raw = sheets * sell;
    const total = kwd(Math.max(raw, SELL.diecut.minPrice));
    return { ok: true, total, unit: total / i.qty, d: { sheets, minApplied: raw < SELL.diecut.minPrice } };
  }
  const n = set ?? nestSticker(model, i.w, i.h, i.qty);
  if (!n.fits) return { ok: false, code: 'TOO_BIG' };
  if (model === 'paper_sticker') {
    const price = SELL.paper.tiers.find(t => n.sheets >= t.min && n.sheets <= t.max)?.price ?? SELL.paper.above;
    const lam = i.extra ? n.sheets * SELL.paper.lamination : 0;
    const sum = set ? stepTotal(SELL.paper.setSteps, n.sheets) : n.sheets * price;
    const raw = sum + lam;
    const total = kwd(Math.max(raw, SELL.paper.minOrder));
    return { ok: true, total, unit: total / i.qty, d: { minApplied: raw < SELL.paper.minOrder, sheets: n.sheets, sheetPrice: set ? kwd(sum / n.sheets) : price, sheetSum: kwd(sum), lamination: kwd(lam) } };
  }
  const { big, small } = n.pp!, base = curve ? curveTotal(curve, i.qty, SELL.pp.setMin) : n.pp!.base, discount = curve ? 0 : n.pp!.discount;
  const lam = i.extra ? big * SELL.pp.laminationBig + small * SELL.pp.lamination : 0;
  const total = kwd(base - discount + lam);
  return { ok: true, total, unit: total / i.qty, d: { sheets: n.sheets, ...(curve ? { each: true } : { big, small }), baseCost: kwd(base), discount: kwd(discount), lamination: kwd(lam), large: i.qty > SELL.pp.largeOrderQty } };
}

/** The most sheets that cost the same as `qty` of them (the free places on the printing sheet, or the film already paid for). */
export function sameTotal(model: CalcModel, i: CalcInput): number {
  const first = previewPrice(model, i); if (!first.ok) return i.qty;
  if (model === 'paper_sticker' || (model === 'pp_sticker' && !(i.set && setCurve(i.set)))) return (i.set ? nestSet(model, i.set, i.qty) : nestSticker(model, i.w, i.h, i.qty)).room ?? i.qty;   // the free places on the sheets
  let q = i.qty;
  for (let k = 0; k < 60; k++) { const n = previewPrice(model, { ...i, qty: q + 1 }); if (!n.ok || Math.abs(n.total - first.total) > .0005) break; q++; }
  return q;
}
