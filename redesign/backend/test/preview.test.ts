// The preview's price stand-in (selling prices only) must agree with the real engine on every reference case.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { priceDiecut, pricePpSticker } from '../src/pricing/index.ts';
import { previewPrice } from '../../app/src/store/previewPricing.ts';

const gold = JSON.parse(readFileSync(new URL('./fixtures/legacy-calculators.json', import.meta.url), 'utf8'));
type R = Record<string, number | boolean>;

test('preview price matches the live calculators for paper, PP, UV DTF and die-cut', () => {
  let n = 0;
  for (const x of gold.paper) { const o = previewPrice('paper_sticker', { w: x.w, h: x.h, qty: x.qty, extra: x.lam }); if (Number((x.r as R).pieces_per_sheet) >= 1) { assert.ok(o.ok); assert.equal((o as { total: number }).total, Math.max(Number((x.r as R).total), 5)); n++; } else assert.equal(o.ok, false); }
  for (const x of gold.pp) { const o = previewPrice('pp_sticker', { w: x.w, h: x.h, qty: x.qty, extra: x.lam }); if (o.ok) { assert.equal(o.total, pricePpSticker({ id: 1, pricingConfig: {} } as never, { productId: 1, qty: x.qty, sticker: { w: x.w, h: x.h, lamination: x.lam } } as never).total); n++; } else assert.equal((x.r as R).pieces_per_sheet, 0); }
  for (const x of gold.uvdtf) { const o = previewPrice('uv_dtf', { w: x.w, h: x.h, qty: x.qty, extra: x.cut }); assert.ok(o.ok); assert.equal((o as { total: number }).total, (x.r as R).total, `uv ${x.w}x${x.h} ${x.qty}`); n++; }
  for (const x of gold.diecut) {
    const o = previewPrice('diecut_cards', { w: x.w, h: x.h, qty: x.qty, lamination: x.lam, sides: x.sides });
    if (Number((x.r as R).yield) >= 1 && x.qty >= 50) { assert.ok(o.ok, `${x.w}x${x.h} ${x.qty}`); assert.equal((o as { total: number }).total, priceDiecut({ id: 1, pricingConfig: {} } as never, { productId: 1, qty: x.qty, diecut: { w: x.w, h: x.h, lamination: x.lam, sides: x.sides } } as never).total, `die ${x.w}x${x.h} ${x.qty} ${x.lam} ${x.sides}`); n++; } else assert.equal(o.ok, false);
  }
  assert.ok(n > 1000, String(n));
});

