/**
 * The print-and-cut file of a sticker sheet on the shop's own cutter sheet, and the cut lines alone for Cutting Master. The cutter sheet is the
 * file Reem sent: its marks and layers stay as they are, and the artwork and the cut lines are added as layers of their own.
 */
import { deflate } from 'node:zlib';
import { promisify } from 'node:util';
import type { PDFArray as List, PDFDict as Dict, PDFRef } from 'pdf-lib';
import { STICKER_SHEETS } from '../data/stickerSheets.ts';
import { rgbToCmyk } from '../iccCmyk.ts';
import { CardError, n, str } from './cardSheet.ts';
import { svgPath, type P, type Seg } from './cardDesign.ts';
import { cutsPath, type StickerCuts } from './stickerCut.ts';
import { CUTTER, type CutterJob } from './stickerLayout.ts';

const zip = promisify(deflate) as (b: Buffer, o?: object) => Promise<Buffer>;
export const STICKER_DPI = 300;
const PT = 72 / 25.4, BLEED = 3, BLACK_L = 11.9;
export type Tile = { W: number; H: number; data: Buffer; /** the colour behind the stickers, 0 to 1 each ink; null: bare material */ fill: number[] | null };

/** One sheet as the customer drew it (w × h mm), in press colours. `art`: the page at its size, PNG. */
export async function stickerTile(art: Buffer, w: number, h: number, bg: StickerCuts['bg'], icc: Buffer): Promise<Tile> {
  const sharp = (await import('sharp')).default, W = Math.round(w / 25.4 * STICKER_DPI), H = Math.round(h / 25.4 * STICKER_DPI);
  const rgb = await sharp(art, { limitInputPixels: 400_000_000 }).resize(W, H, { fit: 'fill', kernel: 'lanczos3' }).flatten({ background: '#ffffff' }).removeAlpha().raw().toBuffer();
  const tinted = !!bg && Math.min(...bg) <= 245, band = Math.round(1.5 / 25.4 * STICKER_DPI);
  if (tinted) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {   // white slivers at the edge of the artboard take the colour behind the stickers
    if (y >= band && y < H - band && x === band) x = W - band;
    const i = (y * W + x) * 3; if (Math.min(rgb[i], rgb[i + 1], rgb[i + 2]) > 200) { rgb[i] = bg![0]; rgb[i + 1] = bg![1]; rgb[i + 2] = bg![2]; }
  }
  const conv = rgbToCmyk(icc, { blackL: BLACK_L }), out = Buffer.alloc(W * H * 4), seen = new Map<number, number>();
  for (let i = 0, d = 0; i < rgb.length; i += 3, d += 4) {
    const r = rgb[i], g = rgb[i + 1], b = rgb[i + 2]; if (Math.min(r, g, b) >= 254) continue;   // white carries no ink
    const id = r << 16 | g << 8 | b; let v = seen.get(id);
    if (v === undefined) { const q = conv(r, g, b); v = (q[0] << 24 | q[1] << 16 | q[2] << 8 | q[3]) >>> 0; if (seen.size > 400_000) seen.clear(); seen.set(id, v); }
    out.writeUInt32BE(v, d);
  }
  return { W, H, data: await zip(out, { level: 5 }), fill: tinted ? Array.from(conv(...bg!), v => v / 255) : null };
}

export const lines = (cuts: P[][]): Seg[] => cuts.flatMap(c => [...c.map((p, i): Seg => ({ t: i ? 'L' : 'M', p })), { t: 'Z' } as Seg]);
/**
 * `print: false`: the cut lines and the marks only. Every place on the sheet is filled. `cuts`: the lines of one customer sheet or one sticker, standing.
 * `piece`: single stickers, cut right through along their own line; `bleed` is the colour the tile carries past it on every side.
 */
