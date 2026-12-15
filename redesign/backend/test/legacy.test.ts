// The live theme's own PHP calculators are the reference (golden data: test/fixtures/legacy-calculators.json,
// regenerate with `php test/gen-legacy-fixtures.php`). The new engine must charge exactly what the live site charges.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PricingError, priceLine, type CatalogProduct } from '../src/pricing/index.ts';

const gold = JSON.parse(readFileSync(new URL('./fixtures/legacy-calculators.json', import.meta.url), 'utf8'));
const prod = (model: CatalogProduct['pricingModel']): CatalogProduct => ({ id: 1, status: 'published', inStock: true, pricingModel: model, pricingConfig: {}, tiers: [], groups: [] });
type Row = { w: number; h: number; qty: number; lam?: boolean; cut?: boolean; r: Record<string, number> };

function run(model: CatalogProduct['pricingModel'], rows: Row[], flag: 'lam' | 'cut', fits: (r: Row) => boolean) {
  let priced = 0, refused = 0;
  for (const x of rows) {
    const input = { productId: 1, qty: x.qty, sticker: { w: x.w, h: x.h, lamination: flag === 'lam' ? x[flag] : undefined, cutting: flag === 'cut' ? x[flag] : undefined } };
    if (!fits(x)) {   // the live site returns 0 pieces and blocks the add-to-cart; the engine must refuse
      assert.throws(() => priceLine(prod(model), input), (e: unknown) => e instanceof PricingError && e.code === 'BAD_SIZE', `${x.w}x${x.h}`);
      refused++; continue;
    }
    const got = priceLine(prod(model), input);
    assert.equal(got.total, x.r.total, `${model} ${x.w}x${x.h} qty ${x.qty} ${flag}=${x[flag]}`);
    priced++;
  }
  return { priced, refused };
}

test('paper stickers match the live calculator (size × quantity × lamination)', () => {
  const r = run('paper_sticker', gold.paper, 'lam', x => x.r.pieces_per_sheet >= 1);
  assert.ok(r.priced > 250 && r.refused > 0, JSON.stringify(r));
});
test('PP stickers match the live calculator', () => {
  const r = run('pp_sticker', gold.pp, 'lam', x => x.r.pieces_per_sheet >= 1);
  assert.ok(r.priced > 300 && r.refused > 0, JSON.stringify(r));
});
test('UV DTF matches the live calculator, with and without cutting', () => {
  const r = run('uv_dtf', gold.uvdtf, 'cut', () => true);
  assert.ok(r.priced > 400, JSON.stringify(r));
});

test('sticker input rules', () => {
  const bad = (sticker: object | undefined, qty = 10) => { try { priceLine(prod('paper_sticker'), { productId: 1, qty, sticker: sticker as never }); } catch (e) { return (e as PricingError).code; } return 'NONE'; };
  assert.equal(bad(undefined), 'BAD_SIZE');
  assert.equal(bad({ w: 0, h: 5 }), 'BAD_SIZE');
  assert.equal(bad({ w: NaN, h: 5 }), 'BAD_SIZE');
  assert.equal(bad({ w: 5, h: 5 }, 0), 'BAD_QTY');
  assert.equal(bad({ w: 5, h: 5 }, 2.5), 'BAD_QTY');
  assert.equal(bad({ w: 5, h: 5 }, 5_000_000), 'BAD_QTY');
});
test('shape is recorded but never changes the price', () => {
  const a = priceLine(prod('paper_sticker'), { productId: 1, qty: 50, sticker: { w: 5, h: 5, shape: 'round' } });
  const b = priceLine(prod('paper_sticker'), { productId: 1, qty: 50, sticker: { w: 5, h: 5, shape: 'custom' } });
  assert.equal(a.total, b.total);
});
test('UV DTF cutting is added after the 5 KWD minimum', () => {
  const l = priceLine(prod('uv_dtf'), { productId: 1, qty: 10, sticker: { w: 1, h: 1, cutting: true } });
  assert.equal(l.total, 5.2);   // minimum 5.000 + 10 × 0.020
});
