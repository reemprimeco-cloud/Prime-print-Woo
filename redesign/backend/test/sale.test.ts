// Sales: a percentage or a fixed price until a date, the same maths on the page and at checkout.
import test from 'node:test';
import assert from 'node:assert/strict';
import { salePercent, salePrice, saleRunning, type Sale } from '../src/pricing/sale.ts';
import { priceCart, priceLine } from '../src/pricing/index.ts';

const at = (iso: string) => Date.parse(iso);
const day = (n: number) => new Date(Date.now() + 3 * 3600_000 + n * 864e5).toISOString().slice(0, 10);
const base = { id: 1, status: 'published', inStock: true, pricingConfig: {}, groups: [] };
const one = (sale: Sale | null, price = 8.5) => ({ ...base, kind: 'simple', pricingModel: 'tiered', tiers: [{ qty: 1, base: price }], sale }) as never;

test('the sale runs through its last day in Kuwait, then the normal price is back', () => {
  const s: Sale = { kind: 'percent', value: 20, endsOn: '2027-06-30' };
  assert.equal(saleRunning(s, at('2027-06-30T20:59:59Z')), true);      // 23:59 in Kuwait
  assert.equal(saleRunning(s, at('2027-06-30T21:00:00Z')), false);     // midnight in Kuwait
  assert.equal(salePrice(s, 10, true, at('2027-06-01T00:00:00Z')), 8);
  assert.equal(salePrice(s, 10, true, at('2027-07-01T00:00:00Z')), 10);
  assert.equal(saleRunning(null), false);
});
test('the bubble shows the percentage, whichever way the sale was entered', () => {
  assert.equal(salePercent({ kind: 'percent', value: 20, endsOn: null }, 8.5, true), 20);
  assert.equal(salePercent({ kind: 'fixed', value: 6.8, endsOn: null }, 8.5, true), 20);
  assert.equal(salePercent({ kind: 'fixed', value: 9, endsOn: null }, 8.5, true), 0);       // not lower: no sale
  assert.equal(salePercent({ kind: 'fixed', value: 5, endsOn: null }, 8.5, false), 0);      // several prices: a fixed price does not apply
});
test('checkout charges the sale price; extra fees are not discounted; an ended sale charges the normal price', () => {
  const l = priceLine(one({ kind: 'percent', value: 20, endsOn: day(5) }), { productId: 1, qty: 3 });
  assert.deepEqual([l.total, l.was, l.unit], [20.4, 25.5, 6.8]);
  assert.equal(priceLine(one({ kind: 'fixed', value: 6, endsOn: day(0) }), { productId: 1, qty: 2 }).total, 12);
  assert.equal(priceLine(one({ kind: 'percent', value: 20, endsOn: day(-1) }), { productId: 1, qty: 1 }).total, 8.5);
  assert.equal(priceLine(one(null), { productId: 1, qty: 1 }).was, undefined);
  const gift = { ...(one({ kind: 'percent', value: 50, endsOn: null }, 10) as object), extras: [{ key: 'box', type: 'choice', label: { en: 'Box', ar: '' }, options: [{ key: 'y', label: { en: 'Yes', ar: '' }, price: 2 }] }] } as never;
  const g = priceLine(gift, { productId: 1, qty: 1, extras: { box: 'y' } }); assert.deepEqual([g.total, g.was], [7, 12]);
});
test('products with choices and size calculators take a percentage off everything; a code works on top', () => {
  const agenda = { ...base, kind: 'variable', pricingModel: 'tiered', tiers: [{ qty: 1, base: 0 }, { qty: 10, base: 0 }], groups: [{ key: 'size', kind: 'choice', required: true, values: [{ key: 'a5', mult: 1, add: 0, unit: 6 }, { key: 'a4', mult: 1, add: 0, unit: 9 }] }], sale: { kind: 'percent', value: 25, endsOn: null } } as never;
  assert.equal(priceLine(agenda, { productId: 1, qty: 10, options: { size: 'a4' } }).total, 67.5);
  const uv = { ...base, kind: 'variable', pricingModel: 'uv_dtf', tiers: [], sale: { kind: 'percent', value: 10, endsOn: null } } as never;
  const u = priceLine(uv, { productId: 1, qty: 1, sticker: { w: 5, h: 5 } }); assert.deepEqual([u.total, u.was], [4.5, 5]);
  const c = priceCart(new Map([[1, one({ kind: 'percent', value: 20, endsOn: null }, 10)]]) as never, [{ productId: 1, qty: 1 }], { coupon: { code: 'X', kind: 'percent', amount: 0.1, active: true } });
  assert.deepEqual([c.subtotal, c.discount, c.total], [8, 0.8, 7.2]);
});
