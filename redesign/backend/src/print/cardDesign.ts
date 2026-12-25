/**
 * The customer's design on a card cut to a shape: the outline, where the design sits, and its colours. Pure functions with no Node modules, so the
 * product page shows with them exactly what the print and cut files are made with.
 */
import { bleedFor } from './cardLayout.ts';

const K = 0.5522847498;
export const CARD_SAFE = 4;            // mm inside the cut line where text should stay
export const CARD_MIN_DPI = 150, CARD_GOOD_DPI = 250;
export type CardShape = 'rect' | 'rounded' | 'tag' | 'arch' | 'oval' | 'star' | 'heart' | 'hexagon' | 'triangle' | 'custom';
/** Millimetres. `hole`: diameter and the distance of its centre from the top edge. */
export type CardSpec = { w: number; h: number; shape: CardShape; bleed: number; hole?: { d: number; top: number } | null; /** 'custom': the cut line itself, mm */ points?: P[] };

/** The shapes offered on the die-cut card. */
const SHAPES: Record<string, CardShape> = { tag: 'tag', bookmark: 'rounded', circle: 'oval', round: 'oval', square: 'rect', rectangle: 'rect', star: 'star', heart: 'heart', hexagon: 'hexagon', triangle: 'triangle', custom: 'custom' };
export const CARD_MIN_MM = 20;
/** The shape of each product: a tag has its corners cut and a hole for the string, a bookmark has round corners, and the same hole only when the customer asks for it. */
export const specFor = (shape: string, w: number, h: number, hole = false): CardSpec => ({ w, h, bleed: bleedFor(shape), shape: SHAPES[shape] ?? 'rect', hole: shape === 'tag' || hole ? { d: 5, top: 8 } : null });

/** One sticker sold by the piece: 1 mm of colour past the cut, half of the 2 mm between two pieces on the sheet. */
export const STICKER_MIN_MM = 10;
export const stickerSpec = (shape: string, w: number, h: number): CardSpec => ({ ...specFor(shape, w, h), bleed: 1 });
/** Big stickers are seen from further away. */
export const stickerMinDpi = (w: number, h: number) => (Math.max(w, h) > 300 ? 60 : 100);

export type P = [number, number];
export type Seg = { t: 'M' | 'L'; p: P } | { t: 'C'; a: P; b: P; p: P } | { t: 'Z' };
export const ellipse = (cx: number, cy: number, rx: number, ry: number): Seg[] => [
  { t: 'M', p: [cx + rx, cy] },
  { t: 'C', a: [cx + rx, cy + ry * K], b: [cx + rx * K, cy + ry], p: [cx, cy + ry] }, { t: 'C', a: [cx - rx * K, cy + ry], b: [cx - rx, cy + ry * K], p: [cx - rx, cy] },
  { t: 'C', a: [cx - rx, cy - ry * K], b: [cx - rx * K, cy - ry], p: [cx, cy - ry] }, { t: 'C', a: [cx + rx * K, cy - ry], b: [cx + rx, cy - ry * K], p: [cx + rx, cy] }, { t: 'Z' }];

