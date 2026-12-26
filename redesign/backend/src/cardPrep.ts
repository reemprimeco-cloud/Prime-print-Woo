import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { safeName, type FileStore } from './storage.ts';
import { pdfPagePng, PdfError } from './pdfRaster.ts';
import { CARD_DPI, CardError, makeCardSheet, type CardFace } from './print/cardSheet.ts';
import { CARD_MIN_DPI, fitDy, isFlat, place, readEdge, specFor, startZoom, stripFlat, type CardDesign, type CardSpec, type Edge, type FacePlan } from './print/cardDesign.ts';
import { TRACE_PX, traceDesign } from './print/cardTrace.ts';
import { FLAT_SHEET, facesOf, type Faces } from './print/faces.ts';
import { makeFlatSheet } from './print/flatSheet.ts';
import { COATED_ICC_B64 } from './data/coatedIcc.ts';

export const MAX_SOURCE_BYTES = 60 * 1024 * 1024; const MAX_PIXELS = 200_000_000;
const READS = ['png', 'jpg', 'jpeg', 'tif', 'tiff', 'pdf', 'ai'];
export const CARD_FILE_KINDS = ['print_pdf', 'cut_file', 'proof'];
export const isPdf = (b: Buffer) => b.subarray(0, 1024).indexOf('%PDF') >= 0;
let icc: Buffer | null = null;

/** A design opened: its size, whether it is a PDF (drawn at any size), its pages, and a picture of it `long` pixels on the longest side at most. */
export type Opened = { w: number; h: number; vector: boolean; pages: number; png: (width: number) => Promise<Buffer> };
export async function open(raw: Buffer, name: string, page = 1): Promise<Opened> {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  if (isPdf(raw)) {
    const probe = await pdfPagePng(raw, 200, { transparent: true, page });
    return { w: probe.pageW, h: probe.pageH, vector: true, pages: probe.pages, png: async width => (await pdfPagePng(raw, width, { transparent: true, page })).png };
  }
  if (!READS.includes(ext)) throw new CardError(`.${ext} files cannot be prepared automatically. Use PDF, PNG or JPG`);
  if (ext === 'pdf' || ext === 'ai') throw new CardError('This .ai file is not PDF compatible: save it again with "Create PDF Compatible File" on, or export a PDF');
  const sharp = (await import('sharp')).default;
  const m = await sharp(raw, { limitInputPixels: MAX_PIXELS }).metadata().catch(() => null);
  if (!m?.width || !m.height || !['png', 'jpeg', 'tiff'].includes(m.format ?? '')) throw new CardError('The picture could not be opened');
  const turned = (m.orientation ?? 1) >= 5, w = turned ? m.height : m.width, h = turned ? m.width : m.height;
  return { w, h, vector: false, pages: 1, png: width => sharp(raw, { limitInputPixels: MAX_PIXELS }).rotate().toColourspace('srgb').resize({ width: Math.min(w, Math.max(1, width)), kernel: 'lanczos3' }).png({ compressionLevel: 3 }).toBuffer() };
}
export const pixels = async (png: Buffer, width?: number) => {
  const sharp = (await import('sharp')).default, s = sharp(png).ensureAlpha(), r = await (width ? s.resize({ width }) : s).raw().toBuffer({ resolveWithObject: true });
  return { data: r.data, w: r.info.width, h: r.info.height };
};
export const edgeOf = async (o: Opened): Promise<Edge> => readEdge(await pixels(await o.png(Math.max(4, Math.round(o.w * 120 / Math.max(o.w, o.h))))));

/** What the product page shows for a file the browser cannot open itself (PDF, AI, TIFF): the same drawing the print file is made from. */
export async function cardPreview(raw: Buffer, name: string, page = 1) {
  const o = await open(raw, name, page), sharp = (await import('sharp')).default, k = Math.min(1500 / Math.max(o.w, o.h), o.vector ? Infinity : 1);
  const image = await sharp(await o.png(Math.round(o.w * k))).webp({ quality: 90, alphaQuality: 100 }).toBuffer();
  return { w: Math.round(o.w), h: Math.round(o.h), vector: o.vector, pages: o.pages, image: `data:image/webp;base64,${image.toString('base64')}` };
}

