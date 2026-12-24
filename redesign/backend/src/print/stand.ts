/**
 * Door stands: 10 mm foam board cut to the shape of the customer's own picture or frame. Pure, so the line drawn and approved on the product page is
 * the line in the cut file. Measured from the shop's own file ("Ramadan Door stand.ai"): a 1199 x 1500 mm sheet, four 20 mm dots, and the
 * finished stand in a 900 x 1363.8 mm space standing on the same base line, with 11 mm of print past the cut.
 */
import { isFlat, stripFlat, svgPath, type Edge, type P, type Pixels } from './cardDesign.ts';
import { traceDesign } from './cardTrace.ts';

export const STAND = { sheet: { w: 1199, h: 1500 }, dots: [[110, 40], [1089, 40], [1089, 1460], [110, 1460]] as P[], dotR: 10, x: 149.5, y: 78.6, w: 900, h: 1363.8, bleed: 11 };
/** The longest side of the copy that is read for the cut line: about 1 mm a pixel. */
export const STAND_PX = 1200;
export const STAND_MIN_DPI = 25, STAND_GOOD_DPI = 70, STAND_MAX_POINTS = 700;
export type StandTurn = 0 | 90 | 180 | 270;
/** What the customer approved. `x y w h`: the picture (already turned) in the 900 x 1363.8 space, mm. `cut`: the cut line there; none = the picture's own rectangle. */
export type StandPlan = { x: number; y: number; w: number; h: number; rot: StandTurn; page?: number; cut?: P[]; approved: true };
export type StandShape = Pick<StandPlan, 'x' | 'y' | 'w' | 'h' | 'cut'> & { /** the finished size, mm */ size: { w: number; h: number } };

/** Pixels turned clockwise in quarter turns. */
export function quarter(p: Pixels, rot: StandTurn): Pixels {
  if (!rot) return p;
  const flip = rot !== 180, w = flip ? p.h : p.w, h = flip ? p.w : p.h, out = new Uint32Array(w * h), src = new Uint32Array(p.data.buffer, p.data.byteOffset, p.w * p.h);
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) { const [X, Y] = rot === 90 ? [p.h - 1 - y, x] : rot === 180 ? [p.w - 1 - x, p.h - 1 - y] : [y, p.w - 1 - x]; out[Y * w + X] = src[y * p.w + x]; }
  return { data: new Uint8ClampedArray(out.buffer), w, h };
}
const r2 = (v: number) => Math.round(v * 100) / 100;
/** The picture itself, as large as the space allows, standing on the base line. */
export function standRect(iw: number, ih: number): StandShape {
  const k = Math.min(STAND.w / iw, STAND.h / ih), w = r2(iw * k), h = r2(ih * k);
  return { x: r2((STAND.w - w) / 2), y: r2(STAND.h - h), w, h, size: { w, h } };
}
/** Printer's marks around a design (dots, small crosses) are not part of it: tiny pieces that lie wholly outside the main drawing's rectangle are cleared, in place. */
function dropMarks({ data: d, w, h }: Pixels) {
  const seen = new Uint8Array(w * h), parts: { n: number; x0: number; y0: number; x1: number; y1: number; at: number[] }[] = [], few = w * h * 0.001;
  for (let s = 0; s < seen.length; s++) {
    if (seen[s] || d[s * 4 + 3] <= 128) continue;
    const q = [s], c = { n: 0, x0: w, y0: h, x1: 0, y1: 0, at: [] as number[] }; seen[s] = 1;
    while (q.length) { const i = q.pop()!, x = i % w, y = (i - x) / w; c.n++; if (c.at.length <= few) c.at.push(i); if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      for (const [j, ok] of [[i - 1, x > 0], [i + 1, x < w - 1], [i - w, y > 0], [i + w, y < h - 1]] as const) if (ok && !seen[j] && d[j * 4 + 3] > 128) { seen[j] = 1; q.push(j); } }
    parts.push(c); if (parts.length > 400) return;   // many loose pieces: a drawing of its own kind, left alone
  }
  const main = parts.reduce<(typeof parts)[number] | null>((a, b) => (!a || b.n > a.n ? b : a), null); if (!main || main.n < w * h * 0.1) return;
  for (const p of parts) if (p !== main && p.n < few && (p.x1 < main.x0 || p.x0 > main.x1 || p.y1 < main.y0 || p.y0 > main.y1)) for (const i of p.at) d[i * 4 + 3] = 0;
}
/** The cut line that follows the drawing, or null when there is no clear or one-colour background to tell it from. `px` is changed. */
export function standShape(px: Pixels, e: Edge): StandShape | null {
  if (!e.clear && !isFlat(e)) return null;
  if (!e.clear) stripFlat(px.data, e.c);
  dropMarks(px);
  let t: ReturnType<typeof traceDesign> = null;
  for (const eps of [0.35, 0.6, 1, 2]) { t = traceDesign(px, STAND.w, STAND.h, 0, { gaps: [3, 10, 25, 60], eps, even: true }); if (!t || t.points.length <= STAND_MAX_POINTS) break; }
  if (!t || t.points.length > STAND_MAX_POINTS || t.points.length < 3) return null;
  const xs = t.points.map(p => p[0]), ys = t.points.map(p => p[1]), top = Math.min(...ys), low = Math.max(...ys), down = STAND.h - low, left = Math.min(...xs), right = Math.max(...xs);
  return { x: r2(t.box.x), y: r2(t.box.y + down), w: r2(t.box.w), h: r2(t.box.h), cut: t.points.map(([x, y]): P => [r2(x), r2(y + down)]), size: { w: r2(right - left), h: r2(low - top) } };
}
export const standLine = (s: Pick<StandPlan, 'x' | 'y' | 'w' | 'h' | 'cut'>): P[] => s.cut ?? [[s.x, s.y], [s.x + s.w, s.y], [s.x + s.w, s.y + s.h], [s.x, s.y + s.h]];
export const standPath = (line: P[]) => svgPath([...line.map((p, i) => ({ t: i ? 'L' as const : 'M' as const, p })), { t: 'Z' as const }]);
export const standSize = (line: P[]) => { const x = line.map(p => p[0]), y = line.map(p => p[1]); return { w: Math.max(...x) - Math.min(...x), h: Math.max(...y) - Math.min(...y) }; };

