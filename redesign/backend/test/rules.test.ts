import test from 'node:test';
import assert from 'node:assert/strict';
import { PricingError, couponDiscount, priceCart, priceLine, type CatalogProduct, type CouponRow } from '../src/pricing/index.ts';

const cards: CatalogProduct = {
  id: 1, status: 'published', inStock: true, pricingModel: 'tiered', pricingConfig: {},
  tiers: [{ qty: 100, base: 7 }, { qty: 250, base: 12 }],
  groups: [
    { key: 'sides', kind: 'choice', required: true, values: [{ key: 's1', mult: 1, add: 0, isDefault: true }, { key: 's2', mult: 1.35, add: 0 }] },
    { key: 'finish', kind: 'choice', required: false, values: [{ key: 'none', mult: 1, add: 0, isDefault: true }, { key: 'foil', mult: 1, add: 9 }] },
  ],
};
const bag: CatalogProduct = { ...cards, id: 2, pricingModel: 'paper_bag', tiers: [], groups: [] };
const catalog = new Map([[1, cards], [2, bag]]);
const code = (f: () => unknown) => { try { f(); } catch (e) { return e instanceof PricingError ? e.code : 'OTHER'; } return 'NONE'; };

test('the server refuses what the browser might fake', () => {
  assert.equal(code(() => priceLine(cards, { productId: 1, qty: 123 })), 'BAD_QTY');               // not a tier
  assert.equal(code(() => priceLine(cards, { productId: 1, qty: 100, options: { sides: 'nope' } })), 'UNKNOWN_VALUE');
  assert.equal(code(() => priceLine(cards, { productId: 1, qty: 100, options: { price: '0' } })), 'UNKNOWN_OPTION');
  assert.equal(code(() => priceLine(undefined, { productId: 9, qty: 1 })), 'PRODUCT_UNAVAILABLE');
  assert.equal(code(() => priceLine({ ...cards, status: 'draft' }, { productId: 1, qty: 100 })), 'PRODUCT_UNAVAILABLE');
  assert.equal(code(() => priceLine({ ...cards, inStock: false }, { productId: 1, qty: 100 })), 'PRODUCT_UNAVAILABLE');
  assert.equal(code(() => priceLine(bag, { productId: 2, qty: 100, bag: { w: 99, h: 30, d: 10, paper: 'p230', handle: 'flat' } })), 'BAD_SIZE');
  assert.equal(code(() => priceLine(bag, { productId: 2, qty: 100, bag: { w: 25, h: 30, d: 10, paper: 'gold', handle: 'flat' } })), 'UNKNOWN_VALUE');
  assert.equal(code(() => priceLine({ ...cards, pricingModel: 'area_formula' }, { productId: 1, qty: 100 })), 'MODEL_NOT_SUPPORTED');
});

test('options are priced: double-sided ×1.35 plus foil +9', () => {
  const l = priceLine(cards, { productId: 1, qty: 100, options: { sides: 's2', finish: 'foil' } });
  assert.equal(l.total, 18.45);   // 7 × 1.35 + 9
  assert.equal(l.unit, 0.1845);
});

test('a bag run over the online limit is a quote, and cannot enter a cart', () => {
  const l = priceLine(bag, { productId: 2, qty: 2500, bag: { w: 25, h: 32, d: 10, paper: 'p230', handle: 'twisted' } });
  assert.equal(l.quote, true);
  assert.equal(code(() => priceCart(catalog, [{ productId: 2, qty: 2500, bag: { w: 25, h: 32, d: 10, paper: 'p230', handle: 'twisted' } }])), 'QUOTE_ONLY');
});

