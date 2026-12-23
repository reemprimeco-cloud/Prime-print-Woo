/**
 * The square bukhour box: a sleeve and a framed tray, one of each on a 33 x 48 cm sheet. Everything comes from the shop's own die and print example.
 * Pure (no Node modules): the product page, the proof and the print file share it. Millimetres on the sheet, from its top left corner, y downwards.
 */
import { inkBox, type Ink } from './paperCup.ts';
import type { Edge } from './cardDesign.ts';

export { inkBox, type Ink };
export const BOX_SHEET = { w: 330, h: 480 };
export const BOX_CUT = 'M263.743 150.743L156.993 150.743L125.243 150.743L19.493 150.743L19.493 44.743L125.243 44.743L156.993 44.743L263.743 44.743L295.493 44.743L310.493 47.743L310.493 147.743L295.493 150.743L263.743 150.743M119.485 207.128L119.485 177.128L122.485 167.127L201.485 167.127L204.485 177.128L204.485 207.128M244.485 247.128L254.485 257.128M254.485 342.128L244.485 352.128L231.877 369.519L214.485 382.128L214.485 392.128L214.485 422.128L204.485 422.128L204.485 392.128M284.485 341.648C284.485 342.741 283.598 343.628 282.505 343.628C282.505 343.628 256.465 343.628 256.465 343.628C255.372 343.628 254.485 342.741 254.485 341.648M254.485 257.608C254.485 256.514 255.372 255.628 256.465 255.628C256.465 255.628 282.505 255.628 282.505 255.628C283.598 255.628 284.485 256.514 284.485 257.608M214.485 217.128L214.485 177.128L204.485 177.128M119.485 177.128L109.485 177.128L109.485 217.127L92.093 229.736L79.485 247.128L69.485 257.128M214.485 217.128L231.877 229.736L244.485 247.128M109.485 382.128L109.485 392.128L109.485 422.128L119.485 422.128L119.485 392.128M119.485 422.128L122.485 432.128L201.485 432.128L204.485 422.128M79.485 352.128L69.485 342.128M39.485 257.608C39.485 256.514 40.372 255.628 41.465 255.628C41.465 255.628 67.505 255.628 67.505 255.628C68.598 255.628 69.485 256.514 69.485 257.608M69.485 341.648C69.485 342.741 68.598 343.628 67.505 343.628C67.505 343.628 41.465 343.628 41.465 343.628C40.372 343.628 39.485 342.741 39.485 341.648M39.485 342.128L29.485 339.128L29.485 260.128L39.485 257.128M284.485 257.128L294.485 260.128L294.485 339.128L284.485 342.128M109.485 382.128L92.093 369.519L79.485 352.128';
export const BOX_CREASE = 'M214.485 247.128L231.877 229.736M214.485 352.128L231.877 369.519M109.485 352.128L92.093 369.519M109.485 247.128L92.093 229.736M109.485 352.128L109.485 247.128L214.485 247.128L214.485 352.128L109.485 352.128L79.485 352.128L79.485 247.128L109.485 247.128L109.485 217.127L214.485 217.127L214.485 247.128L244.485 247.128L244.485 352.128L214.485 352.128L214.485 382.128L109.485 382.128L109.485 352.128M295.493 150.743L295.493 44.743M263.743 150.743L263.743 44.743M156.993 44.743L156.993 150.743M125.243 150.743L125.243 44.743M204.485 177.128L119.485 177.128M204.485 207.128L119.485 207.128M69.485 257.608L69.485 341.648M39.485 257.128L39.485 342.128M204.485 392.128L119.485 392.128M204.485 422.128L119.485 422.128M254.485 341.648L254.485 257.608M284.485 257.608L284.485 341.648';
export type Rect = { x: number; y: number; w: number; h: number };
/** What is printed, with its bleed: the strip of the sleeve and the block of the tray. */
export const SLEEVE: Rect = { x: 15.714, y: 37.958, w: 300, h: 120 }, TRAY: Rect = { x: 20, y: 158.722, w: 290, h: 281.95 };
/** The sleeve's two big faces between their creases, and its finished measures: across, along the opening, and height. */
export const FRONT: Rect = { x: 156.993, y: 44.743, w: 106.75, h: 106 }, BACK: Rect = { x: 19.493, y: 44.743, w: 105.75, h: 106 };
export const BOX = { a: 106.75, b: 106, h: 31.75, tray: 105, wall: 30, rim: 10 };