/** The house entrance: its size, and where a point of the 900 x 1363.8 space lands in it (a, b, c, d, e, f as in a canvas transform). */
export const STAND_SCENE = { w: 1020, h: 820, at: [0.3172, -0.01556, 0, 0.3512, 274, 711 - 0.3512 * 1363.8] as [number, number, number, number, number, number] };

/**
 * Colour past the cut line, so a cut a little off never shows white. In place, on RGBA pixels: `inside` marks the finished piece; the rim of
 * `trim` pixels (soft edges, a halo of the old background) and `grow` pixels outside take the colour of the drawing next to them.
 */
export function standBleed(d: Uint8Array | Uint8ClampedArray, w: number, h: number, inside: Uint8Array, trim: number, grow: number) {
  const level = new Int16Array(w * h).fill(-1); let ring: number[] = [];
  // how deep inside each pixel is, up to `trim`
  const core = Uint8Array.from(inside);
  for (let k = 0; k < trim; k++) { const gone: number[] = []; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (core[i] && ((x > 0 && !core[i - 1]) || (x < w - 1 && !core[i + 1]) || (y > 0 && !core[i - w]) || (y < h - 1 && !core[i + w]))) gone.push(i); } for (const i of gone) core[i] = 0; }
  for (let i = 0; i < core.length; i++) if (core[i]) level[i] = 0;
  const near = (i: number) => { const x = i % w, out: number[] = []; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, j = i + dy * w + dx; if ((dx || dy) && X >= 0 && X < w && j >= 0 && j < level.length) out.push(j); } return out; };
  for (let i = 0; i < level.length; i++) if (level[i] < 0 && near(i).some(j => level[j] === 0)) ring.push(i);
  for (let k = 1; k <= trim + grow && ring.length; k++) {
    for (const i of ring) { let r = 0, g = 0, b = 0, n = 0; for (const j of near(i)) if (level[j] >= 0 && level[j] < k) { r += d[j * 4]; g += d[j * 4 + 1]; b += d[j * 4 + 2]; n++; } if (n) { d[i * 4] = r / n; d[i * 4 + 1] = g / n; d[i * 4 + 2] = b / n; d[i * 4 + 3] = 255; } }
    for (const i of ring) level[i] = k;
    const next = new Set<number>(); for (const i of ring) for (const j of near(i)) if (level[j] < 0) next.add(j); ring = [...next];
  }
}

