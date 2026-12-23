/**
 * The print file and the cut file of a printed paper cup, on the shop's own 33 x 70 cm sheets: 9 cups of 8 oz or 14 cups of 4 oz. The layout is copied
 * from the shop's files (data/paperCupDie.ts), nothing is worked out here: the cut EPS draws the same lines at the same numbers, with the L marks and no
 * artwork; the print PDF has the design in every place of the print example, CMYK, 300 DPI, actual size, with the same marks.
 */
import { CARD_DPI, CardError, facePixels, n, pdf, str, stream, type CardFace } from './cardSheet.ts';
import { FLAT, PAPER_CUPS, cupPath, flatSize, renderPaperCup, type CupSize, type PaperCup } from './paperCup.ts';
import { PAPER_CUP_DIE, PAPER_CUP_MARKS, PAPER_CUP_SHEET, PAPER_CUP_TOP } from '../data/paperCupDie.ts';
import { PAPER_CUP_PHOTO_B64 } from '../data/paperCupPhoto.ts';
import type { P } from './cardDesign.ts';

// Both files carry a frame of the whole sheet (a clip in the EPS, as in the shop's own; no ink in the PDF): programs that measure the drawing and not the page still read 33 x 70 cm.
const { w: SW, h: SH } = PAPER_CUP_SHEET, PT = 72 / 25.4;
export const cupsPerSheet = (s: CupSize) => PAPER_CUP_DIE[s].print.length;
/** The shop's short path words as PDF ones. The page is turned y down first, so the numbers stay exactly as they are in the shop's files. */
const asPdf = (p: string) => p.replace(/\bmo\b/g, 'm').replace(/\bli\b/g, 'l').replace(/\bcv\b/g, 'c').replace(/\bcp\b/g, 'h');
const topAt = (at: readonly [number, number] | undefined) => (at ? `1 0 0 1 ${at[0]} ${at[1]}` : null);

export function cupCutEps(size: CupSize, name: string): Buffer {
  const d = PAPER_CUP_DIE[size], top = topAt(d.top?.cut);
  return Buffer.from(`%!PS-Adobe-3.0 EPSF-3.0
%%Creator: Prime Printing Co.
%%Title: ${str(name).slice(1, -1)} CUT
%%BoundingBox: 0 0 936 1985
%%HiResBoundingBox: 0 0 935.4331 1984.2520
%%CropBox: 0 0 935.4331 1984.2520
%%Pages: 1
%%PageBoundingBox: 0 0 936 1985
%%LanguageLevel: 2
%%EndComments
%%Page: 1 1
gsave
/mo {moveto} bind def /li {lineto} bind def /cv {curveto} bind def /cp {closepath} bind def /lw {setlinewidth} bind def /ml {setmiterlimit} bind def /cmyk {setcmykcolor} bind def
1 -1 scale 0 -${SH} translate
newpath 0 0 mo 0 ${SH} li ${SW} ${SH} li ${SW} 0 li cp clip newpath
0 setlinecap 0 setlinejoin [] 0 setdash
${d.line}
${d.cut.split('\n').map(p => `newpath ${p} stroke`).join('\n')}
0 0 0 1 cmyk
newpath ${PAPER_CUP_MARKS} fill
${top ? `gsave [${top}] concat newpath ${PAPER_CUP_TOP.replace(/\n/g, ' ')} fill grestore\n` : ''}grestore
showpage
%%EOF
`, 'latin1');
}

export type CupSheetFiles = { perSheet: number; sheets: number; printPdf: Buffer; cutEps: Buffer; proof: Buffer };