const c10: CouponRow = { code: 'PRIME10', kind: 'percent', amount: 0.1, active: true };
test('coupons: percent, fixed, never more than the subtotal', () => {
  assert.equal(couponDiscount(c10, 22.5), 2.25);
  assert.equal(couponDiscount({ ...c10, kind: 'fixed', amount: 5 }, 3), 3);
});
test('coupon rules: inactive, expired, not started, minimum, usage limits', () => {
  const now = new Date('2026-12-15T10:00:00Z');
  assert.equal(code(() => couponDiscount({ ...c10, active: false }, 10, now)), 'COUPON_INVALID');
  assert.equal(code(() => couponDiscount({ ...c10, endsAt: new Date('2026-12-01') }, 10, now)), 'COUPON_INVALID');
  assert.equal(code(() => couponDiscount({ ...c10, startsAt: new Date('2027-01-01') }, 10, now)), 'COUPON_INVALID');
  assert.equal(code(() => couponDiscount({ ...c10, minSubtotal: 20 }, 10, now)), 'COUPON_INVALID');
  assert.equal(code(() => couponDiscount({ ...c10, maxUses: 5, used: 5 }, 10, now)), 'COUPON_INVALID');
  assert.equal(code(() => couponDiscount({ ...c10, perCustomer: 1, usedByCustomer: 1 }, 10, now)), 'COUPON_INVALID');
  assert.equal(couponDiscount({ ...c10, maxUses: 5, used: 4 }, 10, now), 1);
});

test('cart totals: subtotal − discount + delivery, pickup is free, free-over works', () => {
  const lines = [{ productId: 1, qty: 100, options: { sides: 's1', finish: 'none' } }, { productId: 1, qty: 250 }];
  const a = priceCart(catalog, lines, { coupon: c10, delivery: { flat: 2 } });
  assert.deepEqual([a.subtotal, a.discount, a.delivery, a.total], [19, 1.9, 2, 19.1]);
  assert.equal(priceCart(catalog, lines, { delivery: 'pickup' }).delivery, 0);
  assert.equal(priceCart(catalog, lines, { delivery: { flat: 2, freeOver: 15 } }).delivery, 0);
  assert.equal(code(() => priceCart(catalog, [])), 'EMPTY_CART');
});

test('coupon product rules: only listed products or categories, or everything except them; nothing eligible is refused', () => {
  const flyers: CatalogProduct = { ...cards, id: 3, categoryId: 20, groups: [] };
  const cat = new Map([[1, { ...cards, categoryId: 10 }], [3, flyers]]);
  const lines = [{ productId: 1, qty: 100 }, { productId: 3, qty: 250 }];   // 7.000 + 12.000
  const ten: CouponRow = { code: 'TEN', kind: 'percent', amount: 0.1, active: true };
  assert.equal(priceCart(cat, lines, { coupon: ten }).discount, 1.9, 'all products');
  assert.equal(priceCart(cat, lines, { coupon: { ...ten, scope: 'include', productIds: [3] } }).discount, 1.2, 'only product 3');
  assert.equal(priceCart(cat, lines, { coupon: { ...ten, scope: 'include', categoryIds: [10] } }).discount, 0.7, 'only category 10');
  assert.equal(priceCart(cat, lines, { coupon: { ...ten, scope: 'exclude', categoryIds: [10] } }).discount, 1.2, 'everything except category 10');
  assert.equal(priceCart(cat, lines, { coupon: { ...ten, kind: 'fixed', amount: 5, scope: 'include', productIds: [1] } }).discount, 5, 'fixed amount');
  assert.equal(priceCart(cat, lines, { coupon: { ...ten, kind: 'fixed', amount: 50, scope: 'include', productIds: [1] } }).discount, 7, 'never more than the covered items');
  assert.equal(code(() => priceCart(cat, [{ productId: 1, qty: 100 }], { coupon: { ...ten, scope: 'include', productIds: [3] } })), 'COUPON_INVALID');
  assert.equal(code(() => priceCart(cat, [{ productId: 1, qty: 100 }], { coupon: { ...ten, scope: 'exclude', productIds: [1] } })), 'COUPON_INVALID');
});
