/**
 * A cut line that follows the customer's own drawing (a clear or one-colour background), with an even border around it. Pure, so the product page
 * draws with it the line that is approved, and the server makes the same line for a file sent without the product page.
 */
import type { P, Pixels } from './cardDesign.ts';

export const TRACE_BORDER = 2;       // mm between the drawing and the cut
export const TRACE_PX = 400;         // the longest side of the copy that is read
export type Trace = { points: P[]; box: { x: number; y: number; w: number; h: number } };   // mm: the outline and the picture's place, inside a card of w x h

/** Exact distance (px) from every pixel to the nearest pixel where `on` is 1. */
export function distance(on: Uint8Array, w: number, h: number): Float32Array {
  const INF = 1e12, f = new Float64Array(w * h); for (let i = 0; i < f.length; i++) f[i] = on[i] ? 0 : INF;
  const n = Math.max(w, h), g = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  const line = (at: number, step: number, len: number) => {
    for (let q = 0; q < len; q++) g[q] = f[at + q * step];
    let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
    for (let q = 1; q < len; q++) {
      let s = (g[q] + q * q - g[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]);
      while (s <= z[k]) { k--; s = (g[q] + q * q - g[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]); }
      k++; v[k] = q; z[k] = s; z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < len; q++) { while (z[k + 1] < q) k++; f[at + q * step] = (q - v[k]) ** 2 + g[v[k]]; }
  };
  for (let x = 0; x < w; x++) line(x, w, h);
  for (let y = 0; y < h; y++) line(y * w, 1, w);
  return Float32Array.from(f, Math.sqrt);
}

/** Closed outlines where the field crosses zero (positive inside), as smooth points. */
export function outlines(f: Float32Array, w: number, h: number): P[][] {
  const next = new Map<number, [number, P]>(), id = (x: number, y: number, vertical: boolean) => (y * w + x) * 2 + (vertical ? 1 : 0);
  const cross = (a: number, b: number) => a / (a - b);
  for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const a = f[y * w + x], b = f[y * w + x + 1], c = f[(y + 1) * w + x + 1], d = f[(y + 1) * w + x];
    const k = (a > 0 ? 8 : 0) | (b > 0 ? 4 : 0) | (c > 0 ? 2 : 0) | (d > 0 ? 1 : 0); if (!k || k === 15) continue;
    const T: [number, P] = [id(x, y, false), [x + cross(a, b), y]], R: [number, P] = [id(x + 1, y, true), [x + 1, y + cross(b, c)]], B: [number, P] = [id(x, y + 1, false), [x + cross(d, c), y + 1]], L: [number, P] = [id(x, y, true), [x, y + cross(a, d)]];
    const go = (from: [number, P], to: [number, P]) => next.set(from[0], [to[0], from[1]]);   // the inside stays on the right hand
    switch (k) {
      case 8: go(L, T); break; case 4: go(T, R); break; case 2: go(R, B); break; case 1: go(B, L); break;
      case 12: go(L, R); break; case 6: go(T, B); break; case 3: go(R, L); break; case 9: go(B, T); break;
      case 14: go(L, B); break; case 7: go(T, L); break; case 11: go(R, T); break; case 13: go(B, R); break;
      case 10: go(L, T); go(R, B); break; case 5: go(T, R); go(B, L); break;
    }
  }
  const out: P[][] = [];
  while (next.size) {
    const start = next.keys().next().value as number, pts: P[] = []; let at: number | undefined = start;
    while (at !== undefined) { const n: [number, P] | undefined = next.get(at); if (!n) break; next.delete(at); pts.push(n[1]); at = n[0]; }
    if (pts.length > 7) out.push(pts);
  }
  return out;
}
export const area = (p: P[]) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;

