import test from 'node:test';
import assert from 'node:assert/strict';
import { maxCards, priceCard, priceDiecut, type CardConfig } from '../src/pricing/index.ts';
import { previewPrice } from '../../app/src/store/previewPricing.ts';
import { productionInfo } from '../src/production.ts';

const perSheet = { single: { none: [2.5, 1.75, 1.225], lam: [2.535, 1.785, 1.26] }, double: { none: [2.581, 1.831, 1.306], lam: [2.651, 1.901, 1.376] } };
const tag: CardConfig = { shape: 'tag', w: 51, h: 89, minQty: 50, upTo: [5, 15, 30], perSheet }, mark: CardConfig = { ...tag, shape: 'bookmark', w: 50, h: 150 };
const total = (c: CardConfig, qty: number, sides: 'single' | 'double' = 'single', lamination = false) => { const r = priceCard(c, { qty, sides, lamination }); return r.ok ? r.total : r.code; };

test("the price list's own examples, rounded up to whole dinars", () => {
  for (const [c, q] of [[tag, 100], [mark, 50]] as const) assert.deepEqual([total(c, q), total(c, q, 'single', true), total(c, q, 'double'), total(c, q, 'double', true)], [10, 11, 11, 11]);
  assert.deepEqual([total(tag, 50), total(tag, 250), total(tag, 750), total(mark, 480)], [5, 18, 37, 37]);
});
test('limits: 50 pieces at least, and above the last band a quote', () => {
  assert.deepEqual([total(tag, 49), total(tag, 751), total(tag, 0), total(tag, 60.5), maxCards(tag), maxCards(mark)], ['MIN_QTY', 'TOO_MANY', 'QTY', 'QTY', 750, 480]);
});
test('a bigger order never costs less than a smaller one', () => {
  for (const c of [tag, mark]) for (const s of ['single', 'double'] as const) for (const lam of [false, true]) {
    let before = 0; for (let q = c.minQty; q <= maxCards(c); q++) { const n = total(c, q, s, lam) as number; assert.ok(n >= before && Number.isInteger(n), `${c.shape} ${s} ${lam} ${q}: ${n} < ${before}`); before = n; }
  }
});
test('bookmarks by the piece: 300 fils at 50, 100 fils at 300, evenly in between, and more never costs less', () => {
  const c: CardConfig = { ...mark, byPiece: [[50, 0.3], [300, 0.1]] };
  assert.deepEqual([50, 100, 150, 200, 300, 480].map(q => total(c, q)), [15, 18, 21, 24, 30, 48]);
  assert.deepEqual([total(c, 49), total(c, 481)], ['MIN_QTY', 'TOO_MANY']);
  assert.deepEqual([total(c, 100, 'double'), total(c, 100, 'single', true), total(c, 100, 'double', true)], [19, 19, 20]);   // 18.567, 18.245 and 19.057 rounded up to whole dinars
  assert.deepEqual([total(c, 50, 'double'), total(c, 300, 'double'), total(c, 300, 'double', true), total(c, 60)], [16, 32, 33, 16]);
  for (const s of ['single', 'double'] as const) for (const lam of [false, true]) { let before = 0; for (let q = 50; q <= 480; q++) { const n = total(c, q, s, lam) as number; assert.ok(n >= before && Number.isInteger(n), `${q}: ${n}`); before = n; } }
});
test('a die-cut card of any size is on the tag price list: same sheets, same price, shop page and server alike', () => {
  const sheets = { minQty: 50, upTo: [5, 15, 30], perSheet }, p = { id: 1, pricingConfig: { sheets } } as never;
  const both = (w: number, h: number, qty: number, sides: 'single' | 'double' = 'single', lamination: '' | 'matt' = '') => {
    const o = previewPrice('diecut_cards', { w, h, qty, sides, lamination, list: sheets }); let s: number | string; try { s = priceDiecut(p, { productId: 1, qty, diecut: { w, h, sides, lamination, shape: 'circle' } } as never).total; } catch (e) { s = (e as Error).message; }
    assert.equal(o.ok, typeof s === 'number', `${w}x${h} ${qty}`); if (o.ok) assert.equal(o.total, s); return s;
  };
  for (const q of [50, 100, 250, 750]) for (const sd of ['single', 'double'] as const) for (const lam of ['', 'matt'] as const) assert.equal(both(5.1, 8.9, q, sd, lam), Math.max(5, total(tag, q, sd, !!lam) as number));
  assert.deepEqual([both(3, 3, 50), both(6, 6, 100), both(8, 8, 100), both(8, 8, 450)], [5, 10, 13, 37]);
  assert.match(String(both(8, 8, 451)), /quote/); assert.match(String(both(8, 8, 49)), /Minimum/);
  for (const [w, h] of [[4, 4], [8, 8], [10, 15]]) { let before = 0; for (let q = 50; q <= 240; q++) { const n = both(w, h, q) as number; if (typeof n !== 'number') break; assert.ok(n >= before); before = n; } }
});
test('the server charges the list and refuses another size; the job shows the same sheets', () => {
  const p = { id: 1, pricingConfig: { card: tag } } as never, line = (over: object, qty = 100) => ({ productId: 1, qty, diecut: { w: 5.1, h: 8.9, sides: 'double', lamination: 'matt', shape: 'tag', ...over } }) as never;
  assert.equal(priceDiecut(p, line({})).total, 11);
  assert.throws(() => priceDiecut(p, line({ w: 3 })), /51 × 89/); assert.throws(() => priceDiecut(p, line({}, 20)), /Minimum/); assert.throws(() => priceDiecut(p, line({ sides: 'x' })), /sides/);
  assert.deepEqual([productionInfo('diecut_cards', { diecut: { w: 5.1, h: 8.9, shape: 'tag' } }, 100)!.sheets, productionInfo('diecut_cards', { diecut: { w: 5, h: 15, shape: 'bookmark' } }, 50)!.sheets], [4, 4]);
});
