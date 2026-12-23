// The preview's price stand-in (selling prices only) must agree with the real engine on every reference case.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { priceDiecut } from '../src/pricing/index.ts';
import { previewPrice } from '../../app/src/store/previewPricing.ts';

const gold = JSON.parse(readFileSync(new URL('./fixtures/legacy-calculators.json', import.meta.url), 'utf8'));
type R = Record<string, number | boolean>;

test('preview price matches the live calculators for paper, PP, UV DTF and die-cut', () => {
  let n = 0;
  for (const x of gold.paper) { const o = previewPrice('paper_sticker', { w: x.w, h: x.h, qty: x.qty, extra: x.lam }); if (Number((x.r as R).pieces_per_sheet) >= 1) { assert.ok(o.ok); assert.equal((o as { total: number }).total, Math.max(Number((x.r as R).total), 5)); n++; } else assert.equal(o.ok, false); }
  for (const x of gold.pp) { const o = previewPrice('pp_sticker', { w: x.w, h: x.h, qty: x.qty, extra: x.lam }); if (Number((x.r as R).pieces_per_sheet) >= 1) { assert.ok(o.ok); assert.equal((o as { total: number }).total, (x.r as R).total); n++; } else assert.equal(o.ok, false); }
  for (const x of gold.uvdtf) { const o = previewPrice('uv_dtf', { w: x.w, h: x.h, qty: x.qty, extra: x.cut }); assert.ok(o.ok); assert.equal((o as { total: number }).total, (x.r as R).total, `uv ${x.w}x${x.h} ${x.qty}`); n++; }
  for (const x of gold.diecut) {
    const o = previewPrice('diecut_cards', { w: x.w, h: x.h, qty: x.qty, lamination: x.lam, sides: x.sides });
    if (Number((x.r as R).yield) >= 1 && x.qty >= 50) { assert.ok(o.ok, `${x.w}x${x.h} ${x.qty}`); assert.equal((o as { total: number }).total, priceDiecut({ id: 1, pricingConfig: {} } as never, { productId: 1, qty: x.qty, diecut: { w: x.w, h: x.h, lamination: x.lam, sides: x.sides } } as never).total, `die ${x.w}x${x.h} ${x.qty} ${x.lam} ${x.sides}`); n++; } else assert.equal(o.ok, false);
  }
  assert.ok(n > 1000, String(n));
});