type Made = { face: CardFace; dpi: number | null };
/** One side ready for the sheet: placed as the customer approved, or placed by us when they sent the file without the product page. */
export async function makeFace(s: CardSpec, raw: Buffer, name: string, plan: FacePlan | null, page: number, dpi = CARD_DPI): Promise<Made> {
  const o = await open(raw, name, plan?.page ?? page);
  let p = plan;
  if (!p) { const e = await edgeOf(o); p = { ...place(s, o.w, o.h, startZoom(s, e, o.w, o.h), 0, e.even >= 0.7 ? fitDy(s) : 0), bg: e.c }; }
  const width = Math.max(1, Math.round(p.w / 25.4 * dpi));
  if (width > 12_000 || width * (p.h / 25.4 * dpi) > 60_000_000) throw new CardError('The design is enlarged too much');
  let image = await o.png(width);
  if (p.strip) {   // the customer chose another background colour: the design's own flat one goes, exactly as in the preview
    const px = await pixels(image); stripFlat(px.data, p.strip);
    image = await (await import('sharp')).default(px.data, { raw: { width: px.w, height: px.h, channels: 4 } }).png({ compressionLevel: 3 }).toBuffer();
  }
  return { face: { image, x: p.x, y: p.y, w: p.w, h: p.h, background: p.bg, rot: p.rot }, dpi: o.vector ? null : Math.round(o.w / (p.w / 25.4)) };
}

export type CardPrepResult = { status: 'made'; files: string[]; sheets: number; perSheet: number; approved: boolean } | { status: 'skipped' | 'failed'; reason: string };
type Item = { id: number; order_id: number; number: string; qty: number; model: string | null; card: { shape?: string; w: number; h: number } | null; faces: Faces | null; config: { options?: Record<string, string>; diecut?: { w?: number; h?: number; shape?: string; sides?: string; hole?: boolean }; design?: CardDesign } | null };
type Art = { id: number; storage_key: string; original_name: string; expires_at: Date; purged: boolean; meta: { side?: 'front' | 'back' } | null };

/**
 * The print PDF, the cut files and the proof of one tag or bookmark line, from the design files on it. Files attached from the product page carry
 * their side and are placed as the customer approved. Files sent any other way are placed automatically and marked "not approved".
 * Safe to call again: the earlier set is replaced. Never throws.
 */
