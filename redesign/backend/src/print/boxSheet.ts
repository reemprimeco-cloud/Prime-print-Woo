/**
 * The print file, the cut files and the proof of a sliding box, one box on each sheet, as in the shop's own print examples: the sleeve and the tray at the
 * same places, CMYK, 300 DPI, actual size, with the marks of the sheet. The EPS is the shop's die at the size of the whole sheet (spot colours CutContour
 * and Crease) with the L marks; the square box also has the shop's DXF, byte for byte.
 */
import { gunzipSync, deflate } from 'node:zlib';
import { promisify } from 'node:util';
import { rgbToCmyk } from '../iccCmyk.ts';
import { BOX_DXF_GZ_B64 } from '../data/boxDxf.ts';
import { CARD_DPI, CardError, n, pdf, str, stream } from './cardSheet.ts';
import { GIVEAWAY_DOTS, GIVEAWAY_SLEEVES, GIVEAWAY_TRAY } from '../data/giveawayDie.ts';
import { GERGEAN_MARKS } from '../data/gergeanDie.ts';
import { PAPER_CUP_TOP } from '../data/paperCupDie.ts';
import { boxFrame, boxSpots, clipOf, onSheet, type BoxModel, type BoxSide, type BoxTurn, type Rect } from './box.ts';
import { TABLE, boxLook, renderBox, sleeveSize, type BoxLook } from './box3d.ts';
import { toRgb } from './cardDesign.ts';

const zip = promisify(deflate) as (b: Buffer, o?: object) => Promise<Buffer>;
const PT = 72 / 25.4, X = (v: number) => n(v * PT), Y = (M: { sheet: { h: number } }, v: number) => n((M.sheet.h - v) * PT);
/** The marks of the templates. 33 x 48: dots 10 mm across, and L marks with 10 mm arms, 0.5 mm thick. 33 x 70: L marks with 20 mm arms, 1 mm thick, and the word "top". */
const LONG = { dots: [] as number[][], x: [14.5, 315.5], y: [14.499, 685.5], arm: 20.002, thick: 0.998, label: [60, 690], top: { x: 136.27, y: 24.46, k: 64.386 / 42.5197 } };
const GERGEAN = { ...LONG, label: [60, 326] as number[], top: null };
const SHEETS = {
  'bukhour': { dots: [[10, 20], [320, 20], [10, 460], [319.87, 460]], x: [19.749, 310.25], y: [19.749, 460.252], arm: 10.001, thick: 0.5, label: [60, 22], top: null },
  'bukhour-rect': LONG, 'slide-10x14': { ...LONG, dots: GIVEAWAY_DOTS },
  'gergean-bag': GERGEAN, 'gergean-box': GERGEAN,
};
const ells = (M: BoxModel) => { const { x: [L0, L1], y: [T0, T1], arm, thick } = SHEETS[M.kind]; return ([[L0, T0, 1, 1], [L1, T0, -1, 1], [L0, T1, 1, -1], [L1, T1, -1, -1]] as const).map(([x, y, a, b]) => [[x, y], [x + a * arm, y], [x + a * arm, y + b * thick], [x + a * thick, y + b * thick], [x + a * thick, y + b * arm], [x, y + b * arm]].map(([p, q], i) => `${X(p)} ${Y(M, q)} ${i ? 'l' : 'm'}`).join(' ') + ' h').join('\n'); };
const dots = (M: { sheet: { h: number } }, list: number[][]) => list.map(([x, y, r = 5]) => { const k = r * 0.5522847498, p = (a: number, b: number) => `${X(a)} ${Y(M, b)}`; return `${p(x + r, y)} m ${p(x + r, y + k)} ${p(x + k, y + r)} ${p(x, y + r)} c ${p(x - k, y + r)} ${p(x - r, y + k)} ${p(x - r, y)} c ${p(x - r, y - k)} ${p(x - k, y - r)} ${p(x, y - r)} c ${p(x + k, y - r)} ${p(x + r, y - k)} ${p(x + r, y)} c h`; }).join('\n');
/** An SVG path of M, L and C in mm, as PostScript in points. */
const toPs = (M: { sheet: { h: number } }, d: string) => [...d.matchAll(/([MLCZ])([^MLCZ]*)/g)].map(m => { if (m[1] === 'Z') return 'closepath'; const v = m[2].trim().split(/[\s,]+/).map(Number); return v.map((a, i) => (i % 2 ? Y(M, a) : X(a))).join(' ') + (m[1] === 'M' ? ' moveto' : m[1] === 'L' ? ' lineto' : ' curveto'); }).join('\n');
const toPdf = (M: { sheet: { h: number } }, d: string) => toPs(M, d).replace(/moveto/g, 'm').replace(/lineto/g, 'l').replace(/curveto/g, 'c').replace(/closepath/g, 'h');

