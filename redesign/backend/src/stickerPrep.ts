import type { Pool } from 'pg';
import { CARD_FILE_KINDS, MAX_SOURCE_BYTES, open, pixels, type Opened } from './cardPrep.ts';
import { COATED_ICC_B64 } from './data/coatedIcc.ts';
import { PdfError } from './pdfRaster.ts';
import { isSetSize, SET_SIZES, type SetSize } from './pricing/geometry.ts';
import { CardError } from './print/cardSheet.ts';
import { CUT_RES, cutsPath, findStickers, type StickerCuts } from './print/stickerCut.ts';
import { CUTTER, cutterJobs } from './print/stickerLayout.ts';
import { STICKER_DPI, stickerPdf, stickerProof, stickerTile } from './print/stickerSheet.ts';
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

/**
 * Paper and PP sticker sheets: the print-and-cut PDF on the shop's cutter sheet, the cut lines alone, and the proof. A big PP order gets a file for the
 * large sheet and, when a little is left over, one for the small sheet. Safe to call again. Never throws.
 */
export async function prepareStickerFiles(pool: Pool, store: FileStore, itemId: number): Promise<StickerPrepResult> {
  let art: Art | undefined;
  const note = async (status: 'skipped' | 'failed', reason: string): Promise<StickerPrepResult> => {
    if (art) await pool.query("UPDATE order_files SET meta = coalesce(meta, '{}'::jsonb) || $2::jsonb WHERE id = $1", [art.id, JSON.stringify({ card: { status, reason } })]).catch(() => undefined);
    return { status, reason };
  };
  try {
    const it = (await pool.query<{ id: number; order_id: number; number: string; qty: number; config: { sticker?: { set?: string; approved?: boolean } } | null; model: string | null }>(
      'SELECT i.id, i.order_id, o.number, i.qty, i.config, p.pricing_model::text AS model FROM order_items i JOIN orders o ON o.id = i.order_id LEFT JOIN products p ON p.id = i.product_id WHERE i.id = $1', [itemId])).rows[0];
    const size = it?.config?.sticker?.set, model = it?.model;
    if ((model !== 'paper_sticker' && model !== 'pp_sticker') || !isSetSize(size)) return { status: 'skipped', reason: 'Not a sticker sheet' };
    const arts = (await pool.query<Art>("SELECT id, storage_key, original_name, expires_at, meta FROM order_files WHERE order_item_id = $1 AND kind = 'artwork' AND purged_at IS NULL ORDER BY id", [itemId])).rows;
    const mine = arts.filter(a => a.meta?.side === 'front').at(-1), approved = !!it.config!.sticker!.approved && !!mine; art = approved ? mine : arts.at(-1);
    if (!art) return { status: 'skipped', reason: 'The artwork is no longer stored' };
    const raw = await store.read(art.storage_key, MAX_SOURCE_BYTES); if (!raw) throw new CardError('The artwork is missing or larger than 60 MB');
    const p = await readSheet(await open(raw, art.original_name), size), f = p.found;
    if (!f) throw new CardError('The stickers could not be told from the background: draw the cut line by hand, or ask for a file with a clear background');
    icc ??= Buffer.from(COATED_ICC_B64, 'base64');
    // the lines and the picture stand upright from here on, as the layout counts them
    const lying = p.w > p.h, full = await p.art(Math.round(p.w / 25.4 * STICKER_DPI)), sharp = (await import('sharp')).default, png = lying ? await sharp(full, { limitInputPixels: 400_000_000 }).rotate(90).png({ compressionLevel: 1 }).toBuffer() : full;
    const cuts = lying ? f.cuts.map(c => c.map(([x, y]): [number, number] => [p.h - y, x])) : f.cuts, w = Math.min(p.w, p.h), h = Math.max(p.w, p.h);
    const tile = await stickerTile(png, w, h, f.bg, icc), jobs = cutterJobs(model, size, it.qty), base = safeName(`${it.number}_${it.id}_${size}_x${it.qty}`), files: { kind: string; name: string; mime: string; data: Buffer; meta: Record<string, unknown> }[] = [];
    const common = { sides: 1, approved, shapes: f.cuts.length, dropped: f.dropped, stroke: f.stroke, padded: p.padded, laterFiles: arts.filter(a => a.id !== art!.id && (approved ? a.id > art!.id && !a.meta?.side : true)).length, dpi: p.dpi, lowResolution: p.dpi != null && p.dpi < STICKER_MIN_DPI };
    for (const job of jobs) {
      const s = CUTTER[job.sheet], name = `${base}_${s.name}_print-${job.copies}`, meta = { ...common, sheet: s.label, sheets: job.copies, perSheet: job.per };
      const [print, cut] = await Promise.all([true, false].map(on => stickerPdf({ job, cuts, tile, name, print: on })));
      files.push({ kind: 'print_pdf', name: `${name}_PRINT+CUT.pdf`, mime: 'application/pdf', data: print, meta }, { kind: 'cut_file', name: `${name}_CUT_ONLY.pdf`, mime: 'application/pdf', data: cut, meta });
    }
    files.push({ kind: 'proof', name: `${base}_PROOF.png`, mime: 'image/png', data: await stickerProof(png, w, h, cuts), meta: common });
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
    if (!known) console.error('sticker sheet files failed', itemId, e instanceof Error ? e.message : e);
    return note('failed', known ? (e as Error).message : 'The files could not be prepared');
  }
}
