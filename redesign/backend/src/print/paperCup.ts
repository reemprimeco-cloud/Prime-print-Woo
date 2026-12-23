/**
 * The printed paper cups (8 oz and 4 oz): the paper that goes around the cup, where the customer's design sits on it, and how it looks on the cup.
 * Pure functions with no Node modules, so the product page, the proof and the print file all show the same thing.
 * Millimetres, y downwards, from the top left corner of the upright cut line. Outlines come from the shop's own cut files.
 */
import { coverScale, coversArea, spin, type Edge, type FacePlan, type P, type Pixels } from './cardDesign.ts';

export type CupSize = '8oz' | '4oz';
type Arc = [number, number, number];   // centre x, centre y, radius
export type PaperCup = {
  size: CupSize; w: number; h: number; /** paper around the cut line that is printed too, mm at most */ bleed: number;
  /** The example's logo: its centre, and the box it fits in */ logo: { x: number; y: number; w: number; h: number };
  top: Arc; bottom: Arc; apex: P; /** half of the angle the paper covers, radians */ half: number;
  cut: P[]; print: P[];
  photo: { file: string; w: number; h: number; top: P; bottom: P; rTop: number; rBottom: number; kTop: number; kBottom: number; tilt: number };
};
export const PAPER_CUPS: Record<CupSize, PaperCup> = {
  '8oz': {
    size: '8oz', w: 234.636, h: 104.04, bleed: 2.3, logo: { x: 117.318, y: 43, w: 40, h: 40 },
    top: [114.575, 360.107, 360.132], bottom: [115.632, 363.88, 274.816], apex: [110.899, 362.772], half: 0.33083,
    photo: { file: 'paper-cup-8oz.webp', w: 900, h: 1338, top: [432.28, 490.45], bottom: [316.87, 1217.08], rTop: 325.01, rBottom: 239.23, kTop: 0.1271, kBottom: 0.2183, tilt: 0.1571 },
    cut: [[19.872,12.684],[26.85,10.826],[33.884,9.121],[40.957,7.558],[48.073,6.144],[55.224,4.875],[62.41,3.755],[69.621,2.78],[76.86,1.95],[84.116,1.269],[91.394,0.733],[98.682,0.341],[105.981,0.098],[113.284,0],[120.586,0.05],[127.889,0.244],[135.184,0.583],[142.469,1.071],[149.74,1.702],[156.99,2.478],[164.218,3.401],[171.422,4.469],[178.597,5.685],[185.737,7.044],[192.839,8.548],[199.902,10.199],[206.915,11.994],[213.879,13.932],[220.793,16.018],[227.644,18.248],[234.442,20.624],[234.34,20.894],[234.636,21.002],[209.405,90.652],[209.338,90.671],[207.839,94.974],[204.682,104.04],[200.9,102.672],[194.836,100.7],[186.637,98.352],[181.786,97.109],[176.456,95.859],[170.667,94.629],[164.437,93.451],[157.787,92.351],[150.728,91.36],[143.288,90.507],[135.481,89.816],[127.328,89.325],[118.844,89.053],[110.176,89.064],[101.741,89.365],[93.585,89.921],[85.753,90.688],[78.292,91.627],[71.243,92.696],[64.654,93.858],[58.568,95.068],[53.033,96.291],[48.091,97.478],[40.16,99.602],[35.137,101.112],[33.383,101.689],[29.401,102.681],[25.89,101.424],[24.437,96.858],[22.253,90.01],[22.211,90.009],[0,21.609],[6.018,16.909],[6.145,17.066],[6.068,16.832],[12.94,14.683]],
    print: [[18.039,11.061],[25.151,9.121],[32.317,7.341],[39.525,5.708],[46.776,4.23],[54.061,2.904],[61.382,1.734],[68.73,0.714],[76.107,-0.154],[83.499,-0.868],[90.915,-1.43],[98.342,-1.841],[105.776,-2.098],[113.216,-2.203],[120.656,-2.154],[128.097,-1.955],[135.529,-1.604],[142.951,-1.099],[150.359,-0.444],[157.746,0.362],[165.11,1.322],[172.449,2.432],[179.76,3.697],[187.033,5.111],[194.267,6.676],[201.462,8.395],[208.609,10.264],[215.702,12.282],[222.746,14.454],[229.726,16.776],[236.649,19.252],[236.547,19.533],[236.847,19.645],[211.113,92.281],[211.045,92.302],[209.514,96.789],[206.293,106.244],[202.443,104.819],[196.263,102.765],[187.913,100.319],[182.97,99.026],[177.54,97.725],[171.642,96.444],[165.297,95.219],[158.519,94.074],[151.329,93.044],[143.749,92.157],[135.796,91.441],[127.49,90.932],[118.846,90.652],[110.013,90.667],[101.42,90.984],[93.109,91.568],[85.129,92.37],[77.527,93.352],[70.347,94.47],[63.632,95.685],[57.43,96.949],[51.789,98.227],[46.753,99.467],[38.673,101.684],[33.555,103.261],[31.769,103.863],[27.71,104.9],[24.134,103.59],[22.654,98.829],[20.435,91.69],[20.391,91.689],[-2.211,20.376],[3.924,15.473],[4.051,15.637],[3.972,15.393],[10.974,13.149]],
  },
  '4oz': {
    size: '4oz', w: 181.987, h: 68.778, bleed: 1.8, logo: { x: 90.999, y: 26.769, w: 26.42, h: 26.42 },
    top: [90.322, 263.053, 263.08], bottom: [90.324, 263.048, 207.216], apex: [86.439, 274.032], half: 0.34101,
    photo: { file: 'paper-cup-4oz.webp', w: 900, h: 1084, top: [425.1, 381.82], bottom: [332.14, 966.74], rTop: 325.01, rBottom: 239.23, kTop: 0.1023, kBottom: 0.1757, tilt: 0.1571 },
    cut: [[181.819,16.397],[160.506,9.507],[138.682,4.456],[116.508,1.281],[94.148,0],[71.753,0.628],[49.497,3.161],[27.538,7.574],[6.056,13.836],[5.964,13.882],[0,18.655],[16.213,66.594],[23.849,66.77],[23.93,66.76],[40.868,61.821],[58.166,58.342],[75.694,56.349],[93.331,55.855],[110.944,56.861],[128.412,59.362],[145.599,63.341],[162.411,68.778],[162.744,68.615],[181.987,16.743]],
    print: [[163.439,69.382],[161.685,70.233],[144.424,64.654],[127.631,60.766],[110.564,58.323],[93.355,57.338],[76.123,57.821],[58.998,59.769],[42.097,63.168],[25.321,68.058],[24.94,68.107],[15.875,67.901],[-1.006,17.988],[6.108,12.294],[6.542,12.068],[28.003,5.815],[49.832,1.425],[71.956,-1.092],[94.218,-1.715],[116.446,-0.443],[138.489,2.714],[160.184,7.735],[182.092,14.817],[182.994,16.674]],
  },
};
export const isCupSize = (v: unknown): v is CupSize => v === '8oz' || v === '4oz';
export const cupPath = (pts: P[]) => 'M' + pts.map(p => p.join(' ')).join('L') + 'Z';