/** The two narrow sides of the sleeve: the one before the front on the sheet, and the one after it. */
export const LEFT: Rect = { x: 125.243, y: 44.743, w: 31.75, h: 106 }, RIGHT: Rect = { x: 263.743, y: 44.743, w: 31.75, h: 106 };

/** A design the customer sends: for the front, the back, both narrow sides at once, or a background under them all, the way the sleeve lies on the sheet. */
export type BoxSide = 'base' | 'front' | 'back' | 'sides';
/** A face of the sleeve. */
export type BoxFace = 'whole' | 'front' | 'back' | 'left' | 'right';
export const facesOf = (s: BoxSide): BoxFace[] => (s === 'sides' ? ['left', 'right'] : s === 'base' ? ['whole'] : [s]);
const main = (s: BoxSide): BoxFace => facesOf(s)[0];
/** How the design reads on the box: 0 = the tray slides out at its side (the print example), 1 = the tray slides out below it. */
export type BoxTurn = 0 | 1;
/**
 * Turns the design's own frame (u to the right, v down, from the top left corner of the face as it is read) into the sheet: x = m0 u + m2 v + m4, y = m1 u + m3 v + m5.
 * The narrow sides always read with their top at the front face.
 */
export function boxFrame(face: BoxFace, turn: BoxTurn): { w: number; h: number; m: [number, number, number, number, number, number]; deg: 0 | 90 | 270 } {
  if (face === 'whole') return { w: SLEEVE.w, h: SLEEVE.h, m: [1, 0, 0, 1, SLEEVE.x, SLEEVE.y], deg: 0 };
  const r = { front: FRONT, back: BACK, left: LEFT, right: RIGHT }[face];
  if (turn === 1 && (face === 'front' || face === 'back')) return { w: r.w, h: r.h, m: [1, 0, 0, 1, r.x, r.y], deg: 0 };
  return face === 'front' || face === 'left' ? { w: r.h, h: r.w, m: [0, 1, -1, 0, r.x + r.w, r.y], deg: 90 } : { w: r.h, h: r.w, m: [0, -1, 1, 0, r.x, r.y + r.h], deg: 270 };
}
const box2 = (x0: number, y0: number, x1: number, y1: number): Rect => ({ x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) });
/** A place in the design's frame as a rectangle of the sheet, and back. */
export function onSheet(face: BoxFace, turn: BoxTurn, p: Rect): Rect {
  const { m } = boxFrame(face, turn), at = (u: number, v: number) => [m[0] * u + m[2] * v + m[4], m[1] * u + m[3] * v + m[5]] as const;
  return box2(...at(p.x, p.y), ...at(p.x + p.w, p.y + p.h));
}
function inFrame(face: BoxFace, turn: BoxTurn, r: Rect): Rect {
  const { m } = boxFrame(face, turn), at = (x: number, y: number) => [m[0] * (x - m[4]) + m[1] * (y - m[5]), m[2] * (x - m[4]) + m[3] * (y - m[5])] as const;
  return box2(...at(r.x, r.y), ...at(r.x + r.w, r.y + r.h));
}
/** The part of the sheet a design may print on: its own face with the bleed at the cut edges; the front may run on over the whole sleeve. */
export const clipOf = (face: BoxFace): Rect => (face === 'front' || face === 'whole' ? SLEEVE : face === 'back' ? { x: SLEEVE.x, y: SLEEVE.y, w: LEFT.x - SLEEVE.x, h: SLEEVE.h } : { x: (face === 'left' ? LEFT : RIGHT).x, y: SLEEVE.y, w: LEFT.w, h: SLEEVE.h });
const FIT: Record<BoxSide, { w: number; h: number }> = { base: { w: SLEEVE.w, h: SLEEVE.h }, front: { w: 64, h: 60 }, back: { w: 58, h: 40 }, sides: { w: 60, h: 18 } };   // front: the logo of the print example
/** Where a design of iw x ih goes. `zoom` 1 = the size of the example; `dx`, `dy`: its middle from the middle of the face, mm. */
export function boxPlace(side: BoxSide, turn: BoxTurn, iw: number, ih: number, ink: Ink, zoom: number, dx = 0, dy = 0): Rect {
  const f = boxFrame(main(side), turn), k = Math.min(FIT[side].w / (iw * ink.w), FIT[side].h / (ih * ink.h)) * zoom, w = iw * k, h = ih * k;
  return { x: f.w / 2 + dx - (ink.x + ink.w / 2) * w, y: f.h / 2 + dy - (ink.y + ink.h / 2) * h, w, h };
}
/** The zoom and place at which the whole file covers its face with the bleed, or the whole strip of the sleeve. */
export function boxFill(side: BoxSide, turn: BoxTurn, what: 'face' | 'sleeve', iw: number, ih: number, ink: Ink) {
  const face = main(side), f = boxFrame(face, turn), one = Math.min(FIT[side].w / (iw * ink.w), FIT[side].h / (ih * ink.h));
  const t = inFrame(face, turn, what === 'sleeve' ? SLEEVE : face === 'front' ? { x: FRONT.x - 0.4, y: SLEEVE.y, w: FRONT.w + 0.8, h: SLEEVE.h } : face === 'left' ? { x: LEFT.x, y: LEFT.y - 7.3, w: LEFT.w, h: LEFT.h + 14.6 } : clipOf(face))   /* both narrow sides have the same place, turned round */, k = Math.max(t.w / iw, t.h / ih);
  return { zoom: k / one, dx: t.x + t.w / 2 - f.w / 2 + (ink.x + ink.w / 2 - 0.5) * iw * k, dy: t.y + t.h / 2 - f.h / 2 + (ink.y + ink.h / 2 - 0.5) * ih * k };
}
/** A logo starts in the middle at the example's size; a picture that runs to its own edges starts over the whole face. A small motif for the sides starts repeated along them. */
export const boxStart = (side: BoxSide, turn: BoxTurn, e: Edge, iw: number, ih: number, ink: Ink) => {
  const logo = side !== 'base' && (e.clear || e.even >= 0.7); return { ...(logo ? { zoom: 1, dx: 0, dy: 0 } : boxFill(side, turn, 'face', iw, ih, ink)), tile: side === 'sides' && logo && iw * ink.w < 2.2 * ih * ink.h };
};
/** Every place a design is printed at: both narrow sides, and a repeated motif side by side along its face. */
export function boxSpots(side: BoxSide, turn: BoxTurn, p: Rect & { tile?: boolean }): { face: BoxFace; at: Rect }[] {
  return facesOf(side).flatMap(face => {
    if (!p.tile || p.w < 3) return [{ face, at: p }];
    const f = boxFrame(face, turn), n = Math.max(1, Math.floor(f.w / p.w + 0.15)), step = f.w / n, out: { face: BoxFace; at: Rect }[] = [], shift = p.x + p.w / 2 - f.w / 2;   // a whole number of repeats, so none is cut in half at the ends
    for (let i = -Math.ceil(Math.abs(shift) / step) - 1; i <= n + Math.ceil(Math.abs(shift) / step); i++) { const x = shift + step * (i + 0.5) - p.w / 2; if (x + p.w > -7.3 && x < f.w + 7.3) out.push({ face, at: { x, y: p.y, w: p.w, h: p.h } }); }
    return out;
  });
}
export const holds = (o: Rect, i: Rect) => o.x <= i.x + 0.05 && o.y <= i.y + 0.05 && o.x + o.w >= i.x + i.w - 0.05 && o.y + o.h >= i.y + i.h - 0.05;

