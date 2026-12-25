import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPool, withTx } from '../../src/db/pool.ts';
import { createOrder } from '../../src/orders.ts';
import { localStore } from '../../src/storage.ts';
import { ensureSeed } from './seed.ts';
import { prepareStickerFiles, stickerPreview } from '../../src/stickerPrep.ts';

const url = process.env.DATABASE_URL, skip = !url, pool = url ? createPool(url) : null, store = localStore(mkdtempSync(join(tmpdir(), 'sheets-')));
before(async () => { if (!pool) return; await ensureSeed(pool);
  await pool.query("INSERT INTO products(id, slug_en, name_en, name_ar, status, pricing_model) VALUES (9101,'t-paper-sheet','Paper stickers','ملصقات ورقية','published','paper_sticker'),(9102,'t-pp-sheet','PP stickers','ملصقات PP','published','pp_sticker') ON CONFLICT DO NOTHING"); });
after(async () => { await pool?.end(); });
const contact = { name: 'Buyer', phone: '+96555501234', email: 'sheet@example.com' };
const art = async (bg: string | null, w = 1748, h = 2480) => {
  const sharp = (await import('sharp')).default, dots = [[400, 500], [1200, 900], [700, 1800]].map(([x, y]) => `<circle cx="${x * w / 1748}" cy="${y * h / 2480}" r="220" fill="#fff"/><circle cx="${x * w / 1748}" cy="${y * h / 2480}" r="190" fill="#c23"/>`).join('');
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${bg ? `<rect width="100%" height="100%" fill="${bg}"/>` : ''}${dots}</svg>`)).png().toBuffer();
};
async function line(model: string, set: string, qty: number, file: Buffer, approved: boolean) {
  const product = (await pool!.query('SELECT id FROM products WHERE pricing_model::text = $1 LIMIT 1', [model])).rows[0].id;
  const o = await withTx(pool!, db => createOrder(db, { contact, paymentMethod: 'knet', lines: [{ productId: Number(product), qty, sticker: { w: 1, h: 1, set, ...(approved ? { approved: true } : {}) } }], delivery: { method: 'pickup' } } as never));
  const id = (await pool!.query('SELECT id FROM order_items WHERE order_id = $1', [o.orderId])).rows[0].id, key = `orders/${o.orderId}/${id}/sheet.png`; await store.write(key, file, 'image/png');
  await pool!.query("INSERT INTO order_files (order_item_id, storage_key, original_name, bytes, meta) VALUES ($1,$2,'sheet.png',1,$3)", [id, key, approved ? JSON.stringify({ side: 'front' }) : null]);
  return Number(id);
}
const made = async (id: number) => (await pool!.query("SELECT kind::text, original_name AS name, storage_key AS key, meta FROM order_files WHERE order_item_id = $1 AND kind <> 'artwork' ORDER BY id", [id])).rows as { kind: string; name: string; key: string; meta: Record<string, unknown> }[];

test('a paper sheet: print and cut, cut only and proof, on the shop\'s sheet, with its own layers; made again it is not doubled', { skip }, async () => {
  const id = await line('paper_sticker', 'A5', 14, await art('#f4ccd6'), true), r = await prepareStickerFiles(pool!, store, id); assert.equal(r.status, 'made', JSON.stringify(r));
  await prepareStickerFiles(pool!, store, id);
  const f = await made(id); assert.deepEqual(f.map(x => x.kind), ['print_pdf', 'cut_file', 'proof']);
  assert.deepEqual([f[0].meta.sheet, f[0].meta.sheets, f[0].meta.perSheet, f[0].meta.shapes, f[0].meta.approved], ['33 × 70', 3, 6, 3, true]);
  const { PDFDocument } = await import('pdf-lib'), read = async (k: string) => { const b = (await store.read(k, 1e9))!, d = await PDFDocument.load(b); return { text: b.toString('latin1'), size: d.getPage(0).getSize() }; };
  const print = await read(f[0].key), cut = await read(f[1].key);
  assert.deepEqual([print.size.width, print.size.height].map(v => Math.round(v / 72 * 25.4)), [330, 700]);
  for (const x of ['CutContour', 'ThroughCut', 'DeviceCMYK', 'Artwork (Print)']) assert.ok(print.text.includes(x), x);
  assert.ok(cut.text.includes('CutContour') && !cut.text.includes('ImTile'));
});
test('a large PP order: the large sheet and the rest on the small one, with the marks Cutting Master reads', { skip }, async () => {
  const id = await line('pp_sticker', 'A4', 13, await art(null, 2480, 3508), false), r = await prepareStickerFiles(pool!, store, id); assert.equal(r.status, 'made', JSON.stringify(r));
  const f = await made(id), p = f.filter(x => x.kind === 'print_pdf'); assert.deepEqual(p.map(x => [x.meta.sheet, x.meta.sheets, x.meta.perSheet, x.meta.approved]), [['91.4 × 120', 1, 10, false], ['91.4 × 40', 1, 3, false]]);
  for (const x of p) assert.ok((await store.read(x.key, 1e9))!.toString('latin1').includes('GS RegCM3'));
  const { productionInfo } = await import('../../src/production.ts'); assert.equal(productionInfo('pp_sticker', { sticker: { w: 21, h: 29.7, set: 'A4' } }, 13)!.text.en, '1 × (91.4 × 120 cm, 10 per sheet) + 1 × (91.4 × 40 cm, 3 per sheet)');
});
test('a picture with nothing to cut around says so, and other lines are left alone', { skip }, async () => {
  const sharp = (await import('sharp')).default, photo = await sharp({ create: { width: 1748, height: 2480, channels: 3, background: '#335577' } }).png().toBuffer();
  const id = await line('paper_sticker', 'A5', 6, photo, false), r = await prepareStickerFiles(pool!, store, id); assert.equal(r.status, 'failed'); assert.equal((await made(id)).length, 0);
  assert.match((await pool!.query("SELECT meta FROM order_files WHERE order_item_id = $1 AND kind = 'artwork'", [id])).rows[0].meta.card.reason, /by hand/);
  const other = (await pool!.query("SELECT i.id FROM order_items i JOIN products p ON p.id = i.product_id WHERE p.pricing_model::text NOT IN ('paper_sticker', 'pp_sticker') LIMIT 1")).rows[0]; if (other) assert.equal((await prepareStickerFiles(pool!, store, other.id)).status, 'skipped');
  const v = await stickerPreview(await art('#f4ccd6'), 'a.png', 'A5'); assert.deepEqual([v.count, v.stroke, v.low, v.w, v.h], [3, true, false, 148, 210]); assert.ok(v.path.startsWith('M') && v.image.startsWith('data:image/webp'));
});
test('stickers by the piece: the approved round one, a custom shape followed by us, and one too small to lay out', { skip }, async () => {
  const piece = async (model: string, qty: number, sticker: object, file: Buffer, design?: object) => {
    const product = model === 'paper_sticker' ? 9101 : 9102, o = await withTx(pool!, db => createOrder(db, { contact, paymentMethod: 'knet', lines: [{ productId: product, qty, sticker, ...(design ? { design } : {}) }], delivery: { method: 'pickup' } } as never));
    const id = Number((await pool!.query('SELECT id FROM order_items WHERE order_id = $1', [o.orderId])).rows[0].id), key = `orders/${o.orderId}/${id}/logo.png`; await store.write(key, file, 'image/png');
    await pool!.query("INSERT INTO order_files (order_item_id, storage_key, original_name, bytes, meta) VALUES ($1,$2,'logo.png',1,$3)", [id, key, design ? JSON.stringify({ side: 'front' }) : null]); return id;
  };
  const sharp = (await import('sharp')).default, logo = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900"><path d="M450 60L840 800H60Z" fill="#c23"/></svg>')).png().toBuffer();
  const a = await piece('paper_sticker', 100, { w: 5, h: 5, shape: 'round' }, logo, { front: { x: 5, y: 5, w: 40, h: 40, bg: '#ffeecc' }, approved: true }), ra = await prepareStickerFiles(pool!, store, a); assert.equal(ra.status, 'made', JSON.stringify(ra));
  const fa = await made(a); assert.deepEqual([fa[0].meta.sheet, fa[0].meta.sheets, fa[0].meta.perSheet, fa[0].meta.approved, fa[0].meta.piece], ['33 × 70', 2, 55, true, true]);
  const pdf = (await store.read(fa[0].key, 1e9))!.toString('latin1'); assert.ok(pdf.includes('CutContour (Kiss cut)') && !pdf.includes('ThroughCut'));
  const b = await piece('pp_sticker', 40, { w: 8, h: 8, shape: 'custom' }, logo), rb = await prepareStickerFiles(pool!, store, b); assert.equal(rb.status, 'made', JSON.stringify(rb)); assert.equal((await made(b))[0].meta.approved, false);
  const c = await piece('pp_sticker', 40, { w: 0.6, h: 0.6, shape: 'square' }, logo), rc = await prepareStickerFiles(pool!, store, c); assert.equal(rc.status, 'failed'); assert.match(rc.status === 'failed' ? rc.reason : '', /under 1 cm/);
});