/** The part of a design that has something on it, as shares of its width and height: the empty margins of a logo file must not make the logo small. */
export type Ink = { x: number; y: number; w: number; h: number };
export function inkBox({ data: d, w, h }: Pixels, edge: Edge): Ink {
  const q = [1, 3, 5].map(i => parseInt(edge.c.slice(i, i + 2), 16)), flat = !edge.clear && edge.even >= 0.9;
  if (!edge.clear && !flat) return { x: 0, y: 0, w: 1, h: 1 };
  let l = w, t = h, r = -1, b = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4;
    if (d[o + 3] < 40 || (flat && Math.max(Math.abs(d[o] - q[0]), Math.abs(d[o + 1] - q[1]), Math.abs(d[o + 2] - q[2])) < 30)) continue;
    if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y;
  }
  return r < 0 ? { x: 0, y: 0, w: 1, h: 1 } : { x: l / w, y: t / h, w: (r + 1 - l) / w, h: (b + 1 - t) / h };
}

/** Where a design of iw x ih goes. `zoom` 1 = the size of the example; `dx`, `dy`: how far its middle is from the example's place, mm; `rot`: turned clockwise round that middle. The rectangle is the design before it is turned, and turns round its own middle. */
export function cupPlace(c: PaperCup, iw: number, ih: number, ink: Ink, zoom: number, dx = 0, dy = 0, rot = 0) {
  const k = Math.min(c.logo.w / (iw * ink.w), c.logo.h / (ih * ink.h)) * zoom, w = iw * k, h = ih * k;
  const [ox, oy] = spin((0.5 - ink.x - ink.w / 2) * w, (0.5 - ink.y - ink.h / 2) * h, rot);   // from the middle of what is drawn to the middle of the file
  return { x: c.logo.x + dx + ox - w / 2, y: c.logo.y + dy + oy - h / 2, w, h };
}
/** The zoom and place at which the whole file covers the paper, for a design drawn for the full cup. */
export function cupFill(c: PaperCup, iw: number, ih: number, ink: Ink, rot = 0) {
  const k = coverScale(c.w + 2 * c.bleed, c.h + 2 * c.bleed, iw, ih, rot), [ox, oy] = spin((ink.x + ink.w / 2 - 0.5) * iw * k, (ink.y + ink.h / 2 - 0.5) * ih * k, rot), zoom = k / Math.min(c.logo.w / (iw * ink.w), c.logo.h / (ih * ink.h));
  return { zoom, dx: c.w / 2 + ox - c.logo.x, dy: c.h / 2 + oy - c.logo.y };
}
/** A logo starts at the example's size in the middle; a picture that runs to its own edges starts over the whole cup. */
export const cupStart = (c: PaperCup, e: Edge, iw: number, ih: number, ink: Ink) => (e.clear || e.even >= 0.7 ? { zoom: 1, dx: 0, dy: 0 } : cupFill(c, iw, ih, ink));
export const cupCovers = (c: PaperCup, b: { x: number; y: number; w: number; h: number }, rot = 0) => coversArea(b, rot, -c.bleed, -c.bleed, c.w + c.bleed, c.h + c.bleed, 0.1);
export type CupPlan = FacePlan;

