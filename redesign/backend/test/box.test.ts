import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { BACK, FRONT, LEFT, RIGHT, SLEEVE, boxFill, boxPlace, boxSpots, boxStart, clipOf, holds, onSheet, shareOut, type BoxSide, type BoxTurn } from '../src/print/box.ts';
import { BOX_LOOKS, boxLook, renderBox, sleeveSize, BOX_FLAT } from '../src/print/box3d.ts';
import { boxDxf, boxEps, makeBoxSheet } from '../src/print/boxSheet.ts';
import { COATED_ICC_B64 } from '../src/data/coatedIcc.ts';

const ALL = { x: 0, y: 0, w: 1, h: 1 }, TURNS: BoxTurn[] = [0, 1], icc = Buffer.from(COATED_ICC_B64, 'base64');
const plain = (c: string, w = 600, h = 400) => sharp({ create: { width: w, height: h, channels: 3, background: c } }).png().toBuffer();

test('the die is the shop’s own file, and the EPS has its cut and fold lines with the L marks and no artwork', () => {
  const d = boxDxf(); assert.equal(d.length, 114068); assert.equal(createHash('sha256').update(d).digest('hex').length, 64); assert.ok(d.includes('registeration mark') && d.includes('crease'));
  const e = boxEps('PP-1').toString('latin1'); assert.ok(e.includes('/CutContour') && e.includes('/Crease') && e.includes('%%HiResBoundingBox: 0 0 935.433 1360.63')); assert.ok(!/NaN|undefined|\bimage\b/.test(e)); assert.equal(e.match(/^stroke$/gm)!.length, 2);
});
test('each design lands on its own face of the sleeve, whichever way the tray opens', () => {
  const mid = (r: { x: number; y: number; w: number; h: number }) => [r.x + r.w / 2, r.y + r.h / 2].map(v => +v.toFixed(2));
  for (const turn of TURNS) {
    for (const [side, face, r] of [['front', 'front', FRONT], ['back', 'back', BACK]] as const) assert.deepEqual(mid(onSheet(face, turn, boxPlace(side, turn, 900, 500, ALL, 1))), mid(r));
    const s = boxSpots('sides', turn, boxPlace('sides', turn, 900, 300, ALL, 1)); assert.deepEqual(s.map(x => mid(onSheet(x.face, turn, x.at))), [mid(LEFT), mid(RIGHT)]);
    for (const side of ['front', 'back', 'sides'] as BoxSide[]) for (const [w, h] of [[800, 800], [2400, 500], [400, 1200]]) {
      const f = boxFill(side, turn, 'face', w, h, ALL), p = boxPlace(side, turn, w, h, ALL, f.zoom, f.dx, f.dy); for (const x of boxSpots(side, turn, p)) assert.ok(holds(onSheet(x.face, turn, x.at), side === 'front' ? { ...FRONT, y: SLEEVE.y, h: SLEEVE.h } : clipOf(x.face)), `${side} ${turn} ${w}`);
    }
    const f = boxFill('front', turn, 'sleeve', 3000, 1200, ALL); assert.ok(holds(onSheet('front', turn, boxPlace('front', turn, 3000, 1200, ALL, f.zoom, f.dx, f.dy)), SLEEVE));
  }
  const edge = { c: '#ffffff', even: 1, clear: true, colours: [] }; assert.equal(boxStart('sides', 0, edge, 300, 300, ALL).tile, true); assert.equal(boxStart('sides', 0, edge, 3000, 300, ALL).tile, false);
  const t = boxSpots('sides', 0, { ...boxPlace('sides', 0, 300, 300, ALL, 1), tile: true }); assert.ok(t.length >= 10 && t.filter(x => x.face === 'left').length === t.length / 2);
});
test('the print sheet: logo on the front, pattern on both sides, contacts on the back, a plain tray, and white around', async () => {
  const at = (s: BoxSide) => boxPlace(s, 0, 600, 400, ALL, 1);
  const r = await makeBoxSheet({ arts: [{ side: 'front', image: await plain('#c00000'), at: at('front') }, { side: 'sides', image: await plain('#008000'), at: { ...at('sides'), tile: true } }, { side: 'back', image: await plain('#0000c0'), at: at('back') }], bg: '#ebe0d4', tray: '#303030', turn: 0, icc, name: 'x', qty: 100 });
  const { pdfPagePng } = await import('../src/pdfRaster.ts'), p = await pdfPagePng(r.printPdf, 990, {}); assert.deepEqual([Math.round(p.pageW), Math.round(p.pageH)], [935, 1361]);
  const im = await sharp(p.png).removeAlpha().raw().toBuffer({ resolveWithObject: true }), px = (x: number, y: number) => [...im.data.subarray((Math.round(y * 3) * im.info.width + Math.round(x * 3)) * 3).subarray(0, 3)];
  const big = (c: number[], i: number) => c.every((v, j) => j === i || c[i] > v + 25);
  assert.ok(big(px(210, 97.7), 0)); assert.ok(big(px(141, 97.7), 1) && big(px(279.6, 97.7), 1) && big(px(141, 48), 1)); assert.ok(big(px(72, 97.7), 2));
  assert.ok(px(161, 300).every(v => v < 90), 'tray'); assert.ok(px(210, 42).every(v => v > 190), 'sleeve colour in the bleed'); assert.ok(px(165, 32).every(v => v > 250) && px(165, 158.3).every(v => v > 200)); assert.ok(px(10, 20)[0] < 90 && px(320, 460)[0] < 90, 'dots');
  const m = await sharp(r.proof).metadata(); assert.deepEqual([m.width, m.channels], [1600, 3]);
});
test('the finished box shows each face from its own side', () => {
  const s = sleeveSize(), data = new Uint8Array(s.w * s.h * 4).fill(255), W = 400, H = 320, seen: Record<string, number[]> = {};
  for (const [r, c] of [[FRONT, [200, 0, 0]], [BACK, [0, 0, 200]], [LEFT, [0, 160, 0]], [RIGHT, [200, 200, 0]]] as const) for (let y = 0; y < s.h; y++) for (let x = Math.round((r.x - SLEEVE.x) * BOX_FLAT); x < (r.x + r.w - SLEEVE.x) * BOX_FLAT; x++) data.set(c, (y * s.w + x) * 4);
  for (const turn of TURNS) for (const look of BOX_LOOKS) {
    const out = new Uint8Array(W * H * 4); renderBox({ view: boxLook(look, turn), sleeve: { data, w: s.w, h: s.h }, tray: '#808080', W, H }, out); const n = [0, 0, 0, 0];
    for (let i = 0; i < out.length; i += 4) { const [r, g, b] = out.subarray(i, i + 3); if (r > 60 && g > r * .8 && b < r * .3) n[3]++; else if (r > 60 && g < r * .3 && b < r * .3) n[0]++; else if (b > 60 && r < b * .3) n[1]++; else if (g > 50 && r < g * .3) n[2]++; }
    seen[look + turn] = n;
  }
  for (const t of TURNS) { assert.ok(seen['open' + t][0] > 9000 && seen['back' + t][1] > 9000, JSON.stringify(seen)); assert.ok(seen['side1' + t][2] > 5000 && seen['side1' + t][3] < 60 && seen['side2' + t][3] > 5000 && seen['side2' + t][2] < 60, JSON.stringify(seen)); }
});
test('one file is shared out: the shop’s sheet, a sleeve strip, a logo with its details, a plain logo, and a picture', async () => {
  const px = async (w: number, h: number, body: string, bg = '#ffffff') => { const r = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${bg}"/>${body}</svg>`)).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { data: r.data, w: r.info.width, h: r.info.height }; };
  const flat = { c: '#ffffff', even: 1, clear: false, colours: [] }, busy = { ...flat, even: .3 }, rect = (x: number, y: number, w: number, h: number, c = '#113') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`;
  const sheet = shareOut(await px(330, 480, rect(15.7, 38, 300, 120, '#ebe0d4') + rect(20, 158.7, 290, 282, '#c1b7ab')), flat); assert.deepEqual([sheet.kind, sheet.tray, sheet.parts[0].side], ['sheet', '#c1b7ab', 'base']); assert.ok(Math.abs(sheet.parts[0].crop.w - 300 / 330) < 1e-6);
  assert.equal(shareOut(await px(480, 190, ''), busy).kind, 'strip');
  const split = shareOut(await px(400, 400, rect(100, 50, 200, 140) + rect(130, 200, 140, 20) + rect(110, 300, 180, 14) + rect(110, 318, 180, 14)), flat); assert.deepEqual([split.kind, split.parts.map(p => p.side)], ['split', ['front', 'back']]); assert.ok(split.parts[1].crop.y > .56 && split.parts[1].crop.y < .75);
  assert.equal(shareOut(await px(400, 400, rect(100, 100, 200, 120) + rect(120, 232, 160, 24)), flat).kind, 'logo');   // a tagline stays with its logo
  assert.equal(shareOut(await px(400, 300, ''), busy).kind, 'photo');
});
