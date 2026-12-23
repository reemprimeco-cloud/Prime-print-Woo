/**
 * The print file, the cut files and the proof of the square box, one box on each 33 x 48 cm sheet, as in the shop's own print example: the sleeve and the
 * tray at the same places, CMYK, 300 DPI, actual size, with the dots and the L marks. The DXF is the shop's own die, byte for byte; the EPS is the same
 * lines (spot colours CutContour and Crease) with the L marks.
 */
import { gunzipSync, deflate } from 'node:zlib';
import { promisify } from 'node:util';
import { rgbToCmyk } from '../iccCmyk.ts';
import { BOX_DXF_GZ_B64 } from '../data/boxDxf.ts';
import { CARD_DPI, CardError, n, pdf, str, stream } from './cardSheet.ts';
import { BOX_CREASE, BOX_CUT, BOX_SHEET, SLEEVE, TRAY, boxFrame, boxSpots, clipOf, onSheet, type BoxSide, type BoxTurn, type Rect } from './box.ts';
import { TABLE, boxLook, renderBox, sleeveSize, type BoxLook } from './box3d.ts';
import { toRgb } from './cardDesign.ts';

const zip = promisify(deflate) as (b: Buffer, o?: object) => Promise<Buffer>;
const PT = 72 / 25.4, W = BOX_SHEET.w, H = BOX_SHEET.h, X = (v: number) => n(v * PT), Y = (v: number) => n((H - v) * PT);
/** The marks of the template: dots 10 mm across, and L marks with 10.5 mm arms, 0.5 mm thick. */
const DOTS = [[10, 20], [320, 20], [10, 460], [319.87, 460]], L0 = 19.749, L1 = 310.25, T0 = 19.749, T1 = 460.252, ARM = 10.001, THICK = 0.5;
const ells = () => ([[L0, T0, 1, 1], [L1, T0, -1, 1], [L0, T1, 1, -1], [L1, T1, -1, -1]] as const).map(([x, y, a, b]) => [[x, y], [x + a * ARM, y], [x + a * ARM, y + b * THICK], [x + a * THICK, y + b * THICK], [x + a * THICK, y + b * ARM], [x, y + b * ARM]].map(([p, q], i) => `${X(p)} ${Y(q)} ${i ? 'l' : 'm'}`).join(' ') + ' h').join('\n');
const dots = () => DOTS.map(([x, y]) => { const r = 5, k = r * 0.5522847498; return `${X(x + r)} ${Y(y)} m ${X(x + r)} ${Y(y + k)} ${X(x + k)} ${Y(y + r)} ${X(x)} ${Y(y + r)} c ${X(x - k)} ${Y(y + r)} ${X(x - r)} ${Y(y + k)} ${X(x - r)} ${Y(y)} c ${X(x - r)} ${Y(y - k)} ${X(x - k)} ${Y(y - r)} ${X(x)} ${Y(y - r)} c ${X(x + k)} ${Y(y - r)} ${X(x + r)} ${Y(y - k)} ${X(x + r)} ${Y(y)} c h`; }).join('\n');
/** An SVG path of M, L and C in mm, as PostScript in points. */
const toPs = (d: string) => [...d.matchAll(/([MLC])([^MLC]+)/g)].map(m => { const v = m[2].trim().split(/[\s,]+/).map(Number); return v.map((a, i) => (i % 2 ? Y(a) : X(a))).join(' ') + (m[1] === 'M' ? ' moveto' : m[1] === 'L' ? ' lineto' : ' curveto'); }).join('\n');

export const boxDxf = () => gunzipSync(Buffer.from(BOX_DXF_GZ_B64, 'base64'));
export const boxEps = (name: string) => Buffer.from(`%!PS-Adobe-3.0 EPSF-3.0
%%Creator: Prime Printing Co.
%%Title: ${str(name).slice(1, -1)} CUT
%%BoundingBox: 0 0 936 1361
%%HiResBoundingBox: 0 0 ${n(W * PT)} ${n(H * PT)}
%%CropBox: 0 0 ${n(W * PT)} ${n(H * PT)}
%%LanguageLevel: 2
%%DocumentCustomColors: (CutContour) (Crease)
%%CMYKCustomColor: 0 1 0 0 (CutContour)
%%+ 1 0 0 0 (Crease)
%%EndComments
%%Page: 1 1
gsave
newpath 0 0 moveto 0 ${n(H * PT)} lineto ${n(W * PT)} ${n(H * PT)} lineto ${n(W * PT)} 0 lineto closepath clip newpath
0.25 setlinewidth 0 setlinejoin [] 0 setdash
[/Separation /Crease /DeviceCMYK {0 0 0}] setcolorspace 1 setcolor newpath
${toPs(BOX_CREASE)}
stroke
[/Separation /CutContour /DeviceCMYK {0 exch 0 0}] setcolorspace 1 setcolor newpath
${toPs(BOX_CUT)}
stroke
0 0 0 1 setcmykcolor newpath
${ells().replace(/ m /g, ' moveto ').replace(/ l /g, ' lineto ').replace(/ l$/gm, ' lineto').replace(/ l h/g, ' lineto closepath').replace(/ h$/gm, ' closepath')}
fill
grestore
showpage
%%EOF
`, 'latin1');

