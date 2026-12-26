/**
 * Print-ready sheet for cards cut to a shape (tags, bookmarks, die-cut cards): the customer's approved front and back laid out on the shop's
 * 33 x 48 cm sheet with bleed and registration marks, and the matching cut file. The same shape and placement the customer approved on the
 * product page go in; nothing here is specific to one product, a new card is only a new CardSpec.
 *
 * Print PDF: page 1 = fronts, page 2 = backs (when printed on both sides), CMYK, 300 DPI, actual size. The back page is mirrored left to right
 * so each back falls on its own front when the sheet turns over its LONG edge.
 * Cut files: vector outline and hole only, no artwork. EPS (spot colour "CutContour") with the L marks; DXF with the L marks and the dots.
 */
import { deflate } from 'node:zlib';
import { promisify } from 'node:util';
import { rgbToCmyk } from '../iccCmyk.ts';
import { MARK_ROOM, SHEET, cardLayout, type SheetLayout } from './cardLayout.ts';
import { cardOutline, cutLines, fromBack, ellipse, safeTransform, svgPath, type CardShape, type CardSpec, type P, type Seg } from './cardDesign.ts';
export { SHEET, cardLayout, cardOutline, type SheetLayout, type CardShape, type CardSpec, type Seg };

const zip = promisify(deflate) as (b: Buffer, o?: object) => Promise<Buffer>;
export const CARD_DPI = 300;
const BLACK_L = 11.9, PT = 72 / 25.4;

/** One side as approved: the picture's place in mm from the top left corner of the finished card, over a flat colour that runs to the bleed. */
export type CardFace = { image: Buffer; x: number; y: number; w: number; h: number; background: string; /** turned clockwise round the middle of its rectangle, degrees */ rot?: number };
export class CardError extends Error {}

export const n = (v: number) => (Math.round(v * 1000) / 1000).toString();
/** Every cut line on the sheet, in mm from its top left corner. */
function sheetCuts(s: CardSpec, l: SheetLayout): Seg[] {
  const one = cutLines(s), out: Seg[] = [];
  for (let r = 0; r < l.rows; r++) for (let c = 0; c < l.cols; c++) {
    const X = l.x + c * l.cellW + s.bleed, Y = l.y + r * l.cellH + s.bleed;
    const at = ([x, y]: P): P => (l.rotated ? [X + s.h - y, Y + x] : [X + x, Y + y]);   // turned clockwise: the top of the card points right
    for (const g of one) out.push(g.t === 'Z' ? g : g.t === 'C' ? { t: 'C', a: at(g.a), b: at(g.b), p: at(g.p) } : { t: g.t, p: at(g.p) });
  }
  return out;
}
/**
 * The shop's own marks for the 33 x 48 cm sheet, measured from its two templates. Dots (CNC): 8 mm across, centres 12 mm from the edges.
 * L marks: 15 mm arms, 0.7 mm thick, outer corner 14.65 mm from the edges. The print carries both; the DXF both; the EPS the L marks only.
 */
const DOT = { r: 4, at: 12, clear: 4.4 }, ELL = { at: 14.65, arm: 15, t: 0.7 };
const corners = (f: (x: (v: number) => number, y: (v: number) => number) => Seg[]) => [0, 1, 2, 3].flatMap(i => f(v => (i % 2 ? SHEET.w - v : v), v => (i > 1 ? SHEET.h - v : v)));
const DOTS = [0, 1, 2, 3].map((i): P => [i % 2 ? SHEET.w - DOT.at : DOT.at, i > 1 ? SHEET.h - DOT.at : DOT.at]);
const dotPath = (r: number) => DOTS.flatMap(([x, y]) => ellipse(x, y, r, r));
const ellPath = () => corners((x, y) => { const a = ELL.at, b = a + ELL.arm, c = a + ELL.t; return [...[[a, a], [b, a], [b, c], [c, c], [c, b], [a, b]].map(([px, py], i): Seg => ({ t: i ? 'L' : 'M', p: [x(px), y(py)] })), { t: 'Z' }]; });
const X = (v: number) => n(v * PT), Y = (v: number) => n((SHEET.h - v) * PT);
const pdfPath = (g: Seg[]) => g.map(s => (s.t === 'Z' ? 'h' : s.t === 'C' ? `${X(s.a[0])} ${Y(s.a[1])} ${X(s.b[0])} ${Y(s.b[1])} ${X(s.p[0])} ${Y(s.p[1])} c` : `${X(s.p[0])} ${Y(s.p[1])} ${s.t === 'M' ? 'm' : 'l'}`)).join('\n');