export type Part = { side: BoxSide; crop: Ink };
/**
 * One file for the whole box, shared out over the sleeve. A file on the shop's own sheet gives its sleeve strip as it is, and a file with the proportions of
 * the strip covers it. A logo with a separate line of details well below it gives the front and the back. Anything else on one colour goes on the front;
 * a full picture goes round the sleeve. `px`: a small copy of the file, `edge`: its edge colours.
 */
export function shareOut(px: { data: Uint8ClampedArray | Uint8Array; w: number; h: number }, edge: Edge): { kind: 'sheet' | 'strip' | 'logo' | 'split' | 'photo'; parts: Part[]; tray?: string } {
  const r = px.w / px.h, all: Ink = { x: 0, y: 0, w: 1, h: 1 }, hex = (x: number, y: number) => { const o = (Math.round(y * (px.h - 1)) * px.w + Math.round(x * (px.w - 1))) * 4, d = px.data; return d[o + 3] < 128 ? '#ffffff' : '#' + [0, 1, 2].map(i => d[o + i].toString(16).padStart(2, '0')).join(''); };
  if (Math.abs(r - BOX_SHEET.w / BOX_SHEET.h) < 0.012) {
    const white = [[0.02, 0.5], [0.98, 0.5], [0.5, 0.985], [0.5, 0.02]].every(([x, y]) => hex(x, y) === '#ffffff' || parseInt(hex(x, y).slice(1, 3), 16) > 244), body = hex(161 / BOX_SHEET.w, 300 / BOX_SHEET.h);
    if (white && hex(SLEEVE.x / BOX_SHEET.w + 0.02, (SLEEVE.y + 8) / BOX_SHEET.h) !== '#ffffff') return { kind: 'sheet', tray: body, parts: [{ side: 'base', crop: { x: SLEEVE.x / BOX_SHEET.w, y: SLEEVE.y / BOX_SHEET.h, w: SLEEVE.w / BOX_SHEET.w, h: SLEEVE.h / BOX_SHEET.h } }] };
  }
  const plain = edge.clear || edge.even >= 0.9;
  if (r > 2.35 && r < 2.9 && !edge.clear) { const i = inkBox(px, edge); if (!plain || i.w > 0.6) return { kind: 'strip', parts: [{ side: 'base', crop: all }] }; }
  if (!plain) return { kind: 'photo', parts: [{ side: 'base', crop: all }] };
  const ink = inkBox(px, edge), q = [1, 3, 5].map(i => parseInt(edge.c.slice(i, i + 2), 16)), y0 = Math.round(ink.y * px.h), y1 = Math.round((ink.y + ink.h) * px.h), gaps: { y: number; n: number }[] = []; let run = 0;
  const marked = (y: number) => { for (let x = 0; x < px.w; x++) { const o = (y * px.w + x) * 4, d = px.data; if (d[o + 3] >= 40 && (edge.clear || Math.max(Math.abs(d[o] - q[0]), Math.abs(d[o + 1] - q[1]), Math.abs(d[o + 2] - q[2])) >= 30)) return true; } return false; };
  for (let y = y0; y < y1; y++) { if (!marked(y)) run++; else { if (run) gaps.push({ y: y - run, n: run }); run = 0; } }
  gaps.sort((a, b) => b.n - a.n); const g = gaps[0], H = y1 - y0;
  // the details stand clearly apart: a wide gap, much wider than any other, with a small block below it
  if (g && g.n >= 0.12 * H && g.n >= 1.8 * (gaps[1]?.n ?? 0) && y1 - g.y - g.n <= 0.4 * (g.y - y0)) { const m = (g.y + g.n / 2) / px.h; return { kind: 'split', parts: [{ side: 'front', crop: { x: 0, y: 0, w: 1, h: m } }, { side: 'back', crop: { x: 0, y: m, w: 1, h: 1 - m } }] }; }
  return { kind: 'logo', parts: [{ side: 'front', crop: all }] };
}
