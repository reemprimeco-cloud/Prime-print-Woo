/**
 * The customer's sticker on the shop's coffee cup photo: bent around the cup, outside on the front and inside on the far wall, with the cup's own
 * shading over it. Pure, so the product page and the proof the staff see are the same picture. Lengths are real centimetres on the cup (6.2 cm wide).
 */
/** `rot`: the sticker was turned clockwise by this many degrees; w and h are its size after that. */
export type CupFace = { w: number; h: number; x: number; y: number; rot?: number; same?: boolean };
export type CupPart = { outside?: CupFace; inside?: CupFace };
/** One design for every cup, or up to CUP_MAX_DESIGNS: the first is here with its number of cups, the others in `more`. */
export type CupDesign = CupPart & { approved: true; count?: number; more?: (CupPart & { count: number })[] };
/** Each design can have a file outside and one inside, and an order line takes 10 files. */
export const CUP_MAX_DESIGNS = 5;
/** Splits the cups between the designs as close to the wanted numbers as possible. The sum is always `total`, and every design gets a cup. */
export function shareCups(total: number, wanted: number[]): number[] {
  const n = wanted.length, sum = wanted.reduce((a, b) => a + b, 0); if (sum === total && wanted.every(x => x >= 1)) return wanted;
  const free = Math.max(0, total - n), exact = wanted.map(x => (sum > 0 ? x / sum : 1 / n) * total), out = exact.map(x => Math.max(1, Math.floor(x)));
  for (let left = n + free - out.reduce((a, b) => a + b, 0); left !== 0; left -= Math.sign(left)) {
    const by = (i: number) => (exact[i] - out[i]) * Math.sign(left), can = out.map((_, i) => i).filter(i => left > 0 || out[i] > 1), at = can.reduce((a, b) => (by(b) > by(a) ? b : a), can[0]);
    if (at == null) break; out[at] += Math.sign(left);
  }
  return out;
}
/** Every design of a line with the number of cups to print it on. */
export function cupDesigns(c: CupDesign, total: number): (CupPart & { count: number })[] {
  const all: CupPart[] = [{ outside: c.outside, inside: c.inside }, ...(c.more ?? [])];
  const counts = shareCups(total, all.length > 1 ? [c.count ?? 1, ...c.more!.map(m => m.count)] : [total]);
  return all.map((d, i) => ({ outside: d.outside, inside: d.inside, count: counts[i] }));
}
export const cupsText = (n: number) => ({ en: n === 1 ? '1 cup' : `${n} cups`, ar: n === 1 ? 'فنجان واحد' : n === 2 ? 'فنجانان' : n % 100 >= 3 && n % 100 <= 10 ? `${n} فناجين` : `${n} فنجاناً` });
/** The lines of the order that say what is printed: one per side, or one per design when there are several. */
export function cupSpec(c: CupDesign, total: number) {
  const size = (f: CupFace, ar: boolean) => `${f.w} × ${f.h} ${ar ? 'سم' : 'cm'}`, all = cupDesigns(c, total);
  if (all.length === 1) return ([['outside', 'Outside the cup', 'خارج الفنجان'], ['inside', 'Inside the cup', 'داخل الفنجان']] as const).flatMap(([k, en, ar]) => { const f = c[k]; return f ? [{ group: { en, ar }, value: { en: size(f, false), ar: size(f, true) } }] : []; });
  return all.map((d, i) => { const n = cupsText(d.count); return { group: { en: `Design ${i + 1}`, ar: `التصميم ${i + 1}` }, value: {
    en: [n.en, d.outside && `outside ${size(d.outside, false)}`, d.inside && `inside ${size(d.inside, false)}`].filter(Boolean).join(', '),
    ar: [n.ar, d.outside && `خارج ${size(d.outside, true)}`, d.inside && `داخل ${size(d.inside, true)}`].filter(Boolean).join('، ') } }; });
}
export type CupSide = 'outside' | 'inside';
type Pix = { data: Uint8ClampedArray | Uint8Array; w: number; h: number };