export const boxDxf = () => gunzipSync(Buffer.from(BOX_DXF_GZ_B64, 'base64'));
/** A cut file: the fold and cut lines of a sheet as they are, its marks in black, and no artwork. */
const eps = (sheet: { w: number; h: number }, name: string, crease: string, cut: string, marks: string) => { const W = sheet.w, H = sheet.h; return Buffer.from(`%!PS-Adobe-3.0 EPSF-3.0
%%Creator: Prime Printing Co.
%%Title: ${str(name).slice(1, -1)} CUT
%%BoundingBox: 0 0 ${Math.ceil(W * PT)} ${Math.ceil(H * PT)}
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
${toPs({ sheet }, crease)}
stroke
[/Separation /CutContour /DeviceCMYK {0 exch 0 0}] setcolorspace 1 setcolor newpath
${toPs({ sheet }, cut)}
stroke
${marks ? `0 0 0 1 setcmykcolor newpath\n${marks}\nfill\n` : ''}grestore
showpage
%%EOF
`, 'latin1'); };
const asPs = (p: string) => p.replace(/ m /g, ' moveto ').replace(/ l /g, ' lineto ').replace(/ l$/gm, ' lineto').replace(/ l h/g, ' lineto closepath').replace(/ h$/gm, ' closepath').replace(/ c(?= |$)/gm, ' curveto').replace(/ h$/gm, ' closepath');
export const boxEps = (M: BoxModel, name: string) => eps(M.sheet, name, M.crease, M.cut, M.stands ? toPs(M, GERGEAN_MARKS) : asPs(ells(M)));

