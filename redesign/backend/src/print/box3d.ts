/**
 * A picture of a finished box from any side, drawn from its real measures. The light is worked out once for each pose (sky, one soft lamp, and
 * light thrown back by the paper and the table), then the customer's print is laid on it, so turning the box or changing the design stays quick.
 * Pure: the product page and the proof the staff see are the same picture.
 */
import type { BoxModel, BoxTurn } from './box.ts';
import { toRgb, type Pixels } from './cardDesign.ts';

type V = [number, number, number];
const add = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a: V): V => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
type Paint = 'print' | 'tray' | 'paper' | 'seam' | 'ribbon';
/** A flat piece of paper: a corner, two directions, its outline in mm along them, and which way its printed side looks. `sheet`: where it is on the sheet: x, y, which way x runs, and -1 when y runs up. */
type Face = { o: V; u: V; v: V; n: V; poly: [number, number][]; w: number; h: number; out: Paint; in: Paint; sheet?: [number, number, number, number?]; /** or any place on the sheet: x = m0 a + m2 b + m4, y = m1 a + m3 b + m5 */ map?: number[]; /** which half of which side it is */ part?: string; /** the hand hole */ hole?: [number, number, number, number]; /** a piece of a curved side: where the light is read for each corner, so the pieces run into each other, and the light over it: t0 a + t1 b + t2 */ lit?: { p: V; n: V }[]; tone?: [number, number, number]; thin?: boolean; /** a bent piece: how it looks at its two ends, so the bend reads as one curve */ bend?: [V, V]; light?: { nu: number; nv: number; out: Float32Array; in: Float32Array } };
export type BoxPose = 'open' | 'closed' | 'back';
export type BoxView = { pose: BoxPose; turn: BoxTurn; /** degrees round the box from its front, and above the table */ az: number; el: number };
/** The ready views: open, both narrow sides, and the back. Where the sides are depends on how the design reads. */
export const BOX_LOOKS = ['open', 'front', 'side1', 'side2', 'back'] as const;
export type BoxLook = typeof BOX_LOOKS[number];
export const looksOf = (M: BoxModel): BoxLook[] => (M.stands ? ['front', 'side1', 'side2', 'back'] : [...BOX_LOOKS]);
export function boxLook(look: BoxLook, turn: BoxTurn, stands?: BoxModel['stands']): BoxView {
  if (stands) return { pose: look === 'back' ? 'back' : 'closed', turn: 1, az: look === 'side1' ? -68 : look === 'side2' ? 68 : look === 'back' ? 154 : -26, el: stands === 'bag' ? 13 : look === 'front' || look === 'open' ? 33 : 24 };
  const v = (pose: BoxPose, az: number, el: number): BoxView => ({ pose, turn, az, el });
  return look === 'open' ? v('open', -24, 47) : look === 'front' ? v('closed', -30, 40) : look === 'back' ? v('back', -24, 47) : v('closed', (look === 'side1' ? -14 : 166) + (turn ? (look === 'side1' ? -76 : -76) : 0), 15);
}

