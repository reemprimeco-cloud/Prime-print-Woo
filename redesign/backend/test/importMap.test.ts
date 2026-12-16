import test from 'node:test';
import assert from 'node:assert/strict';
import { decode, htmlToText, kwdFromMinor, planProduct, type SrcProduct } from '../scripts/import-woo/map.ts';

const base = (o: Partial<SrcProduct>): SrcProduct => ({
  id: 1, type: 'simple', slug: 'thing', en: { name: 'Thing', short: '', description: '' }, ar: { name: 'Thing', short: '', description: '' },
  prices: { price: '2500', regular_price: '2500', sale_price: '2500', currency_minor_unit: 3, price_range: null }, images: [{ id: 9, src: 'https://x/a.jpg' }], categories: [{ id: 5, slug: 'c' }],
  inStock: true, purchasable: true, attributes: [], variations: [], ...o });

test('text helpers', () => {
  assert.equal(decode('Best Of &#8211; Bar &amp; Grill &#38; Co'), 'Best Of – Bar & Grill & Co');
  assert.equal(htmlToText('<p>One</p><p>Two<br>lines</p><ul><li>A</li><li>B</li></ul>'), 'One\n\nTwo\nlines\n\n• A\n• B');
  assert.equal(kwdFromMinor('37500'), 37.5);
  assert.equal(kwdFromMinor(''), null);
});

test('a simple product becomes one price; no price means a draft', () => {
  const ok = planProduct(base({}));
  assert.deepEqual([ok.kind, ok.status, ok.tiers], ['simple', 'published', [{ qty: 1, price: 2.5 }]]);
  const none = planProduct(base({ prices: { price: '', regular_price: '', sale_price: '', currency_minor_unit: 3, price_range: null } }));
  assert.deepEqual([none.status, none.review], ['draft', ['no price']]);
  assert.equal(planProduct(base({ images: [] })).review[0], 'no photo');
  assert.equal(planProduct(base({ purchasable: false })).status, 'draft');
});

test('Arabic and English names are kept apart; a product without Arabic is marked for translation', () => {
  const both = planProduct(base({ en: { name: 'Kashta cups', short: '<p>Cups</p>', description: '' }, ar: { name: 'أكواب كشتة', short: '<p>أكواب</p>', description: '' } }));
  assert.deepEqual([both.nameEn, both.nameAr, both.arStatus, both.shortAr], ['Kashta cups', 'أكواب كشتة', 'reviewed', 'أكواب']);
  const none = planProduct(base({}));
  assert.deepEqual([none.nameAr, none.arStatus], [null, 'auto']);
  const arSlug = planProduct(base({ id: 77, slug: '%d9%83%d8%aa%d8%a7%d8%a8' }));
  assert.deepEqual([arSlug.slug, arSlug.slugAr], ['p-77', 'كتاب']);
});

test('a quantity attribute becomes quantity tiers', () => {
  const p = planProduct(base({ type: 'variable', attributes: [{ name: 'Quantity', hasVariations: true, terms: [{ name: '1000', slug: '1000' }, { name: '250', slug: '250' }] }],
    variations: [{ id: 2, attributes: [{ name: 'Quantity', value: '1000' }], price: 950 }, { id: 3, attributes: [{ name: 'Quantity', value: '250' }], price: 500 }] }));
  assert.deepEqual([p.kind, p.status, p.tiers], ['variable', 'published', [{ qty: 250, price: 500 }, { qty: 1000, price: 950 }]]);
});

test('options priced as cheapest plus extras become option values; per-combination prices are held for a decision', () => {
  const attrs = [{ name: 'Size', hasVariations: true, terms: [{ name: 'S', slug: 's' }, { name: 'L', slug: 'l' }] }, { name: 'Shape', hasVariations: true, terms: [{ name: 'Flat', slug: 'flat' }, { name: 'Curved', slug: 'curved' }] }];
  const v = (id: number, size: string, shape: string, price: number) => ({ id, attributes: [{ name: 'Size', value: size }, { name: 'Shape', value: shape }], price });
  const additive = planProduct(base({ type: 'variable', attributes: attrs, variations: [v(1, 'S', 'Flat', 10), v(2, 'S', 'Curved', 12), v(3, 'L', 'Flat', 15), v(4, 'L', 'Curved', 17)] }));
  assert.equal(additive.status, 'published');
  assert.deepEqual(additive.tiers, [{ qty: 1, price: 10 }]);
  assert.deepEqual(additive.groups.map(g => [g.labelEn, g.values.map(x => x.add)]), [['Size', [0, 5]], ['Shape', [0, 2]]]);
  const odd = planProduct(base({ type: 'variable', attributes: attrs, variations: [v(1, 'S', 'Flat', 10), v(2, 'S', 'Curved', 12), v(3, 'L', 'Flat', 15), v(4, 'L', 'Curved', 30)] }));
  assert.deepEqual([odd.status, odd.review[0]], ['draft', 'options are priced per combination; needs a pricing decision']);
  const unpriced = planProduct(base({ type: 'variable', attributes: attrs, variations: [{ id: 1, attributes: [], price: null }] }));
  assert.equal(unpriced.status, 'draft');
});
