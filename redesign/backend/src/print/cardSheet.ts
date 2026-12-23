/**
 * Print-ready sheet for cards cut to a shape (tags, bookmarks, die-cut cards): the customer's approved front and back laid out on the shop's
 * 33 x 48 cm sheet with bleed and registration marks, and the matching cut file. The same shape and placement the customer approved on the
 * product page go in; nothing here is specific to one product, a new card is only a new CardSpec.
 *
 * Print PDF: page 1 = fronts, page 2 = backs (when printed on both sides), CMYK, 300 DPI, actual size. The back page is mirrored left to right
 * so each back falls on its own front when the sheet turns over its LONG edge.
 * Cut file: vector outline and hole only, spot colour "CutContour", plus the registration marks. PDF, EPS and DXF carry the same lines.
 */
import { deflate } from 'node:zlib';
import { promisify } from 'node:util';
import { rgbToCmyk } from '../iccCmyk.ts';

const zip = promisify(deflate) as (b: Buffer, o?: object) => Promise<Buffer>;
export const SHEET = { w: 330, h: 480, margin: 10 };   // mm; the press prints inside the margin
export const CARD_DPI = 300;
const BLACK_L = 11.9, MARK_R = 2.5, MARK_AT = 13.5, MARK_ROOM = 17, PT = 72 / 25.4, K = 0.5522847498;

export type CardShape = 'rect' | 'rounded' | 'tag' | 'arch' | 'oval';
/** Millimetres. `hole`: diameter and the distance of its centre from the top edge. */
export type CardSpec = { w: number; h: number; shape: CardShape; bleed: number; hole?: { d: number; top: number } | null };
/** One side as approved: the picture's place in mm from the top left corner of the finished card, over a flat colour that runs to the bleed. */
export type CardFace = { image: Buffer; x: number; y: number; w: number; h: number; background: string };
export type SheetLayout = { cols: number; rows: number; perSheet: number; sheets: number; rotated: boolean; x: number; y: number; cellW: number; cellH: number };
export class CardError extends Error {}

type P = [number, number];
export type Seg = { t: 'M' | 'L'; p: P } | { t: 'C'; a: P; b: P; p: P } | { t: 'Z' };
const ellipse = (cx: number, cy: number, rx: number, ry: number): Seg[] => [
  { t: 'M', p: [cx + rx, cy] },
  { t: 'C', a: [cx + rx, cy + ry * K], b: [cx + rx * K, cy + ry], p: [cx, cy + ry] }, { t: 'C', a: [cx - rx * K, cy + ry], b: [cx - rx, cy + ry * K], p: [cx - rx, cy] },
  { t: 'C', a: [cx - rx, cy - ry * K], b: [cx - rx * K, cy - ry], p: [cx, cy - ry] }, { t: 'C', a: [cx + rx * K, cy - ry], b: [cx + rx, cy - ry * K], p: [cx + rx, cy] }, { t: 'Z' }];