/** Fewer points, never more than `eps` off the line. */
export function simplify(p: P[], eps: number): P[] {
  const keep = new Uint8Array(p.length), half = Math.floor(p.length / 2); keep[0] = keep[half] = 1;
  const walk = (a: number, b: number) => {
    const A = p[a], B = p[b % p.length], dx = B[0] - A[0], dy = B[1] - A[1], len = Math.hypot(dx, dy) || 1e-9; let far = 0, at = -1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((p[i][0] - A[0]) * dy - (p[i][1] - A[1]) * dx) / len; if (d > far) { far = d; at = i; } }
    if (at >= 0 && far > eps) { keep[at] = 1; walk(a, at); walk(at, b); }
  };
  walk(0, half); walk(half, p.length);
  return p.filter((_, i) => keep[i]);
}

/** Averages each point with its neighbours where that hardly moves it: the steps of the pixels go, real corners stay. */
export function evened(p: P[], reach = 4, most = 0.75): P[] {
  const n = p.length; if (n < 4 * reach) return p;
  return p.map((q, i) => { let x = 0, y = 0; for (let k = -reach; k <= reach; k++) { const a = p[(i + k + n) % n]; x += a[0]; y += a[1]; } x /= 2 * reach + 1; y /= 2 * reach + 1; return Math.hypot(x - q[0], y - q[1]) <= most ? [x, y] : q; });
}

/** Null when there is nothing to follow: no clear background, an empty picture, or pieces too far apart to stay in one card. */
export function traceDesign(px: Pixels, w: number, h: number, border = TRACE_BORDER, opt: { /** mm: gaps up to this wide are closed; the smallest that leaves one piece is used */ gaps?: number[]; /** mm: how far the line may leave the drawing to have fewer points */ eps?: number; /** take the pixel steps out of the line; corners stay */ even?: boolean } = {}): Trace | null {
  const { data: d, w: iw, h: ih } = px, on = (i: number) => d[i * 4 + 3] > 128;
  let x0 = iw, y0 = ih, x1 = -1, y1 = -1, n = 0;
  for (let y = 0; y < ih; y++) for (let x = 0; x < iw; x++) if (on(y * iw + x)) { n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (n < 30 || n > iw * ih * 0.97 || w <= 3 * border || h <= 3 * border) return null;
  const s = Math.max((x1 - x0 + 1) / (w - 2 * border), (y1 - y0 + 1) / (h - 2 * border)), r = border * s;   // px in one mm
  for (const gap of opt.gaps ?? [2, 4, 8, 14].map(j => border * j)) {   // close neighbouring parts (letters, dots) into one card, a little more each time
    const c = gap * s, pad = Math.ceil(c) + 3, W = x1 - x0 + 1 + 2 * pad, H = y1 - y0 + 1 + 2 * pad, art = new Uint8Array(W * H);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (on(y * iw + x)) art[(y - y0 + pad) * W + x - x0 + pad] = 1;
    const grown = distance(art, W, H), outside = new Uint8Array(W * H); for (let i = 0; i < outside.length; i++) outside[i] = grown[i] > c ? 1 : 0;
    const field = distance(outside, W, H); for (let i = 0; i < field.length; i++) field[i] -= c - r;
    const rings = outlines(field, W, H).map(p => ({ p, a: area(p) })).sort((a, b) => Math.abs(b.a) - Math.abs(a.a)); if (!rings.length) return null;
    const main = rings[0], parts = rings.filter(q => Math.sign(q.a) === Math.sign(main.a)); if (parts.length > 1) continue;   // the opposite direction is a hole: left uncut
    const xs = main.p.map(q => q[0]), ys = main.p.map(q => q[1]), lo = (v: number[]) => v.reduce((a, b) => Math.min(a, b)), hi = (v: number[]) => v.reduce((a, b) => Math.max(a, b));
    const cx = (lo(xs) + hi(xs)) / 2, cy = (lo(ys) + hi(ys)) / 2, at = ([x, y]: P): P => [(x - cx) / s + w / 2, (y - cy) / s + h / 2];
    const o = at([pad - x0 - 0.5, pad - y0 - 0.5]);
    return { points: simplify(opt.even ? evened(main.p) : main.p, (opt.eps ?? 0.06) * s).map(q => at(q).map(v => Math.round(v * 100) / 100) as P), box: { x: o[0], y: o[1], w: iw / s, h: ih / s } };
  }
  return null;
}