export async function stickerPdf(o: { job: CutterJob; cuts: Seg[]; piece?: { bleed: number }; tile: Tile; name: string; print: boolean }): Promise<Buffer> {
  const { PDFDocument, PDFName, PDFDict, PDFArray, PDFString } = await import('pdf-lib');
  const { job: j, cuts, tile } = o, B = o.piece?.bleed ?? 0, s = CUTTER[j.sheet], doc = await PDFDocument.load(Buffer.from(STICKER_SHEETS[j.sheet], 'base64'), { updateMetadata: false }), cx = doc.context, page = doc.getPage(0);
  const size = page.getSize(); if (Math.abs(size.width - s.w * PT) > 1 || Math.abs(size.height - s.h * PT) > 1) throw new CardError('The cutter sheet has another size');
  const N = PDFName.of, sub = (d: Dict, key: string): Dict => { const has = d.lookupMaybe(N(key), PDFDict); if (has) return has; const made = cx.obj({}) as Dict; d.set(N(key), made); return made; };
  // layers
  const root = sub(doc.catalog, 'OCProperties'), view = sub(root, 'D');
  const list = (d: Dict, key: string) => { const has = d.lookupMaybe(N(key), PDFArray); if (has) return has; const made = cx.obj([]); d.set(N(key), made); return made as List; };
  const all = list(root, 'OCGs'), order = list(view, 'Order'), on = view.lookupMaybe(N('ON'), PDFArray);
  const res = sub(page.node, 'Resources'), props = sub(res, 'Properties');
  const layer = (key: string, title: string) => { const ref: PDFRef = cx.register(cx.obj({ Type: 'OCG', Name: PDFString.of(title) })); all.push(ref); order.push(ref); on?.push(ref); props.set(N(key), ref); };
  if (o.print) layer('OCArt', 'Artwork (Print)');
  if (!o.piece) layer('OCCut', 'CutContour (Kiss cut)');
  layer('OCTrim', o.piece ? 'ThroughCut (stickers)' : 'ThroughCut (sheets)');
  const spot = (name: string, inks: number[]) => cx.obj([N('Separation'), N(name), N('DeviceCMYK'), cx.obj({ FunctionType: 2, Domain: [0, 1], C0: [0, 0, 0, 0], C1: inks, N: 1 })]);
  const spaces = sub(res, 'ColorSpace'); if (!o.piece) spaces.set(N('CSCut'), spot('CutContour', [0, 1, 0, 0])); spaces.set(N('CSTrim'), spot('ThroughCut', [1, 0, 0, 0]));
  sub(res, 'ExtGState').set(N('GSop'), cx.obj({ Type: 'ExtGState', OP: true, op: true, OPM: 1 }));
  // where each sheet sits; mm from the bottom left from here on
  const at: [number, number][] = []; for (let r = 0; r < j.rows; r++) for (let c = 0; c < j.cols; c++) at.push([j.x + c * (j.w + j.gap), s.h - (j.y + r * (j.h + j.gap)) - j.h]);
  const p = (v: number) => n(v * PT), ops: string[] = [];
  if (o.print) {
    sub(res, 'XObject').set(N('ImTile'), cx.register(cx.stream(tile.data, { Type: 'XObject', Subtype: 'Image', Width: tile.W, Height: tile.H, ColorSpace: 'DeviceCMYK', BitsPerComponent: 8, Filter: 'FlateDecode' })));
    ops.push('/OC /OCArt BDC');
    if (tile.fill) ops.push(`q ${tile.fill.map(n).join(' ')} k ${p(j.x - BLEED)} ${p(at.at(-1)![1] - BLEED)} ${p(j.cols * (j.w + j.gap) - j.gap + 2 * BLEED)} ${p(j.rows * (j.h + j.gap) - j.gap + 2 * BLEED)} re f Q`);   // the gaps and 3 mm around take the same colour
    for (const [x, y] of at) ops.push(j.turned ? `q 0 ${p(j.h + 2 * B)} ${p(-j.w - 2 * B)} 0 ${p(x + j.w + B)} ${p(y - B)} cm /ImTile Do Q` : `q ${p(j.w + 2 * B)} 0 0 ${p(j.h + 2 * B)} ${p(x - B)} ${p(y - B)} cm /ImTile Do Q`);
    ops.push('EMC');
  }
  // a turned sheet lies on its left side, picture and lines alike: (x right, y down) becomes (y, x)
  const put = ([x, y]: P, [tx, ty]: [number, number]) => (j.turned ? `${p(tx + y)} ${p(ty + x)}` : `${p(tx + x)} ${p(ty + j.h - y)}`);
  const draw = (t: [number, number]) => cuts.map(g => (g.t === 'Z' ? 'h' : g.t === 'C' ? `${put(g.a, t)} ${put(g.b, t)} ${put(g.p, t)} c` : `${put(g.p, t)} ${g.t === 'M' ? 'm' : 'l'}`)).join('\n') + '\nS';
  if (o.piece) ops.push('/OC /OCTrim BDC q /GSop gs /CSTrim CS 1 SC 0.25 w 1 j 1 J', ...at.map(draw), 'Q EMC');
  else ops.push('/OC /OCCut BDC q /GSop gs /CSCut CS 1 SC 0.25 w 1 j 1 J', ...at.map(draw), 'Q EMC', '/OC /OCTrim BDC q /GSop gs /CSTrim CS 1 SC 0.25 w', ...at.map(([x, y]) => `${p(x)} ${p(y)} ${p(j.w)} ${p(j.h)} re S`), 'Q EMC');
  const old = page.node.get(N('Contents')), before = old ? (old instanceof PDFArray ? old.asArray() : cx.lookup(old) instanceof PDFArray ? (cx.lookup(old) as List).asArray() : [old]) : [];
  const mine = cx.register(cx.stream(await zip(Buffer.from(ops.join('\n') + '\n', 'latin1'), { level: 6 }), { Filter: 'FlateDecode' }));
  page.node.set(N('Contents'), cx.obj([mine, ...before]));   // under the marks
  doc.setTitle(str(o.name).slice(1, -1)); doc.setCreator('Prime Printing Co.');
  return Buffer.from(await doc.save({ useObjectStreams: false, updateFieldAppearances: false }));
}

