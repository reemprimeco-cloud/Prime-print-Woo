import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { safeName, type FileStore } from './storage.ts';
import { PdfError } from './pdfRaster.ts';
import { CARD_FILE_KINDS, MAX_SOURCE_BYTES, edgeOf, open, pixels } from './cardPrep.ts';
import { CARD_DPI, CardError } from './print/cardSheet.ts';
import { CARD_MIN_DPI, stripFlat, type CardDesign } from './print/cardDesign.ts';
import { PAPER_CUPS, cupPlace, cupStart, inkBox, isCupSize } from './print/paperCup.ts';
import { makeCupSheet } from './print/paperCupSheet.ts';
import { COATED_ICC_B64 } from './data/coatedIcc.ts';

let icc: Buffer | null = null;
export type PaperCupResult = { status: 'made'; files: string[]; sheets: number; perSheet: number; approved: boolean } | { status: 'skipped' | 'failed'; reason: string };
type Art = { id: number; storage_key: string; original_name: string; expires_at: Date; meta: { side?: 'front' | 'back' } | null };

/**
 * The print PDF, the cut EPS and the proof of one line of paper cups. A file attached from the product page is placed as the customer approved; a file sent
 * any other way is placed like the example (centred, same size) and marked "not approved". Safe to call again: the earlier set is replaced. Never throws.
 */
export async function preparePaperCupFiles(pool: Pool, store: FileStore, itemId: number): Promise<PaperCupResult> {
  let art: Art | undefined;
  try {
    const it = (await pool.query<{ id: number; order_id: number; number: string; qty: number; config: { design?: CardDesign } | null; wrap: { size?: string; pieces?: number } | null }>(
      "SELECT i.id, i.order_id, o.number, i.qty, i.config, p.pricing_config->'wrap' AS wrap FROM order_items i JOIN orders o ON o.id = i.order_id LEFT JOIN products p ON p.id = i.product_id WHERE i.id = $1", [itemId])).rows[0];
    const size = it?.wrap?.size; if (!it || !isCupSize(size)) return { status: 'skipped', reason: 'Not a paper cup' };
    const arts = (await pool.query<Art>("SELECT id, storage_key, original_name, expires_at, meta FROM order_files WHERE order_item_id = $1 AND kind = 'artwork' AND purged_at IS NULL ORDER BY id", [itemId])).rows;
    const mine = arts.filter(a => a.meta?.side === 'front').at(-1), approved = !!it.config?.design && !!mine;
    art = approved ? mine : arts.at(-1); if (!art) return { status: 'skipped', reason: 'The artwork is no longer stored' };
    const raw = await store.read(art.storage_key, MAX_SOURCE_BYTES); if (!raw) throw new CardError('The artwork is missing or larger than 60 MB');
    const c = PAPER_CUPS[size]; let p = approved ? it.config!.design!.front : null;
    const o = await open(raw, art.original_name, p?.page ?? 1);
    if (!p) {
      const e = await edgeOf(o), k = 400 / Math.max(o.w, o.h), ink = inkBox(await pixels(await o.png(Math.max(4, Math.round(o.w * k)))), e), s = cupStart(c, e, o.w, o.h, ink);
      p = { ...cupPlace(c, o.w, o.h, ink, s.zoom, s.dx, s.dy), bg: e.c };
    }
    const width = Math.max(1, Math.round(p.w / 25.4 * CARD_DPI));
    if (width > 14_000 || width * (p.h / 25.4 * CARD_DPI) > 80_000_000) throw new CardError('The design is enlarged too much');
    let image = await o.png(width);
    if (p.strip) {   // another background colour was chosen: the design's own flat one goes, exactly as in the preview
      const px = await pixels(image); stripFlat(px.data, p.strip);
      image = await (await import('sharp')).default(px.data, { raw: { width: px.w, height: px.h, channels: 4 } }).png({ compressionLevel: 3 }).toBuffer();
    }
    const pieces = it.qty * (it.wrap?.pieces ?? 50), base = safeName(`${it.number}_${it.id}_paper-cup-${size}_${pieces}`), dpi = o.vector ? null : Math.round(o.w / (p.w / 25.4));
    icc ??= Buffer.from(COATED_ICC_B64, 'base64');
    const r = await makeCupSheet({ size, face: { image, x: p.x, y: p.y, w: p.w, h: p.h, background: p.bg, rot: p.rot }, pieces, icc, name: base });
    const meta = { sheet: '33 × 70', sheets: r.sheets, perSheet: r.perSheet, copies: pieces, sides: 1, approved, laterFiles: approved ? arts.filter(a => a.id > art!.id && !a.meta?.side).length : 0, dpi, lowResolution: dpi != null && dpi < CARD_MIN_DPI, sha256: [createHash('sha256').update(raw).digest('hex')] };
    const files = [
      { kind: 'print_pdf', name: `${base}.pdf`, mime: 'application/pdf', data: r.printPdf },
      { kind: 'cut_file', name: `${base}_CUT.eps`, mime: 'application/postscript', data: r.cutEps },
      { kind: 'proof', name: `${base}_PROOF.png`, mime: 'image/png', data: r.proof },
    ].map(x => ({ ...x, key: `orders/${it.order_id}/${it.id}/paper-cup/${x.name}` }));
    await Promise.all(files.map(x => store.write(x.key, x.data, x.mime)));
    const old = (await pool.query<{ storage_key: string }>('DELETE FROM order_files WHERE order_item_id = $1 AND kind = ANY($2) AND NOT (storage_key = ANY($3::text[])) RETURNING storage_key', [it.id, CARD_FILE_KINDS, files.map(x => x.key)])).rows;
    for (const x of old) await store.remove(x.storage_key);
    for (const x of files) await pool.query(
      `INSERT INTO order_files (order_item_id, storage_key, original_name, mime, bytes, check_status, expires_at, kind, source_id, meta) VALUES ($1,$2,$3,$4,$5,'ok',$6,$7,$8,$9)
       ON CONFLICT (storage_key) DO UPDATE SET bytes = EXCLUDED.bytes, meta = EXCLUDED.meta, source_id = EXCLUDED.source_id, expires_at = EXCLUDED.expires_at, uploaded_at = now(), purged_at = NULL`,
      [it.id, x.key, x.name, x.mime, x.data.length, art.expires_at, x.kind, art.id, JSON.stringify(meta)]);
    await pool.query("UPDATE order_files SET meta = nullif(meta - 'card', '{}'::jsonb) WHERE order_item_id = $1 AND kind = 'artwork' AND meta ? 'card'", [it.id]);
    return { status: 'made', files: files.map(x => x.name), sheets: r.sheets, perSheet: r.perSheet, approved };
  } catch (e) {
    const known = e instanceof CardError || e instanceof PdfError, reason = known ? (e as Error).message : 'The files could not be prepared';
    if (!known) console.error('paper cup files failed', itemId, e instanceof Error ? e.message : e);
    if (art) await pool.query("UPDATE order_files SET meta = coalesce(meta, '{}'::jsonb) || $2::jsonb WHERE id = $1", [art.id, JSON.stringify({ card: { status: 'failed', reason } })]).catch(() => undefined);
    return { status: 'failed', reason };
  }
}