/** The outline of the finished card, y downwards, in mm. */
export function cardOutline(s: CardSpec): Seg[] {
  const { w, h } = s, L = (x: number, y: number): Seg => ({ t: 'L', p: [x, y] });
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
const cutLines = (s: CardSpec): Seg[] => [...cardOutline(s), ...(s.hole ? ellipse(s.w / 2, s.hole.top, s.hole.d / 2, s.hole.d / 2) : [])];

/** As many as fit, upright or turned, each with its full bleed, leaving one free band for the registration marks. */
export function cardLayout(s: Pick<CardSpec, 'w' | 'h' | 'bleed'>, qty: number): SheetLayout | null {
  const aw = SHEET.w - 2 * SHEET.margin, ah = SHEET.h - 2 * SHEET.margin;
  const best = (rotated: boolean) => {
    const cw = (rotated ? s.h : s.w) + 2 * s.bleed, ch = (rotated ? s.w : s.h) + 2 * s.bleed;
    const C = Math.floor(aw / cw + 1e-9), R = Math.floor(ah / ch + 1e-9); let top: SheetLayout | null = null;
    for (const [cols, rows] of [[C, R], [C - 1, R], [C, R - 1]]) {
      if (cols < 1 || rows < 1) continue;
      const x = (SHEET.w - cols * cw) / 2, y = (SHEET.h - rows * ch) / 2;
      if (x < MARK_ROOM && y < MARK_ROOM) continue;
      if (!top || cols * rows > top.perSheet) top = { cols, rows, perSheet: cols * rows, sheets: Math.ceil(Math.max(1, qty) / (cols * rows)), rotated, x, y, cellW: cw, cellH: ch };
    }
    return top;
  };
  const a = best(false), b = best(true);
  return a && (!b || b.perSheet <= a.perSheet) ? a : b;
}

const n = (v: number) => (Math.round(v * 1000) / 1000).toString();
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
const MARKS: P[] = [[MARK_AT, MARK_AT], [SHEET.w - MARK_AT, MARK_AT], [MARK_AT, SHEET.h - MARK_AT], [SHEET.w - MARK_AT, SHEET.h - MARK_AT]];
const markPath = () => MARKS.flatMap(([x, y]) => ellipse(x, y, MARK_R, MARK_R));
const X = (v: number) => n(v * PT), Y = (v: number) => n((SHEET.h - v) * PT);
const pdfPath = (g: Seg[]) => g.map(s => (s.t === 'Z' ? 'h' : s.t === 'C' ? `${X(s.a[0])} ${Y(s.a[1])} ${X(s.b[0])} ${Y(s.b[1])} ${X(s.p[0])} ${Y(s.p[1])} c` : `${X(s.p[0])} ${Y(s.p[1])} ${s.t === 'M' ? 'm' : 'l'}`)).join('\n');

/** The card with its bleed as CMYK pixels. */
async function facePixels(s: CardSpec, f: CardFace, icc: Buffer) {
  if (!/^#[0-9a-f]{6}$/i.test(f.background)) throw new CardError('The background colour is not valid');
  if (!(f.w > 0) || !(f.h > 0) || ![f.x, f.y].every(Number.isFinite)) throw new CardError('The design has no valid place on the card');
  const sharp = (await import('sharp')).default, px = (mm: number) => Math.round(mm / 25.4 * CARD_DPI);
  const W = px(s.w + 2 * s.bleed), H = px(s.h + 2 * s.bleed), full = { left: px(f.x + s.bleed), top: px(f.y + s.bleed), w: Math.max(1, px(f.w)), h: Math.max(1, px(f.h)) };
  // only the part of the design that lands on the card is kept
  const L = Math.max(0, full.left), T = Math.max(0, full.top), R = Math.min(W, full.left + full.w), B = Math.min(H, full.top + full.h);
  const canvas = sharp({ create: { width: W, height: H, channels: 3, background: f.background } });
  if (R > L && B > T) {
    if (full.w * full.h > 200_000_000) throw new CardError('The design is enlarged too much');
    const art = await sharp(f.image, { limitInputPixels: 400_000_000 }).rotate().toColourspace('srgb').resize(full.w, full.h, { fit: 'fill', kernel: 'lanczos3' }).extract({ left: L - full.left, top: T - full.top, width: R - L, height: B - T }).png({ compressionLevel: 1 }).toBuffer();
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

function pdf(objects: (string | Buffer)[], info: number): Buffer {
  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'latin1')], offsets: number[] = []; let at = parts[0].length;
  const add = (b: Buffer) => { parts.push(b); at += b.length; };
  objects.forEach((o, i) => { offsets.push(at); add(Buffer.from(`${i + 1} 0 obj\n`)); add(typeof o === 'string' ? Buffer.from(o, 'latin1') : o); add(Buffer.from('\nendobj\n')); });
  parts.push(Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(v => String(v).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${at}\n%%EOF\n`));
  return Buffer.concat(parts);
}
const stream = (dict: string, body: Buffer) => Buffer.concat([Buffer.from(`<< ${dict} /Length ${body.length} >>\nstream\n`, 'latin1'), body, Buffer.from('\nendstream')]);
const str = (s: string) => `(${s.replace(/[^\x20-\x7e]/g, '').replace(/[\\()]/g, c => '\\' + c)})`;

export type CardSheetFiles = { layout: SheetLayout; printPdf: Buffer; cutPdf: Buffer; cutEps: Buffer; cutDxf: Buffer };

export async function makeCardSheet(o: { spec: CardSpec; front: CardFace; back?: CardFace | null; qty: number; icc: Buffer; name: string }): Promise<CardSheetFiles> {
  const s = o.spec, l = cardLayout(s, o.qty);
  if (!(s.w >= 20 && s.h >= 20 && s.bleed >= 0 && s.bleed <= 5)) throw new CardError('This card size is not supported');
  if (!l) throw new CardError('This size does not fit the 33 x 48 cm sheet');
  const box = `[0 0 ${n(SHEET.w * PT)} ${n(SHEET.h * PT)}]`, bw = (s.w + 2 * s.bleed) * PT, bh = (s.h + 2 * s.bleed) * PT, side = l.x >= MARK_ROOM;
  const cross = (x: number, y: number) => `${X(x - 3)} ${Y(y)} m ${X(x + 3)} ${Y(y)} l ${X(x)} ${Y(y - 3)} m ${X(x)} ${Y(y + 3)} l S`;
  const page = (back: boolean) => {
    const ops: string[] = [];
    for (let r = 0; r < l.rows; r++) for (let c = 0; c < l.cols; c++) {
      const x = (l.x + c * l.cellW) * PT, top = (SHEET.h - l.y - r * l.cellH) * PT;   // the grid is centred, so mirrored positions are the same cells
      ops.push(`q ${l.rotated ? (back ? `0 ${n(bw)} ${n(-bh)} 0 ${n(x + bh)} ${n(top - bw)}` : `0 ${n(-bw)} ${n(bh)} 0 ${n(x)} ${n(top)}`) : `${n(bw)} 0 0 ${n(bh)} ${n(x)} ${n(top - bh)}`} cm /Im0 Do Q`);
    }
    if (!back) ops.push(`0 0 0 1 k\n${pdfPath(markPath())}\nf`);
    ops.push(`0 0 0 1 K 0.25 w ${side ? cross(MARK_AT, SHEET.h / 2) + ' ' + cross(SHEET.w - MARK_AT, SHEET.h / 2) : cross(SHEET.w / 2, MARK_AT) + ' ' + cross(SHEET.w / 2, SHEET.h - MARK_AT)}`);
    const label = str(`${o.name}   ${n(s.w)} x ${n(s.h)} mm   ${o.qty} pcs = ${l.sheets} sheets x ${l.perSheet}   ${back ? 'BACK (turn on the long edge)' : 'FRONT'}`);
    ops.push(`BT /F1 7 Tf 0 0 0 1 k ${side ? `0 1 -1 0 ${X(MARK_AT + 1)} ${Y(SHEET.h - 25)}` : `1 0 0 1 ${X(25)} ${Y(MARK_AT + 1)}`} Tm ${label} Tj ET`);
    return Buffer.from(ops.join('\n'), 'latin1');
  };
  const faces = [await facePixels(s, o.front, o.icc)]; if (o.back) faces.push(await facePixels(s, o.back, o.icc));
  const objs: (string | Buffer)[] = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${faces.map((_, i) => `${5 + i * 3} 0 R`).join(' ')}] /Count ${faces.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', `<< /Title ${str(o.name)} /Creator (Prime Printing Co.) >>`];
  faces.forEach((f, i) => objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox ${box} /TrimBox ${box} /Resources << /XObject << /Im0 ${6 + i * 3} 0 R >> /Font << /F1 3 0 R >> >> /Contents ${7 + i * 3} 0 R >>`,
    stream(`/Type /XObject /Subtype /Image /Width ${f.W} /Height ${f.H} /ColorSpace /DeviceCMYK /BitsPerComponent 8 /Filter /FlateDecode`, f.data), stream('', page(i === 1))));

  const cuts = sheetCuts(s, l), spot = '[/Separation /CutContour /DeviceCMYK << /FunctionType 2 /Domain [0 1] /C0 [0 0 0 0] /C1 [0 1 0 0] /N 1 >>]';
  const cutPdf = pdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', `<< /Type /Page /Parent 2 0 R /MediaBox ${box} /Resources << /ColorSpace << /CS1 ${spot} >> >> /Contents 4 0 R >>`,
    stream('', Buffer.from(`/CS1 CS 1 SCN 0.25 w\n${pdfPath(cuts)}\nS\n0 0 0 1 k\n${pdfPath(markPath())}\nf`)), `<< /Title ${str(`${o.name} CUT`)} /Creator (Prime Printing Co.) >>`], 5);
  const ps = (g: Seg[]) => pdfPath(g).replace(/ m$/gm, ' moveto').replace(/ l$/gm, ' lineto').replace(/ c$/gm, ' curveto').replace(/^h$/gm, 'closepath');
  const cutEps = Buffer.from(`%!PS-Adobe-3.0 EPSF-3.0\n%%Creator: Prime Printing Co.\n%%Title: ${str(o.name).slice(1, -1)} CUT\n%%BoundingBox: 0 0 ${Math.ceil(SHEET.w * PT)} ${Math.ceil(SHEET.h * PT)}\n%%HiResBoundingBox: 0 0 ${n(SHEET.w * PT)} ${n(SHEET.h * PT)}\n%%LanguageLevel: 2\n%%DocumentCustomColors: (CutContour)\n%%CMYKCustomColor: 0 1 0 0 (CutContour)\n%%EndComments\n%%Page: 1 1\ngsave\n[/Separation /CutContour /DeviceCMYK {0 exch 0 0}] setcolorspace 1 setcolor 0.25 setlinewidth\nnewpath\n${ps(cuts)}\nstroke\n0 0 0 1 setcmykcolor newpath\n${ps(markPath())}\nfill\ngrestore\nshowpage\n%%EOF\n`, 'latin1');
  return { layout: l, printPdf: pdf(objs, 4), cutPdf, cutEps, cutDxf: dxf(cuts) };
}

