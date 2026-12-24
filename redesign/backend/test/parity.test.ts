// Server pricing must equal the storefront's numbers. The preview's own functions are the reference.
import test from 'node:test';
import assert from 'node:assert/strict';
import { betterRun, products, priceOf, defaultSelection, type Product } from '../../app/src/shared/data.ts';
import { bagPrice, BAG_PAPERS, BAG_HANDLES } from '../../app/src/shared/paperBag.ts';
import { priceLine, priceTiered, priceBag, type CatalogProduct } from '../src/pricing/index.ts';

const toCatalog = (p: Product): CatalogProduct => ({
  id: p.id, status: 'published', inStock: true, pricingModel: 'tiered', pricingConfig: {},
  tiers: p.tiers.map(([qty, base]) => ({ qty, base })),
  groups: p.options.map(o => ({ key: o.id, kind: 'choice', required: true, values: o.values.map(v => ({ key: v.id, mult: v.mult ?? 1, add: v.add ?? 0 })) })),
});

test('tiered products: every product, tier and single option change matches the storefront', () => {
  let checked = 0;
  for (const p of products) {
    if (p.options.some(o => o.id === 'paper' && o.values.some(v => v.id === 'p230'))) continue; // paper bags use their own calculator, tested below
    const cat = toCatalog(p);
    for (const [qty] of p.tiers) {
      const base = defaultSelection(p);
      const variants: Record<string, string>[] = [{}];
      for (const o of p.options) for (const v of o.values) variants.push({ [o.id]: v.id });
      for (const change of variants) {
        const sel = { ...base, ...change, qty: String(qty) };
        const ref = priceOf(p, sel as never);
        const options = Object.fromEntries(p.options.map(o => [o.id, sel[o.id as keyof typeof sel] as string]));
        const got = priceTiered(cat, { productId: p.id, qty, options });
        assert.equal(got.total, ref.total, `${p.slug} qty ${qty} ${JSON.stringify(change)}`);
        checked++;
      }
    }
  }
  assert.ok(checked > 100, `only ${checked} combinations checked`);
});

test('paper bags: sizes, quantities, papers and handles match the storefront', () => {
  const p: CatalogProduct = { id: 103, status: 'published', inStock: true, pricingModel: 'paper_bag', pricingConfig: {}, tiers: [], groups: [] };
  let checked = 0;
  for (const [w, h, d] of [[18, 22, 8], [25, 32, 10], [32, 42, 12], [6, 8, 3], [50, 60, 25], [12.5, 20, 7.5]])
    for (const qty of [1, 10, 49, 50, 99, 100, 249, 250, 499, 500, 1000, 2000, 2001])
      for (const paper of BAG_PAPERS) for (const handle of BAG_HANDLES) {
        const ref = bagPrice({ w, h, d, qty, paper: paper.id, handle: handle.id });
        const got = priceBag(p, { productId: 103, qty, bag: { w, h, d, paper: paper.id, handle: handle.id } });
        assert.equal(got.quote ?? false, ref.quote);
        if (!ref.quote) assert.equal(got.total, ref.total, `${w}x${h}x${d} qty ${qty} ${paper.id} ${handle.id}`);
        checked++;
      }
  assert.ok(checked > 400);
});

test('a product priced for one piece can be ordered in any number, each at that price, with and without a sale', () => {
  const p = { id: 9, slug: 'notebook', kind: 'variable', tiers: [[1, 0]], options: [{ id: 'size', label: 'Size', values: [{ id: 'a6', label: 'A6', unit: .5 }, { id: 'a5', label: 'A5', unit: 1 }] }, { id: 'extra', label: 'Extra', values: [{ id: 'no', label: 'No' }, { id: 'yes', label: 'Yes', add: 2.255 }] }] } as unknown as Product;
  const cat = { ...toCatalog(p), kind: 'variable', groups: p.options.map(o => ({ key: o.id, kind: 'choice', required: true, values: o.values.map(v => ({ key: v.id, mult: 1, add: v.add ?? 0, unit: v.unit ?? 0 })) })) } as unknown as CatalogProduct;
  for (const sale of [null, { kind: 'percent', value: 15, endsOn: null }] as const) for (const qty of [1, 2, 5, 37, 1000]) for (const size of ['a6', 'a5']) for (const extra of ['no', 'yes']) {
    const ref = priceOf({ ...p, sale: sale ?? undefined } as Product, { qty: String(qty), size, extra } as never), got = priceLine({ ...cat, sale } as CatalogProduct, { productId: 9, qty, options: { size, extra } });
    assert.equal(got.total, ref.total, `${size} ${extra} ${qty} ${sale?.value}`); if (!sale) assert.equal(got.total, Math.round(((size === 'a5' ? 1 : .5) + (extra === 'yes' ? 2.255 : 0)) * qty * 1000) / 1000);
  }
  for (const qty of [0, 1.5, 1001, -2]) assert.throws(() => priceLine(cat, { productId: 9, qty, options: { size: 'a5', extra: 'no' } }));
  const runs = { ...cat, tiers: [{ qty: 1, base: 1.5 }, { qty: 25, base: 25 }] } as CatalogProduct; assert.throws(() => priceLine(runs, { productId: 9, qty: 5, options: { size: 'a5', extra: 'no' } }));   // set quantities stay as they are
});

test('set quantities with any number between them: each piece at the price of the set quantity below', () => {
  const p = { id: 8, slug: 'pop', kind: 'variable', anyQty: true, tiers: [[1, 1.5], [25, 25], [50, 37.5]], options: [] } as unknown as Product, cat = { ...toCatalog(p), kind: 'variable', pricingConfig: { anyQty: true } } as unknown as CatalogProduct;
  const at = (qty: number, sale?: object) => { const got = priceLine({ ...cat, sale } as CatalogProduct, { productId: 8, qty }).total; assert.equal(got, priceOf({ ...p, sale } as Product, { qty: String(qty) } as never).total, `${qty}`); return got; };
  assert.deepEqual([1, 5, 24, 25, 26, 49, 50, 51, 1000].map(q => at(q)), [1.5, 7.5, 36, 25, 26, 49, 37.5, 38.25, 750]);
  for (const q of [1, 7, 25, 33, 77]) at(q, { kind: 'percent', value: 15, endsOn: null });
  assert.deepEqual([betterRun(p, { qty: '16' } as never), betterRun(p, { qty: '17' } as never), betterRun(p, { qty: '40' } as never)?.qty, betterRun(p, { qty: '60' } as never)], [null, { qty: 25, total: 25 }, 50, null]);
  for (const qty of [0, 2.5, 1001]) assert.throws(() => priceLine(cat, { productId: 8, qty })); assert.throws(() => priceLine({ ...cat, pricingConfig: {} } as CatalogProduct, { productId: 8, qty: 5 }));
});
