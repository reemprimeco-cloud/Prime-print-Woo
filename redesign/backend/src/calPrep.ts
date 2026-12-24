import type { Pool } from 'pg';
import { CARD_FILE_KINDS, MAX_SOURCE_BYTES, open, type Opened } from './cardPrep.ts';
import { CAL_MINI_2027_B64 } from './data/calMini2027.ts';
import { COATED_ICC_B64 } from './data/coatedIcc.ts';
import { pdfPagePng, PdfError } from './pdfRaster.ts';
import { CAL_PX, makeCalSheets } from './print/calSheet.ts';
import { CardError } from './print/cardSheet.ts';
import { CAL_GOOD_DPI, CAL_MONTHS, calCrop, calDpi, type CalMonth, type CalPlan } from './print/photoCal.ts';
import { safeName, type FileStore } from './storage.ts';

export type CalPrepResult = { status: 'made'; files: string[]; approved: boolean } | { status: 'skipped' | 'failed'; reason: string };
type Art = { id: number; storage_key: string; original_name: string; expires_at: Date; meta: { side?: string; design?: number } | null };

/**
 * The print PDF (the shop's three sheets with the 12 pictures on them) and a picture of the sheets, for one photo calendar line. Pictures that came
 * without the product page fill the months in the order they arrived and are marked "not approved". Safe to call again. Never throws.
 */
