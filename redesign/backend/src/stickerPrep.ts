import type { Pool } from 'pg';
import { CARD_FILE_KINDS, edgeOf, makeFace, MAX_SOURCE_BYTES, open, pixels, type Opened } from './cardPrep.ts';
import { COATED_ICC_B64 } from './data/coatedIcc.ts';
import { PdfError } from './pdfRaster.ts';
import { isSetSize, SET_SIZES, type SetSize } from './pricing/geometry.ts';
import { cardOutline, isFlat, STICKER_MIN_MM, stickerMinDpi, stickerSpec, stripFlat, type CardDesign, type FacePlan, type P } from './print/cardDesign.ts';
import { CardError, facePixels } from './print/cardSheet.ts';
import { simplify, TRACE_PX, traceDesign } from './print/cardTrace.ts';
import { CUT_RES, cutsPath, findStickers, type StickerCuts } from './print/stickerCut.ts';
import { CUTTER, cutterJobs, pieceJobs, type CutterJob } from './print/stickerLayout.ts';
import { lines, pieceProof, STICKER_DPI, stickerPdf, stickerProof, stickerTile } from './print/stickerSheet.ts';
import { safeName, type FileStore } from './storage.ts';

export const STICKER_MIN_DPI = 150;
let icc: Buffer | null = null;
const hex = (c: number[]) => '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');

type Page = { /** mm, turned to match the file */ w: number; h: number; art: (width: number) => Promise<Buffer>; found: StickerCuts | null; dpi: number | null; /** the file had another shape: set in the middle, the rest filled */ padded: boolean };
/** The customer's page at the ordered size, never stretched, and the stickers found on it. */
async function readSheet(o: Opened, size: SetSize): Promise<Page> {
  const s = SET_SIZES[size], lying = o.w > o.h, w = (lying ? s.h : s.w) * 10, h = (lying ? s.w : s.h) * 10, off = Math.abs(o.w / o.h / (w / h) - 1), padded = off > 0.015;
  const sharp = (await import('sharp')).default, fit = Math.min(w / o.w, h / o.h), iw = o.w * fit, ih = o.h * fit;
  let behind = { r: 255, g: 255, b: 255, alpha: 0 };
  const art = async (width: number) => {
    const height = Math.round(width * h / w); if (!padded) return sharp(await o.png(width), { limitInputPixels: 400_000_000 }).resize(width, height, { fit: 'fill', kernel: 'lanczos3' }).png({ compressionLevel: 1 }).toBuffer();
    const a = Math.round(iw / w * width), b = Math.round(ih / h * height), left = Math.round((width - a) / 2), top = Math.round((height - b) / 2);
    const piece = await sharp(await o.png(a), { limitInputPixels: 400_000_000 }).resize(a, b, { fit: 'fill', kernel: 'lanczos3' }).ensureAlpha().png({ compressionLevel: 1 }).toBuffer();
    return sharp({ create: { width, height, channels: 4, background: behind } }).composite([{ input: piece, left, top }]).png({ compressionLevel: 1 }).toBuffer();
  };
  if (padded) { const c = findStickers(await pixels(await o.png(Math.round(iw * CUT_RES / 2)), Math.round(iw * CUT_RES / 2)), iw); if (c?.bg) behind = { r: c.bg[0], g: c.bg[1], b: c.bg[2], alpha: 1 }; }
  const found = findStickers(await pixels(await art(Math.round(w * CUT_RES))), w);
  return { w, h, art, found, dpi: o.vector ? null : Math.round(o.w / (iw / 25.4)), padded };
}