/** The flat paper and the cup, one over the other: what was approved. */
async function proofPng(c: PaperCup, face: { W: number; H: number; rgb: Buffer }): Promise<Buffer> {
  const sharp = (await import('sharp')).default, f = flatSize(c), ph = c.photo;
  const flat = await sharp(face.rgb, { raw: { width: face.W, height: face.H, channels: 3 } }).resize(f.w, f.h, { fit: 'fill' }).ensureAlpha().raw().toBuffer();
  const photo = await sharp(Buffer.from(PAPER_CUP_PHOTO_B64[c.size], 'base64')).ensureAlpha().raw().toBuffer(), out = Buffer.alloc(ph.w * ph.h * 4);
  renderPaperCup(c, photo, { data: flat, w: f.w, h: f.h }, out);
  const W = 1500, gap = 40, w = W - 2 * gap, h = Math.round(w * f.h / f.w);
  const line = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${f.w} ${f.h}"><g transform="scale(${FLAT}) translate(${c.bleed} ${c.bleed})"><path d="M-9 -9H400V200H-9Z${cupPath(c.print).slice(0)}" fill="#e9edf1" fill-rule="evenodd"/><path d="${cupPath(c.cut)}" fill="none" stroke="#e0245e" stroke-width=".6"/></g></svg>`;
  const wrap = await sharp(flat, { raw: { width: f.w, height: f.h, channels: 4 } }).removeAlpha().resize(w, h, { fit: 'fill' }).png().toBuffer();
  return sharp({ create: { width: W, height: ph.h + h + gap, channels: 3, background: '#e9edf1' } }).composite([
    { input: out, raw: { width: ph.w, height: ph.h, channels: 4 }, left: (W - ph.w) / 2, top: 0 }, { input: wrap, left: gap, top: ph.h }, { input: Buffer.from(line), left: gap, top: ph.h }]).removeAlpha().png().toBuffer();
}

export async function makeCupSheet(o: { size: CupSize; face: CardFace; pieces: number; icc: Buffer; name: string }): Promise<CupSheetFiles> {
  const c = PAPER_CUPS[o.size], d = PAPER_CUP_DIE[o.size]; if (!c) throw new CardError('This cup size is not set up');
  const face = await facePixels({ w: c.w, h: c.h, shape: 'rect', bleed: c.bleed }, o.face, o.icc);
  const path = (pts: P[]) => pts.map((p, i) => `${n(p[0] * PT)} ${n(p[1] * PT)} ${i ? 'l' : 'm'}`).join(' ') + ' h W n';
  const cos: Record<number, [number, number]> = { 0: [1, 0], 90: [0, 1], 180: [-1, 0], 270: [0, -1] };
  const b = c.bleed * PT, w = (c.w + 2 * c.bleed) * PT, h = (c.h + 2 * c.bleed) * PT;
  // twice: first every cup with its extra edge, then every cup inside its own cut line, so a neighbour's extra edge never lands on a cup
  const lay = (clip: P[]) => d.print.map(([turn, x, y]) => { const [a, s] = cos[turn as number]; return `q ${a} ${s} ${-s} ${a} ${x} ${y} cm ${path(clip)} ${n(w)} 0 0 ${n(-h)} ${n(-b)} ${n(h - b)} cm /Im0 Do Q`; }).join('\n');
  const top = topAt(d.top?.print), page = `0 0 ${SW} ${SH} re W n\n0 0 0 0 k\n0 0 ${SW} ${SH} re f\n1 0 0 -1 0 ${SH} cm\n${lay(c.print)}\n${lay(c.cut)}\n0 0 0 1 k\n${asPdf(PAPER_CUP_MARKS)} f\n${top ? `q ${top} cm ${asPdf(PAPER_CUP_TOP)} f Q` : ''}`, box = `[0 0 ${SW} ${SH}]`;
  const printPdf = pdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [4 0 R] /Count 1 >>', `<< /Title ${str(o.name)} /Creator (Prime Printing Co.) >>`,
    `<< /Type /Page /Parent 2 0 R /MediaBox ${box} /CropBox ${box} /BleedBox ${box} /TrimBox ${box} /ArtBox ${box} /Resources << /XObject << /Im0 5 0 R >> >> /Contents 6 0 R >>`,
    stream(`/Type /XObject /Subtype /Image /Width ${face.W} /Height ${face.H} /ColorSpace /DeviceCMYK /BitsPerComponent 8 /Filter /FlateDecode`, face.data), stream('', Buffer.from(page, 'latin1'))], 3);
  return { perSheet: d.print.length, sheets: Math.ceil(o.pieces / d.print.length), printPdf, cutEps: cupCutEps(o.size, o.name), proof: await proofPng(c, face) };
}
export { CARD_DPI };
