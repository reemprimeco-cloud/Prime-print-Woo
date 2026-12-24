/**
 * The print file and the cut file of one door stand, on the shop's own 1199 x 1500 mm sheet: the four dots where its template has them, the design
 * in CMYK with 11 mm of colour past the cut, and a DXF with only the cut line and the dots.
 */
import { deflate } from 'node:zlib';
import { promisify } from 'node:util';
import { rgbToCmyk } from '../iccCmyk.ts';
import { ellipse, type P, type Seg } from './cardDesign.ts';
import { CardError, n, pdf, str, stream } from './cardSheet.ts';
import { STAND, STAND_MAX_POINTS, standBleed, standFlatSvg, standLine, standPath, standSceneSvg, standSize, type StandPlan } from './stand.ts';

const zip = promisify(deflate) as (b: Buffer, o?: object) => Promise<Buffer>;
export const STAND_DPI = 120;   // seen from a metre and more
const PT = 72 / 25.4, TRIM = 1.5;   // mm of soft edge replaced by the colour beside it
export type StandFiles = { printPdf: Buffer; cutDxf: Buffer; proof: Buffer; size: { w: number; h: number } };

/** Refuses anything that could not be cut on the sheet. */
export function checkStand(p: Pick<StandPlan, 'x' | 'y' | 'w' | 'h' | 'cut'>) {
  const line = standLine(p), s = standSize(line);
  if (![p.x, p.y, p.w, p.h].every(Number.isFinite) || !(p.w > 0) || !(p.h > 0) || p.w > 6000 || p.h > 6000) throw new CardError('The design has no valid place on the stand');
  if (line.length < 3 || line.length > STAND_MAX_POINTS || line.some(([x, y]) => !(x >= -1 && y >= -1 && x <= STAND.w + 1 && y <= STAND.h + 1)) || s.w < 100 || s.h < 100) throw new CardError('The cut line has to be made by hand for this design');
  return { line, size: s };
}

/** AutoCAD R12, millimetres: layer CUT, one closed line; layer MARKS_DOT, four circles. No artwork. */
export function standDxf(line: P[]): Buffer {
  const y = (v: number) => n(STAND.sheet.h - v), out = ['0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1009', '9', '$EXTMIN', '10', '0', '20', '0', '9', '$EXTMAX', '10', String(STAND.sheet.w), '20', String(STAND.sheet.h), '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES',
    '0', 'POLYLINE', '8', 'CUT', '62', '1', '66', '1', '70', '1', '10', '0', '20', '0', '30', '0'];
  for (const [px, py] of line) out.push('0', 'VERTEX', '8', 'CUT', '10', n(px + STAND.x), '20', y(py + STAND.y));
  out.push('0', 'SEQEND', '8', 'CUT');
  for (const [cx, cy] of STAND.dots) out.push('0', 'CIRCLE', '8', 'MARKS_DOT', '62', '7', '10', n(cx), '20', y(cy), '40', String(STAND.dotR));
  return Buffer.from([...out, '0', 'ENDSEC', '0', 'EOF'].join('\r\n') + '\r\n', 'latin1');
}