/** One design ready for the box: its picture and its place in the design's own frame (box.ts). */
export type BoxArt = { side: BoxSide; image: Buffer; at: Rect & { tile?: boolean; rot?: number } };
/** The strip of the sleeve as pixels, the way it lies on the sheet. */
async function strip(M: BoxModel, arts: BoxArt[], bg: string, turn: BoxTurn, perMm: number, size: { w: number; h: number }): Promise<Buffer> {
  const sharp = (await import('sharp')).default, SLEEVE = M.sleeve, layers: { input: Buffer; left: number; top: number }[] = [], px = (v: number) => Math.round(v * perMm);
  for (const side of ['base', 'front', 'sides', 'back', 'top'] as const) for (const a of arts) if (a.side === side) {
    if (!(a.at.w > 0) || !(a.at.h > 0) || ![a.at.x, a.at.y].every(Number.isFinite)) throw new CardError('The design has no valid place on the box');
    const ready = new Map<string, Buffer>();
    for (const { face, at } of boxSpots(M, a.side, turn, a.at)) {
      const f = boxFrame(M, face, turn), r = onSheet(M, face, turn, at), c = clipOf(M, face), full = { l: px(r.x - SLEEVE.x), t: px(r.y - SLEEVE.y), w: Math.max(1, px(r.w)), h: Math.max(1, px(r.h)) };
      const rot = a.at.rot ?? 0; let size0: { w: number; h: number } | null = null, turned = ready.get(`r${f.deg}`);
      if (rot) {   // turned by the customer: drawn upright, turned once with the face, and set down by its middle
        size0 = f.deg % 180 ? { w: full.h, h: full.w } : { w: full.w, h: full.h }; if (size0.w * size0.h > 60_000_000) throw new CardError('The design is enlarged too much');
        if (!turned) { const up = await sharp(a.image, { limitInputPixels: 400_000_000 }).rotate().toColourspace('srgb').ensureAlpha().resize(size0.w, size0.h, { fit: 'fill', kernel: 'lanczos3' }).png({ compressionLevel: 1 }).toBuffer(); turned = await sharp(up).rotate(f.deg + rot, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).png({ compressionLevel: 1 }).toBuffer(); ready.set(`r${f.deg}`, turned); }
        const m = await sharp(turned).metadata(), cx = (r.x + r.w / 2 - SLEEVE.x) * perMm, cy = (r.y + r.h / 2 - SLEEVE.y) * perMm; full.w = m.width!; full.h = m.height!; full.l = Math.round(cx - full.w / 2); full.t = Math.round(cy - full.h / 2);
      }
      if (full.w * full.h > 200_000_000) throw new CardError('The design is enlarged too much');
      const l = Math.max(0, px(c.x - SLEEVE.x), full.l), t = Math.max(0, px(c.y - SLEEVE.y), full.t), R = Math.min(size.w, px(c.x + c.w - SLEEVE.x), full.l + full.w), B = Math.min(size.h, px(c.y + c.h - SLEEVE.y), full.t + full.h); if (R <= l || B <= t) continue;
      let art = size0 ? turned : ready.get(`${f.deg}`);
      if (!art) { const up = await sharp(a.image, { limitInputPixels: 400_000_000 }).rotate().toColourspace('srgb').ensureAlpha().resize(f.deg % 180 ? full.h : full.w, f.deg % 180 ? full.w : full.h, { fit: 'fill', kernel: 'lanczos3' }).png({ compressionLevel: 1 }).toBuffer(); art = f.deg ? await sharp(up).rotate(f.deg).png({ compressionLevel: 1 }).toBuffer() : up; ready.set(`${f.deg}`, art); }
      layers.push({ input: await sharp(art).extract({ left: l - full.l, top: t - full.t, width: R - l, height: B - t }).png({ compressionLevel: 1 }).toBuffer(), left: l, top: t });
    }
  }
  return sharp({ create: { width: size.w, height: size.h, channels: 3, background: bg } }).composite(layers).removeAlpha().raw().toBuffer();
}

async function proofPng(M: BoxModel, rgb: Buffer, size: { w: number; h: number }, tray: string, turn: BoxTurn): Promise<Buffer> {
  const sharp = (await import('sharp')).default, s = sleeveSize(M), { sleeve: SLEEVE, tray: TRAY } = M, W = M.sheet.w, H = M.sheet.h, data = await sharp(rgb, { raw: { width: size.w, height: size.h, channels: 3 } }).resize(s.w, s.h, { fit: 'fill' }).ensureAlpha().raw().toBuffer();
  const looks: BoxLook[] = M.stands ? ['front', 'back', 'side1', 'side2'] : ['open', 'back', 'side1', 'side2'], w = 800, h = 640, over: { input: Buffer; raw?: { width: number; height: number; channels: 4 }; left: number; top: number }[] = [];
  looks.forEach((look, i) => { const out = Buffer.alloc(w * h * 4); renderBox(M, { view: boxLook(look, turn, M.stands), sleeve: { data, ...s }, tray, W: w, H: h, fine: true }, out); over.push({ input: out, raw: { width: w, height: h, channels: 4 }, left: (i % 2) * w, top: (i >> 1) * h }); });
  const k = 3, fw = Math.round(W * k), fh = Math.round(H * k), left = Math.round((2 * w - fw) / 2), top = 2 * h + 20;
  const flat = `<svg xmlns="http://www.w3.org/2000/svg" width="${fw}" height="${fh}" viewBox="0 0 ${W} ${H}">${M.region ? `<path d="M0 0H${W}V${H}H0Z${M.region}" fill="#fff" fill-rule="evenodd"/>` : ''}${M.trayShape ? `<path d="${M.trayShape}" fill="${tray}"/>` : ''}<path d="${M.crease}" fill="none" stroke="#1583c7" stroke-width=".6" stroke-dasharray="3 2"/><path d="${M.cut}" fill="none" stroke="#e0245e" stroke-width=".6"/></svg>`;
  const block = (r: Rect, input: Buffer) => ({ input, left: left + Math.round(r.x * k), top: top + Math.round(r.y * k) }), q = (r: Rect) => ({ width: Math.round(r.w * k), height: Math.round(r.h * k) });
  over.push({ input: await sharp({ create: { width: fw, height: fh, channels: 3, background: '#ffffff' } }).png().toBuffer(), left, top }, block(SLEEVE, await sharp(rgb, { raw: { width: size.w, height: size.h, channels: 3 } }).resize({ ...q(SLEEVE), fit: 'fill' }).png().toBuffer()), ...(M.trayShape || M.stands ? [] : [block(TRAY, await sharp({ create: { ...q(TRAY), channels: 3, background: tray } }).png().toBuffer())]), { input: Buffer.from(flat), left, top });
  return sharp({ create: { width: 2 * w, height: top + fh + 20, channels: 3, background: { r: TABLE[0], g: TABLE[1], b: TABLE[2] } } }).composite(over).removeAlpha().png().toBuffer();
}

