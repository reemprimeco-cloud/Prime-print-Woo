import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { cardLayout, cardOutline, facePixels, makeCardSheet, SHEET, type CardSpec } from '../src/print/cardSheet.ts';
import { covers, fillZoom, fitZoom, fromBack, place, specFor } from '../src/print/cardDesign.ts';
import { traceDesign } from '../src/print/cardTrace.ts';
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
  for (const shape of ['rect', 'rounded', 'tag', 'arch', 'oval', 'star', 'heart', 'hexagon', 'triangle'] as const) for (const [w, h] of [[50, 150], [74, 105], [80, 40]]) {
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

test('a custom shape follows the drawing with an even border, joins near parts, and gives up when there is nothing to follow', async () => {
  const draw = (svg: string, bg = '') => sharpOf(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400">${bg}${svg}</svg>`);
  const sharpOf = async (svg: string) => { const r = await (await import('sharp')).default(Buffer.from(svg)).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { data: r.data, w: r.info.width, h: r.info.height }; };
  const disc = traceDesign(await draw('<circle cx="200" cy="200" r="150" fill="red"/>'), 60, 60)!;
  for (const [x, y] of disc.points) assert.ok(Math.abs(Math.hypot(x - 30, y - 30) - 30) < 0.2, `${x} ${y}`);        // a disc of 56 mm with 2 mm around it
  assert.ok(disc.points.length < 200 && Math.abs(disc.box.w - 400 / (300 / 56)) < 0.5);
  const two = traceDesign(await draw('<circle cx="120" cy="200" r="60" fill="red"/><circle cx="270" cy="200" r="60" fill="red"/>'), 80, 80)!;   // two discs close together: one card
  const xs = two.points.map(p => p[0]); assert.ok(Math.abs(Math.min(...xs)) < 0.2 && Math.abs(Math.max(...xs) - 80) < 0.2);
  assert.equal(traceDesign(await draw('', '<rect width="400" height="400" fill="blue"/>'), 60, 60), null);          // a full picture
  assert.equal(traceDesign(await draw(''), 60, 60), null);
  const left = specFor('custom', 60, 60); left.points = [[0, 0], [30, 0], [60, 30], [60, 60], [40, 60], [20, 60], [0, 60], [0, 30]];
  assert.deepEqual(cardOutline(fromBack(left))[0], { t: 'M', p: [60, 0] });                                        // seen from the back it is mirrored
  const f = await face(left, '#ffffff');
  assert.equal(((await makeCardSheet({ spec: left, front: f, back: f, qty: 50, icc, name: 'x' })).cutEps.toString('latin1').match(/^closepath$/gm) ?? []).length - 4, cardLayout(left, 50)!.perSheet);
  await assert.rejects(makeCardSheet({ spec: { ...left, points: [[0, 0], [500, 0], [1, 1], [2, 2], [3, 3], [4, 4], [5, 5], [6, 6]] }, front: f, qty: 50, icc, name: 'x' }), /by hand/);
});
test('a turned design: fill still covers the card, whole still fits, and the sheet prints it at that angle', async () => {
  for (const s of [tag, mark]) for (const rot of [0, 30, 90, -135, 180]) {
    const p = place(s, 600, 400, fillZoom(s, 600, 400, rot)); assert.ok(covers(s, p, rot), `fill ${rot}`); assert.ok(!covers(s, { ...p, x: p.x + 1, w: p.w - 2 }, rot) || !covers(s, { ...p, y: p.y + 1, h: p.h - 2 }, rot), `no larger than needed ${rot}`);
    const q = place(s, 600, 400, fitZoom(s, 600, 400, rot)), a = rot * Math.PI / 180, c = Math.abs(Math.cos(a)), n = Math.abs(Math.sin(a)); assert.ok(q.w * c + q.h * n <= s.w - 8 + 1e-6 && q.w * n + q.h * c <= s.h - 8 + 1e-6, `whole ${rot}`);
  }
  const sharp = (await import('sharp')).default, image = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="#ffffff"/><rect width="600" height="80" fill="#c00000"/><rect y="320" width="600" height="80" fill="#0000c0"/></svg>')).png().toBuffer(), s = tag, p = place(s, 600, 400, fitZoom(s, 600, 400)), d = p.h * .4;
  for (const [rot, red] of [[0, [0, -d]], [90, [d, 0]], [180, [0, d]], [-45, [-d * .707, -d * .707]]] as const) {
    const f = await facePixels(s, { image, ...p, background: '#ffffff', rot }, icc), at = (x: number, y: number) => { const o = (Math.round((s.h / 2 + y + s.bleed) / 25.4 * 300) * f.W + Math.round((s.w / 2 + x + s.bleed) / 25.4 * 300)) * 3; return [...f.rgb.subarray(o, o + 3)]; };
    assert.ok(at(red[0], red[1])[0] > 150 && at(red[0], red[1])[2] < 60 && at(-red[0], -red[1])[2] > 150 && at(-red[0], -red[1])[0] < 60, `${rot} ${at(red[0], red[1])}`);
  }
});
