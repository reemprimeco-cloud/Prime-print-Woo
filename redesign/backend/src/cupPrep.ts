import type { Pool } from 'pg';
import { safeName, type FileStore } from './storage.ts';
import { pdfPagePng, PdfError } from './pdfRaster.ts';
import { makeUvTiff, UV_MARGIN_MM, UV_SOURCE_EXT, uvCutout, UvTiffError } from './uvTiff.ts';
import { cupDesigns, cupWidths, inkEdges, renderCup, type CupDesign, type CupFace, type CupSide } from './print/cupMock.ts';
import { PRESS_ICC_B64 } from './data/pressIcc.ts';
import { CUP_PHOTO_B64 } from './data/cupPhoto.ts';

const MAX_SOURCE_BYTES = 60 * 1024 * 1024;
let iccBuf: Buffer | null = null;
const icc = () => (iccBuf ??= Buffer.from(PRESS_ICC_B64, 'base64'));
const isPdf = (b: Buffer) => b.subarray(0, 1024).indexOf('%PDF') >= 0;

/** The upload as a picture: a PDF (or PDF-compatible .ai) has its first page drawn large, with a clear background. */
async function picture(raw: Buffer, name: string): Promise<{ png: Buffer; vector: boolean }> {
  if (isPdf(raw)) return { png: (await pdfPagePng(raw, 2400, { transparent: true })).png, vector: true };
  const ext = name.toLowerCase().split('.').pop() ?? '';
  if (!UV_SOURCE_EXT.includes(ext) || ext === 'pdf') throw new UvTiffError('TYPE', `Only PNG, JPG, PDF and AI files are prepared automatically (this is .${ext})`);
  if (ext === 'ai') throw new UvTiffError('TYPE', 'This .ai file is not PDF compatible: save it again with "Create PDF Compatible File" on, or export a PDF');
  return { png: raw, vector: false };
}

/** For the product page: the design as it will be printed, cut out of its background by the code that makes the print file. */
export async function cupPreview(raw: Buffer, name: string) {
  const p = await picture(raw, name), c = await uvCutout(p.png, { icc: icc() }).catch(e => { throw e instanceof UvTiffError ? e : new UvTiffError('UNREADABLE', 'The picture could not be opened'); });
  return { vector: p.vector, w: c.w, h: c.h, clear: c.clear, image: `data:image/webp;base64,${(await c.image.webp({ quality: 92, alphaQuality: 100 }).toBuffer()).toString('base64')}` };
}

/** The sticker turned by the customer, without its background, and cut to its new edges. */
async function turned(image: import('sharp').Sharp, rot: number) {
  const sharp = (await import('sharp')).default, up = await image.ensureAlpha().png({ compressionLevel: 1 }).toBuffer(), r = await sharp(up).rotate(rot, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).raw().toBuffer({ resolveWithObject: true });
  const b = inkEdges(r.data, r.info.width, r.info.height); if (!b) throw new UvTiffError('EMPTY', 'The picture is empty');
  return { w: b.w, h: b.h, png: await sharp(r.data, { raw: { width: r.info.width, height: r.info.height, channels: 4 } }).extract({ left: b.x, top: b.y, width: b.w, height: b.h }).png({ compressionLevel: 1 }).toBuffer() };
}

export type CupPrepResult = { status: 'made'; files: string[]; approved: boolean } | { status: 'skipped' | 'failed'; reason: string };
type Art = { id: number; storage_key: string; original_name: string; expires_at: Date; meta: { side?: 'front' | 'back'; /** which design of the line; the first has no number */ design?: number } | null };

/**
 * The UV print file of each sticker of one cup line, at the size that was approved, and the proof: the stickers on the cup. A file sent without the
 * product page goes outside at about 3 cm (a second one inside) and is marked "not approved". A line with several designs gets the files and a proof
 * for each, with its own number of cups. Safe to call again. Never throws.
 */