/** The lines of a path as points; a curve becomes short lines, less than 0.02 mm off. */
function pointsOf(d: string): number[][][] {
  const out: number[][][] = [];
  for (const m of d.matchAll(/([MLCZ])([^MLCZ]*)/g)) {
    const v = m[2].trim().split(/\s+/).map(Number), p = out[out.length - 1];
    if (m[1] === 'M') out.push([[v[0], v[1]]]); else if (m[1] === 'Z') p.push(p[0]); else if (m[1] === 'L') p.push([v[0], v[1]]);
    else { const s = p[p.length - 1], n = Math.max(8, Math.ceil(Math.sqrt(Math.hypot(v[0] - s[0], v[1] - s[1]) + Math.hypot(v[2] - v[0], v[3] - v[1]) + Math.hypot(v[4] - v[2], v[5] - v[3])) * 4)); for (let i = 1; i <= n; i++) { const t = i / n, u = 1 - t; p.push([0, 1].map(j => u ** 3 * s[j] + 3 * u * u * t * v[j] + 3 * u * t * t * v[2 + j] + t ** 3 * v[4 + j])); } }
  }
  return out;
}
/** The same lines as a DXF (AutoCAD R12, millimetres): layers CUT, CREASE and MARKS_DOT. */
function linesDxf(sheet: { w: number; h: number }, crease: string, cut: string, marks: number[][], ells = ''): Buffer {
  const out = ['0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1009', '9', '$EXTMIN', '10', '0', '20', '0', '9', '$EXTMAX', '10', String(sheet.w), '20', String(sheet.h), '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES'], y = (v: number) => n(sheet.h - v);
  for (const [layer, colour, d] of [['CREASE', '3', crease], ['CUT', '1', cut], ['MARKS_L', '7', ells]] as const) for (const p of pointsOf(d)) for (let i = 1; i < p.length; i++) out.push('0', 'LINE', '8', layer, '62', colour, '10', n(p[i - 1][0]), '20', y(p[i - 1][1]), '11', n(p[i][0]), '21', y(p[i][1]));
  for (const [cx, cy, r] of marks) out.push('0', 'CIRCLE', '8', 'MARKS_DOT', '10', n(cx), '20', y(cy), '40', n(r));
  return Buffer.from([...out, '0', 'ENDSEC', '0', 'EOF'].join('\r\n') + '\r\n', 'latin1');
}
/** The cut files of an order: one set for the sheet, or one for the sheet of the sleeves and one for the sheet of the drawer. */
export function boxCuts(M: BoxModel, name: string): { part: string; ext: 'eps' | 'dxf'; data: Buffer }[] {
  if (M.stands) return [{ part: '', ext: 'eps', data: boxEps(M, name) }, { part: '', ext: 'dxf', data: linesDxf(M.sheet, M.crease, M.cut, [], GERGEAN_MARKS) }];
  if (!M.pages) return [{ part: '', ext: 'eps', data: boxEps(M, name) }, ...(M.kind === 'bukhour' ? [{ part: '', ext: 'dxf' as const, data: boxDxf() }] : [])];
  const sheet = M.pages.sheet, sleeves = { cut: GIVEAWAY_SLEEVES.map(s => s.cut).join(''), crease: GIVEAWAY_SLEEVES.map(s => s.crease).join('') };
  return ([['_SLEEVE', sleeves, GIVEAWAY_DOTS], ['_DRAWER', GIVEAWAY_TRAY, []]] as const).flatMap(([part, d, marks]) => [
    { part, ext: 'eps' as const, data: eps(sheet, name + part, d.crease, d.cut, marks.length ? asPs(dots({ sheet }, marks as number[][])) : '') }, { part, ext: 'dxf' as const, data: linesDxf(sheet, d.crease, d.cut, marks as number[][]) }]);
}