test('sticker sheets (A4, A5, A6): the browser and the server agree; as many as fit share the price of one printing sheet', async () => {
  const { pricePaperSticker, pricePpSticker, priceUvDtf } = await import('../src/pricing/stickers.ts');
  const { nestSet, SET_SIZES, UV_SET_SIZES } = await import('../src/pricing/geometry.ts');
  const p = { id: 1, pricingConfig: {} } as never, fn = { paper_sticker: pricePaperSticker, pp_sticker: pricePpSticker, uv_dtf: priceUvDtf } as const;
  for (const model of ['paper_sticker', 'pp_sticker', 'uv_dtf'] as const) for (const set of ['A4', 'A5', 'A6'] as const) for (const qty of [1, 2, 4, 6, 7, 25, 130, 900]) for (const extra of model === 'uv_dtf' ? [false] : [false, true]) {
    const o = previewPrice(model, { w: 1, h: 1, qty, extra, set }), s = fn[model](p, { productId: 1, qty, sticker: { w: 1, h: 1, set, lamination: extra } } as never);
    assert.ok(o.ok); assert.equal((o as { total: number }).total, s.total, `${model} ${set} ${qty}`);
  }
  const per = (m: 'paper_sticker' | 'pp_sticker') => (['A4', 'A5', 'A6'] as const).map(s => nestSet(m, s, 1).slots);
  assert.deepEqual(per('paper_sticker'), [3, 6, 12]); assert.deepEqual(per('pp_sticker'), [3, 6, 14]);
  // ready PP sheets: the shop's calculator with 100% markup (single stickers 150%), by the cutter sheet, an order never under 5
  const { ppSell, PP_STICKER } = await import('../src/pricing/stickers.ts'), { PP_RATES, PP_SET_RATES } = await import('../src/pricing/geometry.ts'), r3 = (v: number) => Math.round(v * 1000) / 1000, L = PP_STICKER;
  for (const [kind, rate, lam] of [['set', PP_SET_RATES, [L.setLamination, L.setLaminationBig]], ['piece', PP_RATES, [L.lamination, L.laminationBig]]] as const) { const a = ppSell(kind, 0.4), b = ppSell(kind, 1.2); assert.deepEqual([r3(a.sheet), r3(b.sheet), r3(a.lamination), r3(b.lamination)], [rate.small, rate.big, ...lam]); }
  const pp = (set: string, qty: number, lamination = false) => pricePpSticker(p, { productId: 1, qty, sticker: { w: 0, h: 0, set, lamination } } as never).total;
  assert.deepEqual([pp('A4', 25), pp('A4', 100), pp('A4', 500), pp('A5', 25), pp('A5', 100), pp('A5', 500), pp('A6', 100), pp('A6', 500), pp('A6', 100, true)], [8.16, 27.21, 136.05, 5, 10.88, 54.42, 5.44, 27.21, 6.98]);
  for (const s of ['A4', 'A5', 'A6']) for (let q = 2; q < 900; q++) assert.ok(pp(s, q) >= pp(s, q - 1), `${s} ${q}`);
  // ready paper sheets: 5 for the first printing sheet, half a dinar less for each one after it, and 1 from the ninth on
  const paper = (sheets: number) => pricePaperSticker(p, { productId: 1, qty: sheets * 3, sticker: { w: 0, h: 0, set: 'A4' } } as never).total;
  assert.deepEqual([1, 2, 3, 4, 5, 8, 9, 10, 20].map(paper), [5, 9.5, 13.5, 17, 20, 26, 27, 28, 38]);
  // UV DTF sheets stay inside the 59 cm that may be printed of the 60 cm roll
  assert.deepEqual((['A4', 'A5', 'A6'] as const).map(s => Math.max(nestSet('uv_dtf', s, 40, 'up').cols, 0)), [2, 4, 5]); assert.deepEqual((['A4', 'A5', 'A6'] as const).map(s => nestSet('uv_dtf', s, 40, 'side').cols), [2, 2, 4]);
  for (const s of ['A4', 'A5', 'A6'] as const) assert.ok(Math.abs(UV_SET_SIZES[s].h / UV_SET_SIZES[s].w - SET_SIZES[s].h / SET_SIZES[s].w) < 0.012, s);
  for (const set of ['A4', 'A5', 'A6'] as const) for (const qty of [1, 2, 5, 40]) { const n = nestSet('uv_dtf', set, qty); assert.ok(n.cols * n.w + (n.cols - 1) * n.spacing <= 59, `${set} ${qty}`);
    // the customer may turn the sheets: the browser and the server charge the same for it, and no choice beats the one made for them
    const auto = priceUvDtf(p, { productId: 1, qty, sticker: { w: 0, h: 0, set } } as never).total;
    for (const lay of ['up', 'side'] as const) { const s = priceUvDtf(p, { productId: 1, qty, sticker: { w: 0, h: 0, set, lay } } as never).total, o = previewPrice('uv_dtf', { w: 1, h: 1, qty, set, lay }); assert.ok(o.ok && o.total === s && s >= auto, `${set} ${qty} ${lay}`); } }
  assert.throws(() => pricePpSticker(p, { productId: 1, qty: 1, sticker: { w: 1, h: 1, set: 'A0' } } as never));
});