/** For the product page: the sheet with the lines it will be cut on. Made by the code that makes the cut file. Nothing is stored. */
export async function stickerPreview(raw: Buffer, name: string, size: SetSize) {
  const o = await open(raw, name), p = await readSheet(o, size), sharp = (await import('sharp')).default, f = p.found, k = 1200 / Math.max(p.w, p.h);
  const image = await sharp(await p.art(Math.round(p.w * k))).flatten({ background: '#ffffff' }).webp({ quality: 86 }).toBuffer();
  return { w: p.w, h: p.h, count: f?.cuts.length ?? 0, path: f ? cutsPath(f.cuts) : '', dropped: f?.dropped ?? 0, stroke: f?.stroke ?? false, bg: f?.bg ? hex(f.bg) : null, dpi: p.dpi, low: p.dpi != null && p.dpi < STICKER_MIN_DPI, padded: p.padded, pages: o.pages, image: `data:image/webp;base64,${image.toString('base64')}` };
}

export type StickerPrepResult = { status: 'made'; files: string[]; approved: boolean } | { status: 'skipped' | 'failed'; reason: string };
type Art = { id: number; storage_key: string; original_name: string; expires_at: Date; meta: { side?: string } | null };

type Made = { files: { kind: string; name: string; mime: string; data: Buffer; meta: Record<string, unknown> }[] };
type Item = { id: number; order_id: number; number: string; qty: number; config: { sticker?: { set?: string; approved?: boolean; w?: number; h?: number; shape?: string }; design?: CardDesign } | null; model: string | null };
const PIXELS = 36_000_000, POINTS = 250_000;   // most of one print tile; most points of the cut lines on one sheet

/** Every sheet of the job as print + cut and as cut only. */
async function sheetFiles(jobs: CutterJob[], base: string, common: Record<string, unknown>, make: (job: CutterJob, name: string, print: boolean) => Promise<Buffer>): Promise<Made['files']> {
  const files: Made['files'] = [];
  for (const job of jobs) {
    const s = CUTTER[job.sheet], name = `${base}_${s.name}_print-${job.copies}`, meta = { ...common, sheet: s.label, sheets: job.copies, perSheet: job.per };
    const [print, cut] = await Promise.all([true, false].map(on => make(job, name, on)));
    files.push({ kind: 'print_pdf', name: `${name}_PRINT+CUT.pdf`, mime: 'application/pdf', data: print, meta }, { kind: 'cut_file', name: `${name}_CUT_ONLY.pdf`, mime: 'application/pdf', data: cut, meta });
  }
  return files;
}

/** Single stickers: the design as it was placed on the shape and approved, kiss-cut on its line (Reem, December 2026). Without an approval it is placed by us. */
async function pieceFiles(it: Item, model: 'paper_sticker' | 'pp_sticker', raw: Buffer, name: string, approved: boolean, laterFiles: number): Promise<Made> {
  const c = it.config!.sticker!, w = Math.round(Number(c.w) * 100) / 10, h = Math.round(Number(c.h) * 100) / 10, shape = c.shape ?? 'rectangle';
  if (Math.min(w, h) < STICKER_MIN_MM) throw new CardError('Stickers under 1 cm are laid out by hand');
  const jobs = pieceJobs(model, w, h, it.qty); if (!jobs.length) throw new CardError('This size does not fit the sheet');
  const spec = stickerSpec(shape, w, h); let plan: FacePlan | null = approved ? it.config!.design!.front : null;
  if (approved && spec.shape === 'custom') spec.points = it.config!.design!.cut;
  if (!approved) {
    const o = await open(raw, name), e = await edgeOf(o);
    if (spec.shape === 'custom') {
      const px = await pixels(await o.png(Math.max(4, Math.round(o.w * TRACE_PX / Math.max(o.w, o.h))))); if (isFlat(e)) stripFlat(px.data, e.c);
      const cut = e.clear || isFlat(e) ? traceDesign(px, w, h) : null; if (!cut) throw new CardError('The cut line has to be made by hand: the background is not clear or one colour');
      spec.points = cut.points; plan = { ...cut.box, bg: e.c };
    } else {   // a file made at the ordered size, with or without its own bleed, goes on at that size
      const mm = 25.4 / 72, pw = o.w * mm, ph = o.h * mm, over = pw - w;
      if (o.vector && over > -0.6 && over < 12 && Math.abs(ph - h - over) < 0.6) plan = { x: -over / 2, y: -(ph - h) / 2, w: pw, h: ph, bg: e.c };
    }
  }
  if (spec.shape === 'custom') {
    if (!spec.points?.length || spec.points.some(([x, y]) => x < -1 || y < -1 || x > w + 1 || y > h + 1)) throw new CardError('The approved cut line does not match the ordered size: draw it by hand');
    const most = Math.max(24, Math.floor(POINTS / Math.max(...jobs.map(j => j.per)))); for (let eps = 0.05; spec.points.length > most && eps < 1; eps *= 1.6) spec.points = simplify(spec.points as P[], eps);
  }
  const area = (w + 2 * spec.bleed) * (h + 2 * spec.bleed) / 645.16, dpi = Math.floor(Math.min(STICKER_DPI, Math.sqrt(PIXELS / area))), f = await makeFace(spec, raw, name, plan, 1, dpi);
  icc ??= Buffer.from(COATED_ICC_B64, 'base64');
  const face = await facePixels(spec, f.face, icc, dpi), cut = cardOutline(spec), base = safeName(`${it.number}_${it.id}_${w / 10}x${h / 10}cm_${shape}_x${it.qty}`);
  const common = { sides: 1, approved, piece: true, laterFiles, dpi: f.dpi, lowResolution: f.dpi != null && f.dpi < stickerMinDpi(w, h) }, tile = { W: face.W, H: face.H, data: face.data, fill: null };
  const files = await sheetFiles(jobs, base, common, (job, name, print) => stickerPdf({ job, cuts: cut, tile, name, print, piece: { bleed: spec.bleed } }));
  return { files: [...files, { kind: 'proof', name: `${base}_PROOF.png`, mime: 'image/png', data: await pieceProof(face, w, h, spec.bleed, cut), meta: common }] };
}

