import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { safeName, type FileStore } from './storage.ts';
import { PdfError } from './pdfRaster.ts';
import { CARD_FILE_KINDS, MAX_SOURCE_BYTES, edgeOf, open, pixels } from './cardPrep.ts';
import { CARD_DPI, CardError } from './print/cardSheet.ts';
import { CARD_MIN_DPI, stripFlat, type CardDesign, type FacePlan } from './print/cardDesign.ts';
import { BOXES, boxPlace, boxStart, inkBox, isBoxKind, type BoxSide } from './print/box.ts';
import { makeBoxSheet, type BoxArt } from './print/boxSheet.ts';
import { COATED_ICC_B64 } from './data/coatedIcc.ts';

let icc: Buffer | null = null;
export type BoxResult = { status: 'made'; files: string[]; sheets: number; perSheet: number; approved: boolean } | { status: 'skipped' | 'failed'; reason: string };
type Art = { id: number; storage_key: string; original_name: string; expires_at: Date; meta: { side?: BoxSide } | null };

/**
 * The print PDF, the cut files and the proof of one line of sliding boxes. Files attached from the product page are placed as the customer approved; a file
 * sent any other way goes on the front like the example and is marked "not approved". Safe to call again: the earlier set is replaced. Never throws.
 */
export async function prepareBoxFiles(pool: Pool, store: FileStore, itemId: number): Promise<BoxResult> {
  let first: Art | undefined;
  const note = async (status: 'skipped' | 'failed', reason: string): Promise<BoxResult> => {
    if (first) await pool.query("UPDATE order_files SET meta = coalesce(meta, '{}'::jsonb) || $2::jsonb WHERE id = $1", [first.id, JSON.stringify({ card: { status, reason } })]).catch(() => undefined);
    return { status, reason };
  };
  try {
    const it = (await pool.query<{ id: number; order_id: number; number: string; qty: number; config: { design?: CardDesign } | null; box: string | null }>(
      "SELECT i.id, i.order_id, o.number, i.qty, i.config, p.pricing_config->>'box' AS box FROM order_items i JOIN orders o ON o.id = i.order_id LEFT JOIN products p ON p.id = i.product_id WHERE i.id = $1", [itemId])).rows[0];
    if (!it || !isBoxKind(it.box)) return { status: 'skipped', reason: 'Not a box with a template' };
    const model = BOXES[it.box];
    const arts = (await pool.query<Art>("SELECT id, storage_key, original_name, expires_at, meta FROM order_files WHERE order_item_id = $1 AND kind = 'artwork' AND purged_at IS NULL ORDER BY id", [itemId])).rows;
    first = arts[0]; if (!first) return { status: 'skipped', reason: 'The artwork is no longer stored' };
    const side = (s: BoxSide) => arts.filter(a => a.meta?.side === s).at(-1), d = it.config?.design, front = side('front'), approved = !!d && !!front, turn = (approved ? d!.turn : BOXES[it.box].first) ?? 0;
    const todo: { side: BoxSide; art: Art; plan: FacePlan | null }[] = [{ side: approved && d!.front.flat ? 'base' : 'front', art: approved ? front! : arts.at(-1)!, plan: approved ? d!.front : null }];
    if (approved) for (const k of ['base', 'sides', 'back', 'top'] as const) { const p = d![k]; if (!p) continue; const a = p.same ? front : side(k); if (!a) return await note('skipped', 'Waiting for the other designs'); todo.push({ side: k, art: a, plan: p }); }
    first = todo[0].art;
    const cache = new Map<number, Buffer>(), out: BoxArt[] = [], dpis: number[] = []; let bg = d?.front.bg ?? '#ffffff';
    for (const t of todo) {
      const raw = cache.get(t.art.id) ?? await store.read(t.art.storage_key, MAX_SOURCE_BYTES); if (!raw) throw new CardError('The artwork is missing or larger than 60 MB'); cache.set(t.art.id, raw);
      const o = await open(raw, t.art.original_name, t.plan?.page ?? 1); let p = t.plan;
      if (!p) { const e = await edgeOf(o), k = 400 / Math.max(o.w, o.h), ink = inkBox(await pixels(await o.png(Math.max(4, Math.round(o.w * k)))), e), s = boxStart(model, 'front', turn, e, o.w, o.h, ink); p = { ...boxPlace(model, 'front', turn, o.w, o.h, ink, s.zoom, s.dx, s.dy), bg: e.c }; bg = e.c; }
      const crop = p.crop, width = Math.max(1, Math.round(p.w / 25.4 * CARD_DPI / (crop?.[2] ?? 1))); if (width > 14_000 || width * width * o.h / o.w > 120_000_000) throw new CardError('The design is enlarged too much');
      let image = await o.png(width);
      if (crop) {   // one file shared out over the box: this face takes its own part
        const sharp = (await import('sharp')).default, m = await sharp(image).metadata(), W = m.width!, H = m.height!, left = Math.min(W - 1, Math.round(crop[0] * W)), top = Math.min(H - 1, Math.round(crop[1] * H));
        image = await sharp(image).extract({ left, top, width: Math.max(1, Math.min(W - left, Math.round(crop[2] * W))), height: Math.max(1, Math.min(H - top, Math.round(crop[3] * H))) }).png({ compressionLevel: 3 }).toBuffer();
      }
      if (p.strip) { const px = await pixels(image); stripFlat(px.data, p.strip); image = await (await import('sharp')).default(px.data, { raw: { width: px.w, height: px.h, channels: 4 } }).png({ compressionLevel: 3 }).toBuffer(); }   // the design's own flat background goes, exactly as in the preview
      if (!o.vector) dpis.push(Math.round(o.w * (crop?.[2] ?? 1) / (p.w / 25.4))); out.push({ side: t.side, image, at: { x: p.x, y: p.y, w: p.w, h: p.h, tile: p.tile, rot: p.rot } });
    }
    icc ??= Buffer.from(COATED_ICC_B64, 'base64');
    const base = safeName(`${it.number}_${it.id}_${it.box}${model.stands ? '' : '-box'}_${it.qty}`), dpi = dpis.length ? Math.min(...dpis) : null, r = await makeBoxSheet({ model, arts: out, bg, tray: (approved && d!.tray) || bg, turn, icc, name: base, qty: it.qty });
    const page = model.pages?.sheet ?? model.sheet, perSheet = model.pages?.sleeves ?? 1, sheets = Math.ceil(it.qty / perSheet);
    const meta = { sheet: `${page.w / 10} × ${page.h / 10}`, sheets, perSheet, ...(model.pages ? { drawers: it.qty } : {}), sides: 1, approved, laterFiles: approved ? arts.filter(a => !a.meta?.side).length : 0, dpi, lowResolution: dpi != null && dpi < CARD_MIN_DPI, sha256: [...cache.values()].map(b => createHash('sha256').update(b).digest('hex')) };
    const files = [
      { kind: 'print_pdf', name: `${base}.pdf`, mime: 'application/pdf', data: r.printPdf }, 
      ...r.cuts.map(c => ({ kind: 'cut_file', name: `${base}${c.part}_CUT.${c.ext}`, mime: c.ext === 'eps' ? 'application/postscript' : 'application/dxf', data: c.data })), { kind: 'proof', name: `${base}_PROOF.png`, mime: 'image/png', data: r.proof },
    ].map(x => ({ ...x, key: `orders/${it.order_id}/${it.id}/box/${x.name}` }));
    await Promise.all(files.map(x => store.write(x.key, x.data, x.mime)));
    const old = (await pool.query<{ storage_key: string }>('DELETE FROM order_files WHERE order_item_id = $1 AND kind = ANY($2) AND NOT (storage_key = ANY($3::text[])) RETURNING storage_key', [it.id, CARD_FILE_KINDS, files.map(x => x.key)])).rows;
    for (const x of old) await store.remove(x.storage_key);
    for (const x of files) await pool.query(
      `INSERT INTO order_files (order_item_id, storage_key, original_name, mime, bytes, check_status, expires_at, kind, source_id, meta) VALUES ($1,$2,$3,$4,$5,'ok',$6,$7,$8,$9)
       ON CONFLICT (storage_key) DO UPDATE SET bytes = EXCLUDED.bytes, meta = EXCLUDED.meta, source_id = EXCLUDED.source_id, expires_at = EXCLUDED.expires_at, uploaded_at = now(), purged_at = NULL`,
      [it.id, x.key, x.name, x.mime, x.data.length, first.expires_at, x.kind, first.id, JSON.stringify(meta)]);
    await pool.query("UPDATE order_files SET meta = nullif(meta - 'card', '{}'::jsonb) WHERE order_item_id = $1 AND kind = 'artwork' AND meta ? 'card'", [it.id]);
    return { status: 'made', files: files.map(x => x.name), sheets, perSheet, approved };
  } catch (e) {
    const known = e instanceof CardError || e instanceof PdfError;
    if (!known) console.error('box files failed', itemId, e instanceof Error ? e.message : e);
    return note('failed', known ? (e as Error).message : 'The files could not be prepared');
  }
}
