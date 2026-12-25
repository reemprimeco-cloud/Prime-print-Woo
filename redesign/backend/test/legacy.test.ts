// The live theme's own PHP calculators are the reference (golden data: test/fixtures/legacy-calculators.json,
// regenerate with `php test/gen-legacy-fixtures.php`). The new engine must charge exactly what the live site charges.
import { cardLayout } from '../src/print/cardLayout.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PricingError, priceLine, type CatalogProduct } from '../src/pricing/index.ts';

const gold = JSON.parse(readFileSync(new URL('./fixtures/legacy-calculators.json', import.meta.url), 'utf8'));
const prod = (model: CatalogProduct['pricingModel']): CatalogProduct => ({ id: 1, status: 'published', inStock: true, pricingModel: model, pricingConfig: {}, tiers: [], groups: [] });
type Row = { w: number; h: number; qty: number; lam?: boolean; cut?: boolean; r: Record<string, number> };

function run(model: CatalogProduct['pricingModel'], rows: Row[], flag: 'lam' | 'cut', fits: (r: Row) => boolean, min = 0) {
  let priced = 0, refused = 0;
  for (const x of rows) {
    const input = { productId: 1, qty: x.qty, sticker: { w: x.w, h: x.h, lamination: flag === 'lam' ? x[flag] : undefined, cutting: flag === 'cut' ? x[flag] : undefined } };
    if (!fits(x)) {   // the live site returns 0 pieces and blocks the add-to-cart; the engine must refuse
      assert.throws(() => priceLine(prod(model), input), (e: unknown) => e instanceof PricingError && e.code === 'BAD_SIZE', `${x.w}x${x.h}`);
      refused++; continue;
    }
    const got = priceLine(prod(model), input);
    assert.equal(got.total, Math.max(x.r.total, min), `${model} ${x.w}x${x.h} qty ${x.qty} ${flag}=${x[flag]}`);
    priced++;
  }
  return { priced, refused };
}