export async function prepareCupFiles(pool: Pool, store: FileStore, itemId: number): Promise<CupPrepResult> {
  let first: Art | undefined;
  const note = async (status: 'skipped' | 'failed', reason: string): Promise<CupPrepResult> => {
    if (first) await pool.query("UPDATE order_files SET meta = coalesce(meta, '{}'::jsonb) || $2::jsonb WHERE id = $1", [first.id, JSON.stringify({ card: { status, reason } })]).catch(() => undefined);
    return { status, reason };
  };
  try {
    const it = (await pool.query<{ id: number; order_id: number; number: string; qty: number; config: { cup?: CupDesign } | null; cup: { pieces?: number } | null }>(
      "SELECT i.id, i.order_id, o.number, i.qty, i.config, p.pricing_config->'cup' AS cup FROM order_items i JOIN orders o ON o.id = i.order_id LEFT JOIN products p ON p.id = i.product_id WHERE i.id = $1", [itemId])).rows[0];
    if (!it?.cup) return { status: 'skipped', reason: 'Not a printed cup' };
    const arts = (await pool.query<Art>("SELECT id, storage_key, original_name, expires_at, meta FROM order_files WHERE order_item_id = $1 AND kind = 'artwork' AND purged_at IS NULL ORDER BY id", [itemId])).rows;
    first = arts[0]; if (!first) return { status: 'skipped', reason: 'The artwork is no longer stored' };
    const total = it.qty * (it.cup.pieces ?? 1), cup = it.config?.cup, approved = !!cup && arts.some(a => a.meta?.side);
    type Face = { side: CupSide; art: Art; face: CupFace | null }; const parts: { n: number; copies: number; faces: Face[] }[] = [];
    if (cup && approved) {
      for (const [i, d] of cupDesigns(cup, total).entries()) {
        const side = (s: 'front' | 'back') => arts.filter(a => a.meta?.side === s && (a.meta.design ?? 1) === i + 1).at(-1), out = side('front'), ins = d.inside?.same ? out : side('back'), faces: Face[] = [];
        if ((d.outside && !out) || (d.inside && !ins)) return await note('skipped', 'Waiting for the other design');
        if (d.outside) faces.push({ side: 'outside', art: out!, face: d.outside }); if (d.inside) faces.push({ side: 'inside', art: ins!, face: d.inside });
        parts.push({ n: i + 1, copies: d.count, faces });
      }
    } else { const last = arts.slice(-2); parts.push({ n: 1, copies: total, faces: [{ side: 'outside', art: last[0], face: null }, ...(last[1] ? [{ side: 'inside' as const, art: last[1], face: null }] : [])] }); }
    first = parts[0].faces[0].art;
    const sharp = (await import('sharp')).default, files: { kind: string; name: string; mime: string; data: Buffer; source: number; meta: Record<string, unknown> }[] = [];
    const photo = await sharp(Buffer.from(CUP_PHOTO_B64, 'base64')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    for (const { n, copies, faces } of parts) {
      const many = parts.length > 1, base = safeName(`${it.number}_${it.id}_cup${many ? `_D${n}` : ''}`), which = many ? { design: n } : {}, shown: Parameters<typeof renderCup>[1] = [];
      for (const f of faces) {
        const raw = await store.read(f.art.storage_key, MAX_SOURCE_BYTES); if (!raw) throw new UvTiffError('MISSING', 'The artwork is missing or larger than 60 MB');
        const p = await picture(raw, f.art.original_name), c = await uvCutout(p.png, { icc: icc(), max: f.face?.rot ? 2400 : undefined }), spun = f.face?.rot && c.clear ? await turned(c.image.clone(), f.face.rot) : null, ratio = spun ? spun.w / spun.h : c.w / c.h, w = f.face?.w ?? cupWidths(f.side, ratio).start, face = f.face ?? { w, h: w / ratio, x: 0, y: 0 };
        const t = await makeUvTiff(spun?.png ?? p.png, { widthCm: face.w, heightCm: face.w / ratio * 1.02, icc: icc() });   // the width decides; the height follows the design
        if (!c.clear) throw new UvTiffError('BACKGROUND', `${many ? `Design ${n}: the` : 'The'} background could not be taken out: ask for a PNG with a clear background`);
        const px = await (spun ? sharp(spun.png) : c.image).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        shown.push({ side: f.side, face: { ...face, h: face.w / ratio }, art: { data: px.data, w: px.info.width, h: px.info.height } });
        files.push({ kind: 'uv_tiff', name: `${base}_${f.side}_${t.widthCm.toFixed(1)}x${t.heightCm.toFixed(1)}cm_x${copies}_UV_Transparent.tif`, mime: 'image/tiff', data: t.tiff, source: f.art.id,
          meta: { ...which, face: f.side, copies, widthCm: Number(t.widthCm.toFixed(2)), heightCm: Number(t.heightCm.toFixed(2)), marginMm: UV_MARGIN_MM, sourceDpi: p.vector ? undefined : t.sourceDpi, lowResolution: !p.vector && t.sourceDpi < 150, hadTransparency: t.hadTransparency, backgroundRemoved: t.backgroundRemoved, background: false } });
      }
      const out = Buffer.alloc(photo.data.length);
      renderCup({ data: photo.data, w: photo.info.width, h: photo.info.height }, shown, out);
      files.push({ kind: 'proof', name: `${base}_PROOF.png`, mime: 'image/png', data: await sharp(out, { raw: { width: photo.info.width, height: photo.info.height, channels: 4 } }).removeAlpha().png().toBuffer(), source: faces[0].art.id, meta: { ...which, approved, copies, laterFiles: approved && n === 1 ? arts.filter(a => !a.meta?.side).length : 0 } });
    }
    const keyed = files.map(x => ({ ...x, key: `orders/${it.order_id}/${it.id}/cup/${x.name}` }));
    await Promise.all(keyed.map(x => store.write(x.key, x.data, x.mime)));
    const old = (await pool.query<{ storage_key: string }>("DELETE FROM order_files WHERE order_item_id = $1 AND kind IN ('uv_tiff', 'proof') AND NOT (storage_key = ANY($2::text[])) RETURNING storage_key", [it.id, keyed.map(x => x.key)])).rows;
    for (const o of old) await store.remove(o.storage_key);
    for (const x of keyed) await pool.query(
      `INSERT INTO order_files (order_item_id, storage_key, original_name, mime, bytes, check_status, expires_at, kind, source_id, meta) VALUES ($1,$2,$3,$4,$5,'ok',$6,$7,$8,$9)
       ON CONFLICT (storage_key) DO UPDATE SET bytes = EXCLUDED.bytes, meta = EXCLUDED.meta, source_id = EXCLUDED.source_id, expires_at = EXCLUDED.expires_at, uploaded_at = now(), purged_at = NULL`,
      [it.id, x.key, x.name, x.mime, x.data.length, first.expires_at, x.kind, x.source, JSON.stringify(x.meta)]);
    await pool.query("UPDATE order_files SET meta = nullif(meta - 'card', '{}'::jsonb) WHERE order_item_id = $1 AND kind = 'artwork' AND meta ? 'card'", [it.id]);
    return { status: 'made', files: keyed.map(x => x.name), approved };
  } catch (e) {
    const known = e instanceof UvTiffError || e instanceof PdfError;
    if (!known) console.error('cup files failed', itemId, e instanceof Error ? e.message : e);
    return note('failed', known ? (e as Error).message : 'The files could not be prepared');
  }
}