export async function prepareCardFiles(pool: Pool, store: FileStore, itemId: number): Promise<CardPrepResult> {
  let first: Art | undefined;
  const note = async (status: 'skipped' | 'failed', reason: string): Promise<CardPrepResult> => {
    if (first) await pool.query("UPDATE order_files SET meta = coalesce(meta, '{}'::jsonb) || $2::jsonb WHERE id = $1", [first.id, JSON.stringify({ card: { status, reason } })]).catch(() => undefined);
    return { status, reason };
  };
  try {
    const it = (await pool.query<Item>(
      `SELECT i.id, i.order_id, o.number, i.qty, i.config, p.pricing_model::text AS model, p.pricing_config->'card' AS card, p.pricing_config->'faces' AS faces
         FROM order_items i JOIN orders o ON o.id = i.order_id LEFT JOIN products p ON p.id = i.product_id WHERE i.id = $1`, [itemId])).rows[0];
    const d = it?.config?.diecut;
    const flat = it?.faces ? facesOf(it.faces, it.config?.options) : null;   // business cards: size and sides are choices of the product, cut straight
    const card = flat ? { shape: 'rectangle', w: flat.w, h: flat.h } : it?.card?.shape ? { shape: it.card.shape, w: it.card.w, h: it.card.h } : { shape: d?.shape ?? 'rectangle', w: Number(d?.w) * 10, h: Number(d?.h) * 10 };   // tags and bookmarks have one size; a die-cut card has the size and shape that were ordered
    if (!it || (it.model !== 'diecut_cards' && !flat) || !(card.w > 0) || !(card.h > 0)) return { status: 'skipped', reason: 'Not a die-cut card' };
    const all = (await pool.query<Art>("SELECT id, storage_key, original_name, expires_at, (purged_at IS NOT NULL) AS purged, meta FROM order_files WHERE order_item_id = $1 AND kind = 'artwork' ORDER BY id", [itemId])).rows;
    const arts = all.filter(f => !f.purged), both = flat ? flat.both : it.config?.diecut?.sides === 'double', design = it.config?.design ?? null;
    first = arts[0];
    if (!first) return { status: 'skipped', reason: 'The artwork is no longer stored' };
    const side = (s: 'front' | 'back') => arts.filter(f => f.meta?.side === s).at(-1);
    let front = side('front'), back: Art | undefined, approved = !!design && !!front && (!both || !!design.back), backPage = 1;
    if (approved && both) { back = design!.back!.same ? front : side('back'); if (!back) return await note('skipped', 'Waiting for the design of the back'); }
    const cache = new Map<number, Buffer>();
    const read = async (f: Art) => { const c = cache.get(f.id) ?? await store.read(f.storage_key, MAX_SOURCE_BYTES); if (!c) throw new CardError('The artwork is missing or larger than 60 MB'); cache.set(f.id, c); return c; };
    if (!approved) {   // sent from the order page, by staff, or the choices changed: the newest file, or the newest two for front and back
      const last = arts.at(-1)!;
      front = last;
      if (both) {
        const raw = await read(last);
        if (isPdf(raw) && (await pdfPagePng(raw, 50, {})).pages >= 2) { back = last; backPage = 2; }
        else if (arts.length >= 2) { front = arts.at(-2)!; back = last; }
        else return await note('skipped', 'Waiting for the design of the back');
      }
    }
    first = front!;
    const spec = specFor(card.shape, card.w, card.h, !!d?.hole);
    let plan = approved ? design!.front : null;
    if (spec.shape === 'custom') {   // the line that was approved, or one that follows the drawing
      if (approved) spec.points = design!.cut;
      else {
        const o = await open(await read(front!), front!.original_name), e = await edgeOf(o), px = await pixels(await o.png(Math.max(4, Math.round(o.w * TRACE_PX / Math.max(o.w, o.h))))); if (isFlat(e)) stripFlat(px.data, e.c);
        const cut = e.clear || isFlat(e) ? traceDesign(px, card.w, card.h) : null; if (!cut) throw new CardError('The cut line has to be made by hand: the background is not clear or one colour');
        spec.points = cut.points; plan = { ...cut.box, bg: e.c };
      }
    }
    const f = await makeFace(spec, await read(front!), front!.original_name, plan, 1);
    const b = back ? await makeFace(spec, await read(back), back.original_name, approved ? design!.back! : null, backPage) : null;
    icc ??= Buffer.from(COATED_ICC_B64, 'base64');
    const base = safeName(`${it.number}_${it.id}_${flat ? `card-${Math.max(card.w, card.h)}x${Math.min(card.w, card.h)}mm` : card.shape}_${it.qty}`), ask = { spec, front: f.face, back: b?.face ?? null, qty: it.qty, icc, name: base };
    const r = flat ? { ...(await makeFlatSheet(ask)), cutEps: null, cutDxf: null } : await makeCardSheet(ask);
    const dpis = [f.dpi, b?.dpi].filter((d): d is number => d != null), dpi = dpis.length ? Math.min(...dpis) : null;
    const meta = { ...(flat ? { sheet: `${FLAT_SHEET.h / 10} × ${FLAT_SHEET.w / 10}` } : {}), sheets: r.layout.sheets, perSheet: r.layout.perSheet, sides: b ? 2 : 1, approved, laterFiles: approved ? arts.filter(a => !a.meta?.side).length : 0, dpi, lowResolution: dpi != null && dpi < CARD_MIN_DPI, sha256: [front!, ...(back && back !== front ? [back] : [])].map(a => createHash('sha256').update(cache.get(a.id)!).digest('hex')) };
    const files = [
      { kind: 'print_pdf', name: `${base}.pdf`, mime: 'application/pdf', data: r.printPdf },
      ...(r.cutEps && r.cutDxf ? [{ kind: 'cut_file', name: `${base}_CUT.eps`, mime: 'application/postscript', data: r.cutEps }, { kind: 'cut_file', name: `${base}_CUT.dxf`, mime: 'application/dxf', data: r.cutDxf }] : []),
      { kind: 'proof', name: `${base}_PROOF.png`, mime: 'image/png', data: r.proof },
    ].map(x => ({ ...x, key: `orders/${it.order_id}/${it.id}/card/${x.name}` }));
    await Promise.all(files.map(x => store.write(x.key, x.data, x.mime)));
    const old = (await pool.query<{ storage_key: string }>('DELETE FROM order_files WHERE order_item_id = $1 AND kind = ANY($2) AND NOT (storage_key = ANY($3::text[])) RETURNING storage_key', [it.id, CARD_FILE_KINDS, files.map(x => x.key)])).rows;
    for (const o of old) await store.remove(o.storage_key);
    for (const x of files) await pool.query(
      `INSERT INTO order_files (order_item_id, storage_key, original_name, mime, bytes, check_status, expires_at, kind, source_id, meta) VALUES ($1,$2,$3,$4,$5,'ok',$6,$7,$8,$9)
       ON CONFLICT (storage_key) DO UPDATE SET bytes = EXCLUDED.bytes, meta = EXCLUDED.meta, source_id = EXCLUDED.source_id, expires_at = EXCLUDED.expires_at, uploaded_at = now(), purged_at = NULL`,
      [it.id, x.key, x.name, x.mime, x.data.length, first.expires_at, x.kind, first.id, JSON.stringify(meta)]);
    await pool.query("UPDATE order_files SET meta = nullif(meta - 'card', '{}'::jsonb) WHERE order_item_id = $1 AND kind = 'artwork' AND meta ? 'card'", [it.id]);
    return { status: 'made', files: files.map(x => x.name), sheets: r.layout.sheets, perSheet: r.layout.perSheet, approved };
  } catch (e) {
    const known = e instanceof CardError || e instanceof PdfError;
    if (!known) console.error('card files failed', itemId, e instanceof Error ? e.message : e);
    return note('failed', known ? (e as Error).message : 'The files could not be prepared');
  }
}
