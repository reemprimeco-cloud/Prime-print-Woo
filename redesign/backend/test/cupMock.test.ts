import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cupDesigns, cupDx, cupDy, cupWidths, shareCups } from '../src/print/cupMock.ts';
import { CUP_PHOTO_B64 } from '../src/data/cupPhoto.ts';

test('the shop page and the proof use the same photo', () => {
  assert.equal(readFileSync(new URL('../../app/public/img/cup-mock.webp', import.meta.url)).toString('base64'), CUP_PHOTO_B64);
});
test('a design starts at about 3 cm and never leaves the part of the cup that shows', () => {
  assert.deepEqual([cupWidths('outside', 1).start, cupWidths('outside', 2).start, cupWidths('outside', 0.5).start, cupWidths('inside', 5).start], [3, 3, 1.5, 3]);
  for (const side of ['outside', 'inside'] as const) for (const ratio of [0.2, 0.5, 1, 3, 8, 20]) {
    const w = cupWidths(side, ratio); assert.ok(w.min <= w.start && w.start <= w.max && w.max <= 4, `${side} ${ratio} ${JSON.stringify(w)}`);
    for (const x of [w.min, w.start, w.max]) assert.ok(cupDx(side, x) + x / 2 <= 2.35 && cupDy(side, x / ratio) + x / ratio / 2 <= 1.71, `${side} ${ratio} ${x}`);
  }
});

test('the cups are shared between the designs: the sum is always right and every design gets one', () => {
  assert.deepEqual([shareCups(12, [1]), shareCups(12, [1, 1, 1]), shareCups(12, [1, 1, 1, 1, 1]), shareCups(12, [10, 2]), shareCups(24, [10, 2]), shareCups(12, [22, 1, 1])], [[12], [4, 4, 4], [3, 3, 2, 2, 2], [10, 2], [20, 4], [10, 1, 1]]);
  for (let total = 5; total < 60; total += 7) for (const w of [[1, 1, 1, 1, 1], [90, 1, 1], [3, 9], [0, 5]]) { const r = shareCups(total, w); assert.ok(r.reduce((a, b) => a + b, 0) === total && r.every(x => x >= 1), `${total} ${w} ${r}`); }
  const f = { w: 2, h: 2, x: 0, y: 0 }; assert.deepEqual(cupDesigns({ outside: f, approved: true, count: 1, more: [{ inside: f, count: 1 }] }, 12).map(d => d.count), [6, 6]);
});
