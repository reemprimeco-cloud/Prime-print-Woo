/**
 * POP figure-box imposition. Takes the customer's flat layout picture (left side | front with a transparent window | right side | back card,
 * lids above and below the front) and puts it on Prime's fixed POP die (330 x 700 mm sheet):
 *   - print PDF: CMYK art at 300 DPI + corner registration marks, no cut lines
 *   - die-cut EPS: cut, crease, window and marks only, same page size so it registers on the print
 *   - proof PNG: the art with the die drawn on it, for a person to check before production
 * Two kinds of layout: a transparent PNG, or a flat Canva export with a light-grey frame (printed as is).
 * Only the window changes per design: a straight rectangle 2.5 mm inside the design's window, leaving it as one smooth curve only
 * where the figure head or the POP bubble reaches in.
 * This follows the shop's own POP procedure step for step; the die geometry and the placement rules are theirs.
 */
import { deflate } from 'node:zlib';
import { promisify } from 'node:util';
import { POP_CUT_OPS, POP_MARK_OPS, POP_EPS_PROLOG } from './data/popDie.ts';
import { rgbToCmyk } from './iccCmyk.ts';

const zip = promisify(deflate);
export class PopError extends Error { code: string; detail: Record<string, unknown> = {}; constructor(code: string, message: string) { super(message); this.code = code; } }
export type PopWindow = 'traced' | 'plain';
export type PopResult = { printPdf: Buffer; diecutEps: Buffer; proofPng: Buffer; window: PopWindow; windowMm: [number, number]; windowNodes: number; nameScale: number; layout: 'flat' | 'transparent' };

const DPI = 300, K = DPI / 72, MM = DPI / 25.4, B = Math.round(3 * MM);
const PW = 935.433, PH = 1984.252;                       // sheet 330 x 700 mm, in points
const W = Math.round(PW * K), H = Math.round(PH * K);
const P = (v: number) => Math.round(v * K);
// die geometry, top-down points
const X0 = 56.97, XF = 305.98, XR = 629.03, X1 = 878.43, YT = 540.90, YB = 988.92, TUCK_T = 294.86, TUCK_B = 1236.55;
const CARD: [number, number, number, number] = [303.17, 1363.73, 626.53, 1811.73];
const WIN_R = 803.89, WIN_T = 630.80, WIN_B = 908.56, WIN_OFFSET_MM = 2.5;
const GREY = '0.698 0.674 0.639 0.739 K';
const BLACK_L = 11.9;                                    // darkest colour of the coated profile, as LittleCMS detects it (black point compensation)
const MAX_SOURCE_PIXELS = 60_000_000;
type Span = [number, number];
/** Runs of true longer than `ml` (inclusive ends). */
function spans(v: ArrayLike<boolean | number>, ml: number): Span[] {
  const r: Span[] = []; let s = -1;
  for (let i = 0; i < v.length; i++) { if (v[i] && s < 0) s = i; if (!v[i] && s >= 0) { if (i - s > ml) r.push([s, i - 1]); s = -1; } }
  if (s >= 0 && v.length - s > ml) r.push([s, v.length - 1]);
  return r;
}
function merge(sp: Span[], gap: number): Span[] {
  if (!sp.length) return [];
  const out: Span[] = [[sp[0][0], sp[0][1]]];
  for (const [a, b] of sp.slice(1)) { if (a - out[out.length - 1][1] < gap) out[out.length - 1][1] = b; else out.push([a, b]); }
  return out;
}
/** 4-connected labelling. Returns the label map (0 = background) and the number of labels, in scan order of their first pixel. */
function label(mask: Uint8Array, w: number, h: number) {
  const lab = new Int32Array(w * h); let n = 0; const stack = new Int32Array(w * h);
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || lab[s]) continue;
    n++; let top = 0; stack[top++] = s; lab[s] = n;
    while (top) {
      const i = stack[--top], x = i % w;
      if (x > 0 && mask[i - 1] && !lab[i - 1]) { lab[i - 1] = n; stack[top++] = i - 1; }
      if (x < w - 1 && mask[i + 1] && !lab[i + 1]) { lab[i + 1] = n; stack[top++] = i + 1; }
      if (i >= w && mask[i - w] && !lab[i - w]) { lab[i - w] = n; stack[top++] = i - w; }
      if (i < mask.length - w && mask[i + w] && !lab[i + w]) { lab[i + w] = n; stack[top++] = i + w; }
    }
  }
  return { lab, n };
}
/** Squared Euclidean distance from every pixel to the nearest pixel where `mask` equals `target` (exact, two passes). */
function distanceSq(mask: Uint8Array, w: number, h: number, target: number): Float32Array {
  const INF = 1e12, d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = (mask[i] ? 1 : 0) === target ? 0 : INF;
  const n = Math.max(w, h), f = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1), out = new Float64Array(n);
  const pass = (len: number) => {
    let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
    for (let q = 1; q < len; q++) {
      let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
      k++; v[k] = q; z[k] = s; z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < len; q++) { while (z[k + 1] < q) k++; out[q] = (q - v[k]) * (q - v[k]) + f[v[k]]; }
  };
  for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) f[y] = d[y * w + x]; pass(h); for (let y = 0; y < h; y++) d[y * w + x] = out[y]; }
  for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) f[x] = d[y * w + x]; pass(w); for (let x = 0; x < w; x++) d[y * w + x] = out[x]; }
  return d;
}
/** Morphology with a round brush of radius r pixels. Outside the picture counts as "on" for erosion and "off" for dilation. */
function erode(mask: Uint8Array, w: number, h: number, r: number) { const d = distanceSq(mask, w, h, 0), o = new Uint8Array(mask.length); for (let i = 0; i < o.length; i++) o[i] = d[i] > r * r ? 1 : 0; return o; }
function dilate(mask: Uint8Array, w: number, h: number, r: number) { const d = distanceSq(mask, w, h, 1), o = new Uint8Array(mask.length); for (let i = 0; i < o.length; i++) o[i] = d[i] <= r * r ? 1 : 0; return o; }