/** One sticker with its bleed and the line it is cut on. */
export async function pieceProof(face: { W: number; H: number; rgb: Buffer }, w: number, h: number, bleed: number, cut: Seg[], px = 1100): Promise<Buffer> {
  const sharp = (await import('sharp')).default, k = Math.min(px / Math.max(w + 2 * bleed, h + 2 * bleed), 24), W = Math.round((w + 2 * bleed) * k), H = Math.round((h + 2 * bleed) * k), m = 40, u = Math.max(w, h) / 200;
  const line = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${n(-bleed)} ${n(-bleed)} ${n(w + 2 * bleed)} ${n(h + 2 * bleed)}"><path d="${svgPath(cut)}" fill="none" stroke="#fff" stroke-width="${n(1.8 * u)}"/><path d="${svgPath(cut)}" fill="none" stroke="#e0007a" stroke-width="${n(.9 * u)}"/></svg>`);
  const piece = await sharp(face.rgb, { raw: { width: face.W, height: face.H, channels: 3 }, limitInputPixels: 400_000_000 }).resize(W, H, { fit: 'fill' }).composite([{ input: line }]).png().toBuffer();
  return sharp({ create: { width: W + 2 * m, height: H + 2 * m, channels: 3, background: '#dfe5ec' } }).composite([{ input: piece, left: m, top: m }]).png().toBuffer();
}

/** The sheet with its cut lines, `px` pixels on the longest side. */
export async function stickerProof(art: Buffer, w: number, h: number, cuts: P[][], px = 1500): Promise<Buffer> {
  const sharp = (await import('sharp')).default, k = px / Math.max(w, h), W = Math.round(w * k), H = Math.round(h * k), m = 24;
  const line = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${n(w)} ${n(h)}"><path d="${cutsPath(cuts)}" fill="none" stroke="#fff" stroke-width=".9"/><path d="${cutsPath(cuts)}" fill="none" stroke="#e0007a" stroke-width=".45"/></svg>`);
  const sheet = await sharp(art, { limitInputPixels: 400_000_000 }).resize(W, H, { fit: 'fill' }).flatten({ background: '#ffffff' }).composite([{ input: line }]).png().toBuffer();
  return sharp({ create: { width: W + 2 * m, height: H + 2 * m, channels: 3, background: '#dfe5ec' } }).composite([{ input: sheet, left: m, top: m }]).png().toBuffer();
}