const rect = (w: number, h: number): [number, number][] => [[0, 0], [w, 0], [w, h], [0, h]];
/** How far the tray is pulled out, and towards which end: to the right of the design, or below it. */
const slideOf = (M: BoxModel, pose: BoxPose, turn: BoxTurn) => (pose !== 'open' ? 0 : (turn === 0 && M.up === -1 ? -1 : 1) * (M.b * 0.42 + 9.5));
/** The plane through three corners with a value at each: m a + w b + c. */
function plane([[a1, b1], [a2, b2], [a3, b3]]: [number, number][], [p, q, s]: number[]): [number, number, number] {
  const det = (a2 - a1) * (b3 - b1) - (a3 - a1) * (b2 - b1), m = ((q - p) * (b3 - b1) - (s - p) * (b2 - b1)) / det, w = ((s - p) * (a2 - a1) - (q - p) * (a3 - a1)) / det; return [m, w, p - m * a1 - w * b1];
}
/** The bag as it stands closed, its front and back leaning together with the sides folded in, or the cube. The front looks towards -Y. */
function standing(M: BoxModel, N = 12): Face[] {
  const f: Face[] = [], { a: A, b: B, h: H, front: FR, back: BK, left: LF, right: RT } = M, X: V = [1, 0, 0], XX: V = [-1, 0, 0], D: V = [0, 0, -1];
  const put = (o: V, u: V, v: V, n: V, w: number, h: number, sheet?: Face['sheet'], x: Partial<Face> = {}) => f.push({ o, u, v, n, w, h, poly: rect(w, h), out: sheet ? 'print' : 'paper', in: 'paper', sheet, ...x });
  if (M.stands === 'cube') {
    const T = H + .2; put([0, 0, H], X, D, [0, -1, 0], A, H, [FR.x, FR.y, 1]); put([A, B, H], XX, D, [0, 1, 0], A, H, [BK.x, BK.y, 1]);
    put([0, B, H], [0, -1, 0], D, XX, B, H, [LF.x, LF.y, 1]); put([A, 0, H], [0, 1, 0], D, X, B, H, [RT.x, RT.y, 1]);
    put([0, 0, T], X, [0, 1, 0], [0, 0, 1], A, B, [M.lid!.x + M.lid!.w, M.lid!.y, -1]); put([0, 0, .3], X, [0, 1, 0], [0, 0, 1], A, B); return f;
  }
  const half = B / 2, z = Math.sqrt(H * H - half * half), cy = half / H, cz = z / H, hole = M.hole, flap = 42.6;
  put([0, half - .03, z], X, [0, -cy, -cz], [0, -cz, cy], A, H, [FR.x, FR.y, 1], { hole }); put([A, half + .03, z], XX, [0, cy, -cz], [0, cz, cy], A, H, [BK.x, BK.y, 1], { hole });
  put([A, half + .6, z + .3], XX, [0, cy, -cz], [0, cz, cy], A, flap, [FR.x + A, 63.6, -1, -1], { hole });   // the flap of the front, folded over the back
  put([0, half - .4, z + .35], X, [0, 1, 0], [0, 0, 1], A, 1, [FR.x, 63.6, 1]); put([0, 0, .3], X, [0, 1, 0], [0, 0, 1], A, B);
  // each side bends in along its fold, more and more towards the top. Small pieces, but the light runs smoothly over them, so only the fold itself shows
  const at = N === 2 ? [0, 60, H] : Array.from({ length: N + 1 }, (_, i) => H * i / N), deep = (s: number) => { const t = Math.max(0, (s - 40) / (H - 40)); return half * t * t * (3 - 2 * t) * .55 + half * .45 * Math.pow(t, 1.5); };
  for (const [x, dir, R, near] of [[0, 1, LF, 1], [A, -1, RT, -1]] as const) for (const k of [-1, 1]) {   // k: -1 the half next to the front, 1 the half next to the back
    const p = (s: number, j: number): V => [x + dir * deep(s) * (1 - j), half + k * j * Math.max(0, half - half * s / H), z * s / H], q = (s: number, j: number) => [R.x + R.w / 2 - k * j * near * R.w / 2, R.y + H - s] as const;   // j: 0 the fold, 1 the outer edge
    const look = (s: number, j: number) => { const a = Math.max(0, s - 6), b = Math.min(H, s + 6), m = Math.min(s, H - 14), across = add(p(m, 1), p(m, 0), -1), along = add(p(b, .5), p(a, .5), -1), c = unit(cross(across, along)), n: V = c[0] * -dir < 0 ? [-c[0], -c[1], -c[2]] : c, t = Math.min(H - 5, Math.max(5, s)); return { p: add(p(t, .12 + .76 * j), n, .5), n }; };
    for (let i = 0; i < N; i++) for (const t of [[[at[i], 1], [at[i], 0], [at[i + 1], 0]], [[at[i], 1], [at[i + 1], 0], [at[i + 1], 1]]]) {
      const [P, Q, S] = t.map(([s, j]) => p(s, j)), [ps, qs, ss] = t.map(([s, j]) => q(s, j)), e = add(Q, P, -1), g = add(S, P, -1), c = cross(e, g); if (Math.hypot(...c) < 1e-3) continue;
      let n = unit(c); if (dot(n, look(t[0][0], .5).n) < 0) n = [-n[0], -n[1], -n[2]]; const u = unit(e), v = cross(n, u), ab = [P, Q, S].map(w => [dot(add(w, P, -1), u), dot(add(w, P, -1), v)] as [number, number]), a0 = Math.min(...ab.map(w => w[0])), b0 = Math.min(...ab.map(w => w[1])), poly = ab.map(([a, b]) => [a - a0, b - b0] as [number, number]);
      const fx = plane(poly, [ps[0], qs[0], ss[0]]), fy = plane(poly, [ps[1], qs[1], ss[1]]);
      f.push({ o: add(add(P, u, a0), v, b0), u, v, n, w: Math.max(...poly.map(w => w[0])), h: Math.max(...poly.map(w => w[1])), poly, out: 'print', in: 'print', map: [fx[0], fy[0], fx[1], fy[1], fx[2], fy[2]], lit: t.map(([s, j]) => look(s, j)), part: `${dir}${k}` });
    }
  }
  return f;
}
const inHole = (h: [number, number, number, number], a: number, b: number) => { const x = Math.max(0, Math.abs(a - h[0]) - (h[2] - h[3])), y = b - h[1]; return x * x + y * y < h[3] * h[3]; };
const placeOf = (f: Face, a: number, b: number): [number, number] => (f.map ? [f.map[0] * a + f.map[2] * b + f.map[4], f.map[1] * a + f.map[3] * b + f.map[5]] : [f.sheet![0] + f.sheet![2] * a, f.sheet![1] + (f.sheet![3] ?? 1) * b]);
function build(M: BoxModel, pose: BoxPose, turn: BoxTurn): Face[] {
  if (M.stands) return standing(M);
  const f: Face[] = [], { a: A, b: B, h: H, ta: L, tb: K, wall, rim, front: FRONT, back: BACK } = M, slide = slideOf(M, pose, turn);
  const put = (o: V, u: V, v: V, n: V, w: number, h: number, out: Paint, back: Paint, x: Partial<Face> = {}) => f.push({ o, u, v, n, w, h, poly: rect(w, h), out, in: back, ...x });
  const X: V = [1, 0, 0], S: V = [0, -1, 0], D: V = [0, 0, -1], U: V = [0, 0, 1], N: V = [0, 1, 0], XX: V = [-1, 0, 0];   // the sheet's y runs towards -Y
  put([0, 0, H], X, S, U, A, B, 'print', 'paper', { sheet: [FRONT.x, FRONT.y, 1] });
  put([0, 0, H], D, S, XX, H, B, 'print', 'paper', { sheet: [FRONT.x, FRONT.y, -1] });
  put([A, 0, H], D, S, X, H, B, 'print', 'paper', { sheet: [FRONT.x + FRONT.w, FRONT.y, 1] });
  put([0, 0, 0], X, S, D, A, B, 'print', 'paper', { sheet: [BACK.x + BACK.w, FRONT.y, -1] });
  if (M.closed) put([0, 0, H], X, D, N, A, H, 'print', 'paper', { sheet: [FRONT.x, FRONT.y, 1, -1] });   // the flap of the front closes the far end
  for (const [y, n] of [[0.02, N], [-B - 0.02, S]] as const) {
    if (M.closed && y > 0) continue;   // the cut edge of the card
    put([0, y, H], X, D, n, A, 0.55, 'paper', 'paper', { thin: true }); put([0, y, 0.55], X, D, n, A, 0.55, 'paper', 'paper', { thin: true });
    put([0, y, H], X, D, n, 0.55, H, 'paper', 'paper', { thin: true }); put([A - 0.55, y, H], X, D, n, 0.55, H, 'paper', 'paper', { thin: true });
  }
  const x = (A - L) / 2, y = -(B - K) / 2 - slide, z = 0.6, t = z + wall, i = L - 2 * rim, i2 = K - 2 * rim;
  put([x, y, t], X, D, N, L, wall, 'tray', 'paper'); put([x, y - K, t], X, D, S, L, wall, 'tray', 'paper');
  put([x, y, t], S, D, XX, K, wall, 'tray', 'paper'); put([x + L, y, t], S, D, X, K, wall, 'tray', 'paper');
  put([x, y, z], X, S, D, L, K, 'tray', 'paper');
  const top = (poly: [number, number][]) => put([x, y, t], X, S, U, L, K, 'tray', 'paper', { poly });
  top([[0, 0], [L, 0], [L - rim, rim], [rim, rim]]); top([[L, 0], [L, K], [L - rim, K - rim], [L - rim, rim]]); top([[L, K], [0, K], [rim, K - rim], [L - rim, K - rim]]); top([[0, K], [0, 0], [rim, rim], [rim, K - rim]]);
  const c = 0.16, mitres: [number, number][][] = [[[0, 0], [rim, rim]], [[L, 0], [L - rim, rim]], [[L, K], [L - rim, K - rim]], [[0, K], [rim, K - rim]]];
  for (const [p, q] of mitres) {   // the four mitred corners show a hair of white card
    const s = (q[0] - p[0]) * (q[1] - p[1]) > 0 ? 1 : -1; put([x, y, t + 0.03], X, S, U, L, K, 'seam', 'paper', { thin: true, poly: [[p[0] + c, p[1] - c * s], [q[0] + c, q[1] - c * s], [q[0] - c, q[1] + c * s], [p[0] - c, p[1] + c * s]] });
  }
  const iz = t - z - 0.7;
  put([x + rim, y - rim, t], X, D, S, i, iz, 'tray', 'paper'); put([x + rim, y - rim - i2, t], X, D, N, i, iz, 'tray', 'paper');
  put([x + rim, y - rim, t], S, D, X, i2, iz, 'tray', 'paper'); put([x + rim + i, y - rim, t], S, D, XX, i2, iz, 'tray', 'paper');
  put([x + rim, y - rim, z + 0.7], X, S, U, i, i2, 'paper', 'paper');
  if (M.ribbon) {   // a loop of satin ribbon out of the middle of the tray's front wall
    const d = turn === 0 && M.up === -1 ? 1 : -1, y0 = d === 1 ? y : y - K, low = !!M.pages, w = low ? 13 : 18, zc = low ? z : z + wall / 2, line: [number, number][] = [];
    for (let i = 0; i <= 12; i++) { const s = i / 12, u = 1 - s, c = (a: number, b: number, e: number, g: number) => u * u * u * a + 3 * u * u * s * b + 3 * u * s * s * e + s * s * s * g; line.push(low ? [c(0, 20, 26, 0), c(1.6, 17, 1, .6)] : [c(0, 15, 25, 0), c(10, 13, -27, -5)]); }   // out from the wall, over, and back in lower down
    for (let i = 0; i < 12; i++) {
      const [a0, b0] = line[i], [a1, b1] = line[i + 1], l = Math.hypot(a1 - a0, b1 - b0), v: V = [0, d * (a1 - a0) / l, (b1 - b0) / l], n: V = [0, -v[2], v[1]];
      put([A / 2 - w / 2, y0 + d * a0, zc + b0], X, v, n, w, l + 0.05, 'ribbon', 'ribbon');
    }
  }
  const bent = f.filter(g => g.out === 'ribbon'); bent.forEach((g, i) => { g.bend = [unit(add(g.n, (bent[i - 1] ?? g).n)), unit(add(g.n, (bent[i + 1] ?? g).n))]; });
  if (pose === 'back') for (const g of f) {   // turned over like a page, so the back reads upright too
    const flip = (p: V, far: number): V => (turn === 0 && M.up === 1 ? [p[0], -p[1] - (far ? B : 0), far - p[2]] : [(far ? A : 0) - p[0], p[1], far - p[2]]);
    g.o = flip(g.o, H); g.u = flip(g.u, 0); g.v = flip(g.v, 0); g.n = flip(g.n, 0); if (g.bend) g.bend = [flip(g.bend[0], 0), flip(g.bend[1], 0)];
  }
  return f;
}

