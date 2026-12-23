import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { cardLayout, cardOutline, makeCardSheet, SHEET, type CardSpec } from '../src/print/cardSheet.ts';
import { specFor } from '../src/print/cardDesign.ts';
import { COATED_ICC_B64 } from '../src/data/coatedIcc.ts';

const icc = Buffer.from(COATED_ICC_B64, 'base64');
const tag: CardSpec = { w: 51, h: 89, shape: 'tag', bleed: 1.5, hole: { d: 5, top: 8 } }, mark: CardSpec = { w: 50, h: 150, shape: 'rounded', bleed: 1, hole: null };
const art = async (color: string) => (await import('sharp')).default({ create: { width: 200, height: 300, channels: 3, background: color } }).png().toBuffer();
const face = async (s: CardSpec, color: string, background = color) => ({ image: await art(color), x: 5, y: 5, w: s.w - 10, h: s.h - 10, background });

test('cards stay inside the printable area with full bleed and always leave room for the registration marks', () => {
  assert.deepEqual([cardLayout(tag, 100)!.perSheet, cardLayout(tag, 100)!.sheets, cardLayout(mark, 50)!.perSheet], [25, 4, 16]);
  for (let w = 25; w <= 150; w += 7) for (let h = 25; h <= 200; h += 9) for (const bleed of [1.5, 3]) {
    const l = cardLayout({ w, h, bleed }, 100); if (!l) continue;
    assert.ok(l.x >= SHEET.margin - 1e-6 && l.y >= SHEET.margin - 1e-6, `${w}x${h}`);
    assert.ok(l.x >= 30 - 1e-6 || l.y >= 30 - 1e-6, `no room for marks: ${w}x${h}`);
    assert.ok(Math.abs(2 * l.x + l.cols * l.cellW - SHEET.w) < 1e-6);                 // centred, so the back lands on the front
  }
  assert.equal(cardLayout({ w: 400, h: 500, bleed: 2 }, 1), null);
});

test('every shape is a closed outline inside its own size', () => {
  for (const shape of ['rect', 'rounded', 'tag', 'arch', 'oval'] as const) for (const [w, h] of [[50, 150], [74, 105], [80, 40]]) {
    const o = cardOutline({ w, h, shape, bleed: 2 }); assert.equal(o[0].t, 'M'); assert.equal(o.at(-1)!.t, 'Z');
    for (const s of o) if (s.t !== 'Z') for (const p of s.t === 'C' ? [s.a, s.b, s.p] : [s.p]) assert.ok(p[0] >= -1e-6 && p[0] <= w + 1e-6 && p[1] >= -1e-6 && p[1] <= h + 1e-6, `${shape} ${w}x${h}`);
  }
});

test('the files: two CMYK pages at real size, colours not inverted, and the same cuts in EPS and DXF, with the shop marks', async () => {
  const r = await makeCardSheet({ spec: tag, front: await face(tag, '#ffffff'), back: await face(tag, '#000000'), qty: 100, icc, name: 'PP-1_1_tag_100' }), raw = r.printPdf.toString('latin1');
  assert.match(raw, /\/Count 2/); assert.match(raw, /\/MediaBox \[0 0 935\.433 1360\.63\]/); assert.equal((raw.match(/\/ColorSpace \/DeviceCMYK/g) ?? []).length, 2);
  const images = [...raw.matchAll(/\/FlateDecode \/Length (\d+) >>\nstream\n/g)].map(m => inflateSync(r.printPdf.subarray(m.index! + m[0].length, m.index! + m[0].length + Number(m[1]))));
  assert.deepEqual([...images[0].subarray(0, 4)], [0, 0, 0, 0]);                       // white carries no ink
  assert.ok(images[1][3] > 200, 'black is mostly black ink');
  assert.equal((raw.match(/\/Im0 Do/g) ?? []).length, 50);
  const cuts = 25 * 2;                                                               // outline and hole of each tag
  const eps = r.cutEps.toString('latin1'), dxf = r.cutDxf.toString('latin1');
  assert.equal((eps.match(/^closepath$/gm) ?? []).length, cuts + 4);                 // the cuts and the four L marks, no dots
  assert.match(eps, /CutContour/); assert.doesNotMatch(eps + dxf, /\/Image|colorimage|IMAGE/);   // no artwork in the cut files
  const count = (layer: string, kind: string) => (dxf.match(new RegExp(`${kind}\\r\\n8\\r\\n${layer}\\r`, 'g')) ?? []).length;
  assert.deepEqual([count('CUT', 'POLYLINE'), count('MARKS_L', 'POLYLINE'), count('MARKS_DOT', 'CIRCLE')], [cuts, 4, 4]);
  assert.match(dxf, /CIRCLE\r\n8\r\nMARKS_DOT\r\n10\r\n12\r\n20\r\n468\r\n40\r\n4\r/);   // 8 mm dots, 12 mm from the edges, as in the CNC template
  // the L marks land where they are in the shop's own 33 x 48 template (points, within a hundredth of a millimetre)
  const near = (text: string, x: number, y: number) => [...text.matchAll(/^([\d.]+) ([\d.]+) (?:m|l|moveto|lineto)$/gm)].some(m => Math.hypot(Number(m[1]) - x, Number(m[2]) - y) < 0.05);
  for (const [x, y] of [[41.53, 1319.1], [84.05, 1319.1], [893.91, 1276.58], [891.92, 43.51], [41.53, 84.05]]) { assert.ok(near(eps, x, y), `eps ${x} ${y}`); assert.ok(near(raw, x, y), `print ${x} ${y}`); }
});

test('a bookmark has no hole unless it is asked for; then the cut files carry one for each piece', async () => {
  const plain = specFor('bookmark', 50, 150), punched = specFor('bookmark', 50, 150, true), front = await face(plain, '#336699');
  assert.deepEqual([plain.hole, punched.hole, specFor('tag', 51, 89).hole], [null, { d: 5, top: 8 }, { d: 5, top: 8 }]);
  const cuts = async (spec: CardSpec) => ((await makeCardSheet({ spec, front, qty: 50, icc, name: 'x' })).cutEps.toString('latin1').match(/^closepath$/gm) ?? []).length - 4;
  assert.deepEqual([await cuts(plain), await cuts(punched)], [16, 32]);
});

test('one side gives one page; bad input is refused', async () => {
  const front = await face(mark, '#336699');
  assert.match((await makeCardSheet({ spec: mark, front, qty: 50, icc, name: 'x' })).printPdf.toString('latin1'), /\/Count 1/);
  await assert.rejects(makeCardSheet({ spec: mark, front: { ...front, background: 'red' }, qty: 50, icc, name: 'x' }), /background/);
  await assert.rejects(makeCardSheet({ spec: { ...mark, w: 5 }, front, qty: 50, icc, name: 'x' }), /not supported/);
});
