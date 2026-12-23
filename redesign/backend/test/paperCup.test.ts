import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { PAPER_CUPS, cupCovers, cupFill, cupPlace, cupStart, flatSize, inkBox, paperAt, renderPaperCup, type CupSize } from '../src/print/paperCup.ts';
import { cupCutEps, cupsPerSheet, makeCupSheet } from '../src/print/paperCupSheet.ts';
import { PAPER_CUP_DIE } from '../src/data/paperCupDie.ts';
import { PAPER_CUP_PHOTO_B64 } from '../src/data/paperCupPhoto.ts';
import { COATED_ICC_B64 } from '../src/data/coatedIcc.ts';

const SIZES: CupSize[] = ['8oz', '4oz'], ALL = { x: 0, y: 0, w: 1, h: 1 };
const lines = (s: CupSize) => PAPER_CUP_DIE[s].cut.split('\n').map(l => [...l.matchAll(/([\d.]+) ([\d.]+) (?:mo|li)/g)].map(m => [Number(m[1]), Number(m[2])]));

test('the shop page and the proof use the same cup photos', () => {
  for (const s of SIZES) assert.equal(readFileSync(new URL(`../../app/public/img/paper-cup-${s}.webp`, import.meta.url)).toString('base64'), PAPER_CUP_PHOTO_B64[s]);
});
test('the sheet holds the pieces of the shop’s files, and every printed cup covers its own cut line', () => {
  assert.deepEqual(SIZES.map(cupsPerSheet), [9, 14]);
  for (const s of SIZES) {
    const c = PAPER_CUPS[s], k = 72 / 25.4, cuts = lines(s); assert.equal(cuts.length, cupsPerSheet(s));
    for (const cut of cuts) {   // the nearest printed place, turned the same way, holds the cut within half a millimetre of where the example has it
      const best = Math.min(...PAPER_CUP_DIE[s].print.map(([turn, x, y]) => { const a = turn * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a); return Math.max(...c.cut.map(([px, py]) => { const X = (px * cs - py * sn) * k + x, Y = (px * sn + py * cs) * k + y; return Math.min(...cut.map(q => Math.hypot(q[0] - X, q[1] - Y))); })); }));
      assert.ok(best < 1.5, `${s} ${best}`);
    }
  }
});
test('the cut file has the lines, the L marks and nothing of the design', () => {
  for (const s of SIZES) {
    const e = cupCutEps(s, 'PP-1').toString('latin1'); assert.ok(e.startsWith('%!PS-Adobe-3.0 EPSF-3.0') && e.includes('%%HiResBoundingBox: 0 0 935.4331 1984.2520'));
    assert.ok(e.includes('newpath 0 0 mo 0 1984.25 li 935.433 1984.25 li 935.433 0 li cp clip newpath'), 'the frame of the sheet');
    assert.equal(e.match(/ stroke$/gm)!.length, cupsPerSheet(s)); assert.ok(!/image|Do\b/.test(e)); assert.match(e, /newpath 891\.92 43\.512 mo/);
    assert.ok(e.includes(PAPER_CUP_DIE[s].cut.split('\n')[3]));
  }
});
test('a logo takes the size and the middle of the example, whatever its empty margins', () => {
  for (const s of SIZES) {
    const c = PAPER_CUPS[s], a = cupPlace(c, 1000, 1000, ALL, 1), b = cupPlace(c, 2000, 2000, { x: .1, y: .3, w: .5, h: .5 }, 1);
    assert.deepEqual([a.w, a.x + a.w / 2, a.y + a.h / 2].map(v => +v.toFixed(3)), [c.logo.w, c.logo.x, c.logo.y]);
    assert.deepEqual([b.w * .5, b.x + b.w * .35, b.y + b.h * .55].map(v => +v.toFixed(3)), [c.logo.w, c.logo.x, c.logo.y]);
    for (const [w, h] of [[2200, 1000], [500, 900]]) { const f = cupFill(c, w, h, ALL), p = cupPlace(c, w, h, ALL, f.zoom, f.dx, f.dy); assert.ok(cupCovers(c, p)); }
    const photo = { c: '#334455', even: .2, clear: false, colours: [] }; assert.ok(cupStart(c, photo, 900, 900, ALL).zoom > 2); assert.equal(cupStart(c, { ...photo, even: 1 }, 900, 900, ALL).zoom, 1);
  }
  const px = new Uint8Array(20 * 10 * 4); for (let y = 2; y < 6; y++) for (let x = 5; x < 15; x++) px.set([10, 20, 30, 255], (y * 20 + x) * 4);
  assert.deepEqual(inkBox({ data: px, w: 20, h: 10 }, { c: '#ffffff', even: 1, clear: true, colours: [] }), { x: .25, y: .2, w: .5, h: .4 });
});
test('the logo faces us on the cup, and the print has it at the example’s place', async () => {
  const art = await sharp({ create: { width: 900, height: 900, channels: 3, background: '#0a4a2a' } }).png().toBuffer();
  for (const s of SIZES) {
    const c = PAPER_CUPS[s], f = flatSize(c), flat = new Uint8Array(f.w * f.h * 4).fill(255), [x, y] = paperAt(c, 0, .5);
    assert.ok(Math.abs(x - c.logo.x) < 1.5 && y > c.logo.y - 2 && y < c.logo.y + 6, `${x} ${y}`);
    const b = cupPlace(c, 1, 1, ALL, 1), k = f.w / (c.w + 2 * c.bleed);
    for (let j = Math.round((b.y + c.bleed) * k); j < (b.y + b.h + c.bleed) * k; j++) for (let i = Math.round((b.x + c.bleed) * k); i < (b.x + b.w + c.bleed) * k; i++) flat.set([200, 0, 0, 255], (j * f.w + i) * 4);
    const photo = await sharp(Buffer.from(PAPER_CUP_PHOTO_B64[s], 'base64')).ensureAlpha().raw().toBuffer(), { w, h } = c.photo; assert.equal(photo.length, w * h * 3 * 4);
    const out = new Uint8Array(w * h * 4); renderPaperCup(c, photo, { data: flat, w: f.w, h: f.h }, out);
    let n = 0, sx = 0, sy = 0; for (let i = 0; i < w * h; i++) if (out[i * 4] > 120 && out[i * 4 + 1] < 60) { n++; sx += i % w; sy += Math.floor(i / w); }
    const mx = (c.photo.top[0] + c.photo.bottom[0]) / 2, my = (c.photo.top[1] + c.photo.bottom[1]) / 2; assert.ok(n > 30_000 && Math.abs(sx / n - mx) < 30 && Math.abs(sy / n - my) < 60, `${n} ${sx / n - mx} ${sy / n - my}`);
    const r = await makeCupSheet({ size: s, face: { image: art, ...b, background: '#e5dcd3' }, pieces: 100, icc: Buffer.from(COATED_ICC_B64, 'base64'), name: 'x' });
    assert.deepEqual([r.perSheet, r.sheets], s === '8oz' ? [9, 12] : [14, 8]);
    const head = r.printPdf.toString('latin1'); for (const b of ['Media', 'Crop', 'Bleed', 'Trim', 'Art']) assert.ok(head.includes(`/${b}Box [0 0 935.433 1984.25]`), b); assert.ok(head.includes('0 0 0 0 k\n0 0 935.433 1984.25 re f'), 'the frame of the sheet, no ink');
    const { pdfPagePng } = await import('../src/pdfRaster.ts'), page = await pdfPagePng(r.printPdf, 935, {}); assert.deepEqual([Math.round(page.pageW), Math.round(page.pageH)], [935, 1984]);
    const im = await sharp(page.png).removeAlpha().raw().toBuffer({ resolveWithObject: true }), at = (X: number, Y: number) => [...im.data.subarray((Math.round(Y) * im.info.width + Math.round(X)) * 3, (Math.round(Y) * im.info.width + Math.round(X)) * 3 + 3)];
    for (const [turn, x0, y0] of PAPER_CUP_DIE[s].print) { const a = turn * Math.PI / 180, X = c.logo.x * 72 / 25.4, Y = c.logo.y * 72 / 25.4, p = at(X * Math.cos(a) - Y * Math.sin(a) + x0, X * Math.sin(a) + Y * Math.cos(a) + y0); assert.ok(p[0] < 60 && p[1] > p[0], `${s} ${turn} ${p}`); }
    assert.ok(at(42.5, 60)[0] < 160 && at(892.8, 1925)[0] < 160, 'L marks'); assert.ok(at(5, 990).every(v => v > 250), 'white paper');
  }
});
test('a turned design stays round its own middle on the cup, and covers the whole cup at any angle', () => {
  const ink = { x: .1, y: .2, w: .5, h: .3 };
  for (const s of SIZES) for (const rot of [0, 45, 90, -100, 180]) {
    const c = PAPER_CUPS[s], f = cupFill(c, 800, 500, ink, rot), b = cupPlace(c, 800, 500, ink, f.zoom, f.dx, f.dy, rot); assert.ok(cupCovers(c, b, rot) && Math.abs(b.x + b.w / 2 - c.w / 2) < 1e-6 && Math.abs(b.y + b.h / 2 - c.h / 2) < 1e-6, `${s} ${rot}`);
    const p = cupPlace(c, 800, 500, ink, 1, 2, 3, rot), a = rot * Math.PI / 180, x = (ink.x + ink.w / 2 - .5) * p.w, y = (ink.y + ink.h / 2 - .5) * p.h; assert.ok(Math.hypot(p.x + p.w / 2 + x * Math.cos(a) - y * Math.sin(a) - c.logo.x - 2, p.y + p.h / 2 + x * Math.sin(a) + y * Math.cos(a) - c.logo.y - 3) < 1e-6);
  }
});