/** Does a ray from p meet any paper before `far`? */
function meets(faces: Face[], p: V, d: V, far = 1e9, own?: string): boolean {
  for (const f of faces) {
    if (f.thin || (own && f.part === own)) continue;
    const q = f.n[0] * d[0] + f.n[1] * d[1] + f.n[2] * d[2]; if (q < 1e-6 && q > -1e-6) continue;
    const x = f.o[0] - p[0], y = f.o[1] - p[1], z = f.o[2] - p[2], t = (f.n[0] * x + f.n[1] * y + f.n[2] * z) / q; if (t < 0.02 || t > far) continue;
    const hx = d[0] * t - x, hy = d[1] * t - y, hz = d[2] * t - z, a = hx * f.u[0] + hy * f.u[1] + hz * f.u[2], b = hx * f.v[0] + hy * f.v[1] + hz * f.v[2];
    if (a < 0 || b < 0 || a > f.w || b > f.h) continue;
    if (f.poly.length === 4 && f.poly[1][1] === 0 && f.poly[1][0] === f.w && f.poly[2][0] === f.w && f.poly[2][1] === f.h) return true;
    if (inside(f.poly, a, b)) return true;
  }
  return false;
}
function inside(p: [number, number][], a: number, b: number) {
  let s = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length], c = (q[0] - p[i][0]) * (b - p[i][1]) - (q[1] - p[i][1]) * (a - p[i][0]); if (c > 1e-9) { if (s < 0) return false; s = 1; } else if (c < -1e-9) { if (s > 0) return false; s = -1; } }
  return true;
}
const SKY = 72, LAMPS = 14, HEMI: V[] = Array.from({ length: SKY }, (_, i) => { const r = Math.sqrt((i + .5) / SKY), a = i * 2.399963; return [r * Math.cos(a), r * Math.sin(a), Math.sqrt(1 - r * r)]; });
type Scene = { faces: Face[]; ground: Float32Array; key: V };
const GN = 92, GS0 = 460;   // the table: points a side, mm a side
const centre = (M: BoxModel, pose: BoxPose, turn: BoxTurn): V => (M.stands ? [M.a / 2, M.b / 2, 0] : [M.a / 2, -M.b / 2 - slideOf(M, pose, turn) / 2, 0]);
/** Everything grows with the box: 1 = the square box. */
const scaleOf = (M: BoxModel) => (M.stands ? (M.stands === 'bag' ? 1.3 : .92) : Math.hypot(M.a, M.b * 1.51) / Math.hypot(106.75, 106 * 1.51));
const facing = (M: BoxModel, turn: BoxTurn) => (turn === 1 ? -Math.PI / 2 : M.up === 1 ? Math.PI : 0);   // where we stand so the design reads upright
const scenes = new Map<string, Scene>();
function scene(M: BoxModel, pose: BoxPose, turn: BoxTurn): Scene {
  const id = M.kind + pose + turn, had = scenes.get(id); if (had) return had;
  const faces = build(M, pose, turn), GS = GS0 * scaleOf(M), th = facing(M, turn) + (M.stands ? (pose === 'back' ? 2.52 : -.62) : 2.35), key = unit([Math.cos(th), Math.sin(th), M.stands ? 1.05 : 1.55]);   // the lamp stands behind, on the left; for a bag or a cube, whose front stands up, in front
  const kx = unit(cross(key, [0, 0, 1])), ky = cross(key, kx), lamps = Array.from({ length: LAMPS }, (_, i): V => { const r = 0.17 * Math.sqrt((i + .5) / LAMPS), a = i * 2.399963; return unit(add(add(key, kx, r * Math.cos(a)), ky, r * Math.sin(a))); });
  const c = centre(M, pose, turn), solid = M.stands === 'bag' ? standing(M, 2) : faces, light = (p: V, n: V, own?: string) => {
    const t = unit(Math.abs(n[2]) > .9 ? [1, 0, 0] : cross([0, 0, 1], n)), b = cross(n, t), q = add(p, n, 0.05); let e = 0, s = 0;
    for (const h of HEMI) { const d: V = [t[0] * h[0] + b[0] * h[1] + n[0] * h[2], t[1] * h[0] + b[1] * h[1] + n[1] * h[2], t[2] * h[0] + b[2] * h[1] + n[2] * h[2]]; e += meets(solid, q, d, 1e9, own) ? 0.48 : d[2] > 0 ? 0.92 + 0.22 * dot(d, key) : 1; }
    if (dot(n, key) > 0) for (const l of lamps) if (!meets(solid, q, l, 1e9, own)) s += Math.max(0, dot(n, l));
    return (0.6 * e / SKY + 0.46 * s / LAMPS) * (1 + 0.0009 / scaleOf(M) * ((p[0] - c[0]) * key[0] + (p[1] - c[1]) * key[1]));   // a little brighter towards the lamp
  };
  const read = new Map<string, number>();
  for (const f of faces) {
    if (f.lit) { f.tone = plane(f.poly, f.lit.map(({ p, n }) => { const k = f.part + [...p, ...n].map(v => v.toFixed(3)).join(), had = read.get(k); if (had != null) return had; const v = light(p, n, f.part); read.set(k, v); return v; })); continue; }
    const g = f.out === 'ribbon' ? 3 : f.thin ? 1 : f.w > 60 && f.h > 60 ? 16 : 11, nu = f.thin ? 2 : g, nv = f.thin ? 2 : f.out === 'ribbon' ? 3 : Math.max(5, Math.min(g, Math.ceil(f.h / 4))), at = (i: number, j: number) => add(add(f.o, f.u, Math.min(f.w - .3, Math.max(.3, i / (nu - 1) * f.w))), f.v, Math.min(f.h - .3, Math.max(.3, j / (nv - 1) * f.h)));
    const o = new Float32Array(nu * nv), b = new Float32Array(nu * nv), m: V = [-f.n[0], -f.n[1], -f.n[2]];
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const p = at(i, j); o[j * nu + i] = light(p, f.n); b[j * nu + i] = f.in === f.out || f.out === 'print' ? light(p, m) : 0.4; }
    f.light = { nu, nv, out: o, in: b };
  }
  const bent = faces.filter(f => f.out === 'ribbon');
  for (let i = 1; i < bent.length; i++) for (const k of ['out', 'in'] as const) { const a = bent[i - 1].light!, b = bent[i].light!, last = (a.nv - 1) * a.nu; for (let x = 0; x < a.nu; x++) a[k][last + x] = b[k][x] = (a[k][last + x] + b[k][x]) / 2; }
  const ground = new Float32Array(GN * GN), open = 0.6 * HEMI.reduce((s, h) => s + 0.92 + 0.22 * dot(h, key), 0) / SKY + 0.46 * lamps.reduce((s, l) => s + l[2], 0) / LAMPS;
  for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) { const p: V = [c[0] + (i / (GN - 1) - .5) * GS, c[1] + (j / (GN - 1) - .5) * GS, -0.05], d = Math.max(Math.abs(i / (GN - 1) - .5), Math.abs(j / (GN - 1) - .5)) * 2, k = Math.max(0, Math.min(1, (1 - d) * 5)); ground[j * GN + i] = Math.pow(k ? 1 - (1 - Math.min(1, light(p, [0, 0, 1]) / open)) * k : 1, .4545); }
  const s = { faces, ground, key }; scenes.set(id, s); return s;
}
const lerp2 = (g: Float32Array, nu: number, nv: number, a: number, b: number) => { const x = Math.min(nu - 1.001, Math.max(0, a * (nu - 1))), y = Math.min(nv - 1.001, Math.max(0, b * (nv - 1))), i = x | 0, j = y | 0, fx = x - i, fy = y - j, o = j * nu + i; return (g[o] * (1 - fx) + g[o + 1] * fx) * (1 - fy) + (g[o + nu] * (1 - fx) + g[o + nu + 1] * fx) * fy; };

