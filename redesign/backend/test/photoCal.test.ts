import test from 'node:test';
import assert from 'node:assert/strict';
import { CAL, calCrop, calDpi, calPlace } from '../src/print/photoCal.ts';

test('the months sit on the shop\'s sheets so the cut stacks are already in order', () => {
  assert.deepEqual([1, 4, 7, 10].map(m => calPlace(m)), [{ sheet: 0, x: 35.5, y: 59.7 }, { sheet: 0, x: 167.5, y: 59.7 }, { sheet: 0, x: 35.5, y: 242.5 }, { sheet: 0, x: 167.5, y: 242.5 }]);
  assert.deepEqual([calPlace(2).sheet, calPlace(12)], [1, { sheet: 2, x: 167.5, y: 242.5 }]);
});
test('a picture always fills its frame and never shows past its own edge', () => {
  const f = CAL.frame.w / CAL.frame.h;
  for (const [w, h] of [[3000, 2000], [2000, 3000], [1000, 1000], [4000, 500]]) for (const z of [1, 1.7, 4]) for (const x of [0, .5, 1]) for (const y of [0, .5, 1]) {
    const c = calCrop(w, h, z, x, y); assert.ok(c[0] >= 0 && c[1] >= 0 && c[0] + c[2] <= 1.0001 && c[1] + c[3] <= 1.0001, `${w} ${h} ${z} ${c}`); assert.ok(Math.abs((c[2] * w) / (c[3] * h) / f - 1) < .002, `${w} ${h} ${z}`);
  }
  assert.deepEqual(calCrop(1000, 1000), [0, .15261, 1, .69478]);
  assert.equal(calDpi(1358, [0, 0, 1, 1]), 300);
});
