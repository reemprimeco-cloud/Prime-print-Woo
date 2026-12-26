/**
 * Print-ready sheet for straight-cut cards (business cards): the approved front and back, 12 up on the shop's 33 x 23 cm sheet with bleed and crop marks,
 * CMYK, 300 DPI, actual size. Page 1 = fronts, page 2 = backs, placed so each back falls on its own front when the sheet turns over its LONG edge.
 * The cards are cut on the guillotine, so there is no cut file and no registration mark.
 */
import { CardError, facePixels, n, pdf, proofPng, str, stream, type CardFace } from './cardSheet.ts';
import type { CardSpec } from './cardDesign.ts';
import { FLAT_SHEET, flatLayout } from './faces.ts';

const PT = 72 / 25.4;
export async function makeFlatSheet(o: { spec: CardSpec; front: CardFace; back?: CardFace | null; qty: number; icc: Buffer; name: string }) {
  const s = o.spec, l = flatLayout(s, o.qty), S = FLAT_SHEET;
  if (!l) throw new CardError('This size does not fit the 33 x 23 cm sheet');
  const box = `[0 0 ${n(S.w * PT)} ${n(S.h * PT)}]`, bw = (s.w + 2 * s.bleed) * PT, bh = (s.h + 2 * s.bleed) * PT, X = (v: number) => n(v * PT), Y = (v: number) => n((S.h - v) * PT);
  // crop marks outside the block of cards: 1 mm away from the bleed, 3 mm long
  const right = l.x + l.cols * l.cellW, low = l.y + l.rows * l.cellH, marks: string[] = [], line = (a: number, b: number, c: number, d: number) => marks.push(`${X(a)} ${Y(b)} m ${X(c)} ${Y(d)} l S`);
  for (let c = 0; c < l.cols; c++) for (const x of [l.x + c * l.cellW + s.bleed, l.x + (c + 1) * l.cellW - s.bleed]) { line(x, l.y - 4, x, l.y - 1); line(x, low + 1, x, low + 4); }
  for (let r = 0; r < l.rows; r++) for (const y of [l.y + r * l.cellH + s.bleed, l.y + (r + 1) * l.cellH - s.bleed]) { line(l.x - 4, y, l.x - 1, y); line(right + 1, y, right + 4, y); }
  const page = (back: boolean) => {
    const ops: string[] = [];
    for (let r = 0; r < l.rows; r++) for (let c = 0; c < l.cols; c++) {
      const x = (l.x + c * l.cellW) * PT, top = (S.h - l.y - r * l.cellH) * PT;   // the block is centred, so mirrored positions are the same cells
      ops.push(`q ${l.rotated ? (back ? `0 ${n(bw)} ${n(-bh)} 0 ${n(x + bh)} ${n(top - bw)}` : `0 ${n(-bw)} ${n(bh)} 0 ${n(x)} ${n(top)}`) : `${n(bw)} 0 0 ${n(bh)} ${n(x)} ${n(top - bh)}`} cm /Im0 Do Q`);
    }
    ops.push(`q 0 0 0 1 K 0.35 w\n${marks.join('\n')}\nQ`);
    ops.push(`BT /F1 6 Tf 0 0 0 1 k 1 0 0 1 ${X(l.x)} ${Y(S.h - 5)} Tm ${str(`${o.name}   ${n(s.w)} x ${n(s.h)} mm   ${o.qty} pcs = ${l.sheets} sheets x ${l.perSheet}   ${back ? 'BACK (turn on the long edge)' : 'FRONT'}`)} Tj ET`);
    return Buffer.from(ops.join('\n'), 'latin1');
  };
  const faces = [await facePixels(s, o.front, o.icc)]; if (o.back) faces.push(await facePixels(s, o.back, o.icc));
  const objs: (string | Buffer)[] = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${faces.map((_, i) => `${5 + i * 3} 0 R`).join(' ')}] /Count ${faces.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', `<< /Title ${str(o.name)} /Creator (Prime Printing Co.) >>`];
  faces.forEach((f, i) => objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox ${box} /TrimBox ${box} /Resources << /XObject << /Im0 ${6 + i * 3} 0 R >> /Font << /F1 3 0 R >> >> /Contents ${7 + i * 3} 0 R >>`,
    stream(`/Type /XObject /Subtype /Image /Width ${f.W} /Height ${f.H} /ColorSpace /DeviceCMYK /BitsPerComponent 8 /Filter /FlateDecode`, f.data), stream('', page(i === 1))));
  return { layout: l, printPdf: pdf(objs, 4), proof: await proofPng(s, faces) };
}
