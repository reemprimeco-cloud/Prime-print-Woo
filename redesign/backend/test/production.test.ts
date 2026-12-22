// What an order needs on the machine: film length and sheets, from the size and quantity.
import test from 'node:test';
import assert from 'node:assert/strict';
import { productionInfo, productionTotals } from '../src/production.ts';
import { priceLine } from '../src/pricing/index.ts';

test('film length and sheets match the layout the price is made from', () => {
  const uv = productionInfo('uv_dtf', { sticker: { w: 5.5, h: 7, cutting: true } }, 50)!;
  assert.deepEqual([uv.kind, uv.filmCm, uv.across, uv.rows], ['film', 37, 10, 5]);   // 10 across, 5 rows: 5 x 7 + 4 gaps of 0.5
  const paper = productionInfo('paper_sticker', { sticker: { w: 4, h: 4, shape: 'custom', lamination: true } }, 50)!;
  assert.deepEqual([paper.kind, paper.sheets, paper.perSheet], ['sheet', 1, 84]);
  assert.equal(productionInfo('paper_sticker', { sticker: { w: 4, h: 4 } }, 85)!.sheets, 2);
  const product = (m: string) => ({ id: 1, pricingModel: m, pricingConfig: {}, status: 'published', inStock: true, tiers: [], groups: [] }) as never;
  for (const [w, h, qty] of [[3, 4, 85], [20, 20, 1], [59, 15, 1], [7.5, 2.2, 333]]) {
    const d = priceLine(product('uv_dtf'), { productId: 1, qty, sticker: { w, h } }).detail!;
    assert.equal(productionInfo('uv_dtf', { sticker: { w, h } }, qty)!.filmCm, d.sheetLengthCm);
  }
  for (const m of ['paper_sticker', 'pp_sticker']) { const d = priceLine(product(m), { productId: 1, qty: 700, sticker: { w: 6, h: 5 } }).detail!; assert.equal(productionInfo(m, { sticker: { w: 6, h: 5 } }, 700)!.sheets, d.sheets); }
});
test('an order adds up lines of the same material; other products have no production line', () => {
  const uv = productionInfo('uv_dtf', { sticker: { w: 3, h: 4 } }, 85), cards = productionInfo('diecut_cards', { diecut: { w: 6, h: 6 } }, 100);
  assert.deepEqual(productionTotals([uv, uv, null, cards]).map(t => t.amount.en), [`${uv!.filmCm * 2} cm`, String(cards!.sheets)]);
  assert.equal(productionInfo('tiered', { options: {} }, 10), null);
  assert.equal(productionInfo('uv_dtf', {}, 10), null);
  assert.equal(productionInfo(null, null, 1), null);
});