/** One design ready for the box: its picture and its place in the design's own frame (box.ts). */
export type BoxArt = { side: BoxSide; image: Buffer; at: Rect & { tile?: boolean } };
/** The strip of the sleeve as pixels, the way it lies on the sheet. */
async function strip(arts: BoxArt[], bg: string, turn: BoxTurn, perMm: number, size: { w: number; h: number }): Promise<Buffer> {
  const sharp = (await import('sharp')).default, layers: { input: Buffer; left: number; top: number }[] = [], px = (v: number) => Math.round(v * perMm);
  for (const side of ['base', 'front', 'sides', 'back'] as const) for (const a of arts) if (a.side === side) {
    if (!(a.at.w > 0) || !(a.at.h > 0) || ![a.at.x, a.at.y].every(Number.isFinite)) throw new CardError('The design has no valid place on the box');
    const ready = new Map<string, Buffer>();
    for (const { face, at } of boxSpots(a.side, turn, a.at)) {
      const f = boxFrame(face, turn), r = onSheet(face, turn, at), c = clipOf(face), full = { l: px(r.x - SLEEVE.x), t: px(r.y - SLEEVE.y), w: Math.max(1, px(r.w)), h: Math.max(1, px(r.h)) };
      if (full.w * full.h > 200_000_000) throw new CardError('The design is enlarged too much');
      const l = Math.max(0, px(c.x - SLEEVE.x), full.l), t = Math.max(0, px(c.y - SLEEVE.y), full.t), R = Math.min(size.w, px(c.x + c.w - SLEEVE.x), full.l + full.w), B = Math.min(size.h, px(c.y + c.h - SLEEVE.y), full.t + full.h); if (R <= l || B <= t) continue;
      let art = ready.get(`${f.deg}`);
      if (!art) { const up = await sharp(a.image, { limitInputPixels: 400_000_000 }).rotate().toColourspace('srgb').ensureAlpha().resize(f.deg ? full.h : full.w, f.deg ? full.w : full.h, { fit: 'fill', kernel: 'lanczos3' }).png({ compressionLevel: 1 }).toBuffer(); art = f.deg ? await sharp(up).rotate(f.deg).png({ compressionLevel: 1 }).toBuffer() : up; ready.set(`${f.deg}`, art); }
      layers.push({ input: await sharp(art).extract({ left: l - full.l, top: t - full.t, width: R - l, height: B - t }).png({ compressionLevel: 1 }).toBuffer(), left: l, top: t });
    }
  }
  return sharp({ create: { width: size.w, height: size.h, channels: 3, background: bg } }).composite(layers).removeAlpha().raw().toBuffer();
}

async function proofPng(rgb: Buffer, size: { w: number; h: number }, tray: string, turn: BoxTurn): Promise<Buffer> {
  const sharp = (await import('sharp')).default, s = sleeveSize(), data = await sharp(rgb, { raw: { width: size.w, height: size.h, channels: 3 } }).resize(s.w, s.h, { fit: 'fill' }).ensureAlpha().raw().toBuffer();
  const looks: BoxLook[] = ['open', 'back', 'side1', 'side2'], w = 800, h = 640, over: { input: Buffer; raw?: { width: number; height: number; channels: 4 }; left: number; top: number }[] = [];
  looks.forEach((look, i) => { const out = Buffer.alloc(w * h * 4); renderBox({ view: boxLook(look, turn), sleeve: { data, ...s }, tray, W: w, H: h, fine: true }, out); over.push({ input: out, raw: { width: w, height: h, channels: 4 }, left: (i % 2) * w, top: (i >> 1) * h }); });
  const k = 3, fw = Math.round(W * k), fh = Math.round(H * k), left = Math.round((2 * w - fw) / 2), top = 2 * h + 20;
  const flat = `<svg xmlns="http://www.w3.org/2000/svg" width="${fw}" height="${fh}" viewBox="0 0 ${W} ${H}"><path d="${BOX_CREASE}" fill="none" stroke="#1583c7" stroke-width=".6" stroke-dasharray="3 2"/><path d="${BOX_CUT}" fill="none" stroke="#e0245e" stroke-width=".6"/></svg>`;
  const block = (r: Rect, input: Buffer) => ({ input, left: left + Math.round(r.x * k), top: top + Math.round(r.y * k) }), q = (r: Rect) => ({ width: Math.round(r.w * k), height: Math.round(r.h * k) });
  over.push({ input: await sharp({ create: { width: fw, height: fh, channels: 3, background: '#ffffff' } }).png().toBuffer(), left, top }, block(SLEEVE, await sharp(rgb, { raw: { width: size.w, height: size.h, channels: 3 } }).resize({ ...q(SLEEVE), fit: 'fill' }).png().toBuffer()), block(TRAY, await sharp({ create: { ...q(TRAY), channels: 3, background: tray } }).png().toBuffer()), { input: Buffer.from(flat), left, top });
  return sharp({ create: { width: 2 * w, height: top + fh + 20, channels: 3, background: { r: TABLE[0], g: TABLE[1], b: TABLE[2] } } }).composite(over).removeAlpha().png().toBuffer();
}