/** AutoCAD R12, millimetres, layers CUT and MARKS. Curves become short lines, never more than 0.02 mm off. */
function dxf(cuts: Seg[]): Buffer {
  const out = ['0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1009', '9', '$EXTMIN', '10', '0', '20', '0', '9', '$EXTMAX', '10', String(SHEET.w), '20', String(SHEET.h), '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES'];
  let pts: P[] = [];
  const flush = () => { if (pts.length > 1) { out.push('0', 'POLYLINE', '8', 'CUT', '66', '1', '70', '1', '10', '0', '20', '0', '30', '0'); for (const [x, y] of pts) out.push('0', 'VERTEX', '8', 'CUT', '10', n(x), '20', n(SHEET.h - y)); out.push('0', 'SEQEND', '8', 'CUT'); } pts = []; };
  for (const g of cuts) {
    if (g.t === 'Z') { const a = pts[0], z = pts[pts.length - 1]; if (a && z && Math.hypot(a[0] - z[0], a[1] - z[1]) < 1e-3) pts.pop(); flush(); }
    else if (g.t === 'C') {
      const s = pts[pts.length - 1], len = Math.hypot(g.a[0] - s[0], g.a[1] - s[1]) + Math.hypot(g.b[0] - g.a[0], g.b[1] - g.a[1]) + Math.hypot(g.p[0] - g.b[0], g.p[1] - g.b[1]), k = Math.max(8, Math.ceil(Math.sqrt(len) * 4));
      for (let i = 1; i <= k; i++) { const t = i / k, u = 1 - t; pts.push([0, 1].map(j => u ** 3 * s[j] + 3 * u * u * t * g.a[j] + 3 * u * t * t * g.b[j] + t ** 3 * g.p[j]) as P); }
    } else pts.push(g.p);
  }
  for (const [x, y] of MARKS) out.push('0', 'CIRCLE', '8', 'MARKS', '10', n(x), '20', n(SHEET.h - y), '40', String(MARK_R));
  out.push('0', 'ENDSEC', '0', 'EOF');
  return Buffer.from(out.join('\r\n') + '\r\n', 'latin1');
}