/** Outer boundary of the largest 8-connected blob, as pixel coordinates in order (Moore neighbour tracing). */
function traceLargest(mask: Uint8Array, w: number, h: number): { pts: [number, number][]; box: [number, number, number, number]; area: number } | null {
  const seen = new Uint8Array(mask.length), stack = new Int32Array(mask.length); let best = -1, bestN = 0, bestBox: [number, number, number, number] = [0, 0, 0, 0];
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || seen[s]) continue;
    let top = 0, count = 0, x0 = w, y0 = h, x1 = 0, y1 = 0; stack[top++] = s; seen[s] = 1;
    while (top) {
      const i = stack[--top], x = i % w, y = (i - x) / w; count++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue; const j = ny * w + nx; if (mask[j] && !seen[j]) { seen[j] = 1; stack[top++] = j; } }
    }
    if (count > bestN) { bestN = count; best = s; bestBox = [x0, y0, x1, y1]; }
  }
  if (best < 0) return null;
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1;
  const DX = [1, 1, 0, -1, -1, -1, 0, 1], DY = [0, 1, 1, 1, 0, -1, -1, -1];
  const sx = best % w, sy = (best - sx) / w, pts: [number, number][] = [];
  let x = sx, y = sy, dir = 4;                         // the start pixel is the first in scan order, so its west neighbour is off
  for (let guard = 0; guard < mask.length * 4; guard++) {
    pts.push([x, y]);
    let found = false;
    for (let k = 0; k < 8; k++) { const d = (dir + 1 + k) % 8, nx = x + DX[d], ny = y + DY[d]; if (on(nx, ny)) { x = nx; y = ny; dir = (d + 4) % 8; found = true; break; } }
    if (!found || (x === sx && y === sy)) break;
  }
  return { pts, box: bestBox, area: bestN };
}
type Drawing = { stroke: [number, number, number, number]; width: number; items: ({ t: 'm' | 'l'; p: [number, number] } | { t: 'c'; p: [number, number]; c1: [number, number]; c2: [number, number] } | { t: 'h' })[] };
/** Reads the stroked paths of the die (PDF operators) into top-down point coordinates. */
function drawings(ops: string): Drawing[] {
  const out: Drawing[] = []; let stroke: Drawing['stroke'] = [0, 0, 0, 1], width = 1, tx = 0, ty = 0, cur: Drawing | null = null;
  const pt = (x: string, y: string): [number, number] => [tx + Number(x), PH - (ty + Number(y))];
  for (const line of ops.split('\n')) {
    const t = line.trim().split(/\s+/), op = t[t.length - 1];
    if (op === 'K') stroke = [Number(t[0]), Number(t[1]), Number(t[2]), Number(t[3])];
    else if (op === 'w') width = Number(t[0]);
    else if (op === 'cm') { tx = Number(t[5]); ty = Number(t[6]); }
    else if (op === 'Q') { tx = 0; ty = 0; }
    else if (op === 'm') { cur = { stroke, width, items: [{ t: 'm', p: pt(t[0], t[1]) }] }; }
    else if (op === 'l' && cur) cur.items.push({ t: 'l', p: pt(t[0], t[1]) });
    else if (op === 'c' && cur) cur.items.push({ t: 'c', c1: pt(t[0], t[1]), c2: pt(t[2], t[3]), p: pt(t[4], t[5]) });
    else if (op === 'h' && cur) cur.items.push({ t: 'h' });
    else if (op === 'S' && cur) { out.push(cur); cur = null; }
  }
  return out;
}
const isRed = (c: Drawing['stroke']) => c[1] > 0.8 && c[0] < 0.3 && c[2] > 0.6;

/** City-block distance to the nearest pixel equal to `target`; with `edge`, the outside of the picture counts as `target` (scipy's border for erosion). */
function cityDist(mask: Uint8Array, w: number, h: number, target: number, edge = false): Int32Array {
  const BIG = 1 << 28, d = new Int32Array(w * h);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) d[i] = (mask[i] ? 1 : 0) === target ? 0 : edge ? Math.min(x + 1, y + 1, w - x, h - y) : BIG;
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { if (x && d[i - 1] + 1 < d[i]) d[i] = d[i - 1] + 1; if (y && d[i - w] + 1 < d[i]) d[i] = d[i - w] + 1; }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; if (x < w - 1 && d[i + 1] + 1 < d[i]) d[i] = d[i + 1] + 1; if (y < h - 1 && d[i + w] + 1 < d[i]) d[i] = d[i + w] + 1; }
  return d;
}
/** scipy's binary erosion / dilation repeated `r` times with the 3x3 cross (a diamond of radius r). */
const erodeX = (m: Uint8Array, w: number, h: number, r: number) => { const d = cityDist(m, w, h, 0, true), o = new Uint8Array(m.length); for (let i = 0; i < o.length; i++) o[i] = d[i] > r ? 1 : 0; return o; };
const dilateX = (m: Uint8Array, w: number, h: number, r: number) => { const d = cityDist(m, w, h, 1), o = new Uint8Array(m.length); for (let i = 0; i < o.length; i++) o[i] = d[i] <= r ? 1 : 0; return o; };
/** Grows `seed` by up to `steps` 4-neighbour steps, only into pixels allowed by `allow` (scipy's binary_dilation with a mask). */
function growWithin(seed: Uint8Array, allow: Uint8Array, w: number, _h: number, steps: number) {
  const out = seed.slice(); let front: number[] = []; for (let i = 0; i < seed.length; i++) if (seed[i]) front.push(i);
  for (let s = 0; s < steps && front.length; s++) {
    const next: number[] = [];
    for (const i of front) { const x = i % w; for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < out.length && !out[j] && allow[j]) { out[j] = 1; next.push(j); } }
    front = next;
  }
  return out;
}
const pyRound = (v: number) => { const f = Math.floor(v), d = v - f; return d > 0.5 ? f + 1 : d < 0.5 ? f : (f % 2 === 0 ? f : f + 1); };   // Python's round(): halves go to the even number