/** The outline of the finished card, y downwards, in mm. */
export function cardOutline(s: CardSpec): Seg[] {
  const { w, h } = s, L = (x: number, y: number): Seg => ({ t: 'L', p: [x, y] });
  const poly = (pts: [number, number][]): Seg[] => [...pts.map((p, i): Seg => ({ t: i ? 'L' : 'M', p })), { t: 'Z' }], part = (pts: [number, number][]) => poly(pts.map(([x, y]) => [x * w, y * h]));
  if (s.shape === 'custom') return poly(s.points?.length ? s.points : [[0, 0], [w, 0], [w, h], [0, h]]);
  if (s.shape === 'star') return part([[.5, 0], [.62, .36], [1, .38], [.7, .6], [.81, 1], [.5, .76], [.19, 1], [.3, .6], [0, .38], [.38, .36]]);
  if (s.shape === 'hexagon') return part([[.25, 0], [.75, 0], [1, .5], [.75, 1], [.25, 1], [0, .5]]);
  if (s.shape === 'triangle') return part([[.5, 0], [1, 1], [0, 1]]);
  if (s.shape === 'heart') {
    const c = (a: P, b: P, p: P): Seg => { const m = ([x, y]: P): P => [x * w, y * h]; return { t: 'C', a: m(a), b: m(b), p: m(p) }; };
    return [{ t: 'M', p: [w / 2, h] }, c([.1, .68], [0, .42], [0, .27]), c([0, .1], [.12, 0], [.27, 0]), c([.4, 0], [.47, .08], [.5, .2]), c([.53, .08], [.6, 0], [.73, 0]), c([.88, 0], [1, .1], [1, .27]), c([1, .42], [.9, .68], [.5, 1]), { t: 'Z' }];
  }
  if (s.shape === 'oval') return ellipse(w / 2, h / 2, w / 2, h / 2);
  const r = s.shape === 'rect' ? 0 : Math.min(s.shape === 'rounded' ? 5 : 3, w / 4, h / 4), q = r * (1 - K);
  const bottom: Seg[] = r ? [L(w, h - r), { t: 'C', a: [w, h - q], b: [w - q, h], p: [w - r, h] }, L(r, h), { t: 'C', a: [q, h], b: [0, h - q], p: [0, h - r] }] : [L(w, h), L(0, h)];
  if (s.shape === 'tag') { const c = Math.min(w, h) * 0.23, d = c * 1.15; return [{ t: 'M', p: [c, 0] }, L(w - c, 0), L(w, d), ...bottom, L(0, d), { t: 'Z' }]; }
  if (s.shape === 'arch') {
    const a = w / 2, b = Math.min(w / 2, h * 0.6);
    return [{ t: 'M', p: [0, b] }, { t: 'C', a: [0, b - b * K], b: [a - a * K, 0], p: [a, 0] }, { t: 'C', a: [a + a * K, 0], b: [w, b - b * K], p: [w, b] }, ...bottom, { t: 'Z' }];
  }
  if (!r) return [{ t: 'M', p: [0, 0] }, L(w, 0), ...bottom, { t: 'Z' }];
  return [{ t: 'M', p: [r, 0] }, L(w - r, 0), { t: 'C', a: [w - q, 0], b: [w, q], p: [w, r] }, ...bottom, L(0, r), { t: 'C', a: [0, q], b: [q, 0], p: [r, 0] }, { t: 'Z' }];
}
/** The same card seen from its back. Only a custom outline looks different. */
export const fromBack = (s: CardSpec): CardSpec => (s.points ? { ...s, points: s.points.map(([x, y]): P => [s.w - x, y]) } : s);
export const cutLines = (s: CardSpec): Seg[] => [...cardOutline(s), ...(s.hole ? ellipse(s.w / 2, s.hole.top, s.hole.d / 2, s.hole.d / 2) : [])];

export const svgPath = (g: Seg[]) => { const n = (p: P) => `${+p[0].toFixed(3)} ${+p[1].toFixed(3)}`; return g.map(s => (s.t === 'Z' ? 'Z' : s.t === 'C' ? `C${n(s.a)} ${n(s.b)} ${n(s.p)}` : `${s.t}${n(s.p)}`)).join(''); };
/** Shrinks the outline to the safe area, for an SVG `transform`. */
export const safeTransform = (s: CardSpec) => `translate(${CARD_SAFE} ${CARD_SAFE}) scale(${(s.w - 2 * CARD_SAFE) / s.w} ${(s.h - 2 * CARD_SAFE) / s.h})`;

/**
 * One side as the customer approved it, stored with the order line: the picture's place in mm from the top left corner of the finished card, the
 * colour around it, and (when the design's own flat background was recoloured) the old background colour to take out. `page`: which page of a PDF.
 */