export const CUP_PHOTO = { w: 720, h: 580 };         // the photo's own units; the file is twice as large
/** Photo units in 1 cm. */
export const CUP_CM = 555 / 6.2;
const CM = CUP_CM, X0 = 355, OY = 250;  // photo units in 1 cm, the cup's axis, and how far down the original photo this crop starts
/** Half the cup's width at each height, read from the photo. */
const EDGE: [number, number][] = [[392, 262], [400, 257], [440, 246], [480, 238], [520, 230], [560, 220], [600, 206], [640, 190], [660, 179], [680, 166], [700, 151], [720, 130], [765, 112]];
const RADIUS = Float32Array.from({ length: CUP_PHOTO.h + 1 }, (_, y) => {
  const v = Math.max(EDGE[0][0], y + OY), i = EDGE.findIndex(([at]) => v <= at); if (i <= 0) return i ? EDGE[EDGE.length - 1][1] : EDGE[0][1];
  const [p, rp] = EDGE[i - 1], [q, rq] = EDGE[i]; return rp + (rq - rp) * (v - p) / (q - p);
});
const radius = (y: number) => RADIUS[y < 0 ? 0 : y > CUP_PHOTO.h ? CUP_PHOTO.h : y | 0];
const tilt = (y: number) => 0.19 + 0.16 * Math.min(1, Math.max(0, (y + OY - 395) / 370));   // the camera looks down a little more on the lower part
/** Where a face starts, and how much of it shows: the front of the cup, and the far wall above the front lip. */
const MID: Record<CupSide, number> = { outside: 575 - OY, inside: 343 - OY };
export const CUP_ROOM: Record<CupSide, { h: number; x: number }> = { outside: { h: 3.2, x: 1.5 }, inside: { h: 0.9, x: 1.2 } };

/** The part of a picture that has something on it. The page and the print file cut a turned sticker with it. */
export function inkEdges(d: Uint8ClampedArray | Uint8Array, w: number, h: number) {
  let l = w, t = h, r = -1, b = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 8) { if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y; }
  return r < 0 ? null : { x: l, y: t, w: r - l + 1, h: b - t + 1 };
}
const r1 = (n: number) => Math.round(n * 10) / 10;
/** Widths offered for a design of this proportion (width / height), cm. About 3 cm to start with. */
export function cupWidths(side: CupSide, ratio: number) {
  const max = side === 'outside' ? Math.min(4, CUP_ROOM.outside.h * ratio) : Math.min(4, CUP_ROOM.inside.h * ratio);
  const start = side === 'outside' ? (ratio >= 1 ? 3 : 3 * ratio) : Math.min(3, 0.75 * ratio), min = side === 'outside' ? Math.min(max, ratio >= 1 ? 1.5 : 1.5 * ratio) : max * 0.4;
  return { min: Math.max(0.2, r1(min)), max: Math.max(0.2, Math.floor(max * 10 + 1e-6) / 10), start: Math.max(0.2, Math.min(Math.floor(max * 10 + 1e-6) / 10, r1(start))) };
}
/** How far up or down it may move and still show whole. */
export const cupDy = (side: CupSide, h: number) => Math.max(0, r1((CUP_ROOM[side].h + 0.1 - h) / 2));

/** How far left or right it may move and stay on the side that faces the camera. */
export const cupDx = (side: CupSide, w: number) => Math.max(0, r1(Math.min(CUP_ROOM[side].x, (side === 'outside' ? 2.1 : 2.3) - w / 2)));