test('paper stickers match the old calculator (size × quantity × lamination), with the 5 KWD minimum added since', () => {
  const r = run('paper_sticker', gold.paper, 'lam', x => x.r.pieces_per_sheet >= 1, 5);
  const at = (qty: number, lamination = false) => priceLine(prod('paper_sticker'), { productId: 1, qty, sticker: { w: 4, h: 4, lamination } }).total;
  assert.deepEqual([at(1), at(50, true), at(85), at(85, true)], [5, 5, 6, 6.1]);   // one sheet: the minimum; two sheets: the sheet price
  assert.ok(r.priced > 250 && r.refused > 0, JSON.stringify(r));
});
test('PP stickers: one small sheet is the minimum order; a bigger order goes on the large sheet and never costs more than before, and more pieces never cost less', () => {
  const at = (w: number, h: number, qty: number, lamination = false) => priceLine(prod('pp_sticker'), { productId: 1, qty, sticker: { w, h, lamination } }); let same = 0, less = 0;
  for (const x of gold.pp as Row[]) if (x.r.pieces_per_sheet >= 1) { const t = at(x.w, x.h, x.qty, !!x.lam).total, old = Number(x.r.total); assert.ok(t <= Math.max(old, x.qty * 0.05 + (x.lam ? 0.96 * x.r.sheets : 0)) + 0.01, `${x.w}x${x.h} ${x.qty}: ${t} > ${old}`); if (x.r.sheets === 1 && x.qty <= 80) assert.equal(t, 5); if (t === old) same++; else less++; }
  assert.ok(same > 50 && less > 50, `${same} ${less}`);
  for (const [w, h] of [[10, 10], [25, 25], [21, 29.7], [60, 90]]) for (const lam of [false, true]) { let last = 0; for (let q = 1; q < 700; q++) { const t = at(w, h, q, lam).total; if (!lam) assert.ok(t >= last, `${w}x${h} ${q}`); last = t; } }
  assert.deepEqual([at(25, 25, 3), at(25, 25, 4), at(25, 25, 99), at(25, 25, 100), at(60, 90, 1)].map(l => [l.total, l.detail!.bigSheets, l.detail!.smallSheets]), [[5, 0, 1], [5, 1, 0], [29.55, 8, 1], [30.61, 9, 0], [5, 1, 0]]);
  assert.deepEqual([at(5, 5, 100), at(5, 5, 500), at(5, 5, 1000), at(6, 6, 1000), at(10, 10, 500)].map(l => l.total), [5, 25, 50, 50, 26.15]);   // never under 50 fils each (Reem, December 2026)
  assert.throws(() => at(90, 120, 1));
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

test('nesting geometry agrees with the prices (same pieces per sheet, same sheet count, same film length)', async () => {
  const { nestSticker } = await import('../src/pricing/index.ts');
  for (const x of gold.paper as Row[]) { const n = nestSticker('paper_sticker', x.w, x.h, x.qty); assert.equal(n.fits ? n.slots : 0, x.r.pieces_per_sheet); if (n.fits) assert.equal(n.sheets, x.r.sheets); }
  for (const x of gold.pp as Row[]) { const n = nestSticker('pp_sticker', x.w, x.h, x.qty); if (n.pp) assert.ok(n.pp.perSmall >= Number(x.r.pieces_per_sheet) && n.pp.big * n.pp.perBig + n.pp.small * n.pp.perSmall >= x.qty); else assert.equal(x.r.pieces_per_sheet, 0); }
  for (const x of gold.uvdtf as Row[]) { const n = nestSticker('uv_dtf', x.w, x.h, x.qty); assert.equal(n.sheetH, x.r.sheet_length_cm); }
});

test('die-cut cards: the old formula, minimum and floor, on the number of pieces that really fit with bleed and cutting marks', async () => {
  const { nestSticker } = await import('../src/pricing/index.ts');
  let priced = 0, refused = 0, rotated = 0, same = 0;
  for (const x of gold.diecut as { w: number; h: number; qty: number; lam: string; sides: string; r: Record<string, number | boolean> }[]) {
    const input = { productId: 1, qty: x.qty, diecut: { w: x.w, h: x.h, lamination: x.lam as '' | 'matt' | 'gloss', sides: x.sides as 'single' | 'double' } };
    const fits = (x.r.yield as number) >= 1;
    if (!fits || x.qty < 50) {
      assert.throws(() => priceLine(prod('diecut_cards'), input), (e: unknown) => e instanceof PricingError && (e.code === 'BAD_SIZE' || e.code === 'BAD_QTY'), `${x.w}x${x.h} qty ${x.qty}`);
      refused++; continue;
    }
    const got = priceLine(prod('diecut_cards'), input);
    const n = nestSticker('diecut_cards', x.w, x.h, x.qty), real = cardLayout({ w: x.w * 10, h: x.h * 10, bleed: 1.5 }, x.qty);
    if (real) assert.deepEqual([n.slots, n.cols, n.rows, n.sheets, !!n.rotated], [real.perSheet, real.cols, real.rows, real.sheets, real.rotated]);   // the price counts the sheet the print file is laid out on
    assert.equal((got.detail as { sheets: number }).sheets, n.sheets);
    if (n.sheets === x.r.sheets) { assert.equal(got.total, x.r.total, `${x.w}x${x.h} qty ${x.qty} ${x.lam} ${x.sides}`); same++; }        // same sheets: exactly the old price
    else assert.ok(n.sheets > (x.r.sheets as number) && got.total >= (x.r.total as number), `${x.w}x${x.h} qty ${x.qty}`);                    // more sheets: never cheaper
    if (x.r.rotated) rotated++;
    priced++;
  }
  assert.ok(priced > 300 && refused > 50 && rotated > 10 && same > 50, JSON.stringify({ priced, refused, rotated, same }));
});
