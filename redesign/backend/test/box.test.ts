import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { BOXES, boxFill, boxPlace, boxSpots, boxStart, clipOf, holds, onSheet, shareOut, type BoxSide, type BoxTurn, boxFrame } from '../src/print/box.ts';
import { coversArea } from '../src/print/cardDesign.ts';
import { BOX_LOOKS, boxLook, renderBox, sleeveSize, BOX_FLAT, boxHit } from '../src/print/box3d.ts';
import { boxDxf, boxEps, makeBoxSheet, boxCuts } from '../src/print/boxSheet.ts';
import { GIVEAWAY_SLEEVES, GIVEAWAY_STEP, GIVEAWAY_TRAY } from '../src/data/giveawayDie.ts';
import { COATED_ICC_B64 } from '../src/data/coatedIcc.ts';

const KINDS = [BOXES['bukhour'], BOXES['bukhour-rect'], BOXES['slide-10x14']], ALL = { x: 0, y: 0, w: 1, h: 1 }, TURNS: BoxTurn[] = [0, 1], icc = Buffer.from(COATED_ICC_B64, 'base64');
const plain = (c: string, w = 600, h = 400) => sharp({ create: { width: w, height: h, channels: 3, background: c } }).png().toBuffer();

test('the die is the shop’s own file, and the EPS has its cut and fold lines with the L marks and no artwork', () => {
  const d = boxDxf(); assert.equal(d.length, 114068); assert.equal(createHash('sha256').update(d).digest('hex').length, 64); assert.ok(d.includes('registeration mark') && d.includes('crease'));
  const e = boxEps(KINDS[0], 'PP-1').toString('latin1'); assert.ok(e.includes('/CutContour') && e.includes('/Crease') && e.includes('%%HiResBoundingBox: 0 0 935.433 1360.63')); assert.ok(!/NaN|undefined|\bimage\b/.test(e)); assert.equal(e.match(/^stroke$/gm)!.length, 2);
  const l = boxEps(KINDS[1], 'PP-2').toString('latin1'); assert.ok(l.includes('%%BoundingBox: 0 0 936 1985') && l.includes('%%HiResBoundingBox: 0 0 935.433 1984.252') && l.includes('newpath 0 0 moveto 0 1984.252 lineto'), 'the long box is cut on the whole 33 x 70 sheet'); assert.ok(!/NaN|undefined/.test(l));
});
test('each design lands on its own face of the sleeve, whichever way the tray opens', () => {
  const mid = (r: { x: number; y: number; w: number; h: number }) => [r.x + r.w / 2, r.y + r.h / 2].map(v => +v.toFixed(2));
  for (const M of KINDS) for (const turn of TURNS) {
    for (const [side, face, r] of [['front', 'front', M.front], ['back', 'back', M.back]] as const) assert.deepEqual(mid(onSheet(M, face, turn, boxPlace(M, side, turn, 900, 500, ALL, 1))), mid(r));
    const s = boxSpots(M, 'sides', turn, boxPlace(M, 'sides', turn, 900, 300, ALL, 1)); assert.deepEqual(s.map(x => mid(onSheet(M, x.face, turn, x.at))), [mid(M.left), mid(M.right)]);
    for (const side of ['front', 'back', 'sides'] as BoxSide[]) for (const [w, h] of [[800, 800], [2400, 500], [400, 1200]]) {
      const f = boxFill(M, side, turn, 'face', w, h, ALL), p = boxPlace(M, side, turn, w, h, ALL, f.zoom, f.dx, f.dy); for (const x of boxSpots(M, side, turn, p)) assert.ok(holds(onSheet(M, x.face, turn, x.at), side === 'front' ? (M.ends ? { ...M.front, y: M.front.y - M.ends[0], h: M.front.h + M.ends[0] + M.ends[1] } : { ...M.front, y: M.sleeve.y, h: M.sleeve.h }) : clipOf(M, x.face)), `${side} ${turn} ${w}`);
    }
    const f = boxFill(M, 'front', turn, 'sleeve', 3000, 1200, ALL); assert.ok(holds(onSheet(M, 'front', turn, boxPlace(M, 'front', turn, 3000, 1200, ALL, f.zoom, f.dx, f.dy)), M.sleeve));
  }
  const M = KINDS[0], edge = { c: '#ffffff', even: 1, clear: true, colours: [] }; assert.equal(boxStart(M, 'sides', 0, edge, 300, 300, ALL).tile, true); assert.equal(boxStart(M, 'sides', 0, edge, 3000, 300, ALL).tile, false);
  const t = boxSpots(M, 'sides', 0, { ...boxPlace(M, 'sides', 0, 300, 300, ALL, 1), tile: true }); assert.ok(t.length >= 10 && t.filter(x => x.face === 'left').length === t.length / 2);
});
test('the print sheet: logo on the front, pattern on both sides, contacts on the back, a plain tray, and white around', async () => {
  const at = (s: BoxSide) => boxPlace(KINDS[0], s, 0, 600, 400, ALL, 1);
  const r = await makeBoxSheet({ model: KINDS[0], arts: [{ side: 'front', image: await plain('#c00000'), at: at('front') }, { side: 'sides', image: await plain('#008000'), at: { ...at('sides'), tile: true } }, { side: 'back', image: await plain('#0000c0'), at: at('back') }], bg: '#ebe0d4', tray: '#303030', turn: 0, icc, name: 'x', qty: 100 });
  const { pdfPagePng } = await import('../src/pdfRaster.ts'), p = await pdfPagePng(r.printPdf, 990, {}); assert.deepEqual([Math.round(p.pageW), Math.round(p.pageH)], [935, 1361]);
  const im = await sharp(p.png).removeAlpha().raw().toBuffer({ resolveWithObject: true }), px = (x: number, y: number) => [...im.data.subarray((Math.round(y * 3) * im.info.width + Math.round(x * 3)) * 3).subarray(0, 3)];
  const big = (c: number[], i: number) => c.every((v, j) => j === i || c[i] > v + 25);
  assert.ok(big(px(210, 97.7), 0)); assert.ok(big(px(141, 97.7), 1) && big(px(279.6, 97.7), 1) && big(px(141, 48), 1)); assert.ok(big(px(72, 97.7), 2));
  assert.ok(px(161, 300).every(v => v < 90), 'tray'); assert.ok(px(210, 42).every(v => v > 190), 'sleeve colour in the bleed'); assert.ok(px(165, 32).every(v => v > 250) && px(165, 158.3).every(v => v > 200)); assert.ok(px(10, 20)[0] < 90 && px(320, 460)[0] < 90, 'dots');
  const m = await sharp(r.proof).metadata(); assert.deepEqual([m.width, m.channels], [1600, 3]);
});
test('the long box prints on 33 x 70 with the tray in its own shape, at the places of the print example', async () => {
  const M = KINDS[1], at = (s: BoxSide) => boxPlace(M, s, 0, 600, 400, ALL, 1);
  const r = await makeBoxSheet({ model: M, arts: [{ side: 'front', image: await plain('#c00000'), at: at('front') }, { side: 'sides', image: await plain('#008000'), at: at('sides') }, { side: 'back', image: await plain('#0000c0'), at: at('back') }], bg: '#ebe0d4', tray: '#303030', turn: 0, icc, name: 'x', qty: 100 });
  assert.deepEqual(r.cuts.map(c => c.part + c.ext), ['eps']); const { pdfPagePng } = await import('../src/pdfRaster.ts'), p = await pdfPagePng(r.printPdf, 990, {}); assert.deepEqual([Math.round(p.pageW), Math.round(p.pageH)], [935, 1984]);
  const im = await sharp(p.png).removeAlpha().raw().toBuffer({ resolveWithObject: true }), px = (x: number, y: number) => [...im.data.subarray((Math.round(y * 3) * im.info.width + Math.round(x * 3)) * 3).subarray(0, 3)], big = (c: number[], i: number) => c.every((v, j) => j === i || c[i] > v + 25);
  assert.ok(big(px(103, 149.5), 0) && big(px(27, 149.5), 1) && big(px(179, 149.5), 1) && big(px(255, 149.5), 2)); assert.ok(px(165, 465).every(v => v < 90) && px(27, 300).every(v => v > 250), 'the tray keeps its shape'); assert.ok(px(15, 25)[0] < 120 && px(315, 675)[0] < 120, 'L marks');
});
test('the finished box shows each face from its own side', () => {
  for (const M of KINDS) {
  const s = sleeveSize(M), data = new Uint8Array(s.w * s.h * 4).fill(255), W = 400, H = 320, seen: Record<string, number[]> = {};
  for (const [r, c] of [[M.front, [200, 0, 0]], [M.back, [0, 0, 200]], [M.left, [0, 160, 0]], [M.right, [200, 200, 0]]] as const) for (let y = 0; y < s.h; y++) for (let x = Math.round((r.x - M.sleeve.x) * BOX_FLAT); x < (r.x + r.w - M.sleeve.x) * BOX_FLAT; x++) data.set(c, (y * s.w + x) * 4);
  for (const turn of TURNS) for (const look of BOX_LOOKS) {
    const out = new Uint8Array(W * H * 4); renderBox(M, { view: boxLook(look, turn), sleeve: { data, w: s.w, h: s.h }, tray: '#808080', W, H }, out); const n = [0, 0, 0, 0];
    for (let i = 0; i < out.length; i += 4) { const [r, g, b] = out.subarray(i, i + 3); if (r > 60 && g > r * .8 && b < r * .3) n[3]++; else if (r > 60 && g < r * .3 && b < r * .3) n[0]++; else if (b > 60 && r < b * .3) n[1]++; else if (g > 50 && r < g * .3) n[2]++; }
    seen[look + turn] = n;
  }
  for (const t of TURNS) { assert.ok(seen['open' + t][0] > 6000 && seen['back' + t][1] > 6000, JSON.stringify(seen)); const [p, q] = M.up === -1 && t === 0 ? [3, 2] : [2, 3]; assert.ok(seen['side1' + t][p] > 4000 && seen['side1' + t][q] < 600 && seen['side2' + t][q] > 4000 && seen['side2' + t][p] < 600, JSON.stringify(seen)); }
  }
});
test('one file is shared out: the shop’s sheet, a sleeve strip, a logo with its details, a plain logo, and a picture', async () => {
  const px = async (w: number, h: number, body: string, bg = '#ffffff') => { const r = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${bg}"/>${body}</svg>`)).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); return { data: r.data, w: r.info.width, h: r.info.height }; };
  const flat = { c: '#ffffff', even: 1, clear: false, colours: [] }, busy = { ...flat, even: .3 }, rect = (x: number, y: number, w: number, h: number, c = '#113') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`;
  const sheet = shareOut(KINDS[0], await px(330, 480, rect(15.7, 38, 300, 120, '#ebe0d4') + rect(20, 158.7, 290, 282, '#c1b7ab')), flat); assert.deepEqual([sheet.kind, sheet.tray, sheet.parts[0].side], ['sheet', '#c1b7ab', 'base']); assert.ok(Math.abs(sheet.parts[0].crop.w - 300 / 330) < 1e-6);
  assert.equal(shareOut(KINDS[0], await px(480, 190, ''), busy).kind, 'strip');
  const split = shareOut(KINDS[0], await px(400, 400, rect(100, 50, 200, 140) + rect(130, 200, 140, 20) + rect(110, 300, 180, 14) + rect(110, 318, 180, 14)), flat); assert.deepEqual([split.kind, split.parts.map(p => p.side)], ['split', ['front', 'back']]); assert.ok(split.parts[1].crop.y > .56 && split.parts[1].crop.y < .75);
  assert.equal(shareOut(KINDS[0], await px(400, 400, rect(100, 100, 200, 120) + rect(120, 232, 160, 24)), flat).kind, 'logo');   // a tagline stays with its logo
  assert.equal(shareOut(KINDS[0], await px(400, 300, ''), busy).kind, 'photo');
});
test('the giveaway box is the shop’s own template: two sleeves on a sheet, the drawer on another, every line where it was drawn', async () => {
  const M = KINDS[2]; assert.deepEqual([M.a, M.b, M.h, M.front.w, M.front.h, M.left.w, M.rim, M.wall], [103, 143, 46, 103, 143, 46, 10, 43]); assert.ok(M.ta < M.a && M.tb < M.b && M.wall < M.h);
  const cuts = boxCuts(M, 'x'); assert.deepEqual(cuts.map(c => c.part + '.' + c.ext), ['_SLEEVE.eps', '_SLEEVE.dxf', '_DRAWER.eps', '_DRAWER.dxf']);
  const src = [GIVEAWAY_SLEEVES.map(s => s.crease).join('') + GIVEAWAY_SLEEVES.map(s => s.cut).join(''), GIVEAWAY_TRAY.crease + GIVEAWAY_TRAY.cut], segs = (d: string) => d.split('M').slice(1).flatMap(l => { const p = l.split('L').map(q => q.split(' ').map(Number)); return p.slice(1).map((b, i) => [...p[i], ...b]); });
  src.forEach((d, i) => {
    const want = segs(d), e = cuts[i * 2].data.toString('latin1'), got: number[][] = []; let at: number[] = []; assert.ok(e.includes('%%HiResBoundingBox: 0 0 935.433 1360.63') && !/NaN|undefined|\bimage\b| [mlch] | [mlch]$/m.test(e));
    for (const m of e.slice(e.indexOf('/Crease /DeviceCMYK')).matchAll(/([\d.]+) ([\d.]+) (moveto|lineto|curveto)|setcmykcolor/g)) { if (!m[3]) break; const p = [Number(m[1]) * 25.4 / 72, 480 - Number(m[2]) * 25.4 / 72]; if (m[3] === 'lineto') got.push([...at, ...p]); at = p; }
    assert.equal(got.length, want.length); want.forEach((w, k) => w.forEach((v, q) => assert.ok(Math.abs(v - got[k][q]) < 0.002)));
    const x = cuts[i * 2 + 1].data.toString('latin1').split('\r\n'), lines: number[][] = []; x.forEach((v, k) => { if (v === 'LINE') lines.push([x[k + 6], x[k + 8], x[k + 10], x[k + 12]].map((n, q) => (q % 2 ? 480 - Number(n) : Number(n)))); }); assert.equal(lines.length, want.length); want.forEach((w, k) => w.forEach((v, q) => assert.ok(Math.abs(v - lines[k][q]) < 0.002)));
    assert.equal(x.filter(v => v === 'CIRCLE').length, i ? 0 : 4);
  });
  const image = await plain('#c00000'), r = await makeBoxSheet({ model: M, arts: [{ side: 'front', image, at: boxPlace(M, 'front', 1, 600, 400, ALL, 1) }], bg: '#d9ebf7', tray: '#303030', turn: 1, icc, name: 'x', qty: 51 }), { pdfPagePng } = await import('../src/pdfRaster.ts');
  const at = async (page: number) => { const p = await pdfPagePng(r.printPdf, 990, { page }), im = await sharp(p.png).removeAlpha().raw().toBuffer({ resolveWithObject: true }); assert.deepEqual([p.pages, Math.round(p.pageW), Math.round(p.pageH)], [2, 935, 1361]); return (x: number, y: number) => [...im.data.subarray((Math.round(y * 3) * im.info.width + Math.round(x * 3)) * 3).subarray(0, 3)]; };
  const a = await at(1), b = await at(2); for (const dy of [0, GIVEAWAY_STEP]) { assert.ok(a(209, 155.6 + dy)[0] > a(209, 155.6 + dy)[2] + 60); assert.ok(a(60, 155.6 + dy)[2] > 200 && a(60, 155.6 + dy)[0] < 235); } assert.ok(a(165, 245).every(v => v > 250) && a(12, 12)[0] < 90 && a(318, 468)[0] < 90);
  assert.ok(b(165, 240).every(v => v < 90) && b(12, 12).every(v => v > 250) && b(20, 450).every(v => v > 250));
});
test('a turned design keeps its middle, and prints turned the same way on every box and side', async () => {
  const ink = { x: .1, y: .2, w: .5, h: .3 }, bar = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect x="0" y="0" width="600" height="120" fill="#c00000"/><rect x="0" y="480" width="600" height="120" fill="#0000c0"/></svg>')).png().toBuffer();
  for (const M of KINDS) for (const turn of TURNS) for (const rot of [0, 37, 90, -120]) { const p = boxPlace(M, 'front', turn, 800, 500, ink, 1, 3, -4, rot), a = rot * Math.PI / 180, x = (ink.x + ink.w / 2 - .5) * p.w, y = (ink.y + ink.h / 2 - .5) * p.h; assert.ok(Math.hypot(p.x + p.w / 2 + x * Math.cos(a) - y * Math.sin(a) - (turn ? M.front.w : M.front.h) / 2 - 3, p.y + p.h / 2 + x * Math.sin(a) + y * Math.cos(a) - (turn ? M.front.h : M.front.w) / 2 + 4) < 1e-6); }
  const M = KINDS[2], at = boxPlace(M, 'front', 1, 600, 600, ALL, 1), cx = M.front.x + 50, cy = M.front.y + 70, d = at.w * .4, { pdfPagePng } = await import('../src/pdfRaster.ts');
  for (const [rot, red, blue] of [[0, [0, -d], [0, d]], [90, [d, 0], [-d, 0]], [180, [0, d], [0, -d]], [45, [d * .707, -d * .707], [-d * .707, d * .707]]] as const) {
    const r = await makeBoxSheet({ model: M, arts: [{ side: 'front', image: bar, at: { ...at, rot } }], bg: '#ffffff', tray: '#ffffff', turn: 1, icc, name: 'x', qty: 50 }), p = await pdfPagePng(r.printPdf, 990, {}), im = await sharp(p.png).removeAlpha().raw().toBuffer({ resolveWithObject: true }), px = ([x, y]: readonly [number, number]) => { const o = (Math.round((cy + y) * 3) * im.info.width + Math.round((cx + x) * 3)) * 3; return [...im.data.subarray(o, o + 3)]; };
    assert.ok(px(red)[0] > px(red)[2] + 60 && px(blue)[2] > px(blue)[0] + 40, `${rot} ${px(red)} ${px(blue)}`);
  }
});
test('a box filled with a turned design is covered to its bleed', () => {
  for (const M of KINDS) for (const turn of TURNS) for (const side of ['front', 'back', 'sides'] as const) for (const rot of [0, 60, 90, 180]) {
    const f = boxFill(M, side, turn, 'face', 800, 500, ALL, rot), p = boxPlace(M, side, turn, 800, 500, ALL, f.zoom, f.dx, f.dy, rot), r = boxFrame(M, side === 'sides' ? 'left' : side, turn); assert.ok((M.ends ? coversArea(p, rot, 0, 0, r.w, r.h) : coversArea(p, rot, 0, -4, r.w, r.h + 4) || coversArea(p, rot, -4, 0, r.w + 4, r.h)), `${M.kind} ${side} ${turn} ${rot}`);
  }
});
test('a finger on the picture of the box finds the place on the sheet under it', () => {
  for (const M of KINDS) for (const turn of TURNS) for (const [look, face] of [['open', M.front], ['front', M.front], ['back', M.back]] as const) {
    const v = boxLook(look, turn); let n = 0; const near = { d: 1e9, x: 0, y: 0 };
    for (let i = 1; i < 40; i++) for (let j = 1; j < 40; j++) { const p = boxHit(M, v, i / 40, j / 40); if (!p) continue; const c = M.sleeve; assert.ok(p.x >= c.x - .1 && p.x <= c.x + c.w + .1 && p.y >= c.y - .1 && p.y <= c.y + c.h + .1); if (p.x < face.x || p.x > face.x + face.w) continue; n++; const d = Math.hypot(p.x - face.x - face.w / 2, p.y - face.y - face.h / 2); if (d < near.d) Object.assign(near, { d, x: i / 40, y: j / 40 }); }
    assert.ok(n > 100 && near.d < 8, `${M.kind} ${turn} ${look} ${n} ${near.d}`); assert.equal(boxHit(M, v, 0.01, 0.01), null);
  }
});
test('the gergean bag and box: the shop’s lines and corner marks in both cut files, upright sides, a lid that reads from the front, and a print inside its own outline', async () => {
  const count = (d: string) => (d.match(/[LC]/g) ?? []).length, { pdfPagePng } = await import('../src/pdfRaster.ts');
  for (const [kind, w, h, dx] of [['gergean-bag', 130, 180, 60], ['gergean-box', 88.45, 86.83, 88.45]] as const) {
    const M = BOXES[kind], [e, d] = boxCuts(M, 'x').map(c => c.data.toString('latin1')); assert.deepEqual([M.front.w, M.front.h, M.left.w], [w, h, dx]);
    assert.ok(e.includes('%%HiResBoundingBox: 0 0 1275.591 935.433') && !/NaN|undefined|\bimage\b| [mlch] | [mlch]$/m.test(e) && !/NaN|undefined/.test(d)); assert.equal((e.match(/ (lineto|curveto)$/gm) ?? []).length + (e.match(/ (lineto|curveto) /g) ?? []).length >= count(M.cut) + count(M.crease), true);
    assert.ok(['CUT', 'CREASE', 'MARKS_L'].every(l => d.includes(`\r\n${l}\r\n`)));
    for (const face of ['front', 'back', 'left', 'right'] as const) for (const turn of TURNS) assert.equal(boxFrame(M, face, turn).deg, 0);
    const v = boxLook('front', 1, M.stands), seen = { front: 0, side: 0, top: 0 }; for (let i = 1; i < 60; i++) for (let j = 1; j < 60; j++) { const p = boxHit(M, v, i / 60, j / 60); if (!p) continue; const inn = (r: { x: number; y: number; w: number; h: number }) => p.x >= r.x - .1 && p.x <= r.x + r.w + .1 && p.y >= r.y - .1 && p.y <= r.y + r.h + .1; if (inn(M.front)) seen.front++; else if (inn(M.left)) seen.side++; else if (M.lid && inn(M.lid)) seen.top++; else if (M.lid) assert.fail(`${p.x} ${p.y}`); }
    assert.ok(seen.front > 300 && seen.side > 40 && (!M.lid || seen.top > 150), JSON.stringify(seen));
    const r = await makeBoxSheet({ model: M, arts: [{ side: 'front', image: await plain('#c00000'), at: boxPlace(M, 'front', 1, 600, 400, ALL, 1) }, ...(M.lid ? [{ side: 'top' as const, image: await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="300" fill="#00a000"/><rect y="300" width="600" height="300" fill="#c000c0"/></svg>')).png().toBuffer(), at: boxPlace(M, 'top', 1, 600, 600, ALL, 1) }] : [])], bg: '#d9ebf7', tray: '#d9ebf7', turn: 1, icc, name: 'x', qty: 12 });
    const p = await pdfPagePng(r.printPdf, 1350, {}), im = await sharp(p.png).removeAlpha().raw().toBuffer({ resolveWithObject: true }), px = (x: number, y: number) => [...im.data.subarray((Math.round(y * 3) * im.info.width + Math.round(x * 3)) * 3).subarray(0, 3)]; assert.deepEqual([p.pages, Math.round(p.pageW), Math.round(p.pageH)], [1, 1276, 935]);
    const c = [M.front.x + w / 2, M.front.y + h / 2]; assert.ok(px(c[0], c[1])[0] > px(c[0], c[1])[2] + 60); assert.ok(px(M.back.x + 5, M.back.y + 40)[2] > 200 && px(5, 165).every(v => v > 250) && px(20, 15)[0] < 150);
    if (M.lid) { const x = M.lid.x + M.lid.w / 2, y = M.lid.y + M.lid.h / 2; assert.ok(px(x, y + 15)[1] > px(x, y + 15)[0] && px(x, y - 15)[0] > px(x, y - 15)[1], 'the lid lies upside down on the sheet'); assert.ok(px(275, 110).every(v => v > 250), 'nothing above the front'); }
  }
});