/** Ready sheets: every sticker on them is found and kiss-cut. */
async function setFiles(it: Item, model: 'paper_sticker' | 'pp_sticker', size: SetSize, raw: Buffer, name: string, approved: boolean, laterFiles: number): Promise<Made> {
  const p = await readSheet(await open(raw, name), size), f = p.found;
  if (!f) throw new CardError('The stickers could not be told from the background: draw the cut line by hand, or ask for a file with a clear background');
  icc ??= Buffer.from(COATED_ICC_B64, 'base64');
  // the lines and the picture stand upright from here on, as the layout counts them
  const lying = p.w > p.h, full = await p.art(Math.round(p.w / 25.4 * STICKER_DPI)), sharp = (await import('sharp')).default, png = lying ? await sharp(full, { limitInputPixels: 400_000_000 }).rotate(90).png({ compressionLevel: 1 }).toBuffer() : full;
  const cuts = lying ? f.cuts.map(c => c.map(([x, y]): P => [p.h - y, x])) : f.cuts, w = Math.min(p.w, p.h), h = Math.max(p.w, p.h);
  const tile = await stickerTile(png, w, h, f.bg, icc), base = safeName(`${it.number}_${it.id}_${size}_x${it.qty}`);
  const common = { sides: 1, approved, shapes: f.cuts.length, dropped: f.dropped, stroke: f.stroke, padded: p.padded, laterFiles, dpi: p.dpi, lowResolution: p.dpi != null && p.dpi < STICKER_MIN_DPI };
  const files = await sheetFiles(cutterJobs(model, size, it.qty), base, common, (job, name, print) => stickerPdf({ job, cuts: lines(cuts), tile, name, print }));
  return { files: [...files, { kind: 'proof', name: `${base}_PROOF.png`, mime: 'image/png', data: await stickerProof(png, w, h, cuts), meta: common }] };
}

/**
 * Paper and PP stickers, ready sheets and single pieces: the print-and-cut PDF on the shop's cutter sheet, the cut lines alone, and the proof. A big PP order gets a file for the
 * large sheet and, when a little is left over, one for the small sheet. Safe to call again. Never throws.
 */
