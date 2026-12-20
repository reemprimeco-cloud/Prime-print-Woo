import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flatBackgroundMask } from '../src/uvTiff.ts';

// A simple stand-in for the press profile: CMY = 255 - RGB, no black. Distances behave like the real one for these flat colours.
const toCmyk = (r: number, g: number, b: number) => Uint8Array.from([255 - r, 255 - g, 255 - b, 0]);
const W = 400, H = 400;
type RGB = [number, number, number];
const CREAM: RGB = [255, 244, 249], RED: RGB = [120, 20, 40], WHITE: RGB = [255, 255, 255], NEAR: RGB = [255, 250, 253];

function scene() {
  const px = new Uint8Array(W * H * 4);
  const fill = (x0: number, y0: number, x1: number, y1: number, c: RGB) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const j = (y * W + x) * 4; px[j] = c[0]; px[j + 1] = c[1]; px[j + 2] = c[2]; px[j + 3] = 255; } };
  fill(0, 0, W, H, CREAM);
  fill(40, 40, 140, 140, RED); fill(48, 48, 132, 132, CREAM);          // a thin red ring: the cream inside is background (like the inside of a "6")
  fill(200, 40, 360, 160, RED); fill(240, 80, 320, 120, NEAR);          // a solid banner with a near-cream letter inside: must stay
  fill(40, 220, 160, 360, RED); fill(46, 226, 154, 354, WHITE);         // a white T-shirt inside an outline: must stay
  fill(300, 300, 302, 302, RED);                                        // a 2 x 2 speck of noise
  return px;
}
const at = (m: Uint8Array, x: number, y: number) => m[y * W + x];

test('a flat cream background is removed, holes in it too, while near-cream letters in a banner, white areas and the art stay', () => {
  const m = flatBackgroundMask(scene(), W, H, toCmyk);
  assert.ok(m, 'the background is found');
  assert.equal(at(m, 5, 5), 0, 'outside background');
  assert.equal(at(m, 90, 90), 0, 'the hole inside the thin ring');
  assert.equal(at(m, 280, 100), 255, 'the letter inside the banner');
  assert.equal(at(m, 100, 290), 255, 'the white area');
  assert.equal(at(m, 220, 50), 255, 'the banner itself');
  assert.equal(at(m, 300, 300), 0, 'the speck');
});

test('no flat background (a photo): nothing is removed', () => {
  const px = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) { px[i * 4] = (i * 37) % 256; px[i * 4 + 1] = (i * 91) % 256; px[i * 4 + 2] = (i * 13) % 256; px[i * 4 + 3] = 255; }
  assert.equal(flatBackgroundMask(px, W, H, toCmyk), null);
});
