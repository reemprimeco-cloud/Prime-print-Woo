import test from 'node:test';
import assert from 'node:assert/strict';
import { area } from '../src/print/cardTrace.ts';
import { findStickers } from '../src/print/stickerCut.ts';
import { nestSticker } from '../src/pricing/geometry.ts';
import { CUTTER, cutterJobs, fitCutter, pieceJobs, SHEET_GAP } from '../src/print/stickerLayout.ts';

type C = [number, number, number];
/** An A6 sheet at 10 px in a mm: round stickers of `r` mm at `at`, with a white edge of 1.5 mm when `edge`. */
function sheet(bg: C | null, edge: boolean, at: [number, number, number][]) {
  const w = 1050, h = 1480, data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let c: C | null = bg, a = bg ? 255 : 0;
    for (const [cx, cy, r] of at) { const d = Math.hypot(x / 10 - cx, y / 10 - cy); if (d <= r - (edge ? 1.5 : 0)) { c = [200, 40, 60]; a = 255; } else if (edge && d <= r) { c = [255, 255, 255]; a = 255; } }
    data.set([...(c ?? [0, 0, 0]), a], (y * w + x) * 4);
  }
  return { data, w, h };
}
const radius = (c: [number, number][]) => Math.sqrt(Math.abs(area(c)) / Math.PI);
const three: [number, number, number][] = [[25, 30, 15], [75, 60, 20], [40, 110, 12]];

test('a sticker with a white edge is cut 0.3 mm inside it, on a colour and on a clear background', () => {
  for (const bg of [[240, 190, 205], null] as const) {
    const f = findStickers(sheet(bg as C | null, true, three), 105)!; assert.equal(f.cuts.length, 3); assert.equal(f.stroke, true);
    const r = f.cuts.map(radius).sort((a, b) => a - b); [11.7, 14.7, 19.7].forEach((v, i) => assert.ok(Math.abs(r[i] - v) < 0.06, `${r[i]} for ${v}`));
    const x = f.cuts.map(c => { const v = c.map(p => p[0]); return (Math.min(...v) + Math.max(...v)) / 2; }).sort((a, b) => a - b); [25, 40, 75].forEach((v, i) => assert.ok(Math.abs(x[i] - v) < 0.08, `${x[i]}`));
  }
});
test('without a white edge the line runs just outside the drawing: 0.5 mm on a colour, 1 mm on white', () => {
  for (const [bg, out] of [[[30, 60, 120], 0.5], [[255, 255, 255], 1]] as [C, number][]) { const f = findStickers(sheet(bg, false, three), 105)!; assert.equal(f.stroke, false); assert.ok(Math.abs(Math.max(...f.cuts.map(radius)) - 20 - out) < 0.08); }
});
test('specks are left uncut; a page with nothing to tell apart has no lines', () => {
  const f = findStickers(sheet([240, 190, 205], true, [...three, [90, 130, 1.6]]), 105)!; assert.deepEqual([f.cuts.length, f.dropped], [3, 1]);
  assert.equal(findStickers(sheet([200, 40, 60], false, []), 105), null);
});
test('the cutter sheets hold what the price counts, inside the marks', () => {
  assert.deepEqual((['A4', 'A5', 'A6'] as const).map(s => [fitCutter('paper', s).per, fitCutter('pp40', s).per, fitCutter('pp120', s).per]), [[3, 3, 10], [6, 6, 25], [12, 14, 50]]);
  for (const k of ['paper', 'pp40', 'pp120'] as const) for (const s of ['A4', 'A5', 'A6'] as const) { const j = fitCutter(k, s), c = CUTTER[k]; assert.ok(j.x >= c.x - 0.01 && j.y >= c.y - 0.01 && j.x + j.cols * (j.w + SHEET_GAP) - SHEET_GAP <= c.x + c.aw + 0.01 && j.y + j.rows * (j.h + SHEET_GAP) - SHEET_GAP <= c.y + c.ah + 0.01, `${k} ${s}`); }
});
test('PP: one small sheet, then the large one, a small rest on a small one, and every order is covered', () => {
  const said = (q: number) => cutterJobs('pp_sticker', 'A5', q).map(j => `${j.copies} ${j.sheet}`).join(' + ');
  assert.deepEqual([1, 6, 7, 25, 31, 32, 50].map(said), ['1 pp40', '1 pp40', '1 pp120', '1 pp120', '1 pp120 + 1 pp40', '2 pp120', '2 pp120']);
  for (const m of ['pp_sticker', 'paper_sticker'] as const) for (const s of ['A4', 'A5', 'A6'] as const) for (let q = 1; q < 400; q++) { const jobs = cutterJobs(m, s, q); assert.ok(jobs.length && jobs.reduce((a, j) => a + j.copies * j.per, 0) >= q, `${m} ${s} ${q}`); }
});
test('single stickers: the sheets that were paid for, every order covered, clear of the marks', () => {
  for (const m of ['paper_sticker', 'pp_sticker'] as const) for (const [w, h] of [[50, 50], [100, 70], [35, 90], [250, 250], [12, 15]]) for (const q of [1, 7, 50, 333, 1000]) {
    const jobs = pieceJobs(m, w, h, q), n = nestSticker(m, w / 10, h / 10, q); assert.ok(jobs.length, `${m} ${w}x${h}`);
    assert.equal(jobs.reduce((a, j) => a + j.copies, 0), n.sheets); assert.ok(jobs.reduce((a, j) => a + j.copies * j.per, 0) >= q);
    for (const j of jobs) { const c = CUTTER[j.sheet], x1 = j.x + j.cols * (j.w + j.gap) - j.gap, y1 = j.y + j.rows * (j.h + j.gap) - j.gap, edge = j.sheet === 'paper' ? 20 : j.sheet === 'pp40' ? 38 : 50; assert.ok(j.x >= edge && j.y >= edge && x1 <= c.w - edge && y1 <= c.h - edge, `${m} ${w}x${h} ${j.sheet} ${j.x} ${j.y}`); }
  }
  assert.deepEqual(pieceJobs('pp_sticker', 900, 1200, 1), []);
});