export type FacePlan = { x: number; y: number; w: number; h: number; bg: string; strip?: string; page?: number; /** the square box: a small motif repeated along the narrow sides */ tile?: boolean; /** only this part of the file, as shares of its width and height: x, y, w, h */ crop?: [number, number, number, number]; /** the square box: the file is the whole strip of the sleeve */ flat?: boolean; /** turned clockwise round the middle of its rectangle, degrees */ rot?: number };
/** `same`: the back is printed from the front's file. */
export type CardDesign = { front: FacePlan; back?: FacePlan & { same?: boolean }; approved: true; /** a custom shape: the cut line that was approved, mm */ cut?: P[]; /** the square box: the design of its two narrow sides, */ sides?: FacePlan & { same?: boolean }; /** a background under everything on the sleeve, */ base?: FacePlan & { same?: boolean }; /** the lid of a cube */ top?: FacePlan & { same?: boolean }; /** the colour of the inner tray, and how the design reads on it */ tray?: string; turn?: 0 | 1 };

export type Pixels = { data: Uint8ClampedArray | Uint8Array; w: number; h: number };   // RGBA
/** The design's colour along its edges, how even it is (1 = one flat colour), and its main other colours. `clear`: a transparent background. */
export type Edge = { c: string; even: number; clear: boolean; colours: string[] };
export const toHex = (p: ArrayLike<number>) => '#' + [0, 1, 2].map(i => Math.min(255, Math.max(0, Math.round(p[i]))).toString(16).padStart(2, '0')).join('');
export const toRgb = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const far = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Reads a small copy of the design (about 120 px is enough). */
export function readEdge({ data: d, w, h }: Pixels): Edge {
  const groups = (list: number[]) => {
    const m = new Map<number, number[]>();
    for (const o of list) { const q = (d[o] >> 4) << 8 | (d[o + 1] >> 4) << 4 | d[o + 2] >> 4, t = m.get(q) ?? [0, 0, 0, 0]; t[0] += d[o]; t[1] += d[o + 1]; t[2] += d[o + 2]; t[3]++; m.set(q, t); }
    return [...m.values()].sort((a, b) => b[3] - a[3]).map(t => ({ n: t[3], p: [t[0] / t[3], t[1] / t[3], t[2] / t[3]] }));
  };
  const rim: number[] = [], all: number[] = []; let rimAll = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4, edge = x < 2 || y < 2 || x > w - 3 || y > h - 3;
    if (edge) { rimAll++; if (d[o + 3] >= 128) rim.push(o); }
    if (d[o + 3] > 200) all.push(o);
  }
  const clear = rim.length < rimAll / 2, top = clear ? [255, 255, 255] : groups(rim)[0].p.map(Math.round), used = clear ? [] : [top], colours: string[] = [];
  for (const g of groups(all)) {
    if (g.n < all.length * 0.008 || colours.length === 4) break;
    if (used.every(u => far(u, g.p) > 60)) { used.push(g.p); colours.push(toHex(g.p)); }
  }
  return { c: toHex(top), clear, colours, even: clear ? 1 : rim.filter(o => [0, 1, 2].every(i => Math.abs(d[o + i] - top[i]) < 26)).length / rim.length };
}
/** The design sits on one flat colour that can be swapped for another. */
export const isFlat = (e: Edge) => !e.clear && e.even >= 0.9;

/** Makes the flat background clear, in place, so the new colour shows through. Soft edges keep their softness. */
export function stripFlat(d: Uint8ClampedArray | Uint8Array, colour: string) {
  const q = toRgb(colour);
  for (let i = 0; i < d.length; i += 4) {
    const t = Math.max(Math.abs(d[i] - q[0]), Math.abs(d[i + 1] - q[1]), Math.abs(d[i + 2] - q[2])), a = Math.min(1, Math.max(0, (t - 8) / 42));
    if (a >= 1) continue;
    if (a > 0) for (let j = 0; j < 3; j++) d[i + j] = Math.min(255, Math.max(0, (d[i + j] - q[j] * (1 - a)) / a));
    d[i + 3] = d[i + 3] * a;
  }
}