/** Paints the faces on a copy of the photo's pixels. `art` is the design as printed, cut to its edges. */
export function renderCup(photo: Pix, faces: { side: CupSide; face: CupFace; art: Pix }[], out: Uint8ClampedArray | Uint8Array, fine = true) {
  out.set(photo.data); const s = photo.w / CUP_PHOTO.w, points = fine ? 4 : 1;   // four points in each pixel keep small print smooth
  for (const { side, face, art } of faces) {
    const inside = side === 'inside', y0 = MID[side] + face.y * CM, w = face.w * CM, h = face.h * CM, x0 = face.x * CM, R0 = inside ? 258 : radius(y0);
    const reach = Math.min(R0, w / 2 + Math.abs(x0)) + 4, bow = R0 * (1 - Math.sqrt(1 - Math.min(0.98, reach / R0) ** 2)) * (inside ? 0.18 : 0.36) + 4, aw = art.w, ah = art.h, d = art.data;
    const px0 = Math.max(0, Math.floor((X0 - reach) * s)), px1 = Math.min(photo.w - 1, Math.ceil((X0 + reach) * s)), py0 = Math.max(0, Math.floor((y0 - h / 2 - (inside ? 2 : bow)) * s)), py1 = Math.min(photo.h - 1, Math.ceil((y0 + h / 2 + (inside ? bow : 2)) * s));
    for (let py = py0; py <= py1; py++) for (let px = px0; px <= px1; px++) {
      let a = 0, cr = 0, cg = 0, cb = 0;
      for (let k = 0; k < points; k++) {
        const x = (px + (fine ? (k & 1 ? 0.75 : 0.25) : 0.5)) / s - X0, y = (py + (fine ? (k & 2 ? 0.75 : 0.25) : 0.5)) / s;
        if (inside) { const ex = x / 262, ey = (y - 345 + OY) / 47; if (ex * ex + ey * ey > 1) continue; }   // only the wall that shows inside the rim
        let v = y, R = R0, sin = x / R;
        for (let i = 0; i < 3; i++) { if (!inside) { R = radius(v); sin = x / R; } if (sin > 0.985 || sin < -0.985) break; const bend = R * (1 - Math.sqrt(1 - sin * sin)); v = inside ? y - 0.18 * bend : y + tilt(v) * bend; if (inside) break; }
        const t = (v - y0) / h + 0.5; if (sin > 0.985 || sin < -0.985 || t < 0 || t >= 1) continue;
        const u = (Math.asin(sin) * R - x0) / w + 0.5; if (u < 0 || u >= 1) continue;
        const fx = Math.max(0, u * aw - 0.5), fy = Math.max(0, t * ah - 0.5), ax = fx | 0, ay = fy | 0, sx = ax + 1 < aw ? 4 : 0, sy = ay + 1 < ah ? aw * 4 : 0, dx = fx - ax, dy = fy - ay, o = (ay * aw + ax) * 4;
        const q0 = (1 - dx) * (1 - dy) * d[o + 3], q1 = dx * (1 - dy) * d[o + sx + 3], q2 = (1 - dx) * dy * d[o + sy + 3], q3 = dx * dy * d[o + sx + sy + 3];
        a += q0 + q1 + q2 + q3; cr += q0 * d[o] + q1 * d[o + sx] + q2 * d[o + sy] + q3 * d[o + sx + sy];
        cg += q0 * d[o + 1] + q1 * d[o + sx + 1] + q2 * d[o + sy + 1] + q3 * d[o + sx + sy + 1]; cb += q0 * d[o + 2] + q1 * d[o + sx + 2] + q2 * d[o + sy + 2] + q3 * d[o + sx + sy + 2];
      }
      if (a <= 0) continue;
      const o = (py * photo.w + px) * 4, cover = a / (255 * points);   // the cup's own light and shade falls on the sticker too
      for (let j = 0; j < 3; j++) { const under = out[o + j]; out[o + j] = Math.min(255, under * (1 - cover) + cover * ((j === 0 ? cr : j === 1 ? cg : cb) / a) * Math.min(1.04, under / 246)); }
    }
  }
  return out;
}
