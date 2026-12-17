import { test } from 'node:test';
import assert from 'node:assert/strict';
import { priceLine, PricingError, type CatalogProduct } from '../src/pricing/index.ts';

const backdrop: CatalogProduct = {
  id: 1, status: 'published', inStock: true, kind: 'simple', pricingModel: 'tiered', pricingConfig: {}, tiers: [{ qty: 1, base: 100 }], groups: [],
  extras: [
    { key: 'note', type: 'note', label: { en: 'Balloons not included', ar: 'غير شامل البالون' } },
    { key: 'text', type: 'text', label: { en: 'Text', ar: 'الكلام' } },
    { key: 'date', type: 'date', label: { en: 'Event date', ar: 'موعد المناسبة' }, required: true, minDays: 3 },
    { key: 'table', type: 'multi', label: { en: 'Table', ar: 'طاولة' }, options: [{ key: 'o0', label: { en: 'Table 90', ar: '90' }, price: 30 }, { key: 'o1', label: { en: 'Table 70', ar: '70' }, price: 21 }] },
  ],
};
const soon = new Date(Date.now() + 3600_000 * 3 + 2 * 86400_000).toISOString().slice(0, 10);
const future = new Date(Date.now() + 10 * 86400_000).toISOString().slice(0, 10);

test('extras: the fee of the picked options is added, once per line, from the product (never from the browser)', () => {
  const l = priceLine(backdrop, { productId: 1, qty: 1, extras: { date: future, text: ' Happy birthday ', table: ['o0', 'o1'] } });
  assert.equal(l.total, 151);
  assert.deepEqual(l.lines.map(x => [x.group, x.value, x.delta]), [['Text', 'Happy birthday', 0], ['Event date', future, 0], ['Table', 'Table 90', 30], ['Table', 'Table 70', 21]]);
});
test('extras: a required field is required, a past date and an unknown option or field are refused', () => {
  const code = (fn: () => unknown) => { try { fn(); return 'none'; } catch (e) { return e instanceof PricingError ? e.code : 'other'; } };
  assert.equal(code(() => priceLine(backdrop, { productId: 1, qty: 1, extras: {} })), 'MISSING_OPTION');
  assert.equal(code(() => priceLine(backdrop, { productId: 1, qty: 1, extras: { date: '2020-01-01' } })), 'UNKNOWN_VALUE');
  assert.equal(code(() => priceLine(backdrop, { productId: 1, qty: 1, extras: { date: soon } })), 'UNKNOWN_VALUE');   // inside the 3 days needed to make it
  assert.equal(code(() => priceLine(backdrop, { productId: 1, qty: 1, extras: { date: future, table: ['o9'] } })), 'UNKNOWN_VALUE');
  assert.equal(code(() => priceLine(backdrop, { productId: 1, qty: 1, extras: { date: future, hack: 'x' } })), 'UNKNOWN_OPTION');
});
test('extras: products without extras price exactly as before', () => {
  const plain: CatalogProduct = { ...backdrop, extras: [] };
  assert.equal(priceLine(plain, { productId: 1, qty: 2 }).total, 200);
});