export type BoxFiles = { printPdf: Buffer; cutEps: Buffer; cutDxf: Buffer; proof: Buffer };
export async function makeBoxSheet(o: { arts: BoxArt[]; bg: string; tray: string; turn: BoxTurn; icc: Buffer; name: string; qty: number }): Promise<BoxFiles> {
  for (const c of [o.bg, o.tray]) if (!/^#[0-9a-f]{6}$/i.test(c)) throw new CardError('The background colour is not valid');
  const k = CARD_DPI / 25.4, size = { w: Math.round(SLEEVE.w * k), h: Math.round(SLEEVE.h * k) }, rgb = await strip(o.arts, o.bg, o.turn, k, size), conv = rgbToCmyk(o.icc, { blackL: 11.9 }), out = Buffer.alloc(size.w * size.h * 4);
  const ink = (r: number, g: number, b: number) => (Math.min(r, g, b) >= 254 ? [0, 0, 0, 0] : conv(r, g, b));
  let last = -1, c: ArrayLike<number> = [0, 0, 0, 0];
  for (let i = 0, d = 0; i < rgb.length; i += 3, d += 4) { const id = rgb[i] << 16 | rgb[i + 1] << 8 | rgb[i + 2]; if (id !== last) { last = id; c = ink(rgb[i], rgb[i + 1], rgb[i + 2]); } out[d] = c[0]; out[d + 1] = c[1]; out[d + 2] = c[2]; out[d + 3] = c[3]; }
  const [tr, tg, tb] = toRgb(o.tray), t = Array.from(ink(tr, tg, tb)).map(v => n(v / 255)).join(' '), box = `[0 0 ${n(W * PT)} ${n(H * PT)}]`;
  const label = str(`${o.name}   ${o.qty} boxes = ${o.qty} sheets`);
  const page = `0 0 0 0 k 0 0 ${n(W * PT)} ${n(H * PT)} re f\n${t} k ${X(TRAY.x)} ${Y(TRAY.y + TRAY.h)} ${n(TRAY.w * PT)} ${n(TRAY.h * PT)} re f\nq ${n(SLEEVE.w * PT)} 0 0 ${n(SLEEVE.h * PT)} ${X(SLEEVE.x)} ${Y(SLEEVE.y + SLEEVE.h)} cm /Im0 Do Q\n0 0 0 1 k\n${dots()}\nf\n${ells()}\nf\nBT /F1 7 Tf 1 0 0 1 ${X(60)} ${Y(22)} Tm ${label} Tj ET`;
  const printPdf = pdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [4 0 R] /Count 1 >>', `<< /Title ${str(o.name)} /Creator (Prime Printing Co.) >>`,
    `<< /Type /Page /Parent 2 0 R /MediaBox ${box} /CropBox ${box} /BleedBox ${box} /TrimBox ${box} /ArtBox ${box} /Resources << /XObject << /Im0 5 0 R >> /Font << /F1 7 0 R >> >> /Contents 6 0 R >>`,
    stream(`/Type /XObject /Subtype /Image /Width ${size.w} /Height ${size.h} /ColorSpace /DeviceCMYK /BitsPerComponent 8 /Filter /FlateDecode`, await zip(out, { level: 6 })), stream('', Buffer.from(page, 'latin1')),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'], 3);
  return { printPdf, cutEps: boxEps(o.name), cutDxf: boxDxf(), proof: await proofPng(rgb, size, o.tray, o.turn) };
}
