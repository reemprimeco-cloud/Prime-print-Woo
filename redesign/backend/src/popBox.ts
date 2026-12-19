/**
 * POP figure-box imposition. Takes the customer's flat layout picture (left side | front with a transparent window | right side | back card,
 * lids above and below the front) and puts it on Prime's fixed POP die (330 x 700 mm sheet):
 *   - print PDF: CMYK art at 300 DPI + corner registration marks, no cut lines
 *   - die-cut EPS: cut, crease, window and marks only, same page size so it registers on the print
 *   - proof PNG: the art with the die drawn on it, for a person to check before production
 * Only the window changes per design: it is traced from the transparent hole, 2.5 mm away from the art.
 * This follows the shop's own POP procedure step for step; the die geometry and the placement rules are theirs.
 */
import { deflate } from 'node:zlib';
import { promisify } from 'node:util';
import { POP_CUT_OPS, POP_MARK_OPS, POP_EPS_PROLOG } from './data/popDie.ts';
import { rgbToCmyk } from './iccCmyk.ts';

const zip = promisify(deflate);
export class PopError extends Error { code: string; constructor(code: string, message: string) { super(message); this.code = code; } }
export type PopWindow = 'traced' | 'plain';
export type PopResult = { printPdf: Buffer; diecutEps: Buffer; proofPng: Buffer; window: PopWindow; windowMm: [number, number]; windowNodes: number; nameScale: number };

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
/** The second POP model: a plain window (rounded rectangle), from the shop's own die. Top-down points: left, top, right, bottom, corner radius. */
const PLAIN = { l: 358.686, t: 628.748, r: 811.045, b: 909.029, rad: 7.804 };
function plainWindowOps(): string {
  const { l, t, r, b, rad } = PLAIN, k = rad * 0.5523, y = (v: number) => (PH - v).toFixed(3), x = (v: number) => v.toFixed(3);
  return [`${x(r - rad)} ${y(b)} m`, `${x(l + rad)} ${y(b)} l`, `${x(l + rad - k)} ${y(b)} ${x(l)} ${y(b - rad + k)} ${x(l)} ${y(b - rad)} c`, `${x(l)} ${y(t + rad)} l`,
    `${x(l)} ${y(t + rad - k)} ${x(l + rad - k)} ${y(t)} ${x(l + rad)} ${y(t)} c`, `${x(r - rad)} ${y(t)} l`, `${x(r - rad + k)} ${y(t)} ${x(r)} ${y(t + rad - k)} ${x(r)} ${y(t + rad)} c`, `${x(r)} ${y(b - rad)} l`,
    `${x(r)} ${y(b - rad + k)} ${x(r - rad + k)} ${y(b)} ${x(r - rad)} ${y(b)} c`, 'h', 'S'].join('\n');
}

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
/** Closed-curve simplification (Douglas-Peucker), tolerance in pixels. */
function simplify(pts: [number, number][], eps: number): [number, number][] {
  if (pts.length < 4) return pts;
  let far = 0, fd = -1; for (let i = 1; i < pts.length; i++) { const d = (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2; if (d > fd) { fd = d; far = i; } }
  const keep = new Uint8Array(pts.length); keep[0] = 1; keep[far] = 1;
  const run = (a: number, b: number) => {           // b may be pts.length (= back at 0)
    const todo: [number, number][] = [[a, b]];
    while (todo.length) {
      const [i, j] = todo.pop()!; const A = pts[i], Bp = pts[j % pts.length]; const dx = Bp[0] - A[0], dy = Bp[1] - A[1], len = Math.hypot(dx, dy) || 1;
      let m = -1, md = eps;
      for (let q = i + 1; q < j; q++) { const d = Math.abs((pts[q][0] - A[0]) * dy - (pts[q][1] - A[1]) * dx) / len; if (d > md) { md = d; m = q; } }
      if (m >= 0) { keep[m] = 1; todo.push([i, m], [m, j]); }
    }
  };
  run(0, far); run(far, pts.length);
  return pts.filter((_, i) => keep[i]);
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

export async function makePopBox(source: Buffer, o: { icc: Buffer; name: string; window?: PopWindow | 'auto' }): Promise<PopResult> {
  const sharp = (await import('sharp')).default;        // loaded on demand only
  const meta = await sharp(source, { limitInputPixels: MAX_SOURCE_PIXELS, failOn: 'error' }).metadata().catch(() => null);
  if (!meta?.width || !meta.height) throw new PopError('UNREADABLE', 'The picture could not be read');
  if (!meta.hasAlpha) throw new PopError('NO_WINDOW', 'The layout needs a transparent background and a transparent window (PNG)');
  const src = await sharp(source, { limitInputPixels: MAX_SOURCE_PIXELS }).rotate().toColourspace('srgb').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const sw = src.info.width, sh = src.info.height, px = src.data;
  // transparent = no ink (white); "content" = something that is neither transparent nor near-white
  const alpha = new Uint8Array(sw * sh), content = new Uint8Array(sw * sh), rgb = Buffer.alloc(sw * sh * 3);
  for (let i = 0, s = 0, d = 0; i < alpha.length; i++, s += 4, d += 3) {
    const a = px[s + 3] > 128; alpha[i] = a ? 1 : 0;
    const r = a ? px[s] : 255, g = a ? px[s + 1] : 255, b = a ? px[s + 2] : 255; rgb[d] = r; rgb[d + 1] = g; rgb[d + 2] = b;
    content[i] = a && Math.min(r, g, b) <= 247 ? 1 : 0;
  }
  const rowMean = (y: number, x0: number, x1: number) => { let n = 0; for (let x = x0; x < x1; x++) n += content[y * sw + x]; return n / Math.max(1, x1 - x0); };
  const colMean = (x: number, y0: number, y1: number) => { let n = 0; for (let y = y0; y < y1; y++) n += content[y * sw + x]; return n / Math.max(1, y1 - y0); };
  const fail = () => new PopError('PANELS', 'The panels could not be found: the layout needs clear gaps between the left side, front, right side and back card, with the lids above and below the front');
  // ── find the panels ──
  const rows = merge(spans(Array.from({ length: sh }, (_, y) => rowMean(y, 0, sw) > 0.30), 30), 60);
  if (!rows.length) throw fail();
  const [my0, my1] = rows.reduce((a, b) => (b[1] - b[0] > a[1] - a[0] ? b : a));
  const colspans = (y0: number, y1: number) => merge(spans(Array.from({ length: sw }, (_, x) => colMean(x, Math.max(0, y0), Math.min(sh, y1)) > 0.03), 3), 60).filter(c => c[1] - c[0] > 600);
  const c1 = colspans(my0 + 30, my0 + 230), c2 = colspans(my1 - 230, my1 - 30);
  const cols: Span[] = c1.length === c2.length ? c1.map((p, i) => [Math.max(p[0], c2[i][0]), Math.min(p[1], c2[i][1])]) : c1;
  if (cols.length < 3) throw fail();
  const [lx0, lx1] = cols[0], [fx0, fx1] = cols[1], [cx0, cx1] = cols[cols.length - 1];
  const vs = merge(spans(Array.from({ length: sh }, (_, y) => rowMean(y, fx0 + 50, fx1 - 50) > 0.03), 3), 40).filter(c => c[1] - c[0] > 400);
  const tops = vs.filter(s => s[1] < my0), bots = vs.filter(s => s[0] > my1);
  if (!tops.length || !bots.length) throw fail();
  const [ty0, ty1] = tops[tops.length - 1], [by0, by1] = bots[0];

  // ── helpers on RGB blocks ──
  type Img = { data: Buffer; w: number; h: number };
  const crop = (x0: number, y0: number, x1: number, y1: number): Img => {       // exclusive ends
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
  const place = async (im: Img, x0: number, y0: number, x1: number, y1: number, bleed: [number, number, number, number] = [B, B, B, B]) => blit(await resize(im, P(x1) - P(x0), P(y1) - P(y0)), P(x0), P(y0), bleed);
  const sx = (fx1 - fx0 + 1) / (XR - XF);                  // source pixels per point (front width)

  // back card (glue tabs take the edge colour)
  await place(crop(cx0, my0, cx1 + 1, my1 + 1), ...CARD, [B, B, P(40) + B, P(40) + B]);
  // lids: the art sits on the fold, the flat background colour runs on to the tuck
  const top = crop(fx0, ty0, fx1 + 1, ty1 + 1), ya = YT - (ty1 - ty0 + 1) / sx;
  await place(top, XF, ya, XR, YT, [0, 0, B, B]); fill(P(TUCK_T) - P(70), P(ya), P(XF) - B, P(XR) + B, median(top, 0, 10));
  const bot = crop(fx0, by0, fx1 + 1, by1 + 1), yb = YB + (by1 - by0 + 1) / sx;
  await place(bot, XF, YB, XR, yb, [0, 0, B, B]); fill(P(yb), P(TUCK_B) + P(70), P(XF) - B, P(XR) + B, median(bot, bot.h - 10, bot.h));
  // left side + dust flaps
  const left = crop(lx0, my0, lx1 + 1, my1 + 1); await place(left, X0, YT, XF, YB);
  fill(P(YT) - P(75), P(YT) - B, P(X0), P(XF), median(left, 0, 15)); fill(P(YB) + B, P(YB) + P(75), P(X0), P(XF), median(left, left.h - 15, left.h));

  // ── right side: white; each element keeps the front's scale; the name column is centred between the window and the cut edge ──
  const SAFE = 3 * MM, R0 = Math.max(0, my0 - 250), R1 = Math.min(sh, my1 + 1), rw = cx0 - (fx1 + 1), rh = R1 - R0;
  if (rw < 10) throw fail();
  const rc = new Uint8Array(rw * rh); for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) rc[y * rw + x] = content[(R0 + y) * sw + fx1 + 1 + x];
  // grow by 25 px (city-block distance) so the letters of one word join into one element
  const dist = new Int32Array(rw * rh).fill(1 << 20);
  for (let i = 0; i < rc.length; i++) if (rc[i]) dist[i] = 0;
  for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) { const i = y * rw + x; if (x && dist[i - 1] + 1 < dist[i]) dist[i] = dist[i - 1] + 1; if (y && dist[i - rw] + 1 < dist[i]) dist[i] = dist[i - rw] + 1; }
  for (let y = rh - 1; y >= 0; y--) for (let x = rw - 1; x >= 0; x--) { const i = y * rw + x; if (x < rw - 1 && dist[i + 1] + 1 < dist[i]) dist[i] = dist[i + 1] + 1; if (y < rh - 1 && dist[i + rw] + 1 < dist[i]) dist[i] = dist[i + rw] + 1; }
  const grown = new Uint8Array(rc.length); for (let i = 0; i < rc.length; i++) grown[i] = dist[i] <= 25 ? 1 : 0;
  const groups = label(grown, rw, rh);
  type Obj = { y0: number; y1: number; x0: number; x1: number };                 // exclusive ends
  const boxes: (Obj | null)[] = Array.from({ length: groups.n }, () => null);
  for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) { const i = y * rw + x; if (!rc[i]) continue; const k = groups.lab[i] - 1, b = boxes[k]; if (!b) boxes[k] = { y0: y, y1: y + 1, x0: x, x1: x + 1 }; else { if (y < b.y0) b.y0 = y; if (y + 1 > b.y1) b.y1 = y + 1; if (x < b.x0) b.x0 = x; if (x + 1 > b.x1) b.x1 = x + 1; } }
  const objs = (boxes.filter(Boolean) as Obj[]).filter(b => (b.y1 - b.y0) * (b.x1 - b.x0) >= 400);
  const rpw = P(X1) - P(XR), rph = P(YB) - P(YT), sPx = K / sx;
  const right: Img = { data: Buffer.alloc(rpw * rph * 3, 255), w: rpw, h: rph };
  let nameScale = 1;
  if (objs.length) {
    const put = async (b: Obj, cx: number, cy: number, sc = 1) => {
      const c = crop(fx1 + 1 + b.x0, R0 + b.y0, fx1 + 1 + b.x1, R0 + b.y1);
      const w = Math.max(1, Math.trunc(c.w * sPx * sc)), h = Math.max(1, Math.trunc(c.h * sPx * sc)), r = await resize(c, w, h);
      const x0 = Math.min(Math.max(Math.trunc(cx - w / 2), 0), rpw - w), y0 = Math.min(Math.max(Math.trunc(cy - h / 2), 0), rph - h);
      for (let y = 0; y < h; y++) { const dy = y0 + y; if (dy < 0 || dy >= rph) continue; for (let x = 0; x < w; x++) { const dx = x0 + x; if (dx < 0 || dx >= rpw) continue; for (let ch = 0; ch < 3; ch++) { const d = (dy * rpw + dx) * 3 + ch, v = r.data[(y * w + x) * 3 + ch]; if (v < right.data[d]) right.data[d] = v; } } }
    };
    // the name column: the right-most element and everything that overlaps it sideways (letters + number badge)
    const rm = objs.reduce((a, b) => (b.x1 > a.x1 ? b : a));
    const col = objs.filter(b => b.x1 > rm.x0 && b.x0 < rm.x1);
    const gx0 = Math.min(...col.map(b => b.x0)), gx1 = Math.max(...col.map(b => b.x1)), gy0 = Math.min(...col.map(b => b.y0)), gy1 = Math.max(...col.map(b => b.y1));
    const NAME_SAFE = 5 / 25.4 * 72, sL = WIN_R + 5.7, sR = X1 - NAME_SAFE;
    nameScale = Math.min(1, (sR - sL) * K / ((gx1 - gx0) * sPx), (rph - 2 * NAME_SAFE * K) / ((gy1 - gy0) * sPx));
    const gcx = (gx0 + gx1) / 2 * sPx, gcy = (R0 + (gy0 + gy1) / 2 - my0) * sPx;
    const tcx = P((sL + sR) / 2) - P(XR), half = (gy1 - gy0) * sPx * nameScale / 2, tcy = Math.min(Math.max(gcy, NAME_SAFE * K + half), rph - NAME_SAFE * K - half);
    for (const b of objs) {
      let cy = (R0 + (b.y0 + b.y1) / 2 - my0) * sPx; const cx = (b.x0 + b.x1) / 2 * sPx, hh = (b.y1 - b.y0) * sPx;
      if (col.includes(b)) { await put(b, tcx + (cx - gcx) * nameScale, tcy + (cy - gcy) * nameScale, nameScale); continue; }
      if (cy - hh / 2 < SAFE && cy + hh / 2 < rph - 2) cy += SAFE - (cy - hh / 2);   // an element crossing the top fold is pushed inside
      await put(b, cx, cy);
    }
  }
  fill(P(YT) - B, P(YB) + B, P(XR), P(X1) + B, [255, 255, 255]); blit(right, P(XR), P(YT), [0, 0, 0, 0]);
  // front last
  await place(crop(fx0, my0, fx1 + 1, my1 + 1), XF, YT, XR, YB, [0, 0, 0, 0]);

  // ── window: follows the transparent hole, 2.5 mm away from the art, inside the die's fixed limits ──
  const hw0 = cx0 - fx0, hh0 = my1 - my0 + 1, clear = new Uint8Array(hw0 * hh0);
  for (let y = 0; y < hh0; y++) for (let x = 0; x < hw0; x++) clear[y * hw0 + x] = alpha[(my0 + y) * sw + fx0 + x] ? 0 : 1;
  const holes = label(clear, hw0, hh0);
  if (!holes.n) throw new PopError('NO_WINDOW', 'The front has no transparent window');
  const sizes = new Int32Array(holes.n + 1); for (let i = 0; i < holes.lab.length; i++) sizes[holes.lab[i]]++;
  let big = 1; for (let k = 2; k <= holes.n; k++) if (sizes[k] > sizes[big]) big = k;
  const holeSrc = Buffer.alloc(hw0 * hh0); for (let i = 0; i < holeSrc.length; i++) holeSrc[i] = holes.lab[i] === big ? 255 : 0;
  const hw = Math.round(hw0 / sx * K), hh = P(YB) - P(YT);
  const holeBig = await sharp(holeSrc, { raw: { width: hw0, height: hh0, channels: 1 } }).resize(hw, hh, { fit: 'fill', kernel: 'linear' }).raw().toBuffer({ resolveWithObject: true });
  const hc = holeBig.info.channels;
  // work on the window area only (padded), not the whole sheet
  const PAD = 90, ax = P(XF) - PAD, ay = P(YT) - PAD, aw = Math.min(W, P(XF) + hw) - P(XF) + 2 * PAD, ah = hh + 2 * PAD;
  let wm = new Uint8Array(aw * ah);
  for (let y = 0; y < hh; y++) for (let x = 0; x < aw - 2 * PAD; x++) wm[(y + PAD) * aw + x + PAD] = holeBig.data[(y * hw + x) * hc] > 127 ? 1 : 0;
  const R = (mm: number) => Math.round(mm * MM);
  wm = erode(wm, aw, ah, R(WIN_OFFSET_MM));
  wm = dilate(erode(wm, aw, ah, R(1.5)), aw, ah, R(1.5));          // open: no slivers
  wm = erode(dilate(wm, aw, ah, R(1.5)), aw, ah, R(1.5));          // close: no tight notches
  const ly0 = P(WIN_T) - ay, ly1 = P(WIN_B) - ay, lx0w = P(XF) + Math.round(4 * MM) - ax, lx1w = P(WIN_R) - ax;
  for (let y = 0; y < ah; y++) for (let x = 0; x < aw; x++) if (y < ly0 || y >= ly1 || x < lx0w || x >= lx1w) wm[y * aw + x] = 0;
  const traced = traceLargest(wm, aw, ah);
  if (!traced || traced.pts.length < 8) throw new PopError('NO_WINDOW', 'The window is too small to cut once it is kept 2.5 mm away from the art');
  // A hole that is a plain rectangle gets the die's plain window (second POP model); a hole shaped around the bubble / head is followed.
  const bw = traced.box[2] - traced.box[0] + 1, bh = traced.box[3] - traced.box[1] + 1;
  // Judged on the front panel only (the right side is blank, so the hole always runs on into it).
  const fr = P(XR) - ax; let fa = 0, fx0w = aw, fx1w = -1, fy0w = ah, fy1w = -1;
  for (let y = 0; y < ah; y++) for (let x = 0; x < Math.min(aw, fr); x++) if (wm[y * aw + x]) { fa++; if (x < fx0w) fx0w = x; if (x > fx1w) fx1w = x; if (y < fy0w) fy0w = y; if (y > fy1w) fy1w = y; }
  const rectangular = fa > 0 && fa / ((fx1w - fx0w + 1) * (fy1w - fy0w + 1)) >= 0.97;
  const window: PopWindow = o.window && o.window !== 'auto' ? o.window : rectangular ? 'plain' : 'traced';
  const poly = window === 'traced' ? simplify(traced.pts, 0.12 * MM).map(([x, y]) => [x + ax, y + ay] as [number, number]) : [];
  const winOps = `${GREY}\n1 w\n` + (window === 'plain' ? plainWindowOps() : poly.map(([x, y], i) => `${(x / K).toFixed(3)} ${(PH - y / K).toFixed(3)} ${i === 0 ? 'm' : 'l'}`).join('\n') + '\nh\nS');
  const cutOps = POP_CUT_OPS.slice(0, POP_CUT_OPS.indexOf(GREY)) + winOps;
  const windowMm: [number, number] = window === 'plain' ? [(PLAIN.r - PLAIN.l) / 72 * 25.4, (PLAIN.b - PLAIN.t) / 72 * 25.4] : [bw / MM, bh / MM];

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

  return { printPdf, diecutEps, proofPng, window, windowMm, windowNodes: poly.length, nameScale };
}
