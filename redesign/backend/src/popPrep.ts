import type { Pool } from 'pg';
import type { FileStore } from './storage.ts';
import { safeName } from './storage.ts';
import { makePopBox, PopError } from './popBox.ts';
import { PdfError, pdfFirstPagePng } from './pdfRaster.ts';
import type { PopWindow } from './popBox.ts';

const MAX_SOURCE_BYTES = 400 * 1024 * 1024;
/** Uploads up to 400 megapixels are read; anything wider than 7,000 px is brought to 5,160 px wide first, as the shop's POP script does. */
const MAX_INPUT_PIXELS = 400_000_000;
let icc: Buffer | null = null;

export const POP_KINDS = ['pop_print', 'pop_diecut', 'pop_proof'] as const;
export type PopPrepResult =
  | { status: 'made'; window: PopWindow; windowMm: [number, number]; files: { kind: (typeof POP_KINDS)[number]; id: number; name: string }[] }
  | { status: 'skipped' | 'failed'; reason: string };

/**
 * POP box: turns the customer's layout picture into the three production files (CMYK print PDF, die-cut EPS, proof picture) and stores them
 * next to the artwork as staff-only files. Safe to call again: the earlier set for the same artwork is replaced. Never throws.
 * `window`: 'auto' looks at the front panel (a plain rectangle uses the fixed window, anything else is traced); staff can force either.
 */
export async function preparePopFiles(pool: Pool, store: FileStore, fileId: number, window: PopWindow | 'auto' = 'auto'): Promise<PopPrepResult> {
  const f = (await pool.query<{ id: number; storage_key: string; original_name: string; purged: boolean; kind: string; item_id: number; order_id: number; prep: string | null; expires_at: Date }>(
    `SELECT f.id, f.storage_key, f.original_name, (f.purged_at IS NOT NULL) AS purged, f.kind, i.id AS item_id, i.order_id, p.print_prep AS prep, f.expires_at
       FROM order_files f JOIN order_items i ON i.id = f.order_item_id LEFT JOIN products p ON p.id = i.product_id WHERE f.id = $1`, [fileId])).rows[0];
  const note = async (r: { status: 'skipped' | 'failed'; reason: string }) => { if (f) await pool.query('UPDATE order_files SET meta = $2 WHERE id = $1', [f.id, JSON.stringify({ pop: r })]); return r; };
  if (!f || f.kind !== 'artwork') return { status: 'skipped', reason: 'Not an artwork file' };
  if (f.prep !== 'pop_box') return { status: 'skipped', reason: 'Not a POP box item' };
  if (f.purged) return note({ status: 'skipped', reason: 'The artwork is no longer stored' });
  const ext = f.original_name.toLowerCase().split('.').pop() ?? '';
  const PICTURE = ['png', 'jpg', 'jpeg', 'tif', 'tiff', 'webp', 'svg', 'gif'], PDF = ['pdf', 'ai'];
  if (!PICTURE.includes(ext) && !PDF.includes(ext)) return note({ status: 'skipped', reason: `POP files are made automatically from PDF, PNG, JPG, TIFF, WEBP, SVG or PDF-compatible AI layouts. This one is .${ext}: prepare it by hand or ask for a PDF/PNG.` });
  try {
    const src = await store.read(f.storage_key, MAX_SOURCE_BYTES);
    if (!src) return note({ status: 'skipped', reason: 'The artwork is missing or larger than 400 MB' });
    let layout = src;
    if (PDF.includes(ext)) layout = await pdfFirstPagePng(src);          // Canva exports: page 1 at 5,160 px wide, as the shop's script
    else if (ext === 'svg') layout = await (await import('sharp')).default(src, { density: 300 }).png().toBuffer();
    {
      const sharp = (await import('sharp')).default;   // loaded on demand only
      const m = await sharp(layout, { limitInputPixels: MAX_INPUT_PIXELS, sequentialRead: true }).metadata().catch(() => null);
      if (m?.width && m.width > 7000)
        layout = await sharp(layout, { limitInputPixels: MAX_INPUT_PIXELS, sequentialRead: true }).resize({ width: 5160, kernel: 'lanczos3' }).png({ compressionLevel: 6 }).toBuffer();
    }
    if (!icc) icc = Buffer.from((await import('./data/coatedIcc.ts')).COATED_ICC_B64, 'base64');   // 2.4 MB of text: parsed only when a POP file is made
    const base = safeName(f.original_name.replace(/\.[^.]+$/, '')).replace(/[^\w.-]+/g, '_').slice(0, 50).toUpperCase() || 'POP';
    const r = await makePopBox(layout, { icc, name: base, window });
    const meta = { layout: r.layout, window: r.window, windowMm: [Number(r.windowMm[0].toFixed(1)), Number(r.windowMm[1].toFixed(1))], windowNodes: r.windowNodes, nameScale: Number(r.nameScale.toFixed(3)) };
    const out: { kind: (typeof POP_KINDS)[number]; name: string; mime: string; data: Buffer }[] = [
      { kind: 'pop_print', name: `${base}_PRINT.pdf`, mime: 'application/pdf', data: r.printPdf },
      { kind: 'pop_diecut', name: `${base}_DIECUT.eps`, mime: 'application/postscript', data: r.diecutEps },
      { kind: 'pop_proof', name: `${base}_PROOF.png`, mime: 'image/png', data: r.proofPng },
    ];
    const keys = out.map(x => `orders/${f.order_id}/${f.item_id}/pop/${f.id}-${x.name}`);
    for (let n = 0; n < out.length; n++) await store.write(keys[n], out[n].data, out[n].mime);
    const old = (await pool.query<{ storage_key: string }>('DELETE FROM order_files WHERE source_id = $1 AND kind = ANY($2) RETURNING storage_key', [f.id, POP_KINDS])).rows;
    for (const x of old) if (!keys.includes(x.storage_key)) await store.remove(x.storage_key);
    const files: { kind: (typeof POP_KINDS)[number]; id: number; name: string }[] = [];
    for (let n = 0; n < out.length; n++) {
      const row = (await pool.query<{ id: number }>(
        `INSERT INTO order_files (order_item_id, storage_key, original_name, mime, bytes, check_status, expires_at, kind, source_id, meta) VALUES ($1,$2,$3,$4,$5,'ok',$6,$7,$8,$9)
         ON CONFLICT (storage_key) DO UPDATE SET bytes = EXCLUDED.bytes, meta = EXCLUDED.meta, uploaded_at = now(), purged_at = NULL RETURNING id`,
        [f.item_id, keys[n], out[n].name, out[n].mime, out[n].data.length, f.expires_at, out[n].kind, f.id, JSON.stringify(meta)])).rows[0];
      files.push({ kind: out[n].kind, id: row.id, name: out[n].name });
    }
    await pool.query('UPDATE order_files SET meta = NULL WHERE id = $1', [f.id]);
    return { status: 'made', window: r.window, windowMm: meta.windowMm as [number, number], files };
  } catch (e) {
    const reason = e instanceof PopError || e instanceof PdfError ? e.message : 'The layout could not be converted';
    if (!(e instanceof PopError) && !(e instanceof PdfError)) console.error('pop box failed', fileId, e instanceof Error ? e.message : e);
    if (e instanceof PopError) console.error('pop box layout not read', fileId, e.code, JSON.stringify(e.detail));   // numbers only, for diagnosis
    return note({ status: 'failed', reason });
  }
}