export async function prepareCalFiles(pool: Pool, store: FileStore, itemId: number): Promise<CalPrepResult> {
  let first: Art | undefined;
  const note = async (status: 'skipped' | 'failed', reason: string): Promise<CalPrepResult> => {
    if (first) await pool.query("UPDATE order_files SET meta = coalesce(meta, '{}'::jsonb) || $2::jsonb WHERE id = $1", [first.id, JSON.stringify({ card: { status, reason } })]).catch(() => undefined);
    return { status, reason };
  };
  try {
    const it = (await pool.query<{ id: number; order_id: number; number: string; qty: number; config: { months?: CalPlan } | null; cal: object | null }>(
      "SELECT i.id, i.order_id, o.number, i.qty, i.config, p.pricing_config->'photoCal' AS cal FROM order_items i JOIN orders o ON o.id = i.order_id LEFT JOIN products p ON p.id = i.product_id WHERE i.id = $1", [itemId])).rows[0];
    if (!it?.cal) return { status: 'skipped', reason: 'Not a photo calendar' };
    const arts = (await pool.query<Art>("SELECT id, storage_key, original_name, expires_at, meta FROM order_files WHERE order_item_id = $1 AND kind = 'artwork' AND purged_at IS NULL ORDER BY id", [itemId])).rows;
    first = arts.at(-1); if (!first) return { status: 'skipped', reason: 'The artwork is no longer stored' };
    const plan = it.config?.months, mine = (d: number) => arts.filter(a => a.meta?.side && (a.meta.design ?? 1) === d).at(-1);
    if (plan && arts.some(a => a.meta?.side) && plan.list.some(m => !mine(m.d))) return await note('skipped', 'Waiting for the other pictures');
    const approved = !!plan && plan.list.every(m => mine(m.d));
    // one file is read once, however many months it fills
    const raws = new Map<number, Promise<Buffer>>(), read = (a: Art) => { let r = raws.get(a.id); if (!r) raws.set(a.id, r = store.read(a.storage_key, MAX_SOURCE_BYTES).then(b => { if (!b) throw new CardError(`${a.original_name} is missing or larger than 60 MB`); return b; })); return r; };
    let list: { art: Art; page: number; month?: CalMonth }[] = [];
    if (approved) list = plan!.list.map(m => ({ art: mine(m.d)!, page: m.p ?? 1, month: m }));
    else for (const a of arts) { const o = await open(await read(a), a.original_name); for (let p = 1; p <= o.pages && list.length < CAL_MONTHS; p++) list.push({ art: a, page: p }); }
    if (list.length < CAL_MONTHS) return await note('skipped', `Waiting for the pictures: ${list.length} of ${CAL_MONTHS} arrived`);
    const sharp = (await import('sharp')).default, dpis: number[] = [], pictures: Buffer[] = [];
    for (const x of list) {   // one after the other: twelve large pictures at once would not fit in memory
      const o: Opened = await open(await read(x.art), x.art.original_name, x.page), r = x.month?.r ?? 0, side = r % 180 !== 0, w = side ? o.h : o.w, h = side ? o.w : o.h, c = x.month?.c ?? calCrop(w, h);
      if (!o.vector) dpis.push(calDpi(w, c));
      const big = { limitInputPixels: 200_000_000 }, cut = (W: number, H: number) => { const left = Math.min(W - 1, Math.round(c[0] * W)), top = Math.min(H - 1, Math.round(c[1] * H)); return { left, top, width: Math.max(1, Math.min(W - left, Math.round(c[2] * W))), height: Math.max(1, Math.min(H - top, Math.round(c[3] * H))) }; };
      let src: Buffer, W = Math.round(w), H = Math.round(h);
      if (o.vector) { const full = Math.min(9000, Math.ceil(CAL_PX.w / c[2])), t = await sharp(await o.png(Math.round(side ? full * h / w : full)), big).rotate(r).flatten({ background: '#ffffff' }).png({ compressionLevel: 1 }).toBuffer({ resolveWithObject: true }); src = t.data; W = t.info.width; H = t.info.height; }
      else src = await read(x.art);
      const up = o.vector ? sharp(src, big) : sharp(src, big).autoOrient().rotate(r);   // a photo goes straight from its file to the page
      pictures.push(await up.extract(cut(W, H)).flatten({ background: '#ffffff' }).resize(CAL_PX.w, CAL_PX.h, { fit: 'fill', kernel: 'lanczos3' }).toColourspace('srgb').removeAlpha().raw().toBuffer());
    }
    const base = safeName(`${it.number}_${it.id}_photo-calendar_${it.qty}`), pdf = await makeCalSheets({ template: Buffer.from(CAL_MINI_2027_B64, 'base64'), pictures, icc: Buffer.from(COATED_ICC_B64, 'base64'), name: base, note: `${it.number}  |  ${it.qty} ${it.qty === 1 ? 'copy' : 'copies'}` });
    const seen = []; for (const page of [1, 2, 3]) seen.push((await pdfPagePng(pdf, 620, { page })).png);
    const size = await sharp(seen[0]).metadata(), proof = await sharp({ create: { width: 620 * 3 + 40, height: size.height! + 20, channels: 3, background: '#dfe5ec' } }).composite(seen.map((input, i) => ({ input, left: 10 + i * 630, top: 10 }))).png().toBuffer();
    const dpi = dpis.length ? Math.min(...dpis) : null, meta = { sheet: '33 × 48', sheets: 3 * it.qty, perSheet: 4, copies: it.qty, sides: 1, approved, dpi, lowResolution: dpi != null && dpi < CAL_GOOD_DPI, laterFiles: approved ? arts.filter(a => !a.meta?.side).length : 0 };
    const files = [{ kind: 'print_pdf', name: `${base}.pdf`, mime: 'application/pdf', data: pdf }, { kind: 'proof', name: `${base}_PROOF.png`, mime: 'image/png', data: proof }].map(x => ({ ...x, key: `orders/${it.order_id}/${it.id}/calendar/${x.name}` }));
    await Promise.all(files.map(x => store.write(x.key, x.data, x.mime)));
    const old = (await pool.query<{ storage_key: string }>('DELETE FROM order_files WHERE order_item_id = $1 AND kind = ANY($2) AND NOT (storage_key = ANY($3::text[])) RETURNING storage_key', [it.id, CARD_FILE_KINDS, files.map(x => x.key)])).rows;
    for (const x of old) await store.remove(x.storage_key);
    for (const x of files) await pool.query(
      `INSERT INTO order_files (order_item_id, storage_key, original_name, mime, bytes, check_status, expires_at, kind, source_id, meta) VALUES ($1,$2,$3,$4,$5,'ok',$6,$7,$8,$9)
       ON CONFLICT (storage_key) DO UPDATE SET bytes = EXCLUDED.bytes, meta = EXCLUDED.meta, source_id = EXCLUDED.source_id, expires_at = EXCLUDED.expires_at, uploaded_at = now(), purged_at = NULL`,
      [it.id, x.key, x.name, x.mime, x.data.length, first.expires_at, x.kind, first.id, JSON.stringify(meta)]);
    await pool.query("UPDATE order_files SET meta = nullif(meta - 'card', '{}'::jsonb) WHERE order_item_id = $1 AND kind = 'artwork' AND meta ? 'card'", [it.id]);
    return { status: 'made', files: files.map(x => x.name), approved };
  } catch (e) {
    const known = e instanceof CardError || e instanceof PdfError;
    if (!known) console.error('calendar files failed', itemId, e instanceof Error ? e.message : e);
    return note('failed', known ? (e as Error).message : 'The files could not be prepared');
  }
}
