/**
 * Stands in for the pricing server in the preview. It knows SELL prices only (see previewPricing.generated.ts):
 * no costs, margins or markups ever reach the browser. In the real site this is one API call that returns the same numbers;
 * backend/test/preview.test.ts proves this file agrees with the real engine on every reference case.
 */
import { SELL } from './previewPricing.generated.ts';
import { priceSheets, type SheetList } from '../../../backend/src/pricing/cardPrice.ts';
import { diecutFit, nestSet, nestSticker, nthSheet, stepTotal, type SetLay, type SetSize } from '../../../backend/src/pricing/geometry.ts';

export type CalcModel = 'paper_sticker' | 'pp_sticker' | 'uv_dtf' | 'diecut_cards';
export type CalcInput = { w: number; h: number; qty: number; extra?: boolean; sides?: 'single' | 'double'; lamination?: '' | 'matt' | 'gloss'; list?: SheetList; /** each piece is a ready sheet with a group of stickers */ set?: SetSize; /** UV DTF sheets: standing or lying, when chosen */ lay?: SetLay };
export type CalcOut = { ok: true; total: number; unit: number; d: Record<string, number | boolean> } | { ok: false; code: 'SIZE' | 'QTY' | 'TOO_BIG' | 'MIN_QTY' | 'TOO_MANY' };

const kwd = (n: number) => Math.round(n * 1000) / 1000;
export const DIECUT_MIN_QTY = SELL.diecut.minQty;
/** Ready paper sheets: the price of each printing sheet falls (see stepTotal). */
export const PAPER_STEPS = SELL.paper.setSteps;
/** What the next printing sheet costs, and the lowest it gets, with lamination in it when chosen. */
export const nextSheet = (sheets: number, lamination: boolean) => { const l = lamination ? SELL.paper.lamination : 0; return { price: kwd(nthSheet(PAPER_STEPS, sheets + 1) + l), min: kwd(PAPER_STEPS.min + l) }; };

export function previewPrice(model: CalcModel, i: CalcInput): CalcOut {
  const set = i.set && model !== 'diecut_cards' && Number.isInteger(i.qty) && i.qty >= 1 ? nestSet(model, i.set, i.qty, i.lay) : null;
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
  const { big, small } = n.pp!, k = SELL.pp, base = set ? n.pp!.base : Math.max(n.pp!.base, i.qty * k.minPiece);
  const lam = !i.extra ? 0 : set ? big * k.setLaminationBig + small * k.setLamination : big * k.laminationBig + small * k.lamination, raw = base + lam;
  const total = Math.max(k.minOrder, kwd(Math.round(raw * 100) / 100));
  return { ok: true, total, unit: total / i.qty, d: { sheets: n.sheets, big, small, level: base > n.pp!.base, minApplied: raw < k.minOrder, baseCost: kwd(base), lamination: kwd(lam), large: i.qty > k.largeOrderQty } };
}

/** The most sheets that cost the same as `qty` of them (the free places on the printing sheet, or the film already paid for). */
export function sameTotal(model: CalcModel, i: CalcInput): number {
  const first = previewPrice(model, i); if (!first.ok) return i.qty;
  const same = (q: number) => { const n = previewPrice(model, { ...i, qty: q }); return n.ok && Math.abs(n.total - first.total) < .0005; };
  let lo = i.qty, step = 1; while (step < 1e6 && same(lo + step)) { lo += step; step *= 2; }
  for (; step >= 1; step = Math.floor(step / 2)) if (same(lo + step)) lo += step;   // more never costs less, so the last one with this total is found by halving
  return lo;
}
