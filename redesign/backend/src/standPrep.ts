import type { Pool } from 'pg';
import { CARD_FILE_KINDS, edgeOf, MAX_SOURCE_BYTES, open, pixels } from './cardPrep.ts';
import { COATED_ICC_B64 } from './data/coatedIcc.ts';
import { STAND_PHOTO_B64 } from './data/standPhoto.ts';
import { PdfError } from './pdfRaster.ts';
import { CardError } from './print/cardSheet.ts';
import { STAND_GOOD_DPI, STAND_PX, standRect, standShape, type StandPlan } from './print/stand.ts';
import { makeStandSheet, STAND_DPI } from './print/standSheet.ts';
import { safeName, type FileStore } from './storage.ts';

let icc: Buffer | null = null;
export type StandPrepResult = { status: 'made'; files: string[]; approved: boolean } | { status: 'skipped' | 'failed'; reason: string };
type Art = { id: number; storage_key: string; original_name: string; expires_at: Date; meta: { side?: string } | null };

/**
 * The print PDF, the cut DXF and the proof of one door stand line, cut to the shape the customer approved. A file sent without the product page is cut
 * along its own shape (or as a rectangle when it has none) and marked "not approved". Safe to call again. Never throws.
 */
export async function prepareStandFiles(pool: Pool, store: FileStore, itemId: number): Promise<StandPrepResult> {
  let art: Art | undefined;
  const note = async (status: 'skipped' | 'failed', reason: string): Promise<StandPrepResult> => {
    if (art) await pool.query("UPDATE order_files SET meta = coalesce(meta, '{}'::jsonb) || $2::jsonb WHERE id = $1", [art.id, JSON.stringify({ card: { status, reason } })]).catch(() => undefined);
    return { status, reason };
  };
  try {
    const it = (await pool.query<{ id: number; order_id: number; number: string; qty: number; config: { stand?: StandPlan } | null; stand: object | null }>(
      "SELECT i.id, i.order_id, o.number, i.qty, i.config, p.pricing_config->'stand' AS stand FROM order_items i JOIN orders o ON o.id = i.order_id LEFT JOIN products p ON p.id = i.product_id WHERE i.id = $1", [itemId])).rows[0];
    if (!it?.stand) return { status: 'skipped', reason: 'Not a door stand' };
    const arts = (await pool.query<Art>("SELECT id, storage_key, original_name, expires_at, meta FROM order_files WHERE order_item_id = $1 AND kind = 'artwork' AND purged_at IS NULL ORDER BY id", [itemId])).rows;
    const mine = arts.filter(a => a.meta?.side === 'front').at(-1), approved = !!it.config?.stand && !!mine; art = approved ? mine : arts.at(-1);
    if (!art) return { status: 'skipped', reason: 'The artwork is no longer stored' };
    const raw = await store.read(art.storage_key, MAX_SOURCE_BYTES); if (!raw) throw new CardError('The artwork is missing or larger than 60 MB');
    const o = await open(raw, art.original_name, approved ? it.config!.stand!.page ?? 1 : 1); let plan: Pick<StandPlan, 'x' | 'y' | 'w' | 'h' | 'cut'> & { rot: number };
    if (approved) plan = it.config!.stand!;
    else plan = { ...(standShape(await pixels(await o.png(Math.max(4, Math.round(o.w * STAND_PX / Math.max(o.w, o.h))))), await edgeOf(o)) ?? standRect(o.w, o.h)), rot: 0 };
    const side = plan.rot % 180 ? plan.h : plan.w, dpi = o.vector ? null : Math.round(o.w / (side / 25.4)), sharp = (await import('sharp')).default;
    let png = await o.png(Math.max(1, Math.round(side / 25.4 * STAND_DPI))); if (plan.rot) png = await sharp(png, { limitInputPixels: 400_000_000 }).rotate(plan.rot).png({ compressionLevel: 1 }).toBuffer();
    icc ??= Buffer.from(COATED_ICC_B64, 'base64');
    const base = safeName(`${it.number}_${it.id}_door-stand_${it.qty}`), r = await makeStandSheet({ art: png, plan, icc, name: base, photo: Buffer.from(STAND_PHOTO_B64, 'base64') });
    const meta = { sheet: '120 × 150', sheets: it.qty, perSheet: 1, copies: it.qty, sides: 1, approved, widthCm: Math.round(r.size.w) / 10, heightCm: Math.round(r.size.h) / 10, laterFiles: approved ? arts.filter(a => a.id > art!.id && !a.meta?.side).length : 0, dpi, lowResolution: dpi != null && dpi < STAND_GOOD_DPI };
    const files = [{ kind: 'print_pdf', name: `${base}.pdf`, mime: 'application/pdf', data: r.printPdf }, { kind: 'cut_file', name: `${base}_CUT.dxf`, mime: 'application/dxf', data: r.cutDxf }, { kind: 'proof', name: `${base}_PROOF.png`, mime: 'image/png', data: r.proof }].map(x => ({ ...x, key: `orders/${it.order_id}/${it.id}/stand/${x.name}` }));
    await Promise.all(files.map(x => store.write(x.key, x.data, x.mime)));
    const old = (await pool.query<{ storage_key: string }>('DELETE FROM order_files WHERE order_item_id = $1 AND kind = ANY($2) AND NOT (storage_key = ANY($3::text[])) RETURNING storage_key', [it.id, CARD_FILE_KINDS, files.map(x => x.key)])).rows;
    for (const x of old) await store.remove(x.storage_key);
    for (const x of files) await pool.query(
      `INSERT INTO order_files (order_item_id, storage_key, original_name, mime, bytes, check_status, expires_at, kind, source_id, meta) VALUES ($1,$2,$3,$4,$5,'ok',$6,$7,$8,$9)
       ON CONFLICT (storage_key) DO UPDATE SET bytes = EXCLUDED.bytes, meta = EXCLUDED.meta, source_id = EXCLUDED.source_id, expires_at = EXCLUDED.expires_at, uploaded_at = now(), purged_at = NULL`,
      [it.id, x.key, x.name, x.mime, x.data.length, art.expires_at, x.kind, art.id, JSON.stringify(meta)]);
    await pool.query("UPDATE order_files SET meta = nullif(meta - 'card', '{}'::jsonb) WHERE order_item_id = $1 AND kind = 'artwork' AND meta ? 'card'", [it.id]);
    return { status: 'made', files: files.map(x => x.name), approved };
  } catch (e) {
    const known = e instanceof CardError || e instanceof PdfError;
    if (!known) console.error('door stand files failed', itemId, e instanceof Error ? e.message : e);
    return note('failed', known ? (e as Error).message : 'The files could not be prepared');
  }
}