/** Pixels per mm of the flat paper used for the picture of the cup. */
export const FLAT = 7;
export const flatSize = (c: PaperCup) => ({ w: Math.round((c.w + 2 * c.bleed) * FLAT), h: Math.round((c.h + 2 * c.bleed) * FLAT) });

const reach = (o: P, dx: number, dy: number, a: Arc) => { const wx = o[0] - a[0], wy = o[1] - a[1], b = wx * dx + wy * dy; return -b + Math.sqrt(Math.max(0, b * b - (wx * wx + wy * wy - a[2] * a[2]))); };
/** The point of the paper at an angle around the cup (0 = the middle of the logo, facing us) and a height (0 top, 1 bottom). */
export function paperAt(c: PaperCup, turn: number, v: number): P {
  const mid = Math.atan2(c.logo.x - c.apex[0], c.apex[1] - c.logo.y), a = mid + turn / (2 * Math.PI) * 2 * c.half / 1.03, dx = Math.sin(a), dy = -Math.cos(a);   // the ends overlap by about 3% where the paper is glued
  const r0 = reach(c.apex, dx, dy, c.top), r1 = reach(c.apex, dx, dy, c.bottom), r = r0 + (r1 - r0) * v;
  return [c.apex[0] + dx * r, c.apex[1] + dy * r];
}
const maps = new Map<CupSize, { at: Int32Array; uv: Float32Array }>();
/** For every printed pixel of the photo, its place on the flat paper. Worked out once. */
function mapOf(c: PaperCup, photo: Uint8ClampedArray | Uint8Array) {
  const had = maps.get(c.size); if (had) return had;
  const { w: W, h: H, top: T, bottom: B, rTop, rBottom, kTop, kBottom, tilt } = c.photo, ca = Math.cos(tilt), sa = Math.sin(tilt), ax = (B[0] - T[0]) * ca + (B[1] - T[1]) * sa, ay = (B[1] - T[1]) * ca - (B[0] - T[0]) * sa;
  const at: number[] = [], uv: number[] = [], mask = W * H * 2 * 4;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x; if (photo[mask + i * 4] < 3) continue;
    const px = (x + .5 - T[0]) * ca + (y + .5 - T[1]) * sa, py = (y + .5 - T[1]) * ca - (x + .5 - T[0]) * sa;
    let v = py / ay, s = 0;
    for (let n = 0; n < 14; n++) { const r = rTop + (rBottom - rTop) * v; s = Math.min(1, Math.max(-1, (px - ax * v) / r)); v = (py - (kTop + (kBottom - kTop) * v) * r * Math.sqrt(1 - s * s)) / ay; }
    const p = paperAt(c, Math.asin(s), Math.min(1, Math.max(0, v)));
    at.push(i); uv.push((p[0] + c.bleed) * FLAT - .5, (p[1] + c.bleed) * FLAT - .5);
  }
  const m = { at: Int32Array.from(at), uv: Float32Array.from(uv) }; maps.set(c.size, m); return m;
}
/**
 * The cup with the paper around it. `photo`: the three pictures of the blank cup, one under the other, RGBA. `flat`: the paper as it will be printed,
 * flatSize(c), RGBA with no clear parts. `out`: RGBA, the size of one picture.
 */
export function renderPaperCup(c: PaperCup, photo: Uint8ClampedArray | Uint8Array, flat: Pixels | null, out: Uint8ClampedArray | Uint8Array) {
  const n = c.photo.w * c.photo.h * 4; out.set(photo.subarray(0, n)); if (!flat) return;
  const { at, uv } = mapOf(c, photo), { data: d, w, h } = flat;
  for (let j = 0; j < at.length; j++) {
    const o = at[j] * 4, x = Math.min(w - 1.001, Math.max(0, uv[j * 2])), y = Math.min(h - 1.001, Math.max(0, uv[j * 2 + 1])), x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, p = (y0 * w + x0) * 4, q = p + w * 4, m = photo[n * 2 + o] / 255;
    for (let k = 0; k < 3; k++) {
      const ink = ((d[p + k] * (1 - fx) + d[p + 4 + k] * fx) * (1 - fy) + (d[q + k] * (1 - fx) + d[q + 4 + k] * fx) * fy) / 255, dark = photo[n + o + k], lit = photo[o + k];
      out[o + k] = lit * (1 - m) + (dark + (lit - dark) * ink) * m;
    }
  }
}