/** The card with its bleed as CMYK pixels. */
export async function facePixels(s: CardSpec, f: CardFace, icc: Buffer, dpi = CARD_DPI) {
  if (!/^#[0-9a-f]{6}$/i.test(f.background)) throw new CardError('The background colour is not valid');
  if (!(f.w > 0) || !(f.h > 0) || ![f.x, f.y].every(Number.isFinite)) throw new CardError('The design has no valid place on the card');
  const sharp = (await import('sharp')).default, px = (mm: number) => Math.round(mm / 25.4 * dpi);
  const W = px(s.w + 2 * s.bleed), H = px(s.h + 2 * s.bleed), full = { left: px(f.x + s.bleed), top: px(f.y + s.bleed), w: Math.max(1, px(f.w)), h: Math.max(1, px(f.h)) };
  let image = f.image;
  if (f.rot) {   // turned by the customer: drawn upright, turned, and set down by its middle
    if (full.w * full.h > 60_000_000) throw new CardError('The design is enlarged too much');
    const up = await sharp(image, { limitInputPixels: 400_000_000 }).rotate().toColourspace('srgb').ensureAlpha().resize(full.w, full.h, { fit: 'fill', kernel: 'lanczos3' }).png({ compressionLevel: 1 }).toBuffer();
    const r = await sharp(up).rotate(f.rot, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png({ compressionLevel: 1 }).toBuffer({ resolveWithObject: true });
    const mid = (mm: number) => mm / 25.4 * dpi; image = r.data; full.w = r.info.width; full.h = r.info.height; full.left = Math.round(mid(f.x + f.w / 2 + s.bleed) - full.w / 2); full.top = Math.round(mid(f.y + f.h / 2 + s.bleed) - full.h / 2);
  }
  // only the part of the design that lands on the card is kept
  const L = Math.max(0, full.left), T = Math.max(0, full.top), R = Math.min(W, full.left + full.w), B = Math.min(H, full.top + full.h);
  const canvas = sharp({ create: { width: W, height: H, channels: 3, background: f.background } });
  if (R > L && B > T) {
    if (full.w * full.h > 200_000_000) throw new CardError('The design is enlarged too much');
    const art = await sharp(image, { limitInputPixels: 400_000_000 }).rotate().toColourspace('srgb').resize(full.w, full.h, { fit: 'fill', kernel: 'lanczos3' }).extract({ left: L - full.left, top: T - full.top, width: R - L, height: B - T }).png({ compressionLevel: 1 }).toBuffer();
    canvas.composite([{ input: art, left: L, top: T }]);
  }
  const rgb = await canvas.removeAlpha().raw().toBuffer(), conv = rgbToCmyk(icc, { blackL: BLACK_L }), out = Buffer.alloc(W * H * 4);
  for (let i = 0, d = 0; i < rgb.length; i += 3, d += 4) {
    const r = rgb[i], g = rgb[i + 1], b = rgb[i + 2];
    if (Math.min(r, g, b) >= 254) continue;                       // white paper carries no ink
    const c = conv(r, g, b); out[d] = c[0]; out[d + 1] = c[1]; out[d + 2] = c[2]; out[d + 3] = c[3];
  }
  return { W, H, data: await zip(out, { level: 6 }), rgb };
}

export function pdf(objects: (string | Buffer)[], info: number): Buffer {
  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'latin1')], offsets: number[] = []; let at = parts[0].length;
  const add = (b: Buffer) => { parts.push(b); at += b.length; };
  objects.forEach((o, i) => { offsets.push(at); add(Buffer.from(`${i + 1} 0 obj\n`)); add(typeof o === 'string' ? Buffer.from(o, 'latin1') : o); add(Buffer.from('\nendobj\n')); });
  parts.push(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(v => String(v).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${at}\n%%EOF\n`));
  return Buffer.concat(parts);
}
export const stream = (dict: string, body: Buffer) => Buffer.concat([Buffer.from(`<< ${dict} /Length ${body.length} >>\nstream\n`, 'latin1'), body, Buffer.from('\nendstream')]);
export const str = (s: string) => `(${s.replace(/[^\x20-\x7e]/g, '').replace(/[\\()]/g, c => '\\' + c)})`;

export type CardSheetFiles = { layout: SheetLayout; printPdf: Buffer; cutEps: Buffer; cutDxf: Buffer; proof: Buffer };

/** What was approved, as one picture: each side with its bleed, the cut line and the hole (pink) and the safe area (dashed). Front on the left. */
export async function proofPng(s: CardSpec, faces: { W: number; H: number; rgb: Buffer }[]): Promise<Buffer> {
  const sharp = (await import('sharp')).default, gap = 60, { W, H } = faces[0], k = CARD_DPI / 25.4, b = s.bleed;
  const line = (s: CardSpec) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><g transform="scale(${k}) translate(${b} ${b})" fill="none"><path d="${svgPath(cutLines(s))}" stroke="#e0245e" stroke-width=".5"/>
    ${s.shape === 'custom' ? '' : `<path d="${svgPath(cardOutline(s))}" transform="${safeTransform(s)}" stroke="#10254a" stroke-width=".35" stroke-dasharray="2 1.4"/>`}</g></svg>`;
  const over = faces.flatMap((f, i) => { const left = gap + i * (W + gap); return [{ input: f.rgb, raw: { width: W, height: H, channels: 3 as const }, left, top: gap }, { input: Buffer.from(line(i ? fromBack(s) : s)), left, top: gap }]; });
  return sharp({ create: { width: gap + faces.length * (W + gap), height: H + 2 * gap, channels: 3, background: '#e9edf2' } }).composite(over).removeAlpha().png().toBuffer();
}

export async function makeCardSheet(o: { spec: CardSpec; front: CardFace; back?: CardFace | null; qty: number; icc: Buffer; name: string }): Promise<CardSheetFiles> {
  const s = o.spec, l = cardLayout(s, o.qty);
  if (!(s.w >= 20 && s.h >= 20 && s.bleed >= 0 && s.bleed <= 5)) throw new CardError('This card size is not supported');
  if (s.shape === 'custom' && !(s.points && s.points.length >= 8 && s.points.every(p => p.every(Number.isFinite) && p[0] >= -0.5 && p[1] >= -0.5 && p[0] <= s.w + 0.5 && p[1] <= s.h + 0.5))) throw new CardError('The cut line has to be made by hand for this design');
  if (!l) throw new CardError('This size does not fit the 33 x 48 cm sheet');
  const box = `[0 0 ${n(SHEET.w * PT)} ${n(SHEET.h * PT)}]`, bw = (s.w + 2 * s.bleed) * PT, bh = (s.h + 2 * s.bleed) * PT, side = l.x >= MARK_ROOM - 1e-6;
  const page = (back: boolean) => {
    const ops: string[] = [];
    for (let r = 0; r < l.rows; r++) for (let c = 0; c < l.cols; c++) {
      const x = (l.x + c * l.cellW) * PT, top = (SHEET.h - l.y - r * l.cellH) * PT;   // the grid is centred, so mirrored positions are the same cells
      ops.push(`q ${l.rotated ? (back ? `0 ${n(bw)} ${n(-bh)} 0 ${n(x + bh)} ${n(top - bw)}` : `0 ${n(-bw)} ${n(bh)} 0 ${n(x)} ${n(top)}`) : `${n(bw)} 0 0 ${n(bh)} ${n(x)} ${n(top - bh)}`} cm /Im0 Do Q`);
    }
    // the dot touches the corner of the L in the templates: a hairline of white keeps the dot a clean circle for the camera
    if (!back) ops.push(`0 0 0 1 k\n${pdfPath(ellPath())}\nf\n0 0 0 0 k\n${pdfPath(dotPath(DOT.clear))}\nf\n0 0 0 1 k\n${pdfPath(dotPath(DOT.r))}\nf`);
    const label = str(`${o.name}   ${n(s.w)} x ${n(s.h)} mm   ${o.qty} pcs = ${l.sheets} sheets x ${l.perSheet}   ${back ? 'BACK (turn on the long edge)' : 'FRONT'}`);
    ops.push(`BT /F1 7 Tf 0 0 0 1 k ${side ? `0 1 -1 0 ${X(15)} ${Y(SHEET.h - 60)}` : `1 0 0 1 ${X(60)} ${Y(15)}`} Tm ${label} Tj ET`);
    return Buffer.from(ops.join('\n'), 'latin1');
  };
  const faces = [await facePixels(s, o.front, o.icc)]; if (o.back) faces.push(await facePixels(s, o.back, o.icc));
  const objs: (string | Buffer)[] = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${faces.map((_, i) => `${5 + i * 3} 0 R`).join(' ')}] /Count ${faces.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', `<< /Title ${str(o.name)} /Creator (Prime Printing Co.) >>`];
  faces.forEach((f, i) => objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox ${box} /TrimBox ${box} /Resources << /XObject << /Im0 ${6 + i * 3} 0 R >> /Font << /F1 3 0 R >> >> /Contents ${7 + i * 3} 0 R >>`,
    stream(`/Type /XObject /Subtype /Image /Width ${f.W} /Height ${f.H} /ColorSpace /DeviceCMYK /BitsPerComponent 8 /Filter /FlateDecode`, f.data), stream('', page(i === 1))));

  const cuts = sheetCuts(s, l);
  const ps = (g: Seg[]) => pdfPath(g).replace(/ m$/gm, ' moveto').replace(/ l$/gm, ' lineto').replace(/ c$/gm, ' curveto').replace(/^h$/gm, 'closepath');
  const cutEps = Buffer.from(`%!PS-Adobe-3.0 EPSF-3.0\n%%Creator: Prime Printing Co.\n%%Title: ${str(o.name).slice(1, -1)} CUT\n%%BoundingBox: 0 0 ${Math.ceil(SHEET.w * PT)} ${Math.ceil(SHEET.h * PT)}\n%%HiResBoundingBox: 0 0 ${n(SHEET.w * PT)} ${n(SHEET.h * PT)}\n%%LanguageLevel: 2\n%%DocumentCustomColors: (CutContour)\n%%CMYKCustomColor: 0 1 0 0 (CutContour)\n%%EndComments\n%%Page: 1 1\ngsave\n[/Separation /CutContour /DeviceCMYK {0 exch 0 0}] setcolorspace 1 setcolor 0.25 setlinewidth\nnewpath\n${ps(cuts)}\nstroke\n0 0 0 1 setcmykcolor newpath\n${ps(ellPath())}\nfill\ngrestore\nshowpage\n%%EOF\n`, 'latin1');
  return { layout: l, printPdf: pdf(objs, 4), cutEps, cutDxf: dxf(cuts), proof: await proofPng(s, faces) };
}

/** AutoCAD R12, millimetres, layers CUT, MARKS_L and MARKS_DOT. Curves become short lines, never more than 0.02 mm off. */
function dxf(cuts: Seg[]): Buffer {
  const out = ['0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1009', '9', '$EXTMIN', '10', '0', '20', '0', '9', '$EXTMAX', '10', String(SHEET.w), '20', String(SHEET.h), '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES'];
  let pts: P[] = [], layer = 'CUT';
  const flush = () => { if (pts.length > 1) { out.push('0', 'POLYLINE', '8', layer, '66', '1', '70', '1', '10', '0', '20', '0', '30', '0'); for (const [x, y] of pts) out.push('0', 'VERTEX', '8', layer, '10', n(x), '20', n(SHEET.h - y)); out.push('0', 'SEQEND', '8', layer); } pts = []; };
  const add = (path: Seg[]) => { for (const g of path) {
    if (g.t === 'Z') { const a = pts[0], z = pts[pts.length - 1]; if (a && z && Math.hypot(a[0] - z[0], a[1] - z[1]) < 1e-3) pts.pop(); flush(); }
    else if (g.t === 'C') {
      const s = pts[pts.length - 1], len = Math.hypot(g.a[0] - s[0], g.a[1] - s[1]) + Math.hypot(g.b[0] - g.a[0], g.b[1] - g.a[1]) + Math.hypot(g.p[0] - g.b[0], g.p[1] - g.b[1]), k = Math.max(8, Math.ceil(Math.sqrt(len) * 4));
      for (let i = 1; i <= k; i++) { const t = i / k, u = 1 - t; pts.push([0, 1].map(j => u ** 3 * s[j] + 3 * u * u * t * g.a[j] + 3 * u * t * t * g.b[j] + t ** 3 * g.p[j]) as P); }
    } else pts.push(g.p);
  } };
  add(cuts); layer = 'MARKS_L'; add(ellPath());
  for (const [x, y] of DOTS) out.push('0', 'CIRCLE', '8', 'MARKS_DOT', '10', n(x), '20', n(SHEET.h - y), '40', String(DOT.r));
  out.push('0', 'ENDSEC', '0', 'EOF');
  return Buffer.from(out.join('\r\n') + '\r\n', 'latin1');
}
