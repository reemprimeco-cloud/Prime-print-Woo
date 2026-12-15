// Server pricing must equal the storefront's numbers. The preview's own functions are the reference.
import test from 'node:test';
import assert from 'node:assert/strict';
import { products, priceOf, defaultSelection, type Product } from '../../app/src/shared/data.ts';
import { bagPrice, BAG_PAPERS, BAG_HANDLES } from '../../app/src/shared/paperBag.ts';
import { priceTiered, priceBag, type CatalogProduct } from '../src/pricing/index.ts';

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