export const TABLE = [233, 237, 241];
/** Pixels per mm of the sleeve's picture given to renderBox. */
export const BOX_FLAT = 7;
/** The bag and the cube have a large sheet and fewer pixels are enough. */
export const flatOf = (M: BoxModel) => (M.stands ? 5.5 : BOX_FLAT);
export const sleeveSize = (M: BoxModel) => ({ w: Math.round(M.sleeve.w * flatOf(M)), h: Math.round(M.sleeve.h * flatOf(M)) });
const cameraOf = (M: BoxModel, view: BoxView, w: number, h: number) => {
  const grow = scaleOf(M), th = facing(M, view.turn) + view.az * Math.PI / 180, el = Math.max(8, Math.min(86, view.el)) * Math.PI / 180, aim = add(centre(M, view.pose, view.turn), [0, 0, M.h * (M.stands ? .47 : .38)]), dist = (view.pose === 'open' ? 560 : 500) * grow;
  const away: V = [Math.cos(th) * Math.cos(el), Math.sin(th) * Math.cos(el), Math.sin(el)], eye = add(aim, away, dist), fw: V = [-away[0], -away[1], -away[2]], rt = unit(cross(fw, [0, 0, 1])), up = cross(rt, fw), foc = Math.min(w / 215, h / 172) / grow * dist * (M.stands ? 1 : view.pose === 'open' ? .92 : 1 + .28 * Math.max(0, Math.min(1, (34 - view.el) / 18)));
  return { eye, fw, rt, up, foc, away };
};
/** The place on the printed sheet, mm, that shows at a point of the picture (x and y as shares of its width and height), or null when that is not the sleeve. */
export function boxHit(M: BoxModel, view: BoxView, x: number, y: number): { x: number; y: number } | null {
  const w = 800, h = 640, { eye, fw, rt, up, foc } = cameraOf(M, view, w, h), d = add(add([fw[0] * foc, fw[1] * foc, fw[2] * foc], rt, x * w - w / 2), up, h / 2 - y * h); let best = Infinity, at: { x: number; y: number } | null = null;
  for (const f of scene(M, view.pose, view.turn).faces) {
    const q = dot(f.n, d); if (Math.abs(q) < 1e-9) continue; const o = add(f.o, eye, -1), t = dot(f.n, o) / q; if (t <= 0 || t >= best) continue;
    const p = add(add([0, 0, 0], d, t), o, -1), a = dot(p, f.u), b = dot(p, f.v); if (a < 0 || b < 0 || a > f.w || b > f.h || !inside(f.poly, a, b) || (f.hole && inHole(f.hole, a, b))) continue;
    best = t; const c = (f.sheet || f.map) && q < 0 ? placeOf(f, a, b) : null; at = c && { x: c[0], y: c[1] };
  }
  return at;
}
/**
 * Draws the box into `out` (W x H, RGBA). `sleeve`: the printed strip of the sleeve as it is on the sheet, sleeveSize(), or null for white card.
 * `tray`: the colour of the inner tray. `fine`: four rays for each pixel, for a still picture.
 */