export async function prepareStickerFiles(pool: Pool, store: FileStore, itemId: number): Promise<StickerPrepResult> {
  let art: Art | undefined;
  const note = async (status: 'skipped' | 'failed', reason: string): Promise<StickerPrepResult> => {
    if (art) await pool.query("UPDATE order_files SET meta = coalesce(meta, '{}'::jsonb) || $2::jsonb WHERE id = $1", [art.id, JSON.stringify({ card: { status, reason } })]).catch(() => undefined);
    return { status, reason };
  };
  try {
    const it = (await pool.query<Item>(
      'SELECT i.id, i.order_id, o.number, i.qty, i.config, p.pricing_model::text AS model FROM order_items i JOIN orders o ON o.id = i.order_id LEFT JOIN products p ON p.id = i.product_id WHERE i.id = $1', [itemId])).rows[0];
    const c = it?.config?.sticker, model = it?.model;
    if ((model !== 'paper_sticker' && model !== 'pp_sticker') || !c || (!isSetSize(c.set) && !(Number(c.w) > 0 && Number(c.h) > 0))) return { status: 'skipped', reason: 'Not a sticker' };
    const arts = (await pool.query<Art>("SELECT id, storage_key, original_name, expires_at, meta FROM order_files WHERE order_item_id = $1 AND kind = 'artwork' AND purged_at IS NULL ORDER BY id", [itemId])).rows;
    const mine = arts.filter(a => a.meta?.side === 'front').at(-1), approved = !!mine && (isSetSize(c.set) ? !!c.approved : !!it.config!.design); art = approved ? mine : arts.at(-1);
    if (!art) return { status: 'skipped', reason: 'The artwork is no longer stored' };
    const raw = await store.read(art.storage_key, MAX_SOURCE_BYTES); if (!raw) throw new CardError('The artwork is missing or larger than 60 MB');
    const later = arts.filter(a => a.id !== art!.id && (approved ? a.id > art!.id && !a.meta?.side : true)).length;
    const { files } = isSetSize(c.set) ? await setFiles(it, model, c.set, raw, art.original_name, approved, later) : await pieceFiles(it, model, raw, art.original_name, approved, later);
    const keyed = files.map(x => ({ ...x, key: `orders/${it.order_id}/${it.id}/sticker/${x.name}` }));
    await Promise.all(keyed.map(x => store.write(x.key, x.data, x.mime)));
    const old = (await pool.query<{ storage_key: string }>('DELETE FROM order_files WHERE order_item_id = $1 AND kind = ANY($2) AND NOT (storage_key = ANY($3::text[])) RETURNING storage_key', [it.id, CARD_FILE_KINDS, keyed.map(x => x.key)])).rows;
    for (const x of old) await store.remove(x.storage_key);
    for (const x of keyed) await pool.query(
      `INSERT INTO order_files (order_item_id, storage_key, original_name, mime, bytes, check_status, expires_at, kind, source_id, meta) VALUES ($1,$2,$3,$4,$5,'ok',$6,$7,$8,$9)
       ON CONFLICT (storage_key) DO UPDATE SET bytes = EXCLUDED.bytes, meta = EXCLUDED.meta, source_id = EXCLUDED.source_id, expires_at = EXCLUDED.expires_at, uploaded_at = now(), purged_at = NULL`,
      [it.id, x.key, x.name, x.mime, x.data.length, art.expires_at, x.kind, art.id, JSON.stringify(x.meta)]);
    await pool.query("UPDATE order_files SET meta = nullif(meta - 'card', '{}'::jsonb) WHERE order_item_id = $1 AND kind = 'artwork' AND meta ? 'card'", [it.id]);
    return { status: 'made', files: keyed.map(x => x.name), approved };
  } catch (e) {
    const known = e instanceof CardError || e instanceof PdfError;
    if (!known) console.error('sticker files failed', itemId, e instanceof Error ? e.message : e);
    return note('failed', known ? (e as Error).message : 'The files could not be prepared');
  }
}