/** A design turned clockwise by `rot` degrees round its own middle: a point of it, how large it must be to cover W x H, how large it may be to fit in W x H, and whether it covers a rectangle. */
export const spin = (x: number, y: number, rot = 0): P => { const a = rot * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return [x * c - y * s, x * s + y * c]; };
const lean = (rot: number) => [Math.abs(Math.cos(rot * Math.PI / 180)), Math.abs(Math.sin(rot * Math.PI / 180))];
export const coverScale = (W: number, H: number, iw: number, ih: number, rot = 0) => { const [c, s] = lean(rot); return Math.max((W * c + H * s) / iw, (W * s + H * c) / ih); };
export const fitScale = (W: number, H: number, iw: number, ih: number, rot = 0) => { const [c, s] = lean(rot); return Math.min(W / (iw * c + ih * s), H / (iw * s + ih * c)); };
export const coversArea = (b: { x: number; y: number; w: number; h: number }, rot: number, x0: number, y0: number, x1: number, y1: number, e = 0.05) =>
  [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].every(([x, y]) => { const [u, v] = spin(x - b.x - b.w / 2, y - b.y - b.h / 2, -rot); return Math.abs(u) <= b.w / 2 + e && Math.abs(v) <= b.h / 2 + e; });

/** Zoom 1 = the design just covers the card and its bleed. */
const cover = (s: CardSpec, iw: number, ih: number) => Math.max((s.w + 2 * s.bleed) / iw, (s.h + 2 * s.bleed) / ih);
/** The zoom at which the whole design sits inside the safe area. */
export const fitZoom = (s: CardSpec, iw: number, ih: number, rot = 0) => { const r = room(s); return fitScale(r.w, r.h, iw, ih, rot) / cover(s, iw, ih); };
/** The zoom at which the turned design still covers the card: 1 when it is straight. */
export const fillZoom = (s: CardSpec, iw: number, ih: number, rot = 0) => coverScale(s.w + 2 * s.bleed, s.h + 2 * s.bleed, iw, ih, rot) / cover(s, iw, ih);
/** The rectangle a whole design fits in, and how far its centre is from the card's centre: a star or a heart holds much less than its size. */
function room(s: CardSpec) {
  const part: Partial<Record<CardShape, [number, number, number]>> = { oval: [.68, .68, 0], hexagon: [.68, .58, 0], heart: [.66, .5, -.07], star: [.42, .36, .06], triangle: [.46, .46, .22], custom: [.6, .6, 0] }, p = part[s.shape];
  return p ? { w: s.w * p[0], h: s.h * p[1], dy: s.h * p[2] } : { w: Math.max(s.w / 2, s.w - 2 * CARD_SAFE), h: Math.max(s.h / 2, s.h - 2 * CARD_SAFE), dy: 0 };
}
export const fitDy = (s: CardSpec) => Math.round(room(s).dy * 4) / 4;
/** Place of a design of iw x ih (any unit) on the card. `dx`, `dy`: its centre from the card's centre, mm. */
export function place(s: CardSpec, iw: number, ih: number, zoom: number, dx = 0, dy = 0) {
  const k = cover(s, iw, ih) * zoom, w = iw * k, h = ih * k;
  return { x: s.w / 2 + dx - w / 2, y: s.h / 2 + dy - h / 2, w, h };
}
export const covers = (s: CardSpec, b: { x: number; y: number; w: number; h: number }, rot = 0) => coversArea(b, rot, -s.bleed, -s.bleed, s.w + s.bleed, s.h + s.bleed);
/** Where a design goes when nobody placed it: whole and inside the safe area over its own background colour, or covering the card when its edges are a picture. */
export const startZoom = (s: CardSpec, e: Edge, iw: number, ih: number) => (e.even >= 0.7 ? fitZoom(s, iw, ih) : 1);
