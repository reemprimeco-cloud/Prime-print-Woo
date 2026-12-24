import { test } from 'node:test';
import assert from 'node:assert/strict';
import { legacyTarget } from '../src/legacyUrls.ts';
import { LEGACY_PRODUCTS } from '../src/legacyProducts.ts';

const db = {
  productSlugByWooId: async (id: number) => (id === 212 ? 'bag' : id === 5034 ? 'p-5034' : null),
  categoryExists: async (s: string) => s === 'stickers',
};

test('old product links go to the product, by old id', async () => {
  assert.equal(await legacyTarget('/product/bag/', db), '/#/product/bag');
  assert.equal(await legacyTarget('/ar/product/bag', db), '/#/product/bag');
});
test('renamed (Arabic or odd) slugs still resolve', async () => {
  assert.equal(await legacyTarget('/product/girgean_oud/', db), '/#/product/p-5034');
  assert.equal(await legacyTarget('/product/%D8%B3%D8%AC%D9%84/', { ...db, productSlugByWooId: async id => (id === 3457 ? 'p-3457' : null) }), '/#/product/p-3457');
});
test('unpublished or unknown products fall back to the shop', async () => {
  assert.equal(await legacyTarget('/product/flyers/', db), '/#/shop');
  assert.equal(await legacyTarget('/product/not-a-thing/', db), '/#/shop');
});
test('categories and pages', async () => {
  assert.equal(await legacyTarget('/product-category/stickers/', db), '/#/shop/stickers');
  assert.equal(await legacyTarget('/product-category/packaging/stickers/', db), '/#/shop/stickers');
  assert.equal(await legacyTarget('/product-category/gone/', db), '/#/shop');
  assert.equal(await legacyTarget('/contact-us/', db), '/#/contact');
  assert.equal(await legacyTarget('/ar/cart/', db), '/#/cart');
  assert.equal(await legacyTarget('/something-else/', db), null);
});
test('every published WordPress product is in the map', () => assert.equal(Object.keys(LEGACY_PRODUCTS).length, 163));
