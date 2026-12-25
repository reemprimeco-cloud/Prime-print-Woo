import type { Pool } from 'pg';
import type { FileStore } from './storage.ts';
import { safeName } from './storage.ts';
import { DPI, UV_MARGIN_MM, makeUvTiff, UvTiffError, UV_SOURCE_EXT } from './uvTiff.ts';
import { PdfError } from './pdfRaster.ts';
import { PRESS_ICC_B64 } from './data/pressIcc.ts';

const MAX_SOURCE_BYTES = 40 * 1024 * 1024;
let icc: Buffer | null = null;

export type UvPrepResult = { status: 'made'; fileId: number; name: string; widthCm: number; heightCm: number; sourceDpi: number; lowResolution: boolean } | { status: 'skipped' | 'failed'; reason: string };

/**
 * Makes the UV print file for one uploaded artwork of a UV DTF order line, with the design fitted to the size the customer ordered and the file cut to the design, and stores it next to the
 * artwork as a staff-only file. Safe to call again: the earlier print file for the same artwork is replaced. Never throws.
 */
export async function prepareUvFile(pool: Pool, store: FileStore, fileId: number): Promise<UvPrepResult> {
  const f = (await pool.query<{ id: number; storage_key: string; original_name: string; bytes: number | null; purged: boolean; kind: string; item_id: number; order_id: number; config: { sticker?: { w?: number; h?: number; set?: string } } | null; model: string | null; expires_at: Date }>(
    `SELECT f.id, f.storage_key, f.original_name, f.bytes, (f.purged_at IS NOT NULL) AS purged, f.kind, i.id AS item_id, i.order_id, i.config, p.pricing_model::text AS model, f.expires_at
       FROM order_files f JOIN order_items i ON i.id = f.order_item_id LEFT JOIN products p ON p.id = i.product_id WHERE f.id = $1`, [fileId])).rows[0];
  const note = async (r: { status: 'skipped' | 'failed'; reason: string }) => { if (f) await pool.query('UPDATE order_files SET meta = $2 WHERE id = $1', [f.id, JSON.stringify({ uv: r })]); return r; };
  if (!f || f.kind !== 'artwork') return { status: 'skipped', reason: 'Not an artwork file' };
  if (f.model !== 'uv_dtf') return { status: 'skipped', reason: 'Not a UV DTF item' };
  if (f.purged) return note({ status: 'skipped', reason: 'The artwork is no longer stored' });
  const ext = f.original_name.toLowerCase().split('.').pop() ?? '';
  if (!UV_SOURCE_EXT.includes(ext)) return note({ status: 'skipped', reason: `Only PNG, JPG, PDF and AI files are prepared automatically (this is .${ext})` });
  let w = Number(f.config?.sticker?.w), h = Number(f.config?.sticker?.h);
  if (!(w > 0) || !(h > 0)) return note({ status: 'skipped', reason: 'The order line has no size' });
  try {
    const raw = await store.read(f.storage_key, MAX_SOURCE_BYTES);
    if (!raw) return note({ status: 'skipped', reason: 'The artwork is missing or larger than 40 MB' });
    // a PDF (or PDF-compatible .ai): its first page, rendered with a clear background at twice the print size, then made into the TIFF like a PNG
    let src = raw;
    if (raw.subarray(0, 1024).indexOf('%PDF') >= 0) {
      const { pdfFirstPagePng } = await import('./pdfRaster.ts');
      const target = Math.round(Math.max(w, h) / 2.54 * DPI * 2);   // twice the print size: the artwork may fill only part of the page
      const cap = 4850;   // longest side of the rendered page: even a square page stays safe in memory
      src = await pdfFirstPagePng(raw, Math.max(600, Math.min(target, cap)), { transparent: true });
    } else if (ext === 'pdf' || ext === 'ai') return note({ status: 'failed', reason: 'This .ai file is not PDF compatible: save it again with "Create PDF Compatible File" on, or export a PDF' });
    if (f.config?.sticker?.set) {   // a sheet of stickers may be drawn lying down: the ordered size turns with it
      const m = await (await import('sharp')).default(src).metadata(), turned = (m.orientation ?? 1) >= 5, fw = (turned ? m.height : m.width) ?? 0, fh = (turned ? m.width : m.height) ?? 0;
      if (fw > fh !== w > h) [w, h] = [h, w];
    }
    icc ??= Buffer.from(PRESS_ICC_B64, 'base64');
    const base = safeName(f.original_name.replace(/\.[^.]+$/, '')).slice(0, 60);
    // two print files from the same artwork: artwork only (transparent background) and the full image with its background
    const made: { key: string; name: string; bytes: number; meta: Record<string, unknown> }[] = [];
    let first: Awaited<ReturnType<typeof makeUvTiff>> | null = null;
    for (const background of [false, true]) {
      const r = await makeUvTiff(src, { widthCm: w, heightCm: h, icc, background, wholePage: !!f.config?.sticker?.set });
      first ??= r;
      const name = `${base}_${r.widthCm.toFixed(1)}x${r.heightCm.toFixed(1)}cm_UV_${background ? 'Background' : 'Transparent'}.tif`;
      const key = `orders/${f.order_id}/${f.item_id}/uv/${f.id}-${name}`;
      await store.write(key, r.tiff, 'image/tiff');
      made.push({ key, name, bytes: r.tiff.length, meta: { widthCm: Number(r.widthCm.toFixed(2)), heightCm: Number(r.heightCm.toFixed(2)), marginMm: UV_MARGIN_MM, widthPx: r.widthPx, heightPx: r.heightPx, sourceDpi: r.sourceDpi, lowResolution: r.sourceDpi < 200, hadTransparency: r.hadTransparency, backgroundRemoved: r.backgroundRemoved, background } });
    }
    const r = first!;
    const keep = made.map(m => m.key);
    const old = (await pool.query<{ storage_key: string }>("DELETE FROM order_files WHERE source_id = $1 AND kind = 'uv_tiff' AND NOT (storage_key = ANY($2::text[])) RETURNING storage_key", [f.id, keep])).rows;
    for (const o of old) await store.remove(o.storage_key);
    let rowId = 0;
    for (const m of made) {
      const row = (await pool.query<{ id: number }>(
        `INSERT INTO order_files (order_item_id, storage_key, original_name, mime, bytes, check_status, expires_at, kind, source_id, meta) VALUES ($1,$2,$3,'image/tiff',$4,'ok',$5,'uv_tiff',$6,$7)
         ON CONFLICT (storage_key) DO UPDATE SET bytes = EXCLUDED.bytes, meta = EXCLUDED.meta, uploaded_at = now(), purged_at = NULL RETURNING id`,
        [f.item_id, m.key, m.name, m.bytes, f.expires_at, f.id, JSON.stringify(m.meta)])).rows[0];
      rowId ||= row.id;
    }
    const name = made[0].name, meta = made[0].meta as { widthCm: number; heightCm: number; lowResolution: boolean };
    await pool.query('UPDATE order_files SET meta = NULL WHERE id = $1', [f.id]);
    return { status: 'made', fileId: rowId, name, widthCm: meta.widthCm, heightCm: meta.heightCm, sourceDpi: r.sourceDpi, lowResolution: meta.lowResolution };
  } catch (e) {
    const reason = e instanceof UvTiffError || e instanceof PdfError ? e.message : 'The file could not be converted';
    if (!(e instanceof UvTiffError) && !(e instanceof PdfError)) console.error('uv tiff failed', fileId, e instanceof Error ? e.message : e);
    return note({ status: 'failed', reason });
  }
}