export async function makePopBox(source: Buffer, o: { icc: Buffer; name: string; window?: PopWindow | 'auto' }): Promise<PopResult> {
  const sharp = (await import('sharp')).default;        // loaded on demand only
  const meta = await sharp(source, { limitInputPixels: MAX_SOURCE_PIXELS, failOn: 'error' }).metadata().catch(() => null);
  if (!meta?.width || !meta.height) throw new PopError('UNREADABLE', 'The picture could not be read');
  // Very wide pictures are brought to 5,160 px wide first, as the shop's script does; so are small ones (its measurements assume that size).
  let pipe = sharp(source, { limitInputPixels: MAX_SOURCE_PIXELS }).rotate().toColourspace('srgb').ensureAlpha();
  { const w0 = meta.orientation && meta.orientation >= 5 ? meta.height : meta.width; if (w0 > 7000 || w0 < 4600) pipe = pipe.resize({ width: 5160, kernel: 'lanczos3' }); }
  const src = await pipe.raw().toBuffer({ resolveWithObject: true });
  const sw = src.info.width, sh = src.info.height, N = sw * sh;
  // Some layouts are transparent outside but carry the Canva grey frame and a WHITE window: those are read as a flat layout
  // on white. If that does not work, the transparent-PNG reading is used, so classic layouts are never affected.
  let opaqueN = 0; const greyHist = new Int32Array(256);
  for (let i = 0, s = 0; i < N; i++, s += 4) { if (src.data[s + 3] <= 128) continue; opaqueN++; const r = src.data[s], g = src.data[s + 1], b = src.data[s + 2], lo = Math.min(r, g, b); if (Math.max(r, g, b) - lo <= 2 && lo >= 200 && lo <= 248) greyHist[lo]++; }
  const fullyOpaque = opaqueN / N > 0.995, greyShare = Math.max(...greyHist) / Math.max(1, opaqueN);
  if (!fullyOpaque && greyShare > 0.03) {
    const onWhite = Buffer.from(src.data);
    for (let s = 0; s < onWhite.length; s += 4) { const a = onWhite[s + 3] / 255; for (let c = 0; c < 3; c++) onWhite[s + c] = Math.round(onWhite[s + c] * a + 255 * (1 - a)); onWhite[s + 3] = 255; }
    try { return await impose(onWhite, true); } catch (e) { if (!(e instanceof PopError)) throw e; }
  }
  return impose(Buffer.from(src.data), fullyOpaque);

  async function impose(px: Buffer, allowFlat: boolean): Promise<PopResult> {
  const diag: Record<string, unknown> = { w: meta!.width, h: meta!.height, alpha: meta!.hasAlpha, used: [sw, sh] };
  const fail = () => Object.assign(new PopError('PANELS', 'The panels could not be found: the layout needs clear gaps between the left side, front, right side and back card, with the lids above and below the front'), { detail: diag });

  // ── two kinds of layout: a transparent PNG (window = transparent hole, white frame) or a flat Canva export
  //    (light-grey frame between the panels, white window, no transparency). The flat kind is turned into the first kind here. ──
  let opaque = 0; for (let i = 0, s = 3; i < N; i++, s += 4) if (px[s] > 128) opaque++;
  let windowEdge: Uint8Array | null = null;
  let frame: Uint8Array | null = null; diag.opaque = Number((opaque / N).toFixed(4)); diag.greyShare = Number(greyShare.toFixed(3));
  if (allowFlat && opaque / N > 0.995) {
    const mn = new Uint8Array(N), spread = new Uint8Array(N);
    for (let i = 0, s = 0; i < N; i++, s += 4) { const r = px[s], g = px[s + 1], b = px[s + 2]; const lo = Math.min(r, g, b); mn[i] = lo; spread[i] = Math.max(r, g, b) - lo; }
    const hist = new Int32Array(256); for (let i = 0; i < N; i++) if (spread[i] <= 2 && mn[i] >= 200 && mn[i] <= 248) hist[mn[i]]++;
    let gcol = 0; for (let v = 1; v < 256; v++) if (hist[v] > hist[gcol]) gcol = v;
    diag.grey = gcol; diag.greyPx = hist[gcol];
    if (!hist[gcol]) throw fail();
    const exact = new Uint8Array(N), loose = new Uint8Array(N);
    for (let i = 0; i < N; i++) { exact[i] = Math.abs(mn[i] - gcol) <= 2 && spread[i] <= 2 ? 1 : 0; loose[i] = mn[i] >= gcol - 10 && spread[i] <= 6 ? 1 : 0; }
    let core = dilateX(erodeX(exact, sw, sh, 6), sw, sh, 6);          // solid frame bands only, not photo speckle
    { const L = label(core, sw, sh), sz = new Int32Array(L.n + 1); for (let i = 0; i < N; i++) sz[L.lab[i]]++; for (let i = 0; i < N; i++) core[i] = L.lab[i] && sz[L.lab[i]] > 30000 ? 1 : 0; }
    frame = growWithin(core, loose, sw, sh, 9);
    { let f = 0; for (let i = 0; i < N; i++) f += frame[i]; diag.framePx = f; }
    core = new Uint8Array(0);
    // the window = the biggest white area that does not touch the edge of the picture
    const white = new Uint8Array(N); for (let i = 0; i < N; i++) white[i] = mn[i] > 249 ? 1 : 0;
    const L = label(white, sw, sh), area = new Int32Array(L.n + 1), touch = new Uint8Array(L.n + 1);
    for (let y = 0, i = 0; y < sh; y++) for (let x = 0; x < sw; x++, i++) { const k = L.lab[i]; if (!k) continue; area[k]++; if (x === 0 || y === 0 || x === sw - 1 || y === sh - 1) touch[k] = 1; }
    let best = 0; for (let k = 1; k <= L.n; k++) if (!touch[k] && area[k] > area[best]) best = k;
    diag.windowPx = best ? area[best] : 0;
    if (!best || area[best] <= 200000) throw Object.assign(new PopError('NO_WINDOW', 'The layout has no white window inside the front'), { detail: diag });
    for (let i = 0; i < N; i++) if (L.lab[i] === best) px[i * 4 + 3] = 0;   // the grey frame is part of the design and is printed as is
    // the window's own edge (anti-aliasing, a thin border line) is not an element of the design
    const win = new Uint8Array(N); for (let i = 0; i < N; i++) win[i] = L.lab[i] === best ? 1 : 0;
    windowEdge = dilateX(win, sw, sh, 8);
  }
  const FLAT = frame !== null;
  // transparent = no ink (white); "content" = neither transparent, near-white nor the grey frame
  const alpha = new Uint8Array(N), content = new Uint8Array(N), rgb = Buffer.alloc(N * 3);
  for (let i = 0, s = 0, d = 0; i < N; i++, s += 4, d += 3) {
    const a = px[s + 3] > 128; alpha[i] = a ? 1 : 0;
    const r = a ? px[s] : 255, g = a ? px[s + 1] : 255, b = a ? px[s + 2] : 255; rgb[d] = r; rgb[d + 1] = g; rgb[d + 2] = b;
    content[i] = a && Math.min(r, g, b) <= 247 && !(frame && frame[i]) && !(windowEdge && windowEdge[i]) ? 1 : 0;
  }
  const rowMean = (y: number, x0: number, x1: number) => { let n = 0; for (let x = x0; x < x1; x++) n += content[y * sw + x]; return n / Math.max(1, x1 - x0); };
  const colMean = (x: number, y0: number, y1: number) => { let n = 0; for (let y = y0; y < y1; y++) n += content[y * sw + x]; return n / Math.max(1, y1 - y0); };
  // ── find the panels ──
  const rows = merge(spans(Array.from({ length: sh }, (_, y) => rowMean(y, 0, sw) > 0.30), 30), 60);
  diag.rows = rows.slice(0, 6);
  if (!rows.length) throw fail();
  const [my0, my1] = rows.reduce((a, b) => (b[1] - b[0] > a[1] - a[0] ? b : a));
  const colspans = (y0: number, y1: number) => merge(spans(Array.from({ length: sw }, (_, x) => colMean(x, Math.max(0, y0), Math.min(sh, y1)) > 0.03), 3), 60).filter(c => c[1] - c[0] > 600);
  const c1 = colspans(my0 + 30, my0 + 230), c2 = colspans(my1 - 230, my1 - 30);
  const cols: Span[] = c1.length === c2.length ? c1.map((p, i) => [Math.max(p[0], c2[i][0]), Math.min(p[1], c2[i][1])]) : c1;
  diag.cols = { c1, c2 };
  if (cols.length < 3) throw fail();
  const [lx0, lx1] = cols[0], [fx0, fx1] = cols[1], [cx0, cx1] = cols[cols.length - 1];
  const vs = merge(spans(Array.from({ length: sh }, (_, y) => rowMean(y, fx0 + 50, fx1 - 50) > 0.03), 3), 40).filter(c => c[1] - c[0] > 400);
  const tops = vs.filter(s => s[1] < my0), bots = vs.filter(s => s[0] > my1);
  diag.vs = vs;
  if (!tops.length || !bots.length) throw fail();
  const [ty0, ty1] = tops[tops.length - 1], [by0, by1] = bots[0];

  // ── helpers on RGB blocks ──
  type Img = { data: Buffer; w: number; h: number };
  const crop = (x0: number, y0: number, x1: number, y1: number): Img => {       // exclusive ends, clipped to the picture like numpy slices
    x0 = Math.max(0, Math.min(sw, x0)); x1 = Math.max(x0, Math.min(sw, x1)); y0 = Math.max(0, Math.min(sh, y0)); y1 = Math.max(y0, Math.min(sh, y1));
    const w = x1 - x0, h = y1 - y0, data = Buffer.alloc(w * h * 3);
    for (let y = 0; y < h; y++) rgb.copy(data, y * w * 3, ((y0 + y) * sw + x0) * 3, ((y0 + y) * sw + x1) * 3);
    return { data, w, h };
  };
  const resize = async (im: Img, w: number, h: number): Promise<Img> => (w === im.w && h === im.h ? im
    : { data: await sharp(im.data, { raw: { width: im.w, height: im.h, channels: 3 } }).resize(w, h, { fit: 'fill', kernel: 'lanczos3' }).raw().toBuffer(), w, h });
  const median = (im: Img, y0: number, y1: number): [number, number, number] => {
    const out: number[] = [];
    for (let ch = 0; ch < 3; ch++) { const v: number[] = []; for (let y = Math.max(0, y0); y < Math.min(im.h, y1); y++) for (let x = 0; x < im.w; x++) v.push(im.data[(y * im.w + x) * 3 + ch]); v.sort((a, b) => a - b); const m = v.length >> 1; out.push(Math.trunc(v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2)); }
    return out as [number, number, number];
  };
  const canvas = Buffer.alloc(W * H * 3, 255);
  const fill = (y0: number, y1: number, x0: number, x1: number, c: [number, number, number]) => {
    y0 = Math.max(0, y0); y1 = Math.min(H, y1); x0 = Math.max(0, x0); x1 = Math.min(W, x1);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * W + x) * 3; canvas[i] = c[0]; canvas[i + 1] = c[1]; canvas[i + 2] = c[2]; }
  };
  /** Copies a block onto the sheet with its edge pixels repeated outwards (top, bottom, left, right) as bleed. */
  const blit = (im: Img, x: number, y: number, bleed: [number, number, number, number]) => {
    const [t, b, l, r] = bleed;
    for (let yy = -t; yy < im.h + b; yy++) {
      const cy = y + yy; if (cy < 0 || cy >= H) continue; const sy = Math.min(im.h - 1, Math.max(0, yy));
      for (let xx = -l; xx < im.w + r; xx++) { const cx = x + xx; if (cx < 0 || cx >= W) continue; const s = (sy * im.w + Math.min(im.w - 1, Math.max(0, xx))) * 3, d = (cy * W + cx) * 3; canvas[d] = im.data[s]; canvas[d + 1] = im.data[s + 1]; canvas[d + 2] = im.data[s + 2]; }
    }
  };
  const place = async (im: Img, x0: number, y0: number, x1: number, y1: number, bleed: [number, number, number, number] = [B, B, B, B]) => { if (im.w && im.h) blit(await resize(im, P(x1) - P(x0), P(y1) - P(y0)), P(x0), P(y0), bleed); };
  const sx = (fx1 - fx0 + 1) / (XR - XF);                  // source pixels per point (front width)
  const NAME_SAFE = 5 / 25.4 * 72, sL = WIN_R + 5.7, sR = X1 - NAME_SAFE;
  type Obj = { y0: number; y1: number; x0: number; x1: number };                 // exclusive ends
  /** Elements of a panel: content grown by 25 px so the letters of one word join, each as the box of its own pixels (edges ignored). */
  const findObjs = (x0: number, y0: number, x1: number, y1: number): Obj[] => {
    const rw = x1 - x0, rh = y1 - y0; if (rw < 20 || rh < 1) return [];
    const rc = new Uint8Array(rw * rh); for (let y = 0; y < rh; y++) for (let x = 8; x < rw - 8; x++) rc[y * rw + x] = content[(y0 + y) * sw + x0 + x];
    const groups = label(dilateX(rc, rw, rh, 25), rw, rh);
    const boxes: (Obj | null)[] = Array.from({ length: groups.n }, () => null);
    for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) { const i = y * rw + x; if (!rc[i]) continue; const k = groups.lab[i] - 1, b = boxes[k]; if (!b) boxes[k] = { y0: y, y1: y + 1, x0: x, x1: x + 1 }; else { if (y < b.y0) b.y0 = y; if (y + 1 > b.y1) b.y1 = y + 1; if (x < b.x0) b.x0 = x; if (x + 1 > b.x1) b.x1 = x + 1; } }
    return (boxes.filter(Boolean) as Obj[]).filter(b => (b.y1 - b.y0) * (b.x1 - b.x0) >= 400 && !(b.x1 - b.x0 > 0.6 * rw && b.y1 - b.y0 > 0.6 * rh));   // a box over most of the panel is a border, not an element
  };
  /** The name column: the right-most element and everything that overlaps it sideways (letters + number badge). */
  const nameGroup = (objs: Obj[]) => {
    const rm = objs.reduce((a, b) => (b.x1 > a.x1 ? b : a));
    const col = objs.filter(b => b.x1 > rm.x0 && b.x0 < rm.x1);
    return { col, gx0: Math.min(...col.map(b => b.x0)), gx1: Math.max(...col.map(b => b.x1)), gy0: Math.min(...col.map(b => b.y0)), gy1: Math.max(...col.map(b => b.y1)) };
  };
  let nameScale = 1, wx0: number, wy0: number, wkx: number, wky: number;

  if (frame) {
    // ── flat Canva layout: the light-grey frame is part of the design (pictures do not reach the folds - that is normal).
    //    Folds sit on the middle of the grey gaps; every region is placed whole, grey included; nothing is re-arranged. ──
    let frx = sw, fry0 = sh, fry1 = -1; for (let y = 0, i = 0; y < sh; y++) for (let x = 0; x < sw; x++, i++) if (frame[i]) { if (x < frx) frx = x; if (y < fry0) fry0 = y; if (y > fry1) fry1 = y; }
    const hx = (fx0 - lx1) / 2, hy = (my0 - ty1) / 2;
    const sX0 = Math.trunc(Math.max(frx, lx0 - hx)), sXF = pyRound((lx1 + fx0) / 2), sXR = pyRound(fx1 + hx), sX1 = pyRound(cx0 - hx);
    const sYT = pyRound((ty1 + my0) / 2), sYB = pyRound((my1 + by0) / 2);
    const sTop = Math.trunc(Math.max(fry0, ty0 - hy)), sBot = Math.trunc(Math.min(fry1 + 1, by1 + hy));
    const gs: number[][] = [[], [], []]; let nth = 0;
    for (let i = 0; i < N; i++) if (frame[i]) { if (nth++ % 50 === 0) for (let ch = 0; ch < 3; ch++) gs[ch].push(rgb[i * 3 + ch]); }
    const G = gs.map(v => { v.sort((a, b) => a - b); const m = v.length >> 1; return Math.trunc(v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2); }) as [number, number, number];
    const cy0 = Math.trunc(Math.max(0, my0 - hx)), cy1 = Math.trunc(Math.min(sh, my1 + hx)), cxa = Math.trunc(cx0 - hx), cxb = Math.trunc(Math.min(sw, cx1 + hx));
    await place(crop(cxa, cy0, cxb, cy1), ...CARD, [B, B, P(40) + B, P(40) + B]);                                   // back card
    await place(crop(sXF, sTop, sXR, sYT), XF, TUCK_T, XR, YT, [0, 0, B, B]); fill(P(TUCK_T) - P(70), P(TUCK_T), P(XF) - B, P(XR) + B, G);
    await place(crop(sXF, sYB, sXR, sBot), XF, YB, XR, TUCK_B, [0, 0, B, B]); fill(P(TUCK_B), P(TUCK_B) + P(70), P(XF) - B, P(XR) + B, G);
    await place(crop(sX0, sYT, sXF, sYB), X0, YT, XF, YB);                                                           // left side
    fill(P(YT) - P(75), P(YT) - B, P(X0), P(XF), G); fill(P(YB) + B, P(YB) + P(75), P(X0), P(XF), G);
    // right side keeps its grey; only the name column moves, and only if it is too close to the cut or the window
    const rsrc = crop(sXR, sYT, sX1, sYB);
    const objs = findObjs(sXR, sYT, sX1, sYB);
    if (objs.length) {
      const { gx0, gx1, gy0, gy1 } = nameGroup(objs);
      const kx = (X1 - XR) / (sX1 - sXR);                              // points per source pixel
      if (XR + gx1 * kx > sR || XR + gx0 * kx < sL) {
        const pad = 6, ax0 = Math.max(0, gx0 - pad), ay0 = Math.max(0, gy0 - pad), ax1 = Math.min(rsrc.w, gx1 + pad), ay1 = Math.min(rsrc.h, gy1 + pad);
        const piece: Img = { data: Buffer.alloc((ax1 - ax0) * (ay1 - ay0) * 3), w: ax1 - ax0, h: ay1 - ay0 };
        for (let y = 0; y < piece.h; y++) rsrc.data.copy(piece.data, y * piece.w * 3, ((ay0 + y) * rsrc.w + ax0) * 3, ((ay0 + y) * rsrc.w + ax1) * 3);
        nameScale = Math.min(1, (sR - sL) / ((gx1 - gx0) * kx));
        for (let y = ay0; y < ay1; y++) for (let x = ax0; x < ax1; x++) { const d = (y * rsrc.w + x) * 3; rsrc.data[d] = G[0]; rsrc.data[d + 1] = G[1]; rsrc.data[d + 2] = G[2]; }
        const w_ = Math.max(1, Math.trunc(piece.w * nameScale)), h_ = Math.max(1, Math.trunc(piece.h * nameScale)), small = await resize(piece, w_, h_);
        const ncx = ((sL + sR) / 2 - XR) / kx, ncy = (gy0 + gy1) / 2;
        const x_ = Math.trunc(Math.min(Math.max(ncx - w_ / 2, 0), rsrc.w - w_)), y_ = Math.trunc(Math.min(Math.max(ncy - h_ / 2, 0), rsrc.h - h_));
        for (let y = 0; y < h_; y++) small.data.copy(rsrc.data, ((y_ + y) * rsrc.w + x_) * 3, y * w_ * 3, (y + 1) * w_ * 3);
      }
    }
    await place(rsrc, XR, YT, X1, YB, [B, B, 0, B]);
    fill(P(YT) - P(75), P(YT) - B, P(XR) + P(4), P(X1), G); fill(P(YB) + B, P(YB) + P(75), P(XR) + P(4), P(X1), G);
    await place(crop(sXF, sYT, sXR, sYB), XF, YT, XR, YB, [0, 0, 0, 0]);                                              // front
    wx0 = sXF; wy0 = sYT; wkx = (XR - XF) / (sXR - sXF); wky = (YB - YT) / (sYB - sYT);
  } else {
    // ── transparent PNG layout (white frame): each picture panel is fitted to its die panel ──
    await place(crop(cx0, my0, cx1 + 1, my1 + 1), ...CARD, [B, B, P(40) + B, P(40) + B]);
    const top = crop(fx0, ty0, fx1 + 1, ty1 + 1), ya = YT - (ty1 - ty0 + 1) / sx;
    await place(top, XF, ya, XR, YT, [0, 0, B, B]); fill(P(TUCK_T) - P(70), P(ya), P(XF) - B, P(XR) + B, median(top, 0, 10));
    const bot = crop(fx0, by0, fx1 + 1, by1 + 1), yb = YB + (by1 - by0 + 1) / sx;
    await place(bot, XF, YB, XR, yb, [0, 0, B, B]); fill(P(yb), P(TUCK_B) + P(70), P(XF) - B, P(XR) + B, median(bot, bot.h - 10, bot.h));
    const left = crop(lx0, my0, lx1 + 1, my1 + 1); await place(left, X0, YT, XF, YB);
    fill(P(YT) - P(75), P(YT) - B, P(X0), P(XF), median(left, 0, 15)); fill(P(YB) + B, P(YB) + P(75), P(X0), P(XF), median(left, left.h - 15, left.h));
    // right side: white; elements keep the front's scale; one crossing the top fold is pushed in; the name column is re-centred
    const SAFE = 3 * MM, R0 = Math.max(0, my0 - 250), R1 = Math.min(sh, my1 + 1);
    if (cx0 - (fx1 + 1) < 10) throw fail();
    const objs = findObjs(fx1 + 1, R0, cx0, R1);
    const rpw = P(X1) - P(XR), rph = P(YB) - P(YT), sPx = K / sx;
    const right: Img = { data: Buffer.alloc(rpw * rph * 3, 255), w: rpw, h: rph };
    if (objs.length) {
      const put = async (b: Obj, cx: number, cy: number, sc = 1) => {
        const c = crop(fx1 + 1 + b.x0, R0 + b.y0, fx1 + 1 + b.x1, R0 + b.y1);
        const w = Math.max(1, Math.trunc(c.w * sPx * sc)), h = Math.max(1, Math.trunc(c.h * sPx * sc)), r = await resize(c, w, h);
        const x0 = Math.min(Math.max(Math.trunc(cx - w / 2), 0), rpw - w), y0 = Math.min(Math.max(Math.trunc(cy - h / 2), 0), rph - h);
        for (let y = 0; y < h; y++) { const dy = y0 + y; if (dy < 0 || dy >= rph) continue; for (let x = 0; x < w; x++) { const dx = x0 + x; if (dx < 0 || dx >= rpw) continue; for (let ch = 0; ch < 3; ch++) { const d = (dy * rpw + dx) * 3 + ch, v = r.data[(y * w + x) * 3 + ch]; if (v < right.data[d]) right.data[d] = v; } } }
      };
      const { col, gx0, gx1, gy0, gy1 } = nameGroup(objs);
      nameScale = Math.min(1, (sR - sL) * K / ((gx1 - gx0) * sPx), (rph - 2 * NAME_SAFE * K) / ((gy1 - gy0) * sPx));
      const gcx = (gx0 + gx1) / 2 * sPx, gcy = (R0 + (gy0 + gy1) / 2 - my0) * sPx;
      const tcx = P((sL + sR) / 2) - P(XR), half = (gy1 - gy0) * sPx * nameScale / 2, tcy = Math.min(Math.max(gcy, NAME_SAFE * K + half), rph - NAME_SAFE * K - half);
      for (const b of objs) {
        let cy = (R0 + (b.y0 + b.y1) / 2 - my0) * sPx; const cx = (b.x0 + b.x1) / 2 * sPx, hh = (b.y1 - b.y0) * sPx;
        if (col.includes(b)) { await put(b, tcx + (cx - gcx) * nameScale, tcy + (cy - gcy) * nameScale, nameScale); continue; }
        if (cy - hh / 2 < SAFE && cy + hh / 2 < rph - 2) cy += SAFE - (cy - hh / 2);
        await put(b, cx, cy);
      }
    }
    fill(P(YT) - B, P(YB) + B, P(XR), P(X1) + B, [255, 255, 255]); blit(right, P(XR), P(YT), [0, 0, 0, 0]);
    await place(crop(fx0, my0, fx1 + 1, my1 + 1), XF, YT, XR, YB, [0, 0, 0, 0]);
    wx0 = fx0; wy0 = my0; wkx = 1 / sx; wky = (YB - YT) / (my1 - my0 + 1);
  }

  // ── window: a plain rectangle of straight lines (the design's window, 2.5 mm inside it); only where the figure head or the
  //    POP bubble reaches into it does the cut leave the rectangle, as one smooth curve. Outer cut, creases and marks never change. ──
  const ww = P(X1) - P(XF), wh = P(YB) - P(YT), OX = P(XF), OY = P(YT);
  const sx1 = pyRound(wx0 + (X1 - XF) / wkx), sy1 = pyRound(wy0 + (YB - YT) / wky);
  const hx0 = Math.max(0, wx0), hy0 = Math.max(0, wy0), hx1 = Math.min(sw, sx1), hy1 = Math.min(sh, sy1), hw0 = hx1 - hx0, hh0 = hy1 - hy0;
  if (hw0 < 2 || hh0 < 2) throw new PopError('NO_WINDOW', 'The front has no window');
  const clear = new Uint8Array(hw0 * hh0);
  for (let y = 0; y < hh0; y++) for (let x = 0; x < hw0; x++) clear[y * hw0 + x] = alpha[(hy0 + y) * sw + hx0 + x] ? 0 : 1;
  const holes = label(clear, hw0, hh0);
  if (!holes.n) throw new PopError('NO_WINDOW', 'The front has no window');
  const sizes = new Int32Array(holes.n + 1); for (let i = 0; i < holes.lab.length; i++) sizes[holes.lab[i]]++;
  let big = 1; for (let k = 2; k <= holes.n; k++) if (sizes[k] > sizes[big]) big = k;
  const holeSrc = Buffer.alloc(hw0 * hh0); for (let i = 0; i < holeSrc.length; i++) holeSrc[i] = holes.lab[i] === big ? 255 : 0;
  const holeBig = await sharp(holeSrc, { raw: { width: hw0, height: hh0, channels: 1 } }).resize(ww, wh, { fit: 'fill', kernel: 'linear' }).raw().toBuffer({ resolveWithObject: true });
  const hc = holeBig.info.channels;
  let wm = new Uint8Array(ww * wh); for (let i = 0; i < wm.length; i++) wm[i] = holeBig.data[i * hc] > 127 ? 1 : 0;
  const R = (mm: number) => pyRound(mm * MM);
  wm = erode(wm, ww, wh, R(WIN_OFFSET_MM));                          // uniform offset inside the design's window
  wm = dilate(erode(wm, ww, wh, R(1.5)), ww, wh, R(1.5));            // no slivers
  wm = erode(dilate(wm, ww, wh, R(1.5)), ww, wh, R(1.5));            // no tight notches
  const ly0 = P(WIN_T) - OY, ly1 = P(WIN_B) - OY, lx0w = pyRound(4 * MM), lx1w = P(WIN_R) - OX;   // the die's own window limits
  for (let y = 0; y < wh; y++) for (let x = 0; x < ww; x++) if (y < ly0 || y >= ly1 || x < lx0w || x >= lx1w) wm[y * ww + x] = 0;
  const colN = new Int32Array(ww), rowN = new Int32Array(wh);
  for (let y = 0; y < wh; y++) for (let x = 0; x < ww; x++) if (wm[y * ww + x]) { colN[x]++; rowN[y]++; }
  const cmax = Math.max(...colN), rmax = Math.max(...rowN);
  if (!cmax) throw new PopError('NO_WINDOW', 'The window is too small to cut once it is kept 2.5 mm away from the art');
  let rx0 = ww, rx1 = -1, ry0 = wh, ry1 = -1;
  for (let x = 0; x < ww; x++) if (colN[x] > 0.3 * cmax) { if (x < rx0) rx0 = x; rx1 = x; }
  for (let y = 0; y < wh; y++) if (rowN[y] > 0.3 * rmax) { if (y < ry0) ry0 = y; ry1 = y; }
  // where the art (+ offset) reaches into the rectangle, rounded so the curve has no fine wiggles
  const SMOOTH_MM = 8, pad = R(SMOOTH_MM) + 4, iw = ww + 2 * pad, ih = wh + 2 * pad;
  let intr = new Uint8Array(ww * wh);
  for (let y = ry0; y <= ry1; y++) for (let x = rx0; x <= rx1; x++) intr[y * ww + x] = wm[y * ww + x] ? 0 : 1;
  intr = dilate(erode(intr, ww, wh, R(1.0)), ww, wh, R(1.0));        // ignore hairline differences
  let ip = new Uint8Array(iw * ih); for (let y = 0; y < wh; y++) ip.set(intr.subarray(y * ww, (y + 1) * ww), (y + pad) * iw + pad);
  if (o.window !== 'plain') ip = erode(dilate(ip, iw, ih, R(SMOOTH_MM)), iw, ih, R(SMOOTH_MM)); else ip.fill(0);   // staff can force a plain rectangle
  wm = new Uint8Array(ww * wh);
  for (let y = ry0; y <= ry1; y++) for (let x = rx0; x <= rx1; x++) wm[y * ww + x] = ip[(y + pad) * iw + x + pad] ? 0 : 1;
  const traced = traceLargest(wm, ww, wh);
  if (!traced || traced.pts.length < 8) throw new PopError('NO_WINDOW', 'The window is too small to cut once it is kept 2.5 mm away from the art');
  let cnt = traced.pts;
  const onEdge = (p: [number, number]) => Math.abs(p[0] - rx0) <= 1 || Math.abs(p[0] - rx1) <= 1 || Math.abs(p[1] - ry0) <= 1 || Math.abs(p[1] - ry1) <= 1;
  let edge = cnt.map(onEdge); const n = cnt.length;
  if (!edge.every(Boolean)) { const st = edge.findIndex((e, k) => e && !edge[(k - 1 + n) % n]); if (st > 0) { cnt = [...cnt.slice(st), ...cnt.slice(0, st)]; edge = [...edge.slice(st), ...edge.slice(0, st)]; } }
  const runs: [boolean, number, number][] = [];
  for (let i = 0; i < n;) { let j = i; while (j + 1 < n && edge[j + 1] === edge[i]) j++; runs.push([edge[i], i, j]); i = j + 1; }
  for (const r of runs) if (!r[0] && r[2] - r[1] < 3 * MM) r[0] = true;   // curve runs shorter than 3 mm are just the straight edge
  const fmt = (p: [number, number]) => `${((p[0] + OX) / K).toFixed(3)} ${(PH - (p[1] + OY) / K).toFixed(3)}`;
  const ops: string[] = [`${fmt(cnt[0])} m`]; let ncurve = 0;
  const gauss = (sig: number) => { const rad = Math.trunc(4 * sig + 0.5), k: number[] = []; let s = 0; for (let i = -rad; i <= rad; i++) { const v = Math.exp(-0.5 * (i / sig) ** 2); k.push(v); s += v; } return k.map(v => v / s); };
  for (const [isEdge, i0, i1] of runs) {
    const seg = cnt.slice(i0, i1 + 1);
    if (isEdge) {
      for (const q of seg.slice(1, -1)) if ((Math.abs(q[0] - rx0) <= 1 || Math.abs(q[0] - rx1) <= 1) && (Math.abs(q[1] - ry0) <= 1 || Math.abs(q[1] - ry1) <= 1)) ops.push(`${fmt(q)} l`);   // rectangle corner
      ops.push(`${fmt(seg[seg.length - 1])} l`);
    } else {
      let full: [number, number][] = [cnt[(i0 - 1 + n) % n], ...seg, cnt[(i1 + 1) % n]];
      const sg = 2.5 * MM, padn = Math.trunc(3 * sg);
      if (full.length > padn + 1) {                                   // smooth the curve itself; its ends stay fixed on the rectangle
        const L = full.length, ext: [number, number][] = [];
        for (let k = padn; k >= 1; k--) ext.push([2 * full[0][0] - full[k][0], 2 * full[0][1] - full[k][1]]);
        ext.push(...full);
        for (let k = 1; k <= padn; k++) ext.push([2 * full[L - 1][0] - full[L - 1 - k][0], 2 * full[L - 1][1] - full[L - 1 - k][1]]);
        const kern = gauss(sg), rad = (kern.length - 1) / 2, sm: [number, number][] = [];
        for (let i = padn; i < ext.length - padn; i++) { let ax = 0, ay = 0; for (let t = -rad; t <= rad; t++) { const j = Math.min(ext.length - 1, Math.max(0, i + t)); ax += ext[j][0] * kern[t + rad]; ay += ext[j][1] * kern[t + rad]; } sm.push([ax, ay]); }
        sm[0] = full[0]; sm[sm.length - 1] = full[L - 1]; full = sm;
      }
      const step = Math.max(1, pyRound(4 * MM)); const idx: number[] = [];
      for (let k = 0; k < full.length - 1; k += step) idx.push(k);
      if (full.length - 1 - idx[idx.length - 1] < step / 2 && idx.length > 1) idx.pop();
      const Pts = [...idx, full.length - 1].map(k => full[k]);
      const E = [Pts[0], ...Pts, Pts[Pts.length - 1]];
      for (let m = 1; m < E.length - 2; m++) {                        // Catmull-Rom -> cubic Bezier
        const c1: [number, number] = [E[m][0] + (E[m + 1][0] - E[m - 1][0]) / 6, E[m][1] + (E[m + 1][1] - E[m - 1][1]) / 6];
        const c2: [number, number] = [E[m + 1][0] - (E[m + 2][0] - E[m][0]) / 6, E[m + 1][1] - (E[m + 2][1] - E[m][1]) / 6];
        ops.push(`${fmt(c1)} ${fmt(c2)} ${fmt(E[m + 1])} c`);
      }
      ncurve++;
    }
  }
  const window: PopWindow = ncurve ? 'traced' : 'plain';
  const winOps = `${GREY}\n1 w\n` + ops.join('\n') + '\nh\nS';
  const cutOps = POP_CUT_OPS.slice(0, POP_CUT_OPS.indexOf(GREY)) + winOps;
  const windowMm: [number, number] = [(traced.box[2] - traced.box[0] + 1) / MM, (traced.box[3] - traced.box[1] + 1) / MM];
  const poly = ops;
  void FLAT;

  // ── keep art only inside the cut outline + 3 mm bleed ──
  const die = drawings(cutOps);
  const rowsOn: Span[][] = Array.from({ length: H }, () => []);
  for (const dr of die) {
    if (!isRed(dr.stroke)) continue;
    const pts: [number, number][] = []; let prev: [number, number] = [0, 0];
    for (const it of dr.items) {
      if (it.t === 'm') prev = it.p;
      else if (it.t === 'l') { pts.push(prev, it.p); prev = it.p; }
      else if (it.t === 'c') { for (let k = 0; k < 16; k++) { const t = k / 15, u = 1 - t; pts.push([u * u * u * prev[0] + 3 * u * u * t * it.c1[0] + 3 * u * t * t * it.c2[0] + t * t * t * it.p[0], u * u * u * prev[1] + 3 * u * u * t * it.c1[1] + 3 * u * t * t * it.c2[1] + t * t * t * it.p[1]]); } prev = it.p; }
    }
    if (pts.length <= 6) continue;
    const q = pts.map(([x, y]) => [Math.trunc(x * K), Math.trunc(y * K)] as [number, number]);
    const yMin = Math.max(0, Math.min(...q.map(v => v[1]))), yMax = Math.min(H - 1, Math.max(...q.map(v => v[1])));
    for (let y = yMin; y <= yMax; y++) {           // even-odd scanline fill of the closed outline
      const xs: number[] = [];
      for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length]; if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) xs.push(a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])); }
      xs.sort((m, n) => m - n);
      for (let i = 0; i + 1 < xs.length; i += 2) rowsOn[y].push([Math.round(xs[i]), Math.round(xs[i + 1])]);
    }
  }
  const keep = new Uint8Array(W * H);
  for (let dy = -B; dy <= B; dy++) {                 // widen by a round 3 mm brush, row by row
    const half = Math.floor(Math.sqrt(B * B - dy * dy));
    for (let y = 0; y < H; y++) { const ty = y + dy; if (ty < 0 || ty >= H) continue; for (const [a, b] of rowsOn[y]) keep.fill(1, ty * W + Math.max(0, a - half), ty * W + Math.min(W - 1, b + half) + 1); }
  }
  // ── CMYK; outside the outline and pure white carry no ink ──
  const toCmyk = rgbToCmyk(o.icc, { blackL: BLACK_L });
  const cmyk = Buffer.alloc(W * H * 4);
  for (let i = 0, s = 0, d = 0; i < keep.length; i++, s += 3, d += 4) {
    if (!keep[i]) { canvas[s] = 255; canvas[s + 1] = 255; canvas[s + 2] = 255; continue; }
    const r = canvas[s], g = canvas[s + 1], b = canvas[s + 2];
    if (Math.min(r, g, b) >= 254) continue;
    const c = toCmyk(r, g, b); cmyk[d] = c[0]; cmyk[d + 1] = c[1]; cmyk[d + 2] = c[2]; cmyk[d + 3] = c[3];
  }

  // ── print PDF: one raw CMYK picture + marks and the "top" label ──
  const safeName = o.name.replace(/[^\w.-]+/g, '_').slice(0, 60) || 'POP';
  const image = await zip(cmyk, { level: 6 });
  const content2 = Buffer.from(`q\n${PW} 0 0 ${PH} 0 0 cm\n/Im0 Do\nQ\nBT\n/F1 43.4 Tf\n0.3 0.29 0.3 rg\n444.46 1933.16 Td\n(top) Tj\nET\nq\n${POP_MARK_OPS}\nQ\n`, 'latin1');
  const pdfStr = (s: string) => '(' + s.replace(/[\\()]/g, c => '\\' + c) + ')';
  const objects: Buffer[] = [
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /XObject << /Im0 4 0 R >> /Font << /F1 6 0 R >> >> /Contents 5 0 R >>`),
    Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceCMYK /BitsPerComponent 8 /Filter /FlateDecode /Length ${image.length} >>\nstream\n`), image, Buffer.from('\nendstream')]),
    Buffer.concat([Buffer.from(`<< /Length ${content2.length} >>\nstream\n`), content2, Buffer.from('\nendstream')]),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'),
    Buffer.from(`<< /Title ${pdfStr(`${safeName} POP box 33x70`)} /Creator ${pdfStr('Prime Printing Co.')} >>`),
  ];
  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'latin1')]; const offsets: number[] = []; let at = parts[0].length;
  objects.forEach((body, i) => { offsets.push(at); const head = Buffer.from(`${i + 1} 0 obj\n`), tail = Buffer.from('\nendobj\n'); parts.push(head, body, tail); at += head.length + body.length + tail.length; });
  parts.push(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(v => String(v).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${at}\n%%EOF\n`));
  const printPdf = Buffer.concat(parts);

  // ── die-cut EPS: native CMYK vectors, cut + crease + window + marks only ──
  const diecutEps = Buffer.from('%!PS-Adobe-3.0 EPSF-3.0\n%%Creator: Prime Printing POP\n%%Title: ' + safeName + ' diecut 33x70\n'
    + `%%BoundingBox: 0 0 ${Math.ceil(PW)} ${Math.ceil(PH)}\n%%HiResBoundingBox: 0 0 ${PW} ${PH}\n`
    + '%%DocumentProcessColors: Cyan Magenta Yellow Black\n%%LanguageLevel: 2\n%%EndComments\n%%BeginProlog\n' + POP_EPS_PROLOG
    + '%%EndProlog\n%%Page: 1 1\ngsave\n% cut / crease / window\n' + cutOps + '\n% registration marks\n' + POP_MARK_OPS
    + '\ngsave 0.698 0.674 0.639 0.739 setcmykcolor /Helvetica findfont 43.37 scalefont setfont 444.46 1933.16 moveto (top) show grestore\n'
    + 'grestore\nshowpage\n%%EOF\n', 'latin1');

  // ── proof: the art with the die on it (cut red, crease green, window cyan) ──
  const PPI = 110, pw = Math.round(PW / 72 * PPI), ph = Math.round(PH / 72 * PPI);
  const path = (dr: Drawing) => dr.items.map(it => (it.t === 'h' ? 'Z' : it.t === 'c' ? `C${it.c1[0].toFixed(2)} ${it.c1[1].toFixed(2)} ${it.c2[0].toFixed(2)} ${it.c2[1].toFixed(2)} ${it.p[0].toFixed(2)} ${it.p[1].toFixed(2)}` : `${it.t === 'm' ? 'M' : 'L'}${it.p[0].toFixed(2)} ${it.p[1].toFixed(2)}`)).join('');
  const lines = die.map(dr => { const grey = dr.stroke[3] > 0.5, red = isRed(dr.stroke); return `<path d="${path(dr)}" fill="none" stroke="${grey ? '#00aeef' : red ? '#e3262b' : '#17a04a'}" stroke-width="${grey ? 2.2 : 1}"/>`; }).join('');
  const mark = (x: number, y: number, dx: number, dy: number) => `<path d="M${x} ${y + dy * 41.4}V${y}H${x + dx * 41.4}" fill="none" stroke="#111" stroke-width="2"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${pw}" height="${ph}" viewBox="0 0 ${PW} ${PH}">${lines}${mark(42.5, 42.5, 1, 1)}${mark(892.9, 42.5, -1, 1)}${mark(42.5, 1941.7, 1, -1)}${mark(892.9, 1941.7, -1, -1)}</svg>`;
  const proofPng = await sharp(canvas, { raw: { width: W, height: H, channels: 3 } }).resize(pw, ph, { fit: 'fill' }).composite([{ input: Buffer.from(svg) }]).png({ compressionLevel: 9 }).toBuffer();

  return { printPdf, diecutEps, proofPng, window, windowMm, windowNodes: poly.length, nameScale, layout: FLAT ? 'flat' : 'transparent' };
  }
}