export function renderBox(M: BoxModel, o: { view: BoxView; sleeve: Pixels | null; tray: string; W: number; H: number; fine?: boolean }, out: Uint8ClampedArray | Uint8Array) {
  const { view, sleeve, W, H } = o, s = scene(M, view.pose, view.turn), grow = scaleOf(M), GS = GS0 * grow, SLEEVE = M.sleeve, k = o.fine ? 2 : 1, w = W * k, h = H * k, rgb = new Float32Array(w * h * 3), deep = new Float32Array(w * h).fill(1e9), tray = toRgb(o.tray);
  const { eye, fw, rt, up, foc, away } = cameraOf(M, view, w, h);
  const dir = (x: number, y: number): V => { const a = (x + .5 - w / 2) / foc, b = (h / 2 - y - .5) / foc; return [fw[0] + rt[0] * a + up[0] * b, fw[1] + rt[1] * a + up[1] * b, fw[2] + rt[2] * a + up[2] * b]; };
  const c = centre(M, view.pose, view.turn);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {   // the table
    const d = dir(x, y); let g = 1; if (d[2] < -1e-4) { const t = -eye[2] / d[2]; g = lerp2(s.ground, GN, GN, (eye[0] + d[0] * t - c[0]) / GS + .5, (eye[1] + d[1] * t - c[1]) / GS + .5); }
    const p = (y * w + x) * 3; rgb[p] = TABLE[0] * g; rgb[p + 1] = TABLE[1] * g; rgb[p + 2] = TABLE[2] * g;
  }
  const half = unit(add(away, s.key));
  for (const f of s.faces) {
    const rel = add(f.o, eye, -1), an = dot(f.n, rel), outer = an < 0, paint = outer ? f.out : f.in, L = f.light, grid = L && (outer ? L.out : L.in), eu = -dot(rel, f.u), ev = -dot(rel, f.v);
    let x0 = w, x1 = 0, y0 = h, y1 = 0; for (const [a, b] of f.poly) { const p = add(add(rel, f.u, a), f.v, b), z = dot(p, fw), X = dot(p, rt) / z * foc + w / 2, Y = h / 2 - dot(p, up) / z * foc; x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y); }
    x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0)); x1 = Math.min(w - 1, Math.ceil(x1)); y1 = Math.min(h - 1, Math.ceil(y1));
    const whole = f.poly.length === 4 && f.poly[1][1] === 0 && f.poly[1][0] === f.w && f.poly[2][1] === f.h && f.poly[2][0] === f.w && f.poly[3][0] === 0, sgn = outer ? 1 : -1, shine = paint === 'paper' ? 0 : paint === 'ribbon' ? 0 : 7 * Math.pow(Math.max(0, sgn * dot(half, f.n)), 26), bias = f.thin ? -0.25 : 0;
    const flat = paint === 'ribbon' ? toRgb(M.ribbon!) : paint === 'tray' ? tray : paint === 'seam' ? tray.map(v => v * .45 + 255 * .55 * .92) : [250, 250, 248];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const d = dir(x, y), q = f.n[0] * d[0] + f.n[1] * d[1] + f.n[2] * d[2], t = an / q, i = y * w + x; if (!(t > 1) || t + bias >= deep[i]) continue;
      const a = eu + t * (d[0] * f.u[0] + d[1] * f.u[1] + d[2] * f.u[2]), b = ev + t * (d[0] * f.v[0] + d[1] * f.v[1] + d[2] * f.v[2]); if (a < 0 || b < 0 || a > f.w || b > f.h || (!whole && !inside(f.poly, a, b)) || (f.hole && inHole(f.hole, a, b))) continue;
      deep[i] = t + bias; const e = Math.pow(Math.min(1, f.tone ? Math.max(0, f.tone[0] * a + f.tone[1] * b + f.tone[2]) : lerp2(grid!, L!.nu, L!.nv, a / f.w, b / f.h)), .4545), gloss = f.bend ? 42 * Math.pow(Math.abs(dot(half, f.bend[0]) * (1 - b / f.h) + dot(half, f.bend[1]) * b / f.h), 9) : shine, p = i * 3; let r = flat[0], g = flat[1], bl = flat[2];
      if (paint === 'print' && sleeve && (f.sheet || f.map)) {
        const c = placeOf(f, a, b), Q = flatOf(M);
        const X = Math.min(sleeve.w - 1.001, Math.max(0, (c[0] - SLEEVE.x) * Q - .5)), Y = Math.min(sleeve.h - 1.001, Math.max(0, (c[1] - SLEEVE.y) * Q - .5)), ix = X | 0, iy = Y | 0, fx = X - ix, fy = Y - iy, j = (iy * sleeve.w + ix) * 4, l = j + sleeve.w * 4, T = sleeve.data;
        const m = (n: number) => (T[j + n] * (1 - fx) + T[j + 4 + n] * fx) * (1 - fy) + (T[l + n] * (1 - fx) + T[l + 4 + n] * fx) * fy; r = m(0); g = m(1); bl = m(2);
      }
      rgb[p] = r * e + gloss; rgb[p + 1] = g * e + gloss; rgb[p + 2] = bl * e + gloss;
    }
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const q = (y * W + x) * 4; for (let n = 0; n < 3; n++) { let v = 0; for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) v += rgb[((y * k + j) * w + x * k + i) * 3 + n]; v /= k * k; out[q + n] = v > 255 ? 255 : v; }
    out[q + 3] = 255;
  }
}
