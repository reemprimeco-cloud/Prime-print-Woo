// A choice with its own price per quantity (each agenda size its own price), on the server and in the storefront's mirror.
import test from 'node:test';
import assert from 'node:assert/strict';
import { priceTiered, type CatalogProduct } from '../src/pricing/index.ts';
import { priceOf, type Product } from '../../app/src/shared/data.ts';

const cat: CatalogProduct = {
  id: 9, status: 'published', inStock: true, kind: 'variable', pricingModel: 'tiered', pricingConfig: {},
  tiers: [{ qty: 1, base: 5 }, { qty: 10, base: 40 }],
  groups: [
    { key: 'size', kind: 'choice', required: true, values: [{ key: 'a5', mult: 1, add: 0, isDefault: true, tiers: [{ qty: 1, base: 6 }, { qty: 10, base: 50 }] }, { key: 'a4', mult: 1, add: 0, tiers: [{ qty: 1, base: 9 }, { qty: 10, base: 80 }] }] },
    { key: 'cover', kind: 'choice', required: true, values: [{ key: 'soft', mult: 1, add: 0 }, { key: 'leather', mult: 1.5, add: 1 }] },
  ],
};

test('each size has its own price; other choices still apply on top', () => {
  assert.equal(priceTiered(cat, { productId: 9, qty: 1, options: { size: 'a5', cover: 'soft' } }).total, 6);
  assert.equal(priceTiered(cat, { productId: 9, qty: 10, options: { size: 'a4', cover: 'soft' } }).total, 80);
  assert.equal(priceTiered(cat, { productId: 9, qty: 10, options: { size: 'a4', cover: 'leather' } }).total, 121);
  assert.equal(priceTiered(cat, { productId: 9, qty: 1, options: { cover: 'soft' } }).total, 6);   // the default size
  const noOwn = { ...cat, groups: [{ ...cat.groups[0], values: [{ key: 'a5', mult: 1, add: 0, tiers: [{ qty: 1, base: 6 }] }] }] };
  assert.equal(priceTiered(noOwn, { productId: 9, qty: 10, options: { size: 'a5' } }).total, 40);   // a quantity without its own price uses the product's
});

test('the storefront shows the same prices', () => {
  const p = { id: 9, slug: 'x', cat: '', name: { en: '', ar: '' }, short: { en: '', ar: '' }, images: [], tiers: [[1, 5], [10, 40]], turnaround: 1, designer: false, status: 'published', stock: 'in', sold: 0, arStatus: 'auto',
    options: [{ id: 'size', label: 'Size', values: [{ id: 'a5', label: 'A5', isDefault: true, tiers: [[1, 6], [10, 50]] }, { id: 'a4', label: 'A4', tiers: [[1, 9], [10, 80]] }] }, { id: 'cover', label: 'Cover', values: [{ id: 'soft', label: 'Soft' }, { id: 'leather', label: 'Leather', mult: 1.5, add: 1 }] }] } as unknown as Product;
  assert.equal(priceOf(p, { qty: '10', size: 'a4', cover: 'leather' } as never).total, 121);
  assert.equal(priceOf(p, { qty: '1', size: 'a5', cover: 'soft' } as never).total, 6);
});