const f1 = (v: number) => (Math.round(v * 10) / 10).toString();
/** The finished stand at the house entrance, as SVG. The product page and the proof the staff see are this same drawing. `photo` and `art` are picture addresses; `art` is already turned. */
export function standSceneSvg(o: { photo: string; art: string; plan: Pick<StandPlan, 'x' | 'y' | 'w' | 'h' | 'cut'>; id?: string }): string {
  const { w, h, at } = STAND_SCENE, line = standLine(o.plan), d = standPath(line), m = `matrix(${at.join(' ')})`, id = o.id ?? 'st', foot = line.filter(p => p[1] > STAND.h - 14).map(p => p[0]), a = foot.length > 1 ? Math.min(...foot) : 330, b = foot.length > 1 ? Math.max(...foot) : 570;
  const on = (x: number, y: number) => `${f1(at[0] * x + at[4])} ${f1(at[1] * x + at[3] * y + at[5])}`, H = STAND.h;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><defs><clipPath id="${id}c"><path d="${d}"/></clipPath><filter id="${id}b" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="2.2"/></filter><filter id="${id}f" x="-20%" y="-300%" width="140%" height="700%"><feGaussianBlur stdDeviation="3.4"/></filter></defs>`
    + `<image xlink:href="${o.photo}" href="${o.photo}" width="${w}" height="${h}"/>`
    + `<g transform="translate(-21 2)" opacity=".2" filter="url(#${id}b)"><path d="${d}" transform="${m}" fill="#1d2430"/></g>`
    + `<path d="M${on(a, H - 4)}L${on(b, H - 4)}L${on(b - 20, H + 26)}L${on(a - 60, H + 26)}Z" fill="#14181f" opacity=".45" filter="url(#${id}f)"/>`
    + [4, 3, 2, 1].map(k => `<path d="${d}" transform="translate(${f1(-k * 0.95)} ${f1(-k * 0.12)}) ${m}" fill="${k === 4 ? '#b9bec4' : '#dfe2e5'}"/>`).join('')
    + `<g transform="${m}"><g clip-path="url(#${id}c)"><path d="${d}" fill="#fff"/><image xlink:href="${o.art}" href="${o.art}" x="${o.plan.x}" y="${o.plan.y}" width="${o.plan.w}" height="${o.plan.h}" preserveAspectRatio="none"/></g></g></svg>`;
}
/** The stand flat, with its cut line (pink) and its size. */
export function standFlatSvg(o: { art: string; plan: Pick<StandPlan, 'x' | 'y' | 'w' | 'h' | 'cut'>; id?: string }): string {
  const line = standLine(o.plan), d = standPath(line), id = o.id ?? 'fl', s = standSize(line), x0 = Math.min(...line.map(p => p[0])), y0 = Math.min(...line.map(p => p[1])), t = 'font-family="Helvetica, Arial, sans-serif" font-size="40" fill="#10254a" text-anchor="middle"', cm = (v: number) => `${(v / 10).toFixed(1)} cm`;
  const X = x0 + s.w + 55, Y = STAND.h + 55;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="-160 -60 1220 1540" width="1220" height="1540" direction="ltr"><defs><clipPath id="${id}c"><path d="${d}"/></clipPath></defs><rect x="-160" y="-60" width="1220" height="1540" fill="#eef2f6"/>`
    + `<g clip-path="url(#${id}c)"><path d="${d}" fill="#fff"/><image xlink:href="${o.art}" href="${o.art}" x="${o.plan.x}" y="${o.plan.y}" width="${o.plan.w}" height="${o.plan.h}" preserveAspectRatio="none"/></g><path d="${d}" fill="none" stroke="#e0245e" stroke-width="6" stroke-linejoin="round"/>`
    + `<g stroke="#10254a" stroke-width="3"><path d="M${f1(x0)} ${Y - 22}V${Y + 2}M${f1(x0 + s.w)} ${Y - 22}V${Y + 2}M${f1(x0)} ${Y - 10}H${f1(x0 + s.w)}"/><path d="M${f1(X - 22)} ${f1(y0)}H${f1(X + 2)}M${f1(X - 22)} ${STAND.h}H${f1(X + 2)}M${f1(X - 10)} ${f1(y0)}V${STAND.h}"/></g>`
    + `<text x="${f1(x0 + s.w / 2)}" y="${Y + 48}" ${t}>${cm(s.w)}</text><text transform="translate(${f1(X + 40)} ${f1(y0 + s.h / 2)}) rotate(90)" ${t}>${cm(s.h)}</text></svg>`;
}