/** `art`: the picture, already turned, as PNG. `photo`: the house entrance. */
export async function makeStandSheet(o: { art: Buffer; plan: Pick<StandPlan, 'x' | 'y' | 'w' | 'h' | 'cut'>; icc: Buffer; name: string; photo: Buffer }): Promise<StandFiles> {
  const { line, size } = checkStand(o.plan), sharp = (await import('sharp')).default, B = STAND.bleed, p = o.plan;
  const x0 = Math.min(...line.map(q => q[0])) - B, y0 = Math.min(...line.map(q => q[1])) - B, wm = size.w + 2 * B, hm = size.h + 2 * B, k = STAND_DPI / 25.4, W = Math.round(wm * k), H = Math.round(hm * k);
  const big = { limitInputPixels: 400_000_000 }, px = (mm: number) => Math.round(mm * k), d = standPath(line);
  const outline = (w: number, h: number, thin = 0) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${n(x0)} ${n(y0)} ${n(wm)} ${n(hm)}" preserveAspectRatio="none"><rect x="-9999" y="-9999" width="29999" height="29999" fill="#000"/><path d="${d}" fill="#fff"${thin ? ` stroke="#000" stroke-width="${2 * thin}"` : ''}/></svg>`);
  // the design over white board
  const full = { left: px(p.x - x0), top: px(p.y - y0), w: Math.max(1, px(p.w)), h: Math.max(1, px(p.h)) }, L = Math.max(0, full.left), T = Math.max(0, full.top), R = Math.min(W, full.left + full.w), D = Math.min(H, full.top + full.h);
  if (R <= L || D <= T || full.w * full.h > 200_000_000) throw new CardError('The design has no valid place on the stand');
  const piece = await sharp(o.art, big).resize(full.w, full.h, { fit: 'fill', kernel: 'lanczos3' }).extract({ left: L - full.left, top: T - full.top, width: R - L, height: D - T }).png({ compressionLevel: 1 }).toBuffer();
  const board = await sharp({ create: { width: W, height: H, channels: 3, background: '#ffffff' } }).composite([{ input: piece, left: L, top: T }]).removeAlpha().raw().toBuffer();
  // the colour past the cut line is worked out on a copy of 1 mm a pixel, then laid under
  const gw = Math.round(wm), gh = Math.round(hm), raw = { raw: { width: W, height: H, channels: 3 as const }, ...big };
  const grid = await sharp(board, raw).resize(gw, gh, { fit: 'fill' }).ensureAlpha().raw().toBuffer(), inG = await sharp(outline(gw, gh)).extractChannel(0).raw().toBuffer(), inside = Uint8Array.from(inG, v => (v > 127 ? 1 : 0));
  for (let i = 0; i < inside.length; i++) grid[i * 4 + 3] = inside[i] ? 255 : 0;
  standBleed(grid, gw, gh, inside, 2, B);
  for (let i = 0; i < grid.length; i += 4) if (!grid[i + 3]) grid.fill(255, i, i + 4);   // past the extra colour: bare board
  const under = await sharp(grid, { raw: { width: gw, height: gh, channels: 4 } }).removeAlpha().resize(W, H, { fit: 'fill', kernel: 'cubic' }).raw().toBuffer(), mask = await sharp(outline(W, H, TRIM), big).extractChannel(0).raw().toBuffer();
  const conv = rgbToCmyk(o.icc, { blackL: 11.9 }), out = Buffer.alloc(W * H * 4), seen = new Map<number, number>();
  for (let i = 0, a = 0, c = 0; i < mask.length; i++, a += 3, c += 4) {
    const m = mask[i]; if (m < 255) for (let j = 0; j < 3; j++) board[a + j] = m ? (board[a + j] * m + under[a + j] * (255 - m)) / 255 : under[a + j];
    const r = board[a], g = board[a + 1], b = board[a + 2]; if (Math.min(r, g, b) >= 254) continue;   // white board carries no ink
    const id = r << 16 | g << 8 | b; let v = seen.get(id);
    if (v === undefined) { const q = conv(r, g, b); v = (q[0] << 24 | q[1] << 16 | q[2] << 8 | q[3]) >>> 0; if (seen.size > 400_000) seen.clear(); seen.set(id, v); }
    out.writeUInt32BE(v, c);
  }
  const SW = STAND.sheet.w * PT, SH = STAND.sheet.h * PT, box = `[0 0 ${n(SW)} ${n(SH)}]`, X = (v: number) => n(v * PT), Y = (v: number) => n((STAND.sheet.h - v) * PT);
  const path = (g: Seg[]) => g.map(s => (s.t === 'Z' ? 'h' : s.t === 'C' ? `${X(s.a[0])} ${Y(s.a[1])} ${X(s.b[0])} ${Y(s.b[1])} ${X(s.p[0])} ${Y(s.p[1])} c` : `${X(s.p[0])} ${Y(s.p[1])} ${s.t === 'M' ? 'm' : 'l'}`)).join('\n');
  const page = `q ${n(wm * PT)} 0 0 ${n(hm * PT)} ${X(STAND.x + x0)} ${Y(STAND.y + y0 + hm)} cm /Im0 Do Q\n0 0 0 1 k\n${STAND.dots.map(([x, y]) => path(ellipse(x, y, STAND.dotR, STAND.dotR))).join('\n')}\nf`;
  const printPdf = pdf(['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [4 0 R] /Count 1 >>', `<< /Title ${str(o.name)} /Creator (Prime Printing Co.) >>`,
    `<< /Type /Page /Parent 2 0 R /MediaBox ${box} /TrimBox ${box} /Resources << /XObject << /Im0 5 0 R >> >> /Contents 6 0 R >>`,
    stream(`/Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceCMYK /BitsPerComponent 8 /Filter /FlateDecode`, await zip(out, { level: 5 })), stream('', Buffer.from(page, 'latin1'))], 3);
  const small = `data:image/png;base64,${(await sharp(o.art, big).resize({ width: Math.min(900, Math.round(p.w)) }).png().toBuffer()).toString('base64')}`, draw = (svg: string, h: number) => sharp(Buffer.from(svg), { limitInputPixels: false, unlimited: true }).resize({ height: h }).png().toBuffer({ resolveWithObject: true });
  const [scene, flat] = await Promise.all([draw(standSceneSvg({ photo: `data:image/png;base64,${(await sharp(o.photo).png().toBuffer()).toString('base64')}`, art: small, plan: p }), 820), draw(standFlatSvg({ art: small, plan: p }), 820)]);
  const proof = await sharp({ create: { width: scene.info.width + flat.info.width, height: 820, channels: 3, background: '#eef2f6' } }).composite([{ input: scene.data, left: 0, top: 0 }, { input: flat.data, left: scene.info.width, top: 0 }]).removeAlpha().png().toBuffer();
  return { printPdf, cutDxf: standDxf(line), proof, size };
}