export type BoxFiles = { printPdf: Buffer; cuts: { part: string; ext: 'eps' | 'dxf'; data: Buffer }[]; proof: Buffer };
export async function makeBoxSheet(o: { model: BoxModel; arts: BoxArt[]; bg: string; tray: string; turn: BoxTurn; icc: Buffer; name: string; qty: number }): Promise<BoxFiles> {
  for (const c of [o.bg, o.tray]) if (!/^#[0-9a-f]{6}$/i.test(c)) throw new CardError('The background colour is not valid');
  const M = o.model, { sleeve: SLEEVE, tray: TRAY } = M, W = M.sheet.w, H = M.sheet.h, S = SHEETS[M.kind], k = CARD_DPI / 25.4, size = { w: Math.round(SLEEVE.w * k), h: Math.round(SLEEVE.h * k) }, rgb = await strip(M, o.arts, o.bg, o.turn, k, size), conv = rgbToCmyk(o.icc, { blackL: 11.9 }), out = Buffer.alloc(size.w * size.h * 4);
  const ink = (r: number, g: number, b: number) => (Math.min(r, g, b) >= 254 ? [0, 0, 0, 0] : conv(r, g, b));
  let last = -1, c: ArrayLike<number> = [0, 0, 0, 0];
  for (let i = 0, d = 0; i < rgb.length; i += 3, d += 4) { const id = rgb[i] << 16 | rgb[i + 1] << 8 | rgb[i + 2]; if (id !== last) { last = id; c = ink(rgb[i], rgb[i + 1], rgb[i + 2]); } out[d] = c[0]; out[d + 1] = c[1]; out[d + 2] = c[2]; out[d + 3] = c[3]; }
  const [tr, tg, tb] = toRgb(o.tray), t = Array.from(ink(tr, tg, tb)).map(v => n(v / 255)).join(' '), box = `[0 0 ${n(W * PT)} ${n(H * PT)}]`;
  if (M.pages) {   // sleeves on the first page, the drawer in its colour on the second
    const G = { sheet: M.pages.sheet }, w = n(G.sheet.w * PT), h = n(G.sheet.h * PT), box2 = `[0 0 ${w} ${h}]`, step = M.pages.step, white = `0 0 0 0 k 0 0 ${w} ${h} re f`, text = (l: string) => `0 0 0 1 k BT /F1 7 Tf 1 0 0 1 ${X(60)} ${Y(G, 22)} Tm ${str(l)} Tj ET`;
    const tray2 = M.trayShape!.replace(/([ML])(-?[\d.]+) (-?[\d.]+)/g, (_, c: string, x: string, y: string) => `${c}${x} ${Number(y) - M.pages!.trayAt}`);
    const one = `${white}\n${Array.from({ length: M.pages.sleeves }, (_, i) => `q ${n(SLEEVE.w * PT)} 0 0 ${n(SLEEVE.h * PT)} ${X(SLEEVE.x)} ${Y(G, SLEEVE.y + SLEEVE.h + i * step)} cm /Im0 Do Q`).join('\n')}\n0 0 0 1 k\n${dots(G, GIVEAWAY_DOTS)}\nf\n${text(`${o.name}   SLEEVE   ${o.qty} boxes = ${Math.ceil(o.qty / M.pages.sleeves)} sheets`)}`;
    const second = `${white}\n${t} k ${toPdf(G, tray2)} f\n${text(`${o.name}   DRAWER   ${o.qty} boxes = ${o.qty} sheets`)}`, leaf = (content: number) => `<< /Type /Page /Parent 2 0 R /MediaBox ${box2} /CropBox ${box2} /BleedBox ${box2} /TrimBox ${box2} /ArtBox ${box2} /Resources << /XObject << /Im0 5 0 R >> /Font << /F1 7 0 R >> >> /Contents ${content} 0 R >>`;
    const printPdf = pdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [4 0 R 8 0 R] /Count 2 >>', `<< /Title ${str(o.name)} /Creator (Prime Printing Co.) >>`, leaf(6),
      stream(`/Type /XObject /Subtype /Image /Width ${size.w} /Height ${size.h} /ColorSpace /DeviceCMYK /BitsPerComponent 8 /Filter /FlateDecode`, await zip(out, { level: 6 })), stream('', Buffer.from(one, 'latin1')), '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', leaf(9), stream('', Buffer.from(second, 'latin1'))], 3);
    return { printPdf, cuts: boxCuts(M, o.name), proof: await proofPng(M, rgb, size, o.tray, o.turn) };
  }
  const label = str(`${o.name}   ${o.qty} ${M.stands ? 'pcs' : 'boxes'} = ${o.qty} sheets`);
  const page = `0 0 0 0 k 0 0 ${n(W * PT)} ${n(H * PT)} re f\n${t} k ${M.stands ? '' : M.trayShape ? toPdf(M, M.trayShape) : `${X(TRAY.x)} ${Y(M, TRAY.y + TRAY.h)} ${n(TRAY.w * PT)} ${n(TRAY.h * PT)} re`} f\nq ${M.region ? `${toPdf(M, M.region)} W n ` : ''}${n(SLEEVE.w * PT)} 0 0 ${n(SLEEVE.h * PT)} ${X(SLEEVE.x)} ${Y(M, SLEEVE.y + SLEEVE.h)} cm /Im0 Do Q\n0 0 0 1 k\n${S.dots.length ? `${dots(M, S.dots)}\nf\n` : ''}${M.stands ? toPdf(M, GERGEAN_MARKS) : ells(M)}\nf\n${S.top ? `q ${n(S.top.k)} 0 0 ${n(-S.top.k)} ${X(S.top.x)} ${Y(M, S.top.y)} cm ${PAPER_CUP_TOP.replace(/\bmo\b/g, 'm').replace(/\bli\b/g, 'l').replace(/\bcv\b/g, 'c').replace(/\bcp\b/g, 'h')} f Q\n` : ''}BT /F1 7 Tf 1 0 0 1 ${X(S.label[0])} ${Y(M, S.label[1])} Tm ${label} Tj ET`;
  const printPdf = pdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [4 0 R] /Count 1 >>', `<< /Title ${str(o.name)} /Creator (Prime Printing Co.) >>`,
    `<< /Type /Page /Parent 2 0 R /MediaBox ${box} /CropBox ${box} /BleedBox ${box} /TrimBox ${box} /ArtBox ${box} /Resources << /XObject << /Im0 5 0 R >> /Font << /F1 7 0 R >> >> /Contents 6 0 R >>`,
    stream(`/Type /XObject /Subtype /Image /Width ${size.w} /Height ${size.h} /ColorSpace /DeviceCMYK /BitsPerComponent 8 /Filter /FlateDecode`, await zip(out, { level: 6 })), stream('', Buffer.from(page, 'latin1')),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'], 3);
  return { printPdf, cuts: boxCuts(M, o.name), proof: await proofPng(M, rgb, size, o.tray, o.turn) };
}
