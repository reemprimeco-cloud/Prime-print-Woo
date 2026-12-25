/**
 * Finds every sticker on a customer's sheet and draws the kiss-cut line around it, the way the shop's dieSticker script does. Pure: the same lines
 * are shown on the product page, put on the proof and cut.
 */
import type { P, Pixels } from './cardDesign.ts';
import { area, distance, evened, outlines, simplify } from './cardTrace.ts';

export const CUT = { inset: 0.3, outset: 0.5, outsetWhite: 1, minArea: 10, minAreaBusy: 30, tolerance: 60, most: 400 };   // mm, mm², sum of RGB differences, stickers
export const CUT_RES = 10;   // pixels in one mm of the copy that is read
export type StickerCuts = {
  /** closed lines, mm from the top left corner of the sheet */ cuts: P[][];
  /** islands too small to stay on the sheet, left uncut */ dropped: number;
  /** the flat colour behind the stickers; null when it is a picture, a gradient or see-through */ bg: [number, number, number] | null;
  /** the stickers have their own white edge: the line runs just inside it. Without one it runs just outside the drawing. */ stroke: boolean;
};

/** The flat colour behind the stickers, read 3 mm in from the corners (the very edge often has a white sliver). Null when the corners differ. */
function corners({ data: d, w, h }: Pixels, k: number): [number, number, number] | null {
  const o = Math.round(3 * k), n = Math.max(2, Math.round(k)), means: number[][] = [];
  for (const y of [o, h - o - n]) for (const x of [o, w - o - n]) {
    const c = [[], [], []] as number[][];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const p = ((y + j) * w + x + i) * 4; for (let q = 0; q < 3; q++) c[q].push(d[p + q]); }
    means.push(c.map(v => v.sort((a, b) => a - b)[v.length >> 1]));
  }
  const mid = [0, 1, 2].map(q => { const v = means.map(m => m[q]).sort((a, b) => a - b); return Math.round((v[1] + v[2]) / 2); }) as [number, number, number];
  return means.filter(m => Math.abs(m[0] - mid[0]) + Math.abs(m[1] - mid[1]) + Math.abs(m[2] - mid[2]) <= 30).length >= 3 ? mid : null;
}

/** Everything the outside cannot reach becomes solid, so a sticker has one outer line and no holes. */
function filled(on: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h).fill(1), q = new Int32Array(w * h); let head = 0, tail = 0;
  const take = (i: number) => { if (out[i] && !on[i]) { out[i] = 0; q[tail++] = i; } };
  for (let x = 0; x < w; x++) { take(x); take((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { take(y * w); take(y * w + w - 1); }
  while (head < tail) { const i = q[head++], x = i % w; if (x > 0) take(i - 1); if (x < w - 1) take(i + 1); if (i >= w) take(i - w); if (i < w * h - w) take(i + w); }
  return out;
}

/** `wMm`: the width of the sheet. Null when the stickers cannot be told from what is behind them: the line is then drawn by hand. */
export function findStickers(px: Pixels, wMm: number): StickerCuts | null {
  const { data: d, w, h } = px, N = w * h, k = w / wMm; let clear = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 128) clear++;
  const bg = clear > N * 0.01 ? null : corners(px, k), pad = Math.ceil((CUT.outsetWhite + 0.5) * k) + 2, W = w + 2 * pad, H = h + 2 * pad;
  const ways: { on: (p: number) => boolean; min: number; bg: StickerCuts['bg'] }[] = [];
  if (clear > N * 0.01) ways.push({ on: p => d[p + 3] > 127, min: CUT.minArea, bg: null });
  else {
    if (bg) ways.push({ on: p => Math.abs(d[p] - bg[0]) + Math.abs(d[p + 1] - bg[1]) + Math.abs(d[p + 2] - bg[2]) > CUT.tolerance, min: CUT.minArea, bg });
    // a busy background (gradient, photo): the white edge of the stickers is what can be followed
    if (!bg || Math.min(...bg) < 200) ways.push({ on: p => { const a = Math.min(d[p], d[p + 1], d[p + 2]); return a > 200 && Math.max(d[p], d[p + 1], d[p + 2]) - a < 40; }, min: CUT.minAreaBusy, bg });
  }
  const band = Math.round(1.5 * k), white = !bg || Math.min(...bg) > 245;
  for (const way of ways) {
    const on = new Uint8Array(W * H);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4; if (!way.on(p)) continue;
      if (way.bg && !white && (x < band || y < band || x >= w - band || y >= h - band) && Math.min(d[p], d[p + 1], d[p + 2]) > 200) continue;   // the white sliver at the edge of an artboard
      on[(y + pad) * W + x + pad] = 1;
    }
    const solid = filled(on, W, H), empty = Uint8Array.from(solid, v => 1 - v), deep = distance(empty, W, H);
    // is there a white edge? looked for between 0.3 and 0.7 mm inside
    let rim = 0, pale = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = deep[(y + pad) * W + x + pad]; if (v > 0.3 * k + 1 && v < 0.7 * k + 1) { rim++; const p = (y * w + x) * 4; if (d[p + 3] > 127 && Math.min(d[p], d[p + 1], d[p + 2]) > 225) pale++; } }
    const stroke = rim > 0 && pale >= rim * 0.6 && !(way.bg && Math.min(...way.bg) > 245);
    let field: Float32Array;
    if (stroke) { field = deep; for (let i = 0; i < field.length; i++) field[i] -= 0.5 + CUT.inset * k; }
    else { const far = (way.bg && !white ? CUT.outset : CUT.outsetWhite) * k; field = distance(solid, W, H); for (let i = 0; i < field.length; i++) field[i] = far + 0.5 - field[i]; }
    const rings = outlines(field, W, H).map(p => ({ p, a: area(p) / (k * k) })).sort((a, b) => Math.abs(b.a) - Math.abs(a.a)), sign = Math.sign(rings[0]?.a ?? 1);
    const parts = rings.filter(r => Math.sign(r.a) === sign), good = parts.filter(r => Math.abs(r.a) >= way.min);
    if (!good.length || good.length > CUT.most || Math.abs(good[0].a) > 0.8 * wMm * h / k) continue;
    const at = (v: number) => Math.round((v - pad + 0.5) / k * 1000) / 1000, hM = h / k, hold = (v: number, most: number) => Math.min(most, Math.max(0, v));
    return { bg: way.bg, stroke, dropped: parts.length - good.length, cuts: good.map(r => simplify(evened(r.p, 4), 0.02 * k).map(([x, y]): P => [hold(at(x), wMm), hold(at(y), hM)])) };
  }
  return null;
}
export const cutsPath = (cuts: P[][]) => cuts.map(c => `M${c.map(([x, y]) => `${+x.toFixed(2)} ${+y.toFixed(2)}`).join('L')}Z`).join('');
