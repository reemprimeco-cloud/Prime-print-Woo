// UV DTF: an uploaded PNG becomes a print-ready TIFF at the ordered size, kept as a staff-only file (npm run test:db).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPool, withTx } from '../../src/db/pool.ts';
import { createOrder } from '../../src/orders.ts';
import { localStore } from '../../src/storage.ts';
import { prepareUvFile } from '../../src/uvPrep.ts';
import { ensureSeed } from './seed.ts';

const url = process.env.DATABASE_URL;
const pool = url ? createPool(url) : null;
const skip = !url && 'DATABASE_URL not set (run npm run test:db)';
const dir = mkdtempSync(join(tmpdir(), 'uv-'));
const store = localStore(dir);
const contact = { email: 'uv@example.com', name: 'UV Buyer', phone: '+96555501234' };
const address = { governorateId: 1, areaId: 1, block: '10', street: 'Baghdad St', recipient: 'Test', phone: '+96555501234' };
before(async () => { if (pool) await ensureSeed(pool); });
after(async () => { await pool?.end(); });

const upload = async (productId: number, line: Record<string, unknown>, name: string) => {
  const o = await withTx(pool!, db => createOrder(db, { contact, paymentMethod: 'knet', lines: [{ productId, ...line }], delivery: { method: 'delivery', address } } as never));
  const item = (await pool!.query('SELECT id FROM order_items WHERE order_id = $1', [o.orderId])).rows[0].id as number;
  const key = `orders/${o.orderId}/${item}/${name}`;
  await store.write(key, readFileSync(new URL('../fixtures/uv-art.png', import.meta.url)), 'image/png');
  const id = (await pool!.query('INSERT INTO order_files (order_item_id, storage_key, original_name, bytes) VALUES ($1,$2,$3,1) RETURNING id', [item, key, name])).rows[0].id as number;
  return { id, item };
};

test('a PNG on a UV DTF line becomes two 300 DPI CMYK TIFFs (transparent and with background), cut to the design at the ordered width; running again replaces them', { skip }, async () => {
  const { id, item } = await upload(3, { qty: 10, sticker: { w: 5, h: 4 } }, 'logo.png');
  const r = await prepareUvFile(pool!, store, id);
  assert.equal(r.status, 'made');
  if (r.status !== 'made') return;
  assert.deepEqual([r.widthCm, r.heightCm, r.lowResolution], [5, 3.75, false]);   // ordered 5 x 4: the design is wider than that, so the width decides
  assert.equal(r.name, 'logo_5.0x3.8cm_UV_Transparent.tif');
  const row = (await pool!.query('SELECT storage_key, kind, source_id, bytes, meta FROM order_files WHERE id = $1', [r.fileId])).rows[0];
  assert.deepEqual([row.kind, Number(row.source_id)], ['uv_tiff', id]);
  const tif = (await store.read(row.storage_key, 1e9))!;
  assert.equal(tif.length, Number(row.bytes));
  assert.equal(tif.toString('latin1', 0, 2), 'II');
  assert.equal(tif.length > 615 * 467 * 7, true);                    // 7 samples per pixel, uncompressed, 591 x 443 px = 5 x 3.75 cm at 300 DPI, plus a 12 px (1 mm) margin
  assert.equal(tif.length < 615 * 467 * 7 + 700_000, true);          // plus the profile and tags, nothing else
  assert.ok(tif.includes(Buffer.from('U.S. Web Coated (SWOP) v2')));
  await prepareUvFile(pool!, store, id);
  const both = (await pool!.query("SELECT original_name, storage_key, meta FROM order_files WHERE order_item_id = $1 AND kind = 'uv_tiff' ORDER BY original_name", [item])).rows;
  assert.deepEqual(both.map(b => [b.original_name, b.meta.background]), [['logo_5.0x3.8cm_UV_Background.tif', true], ['logo_5.0x3.8cm_UV_Transparent.tif', false]]);
  // with background: every pixel is opaque with full white underbase; transparent: the corners carry no ink
  const px = (t: Buffer, i: number) => { const at = t.length - 615 * 467 * 7 + i * 7; return [...t.subarray(at, at + 7)]; };
  const bgTif = (await store.read(both[0].storage_key, 1e9))!, trTif = (await store.read(both[1].storage_key, 1e9))!;
  assert.deepEqual(px(bgTif, 20 * 615 + 20).slice(4), [255, 0, 0]);
  assert.deepEqual(px(bgTif, 0), [0, 0, 0, 0, 0, 255, 255]);   // the margin is empty in both files
  assert.equal(px(trTif, 0)[4], 0);
  await prepareUvFile(pool!, store, id);
  assert.equal((await pool!.query("SELECT count(*)::int AS n FROM order_files WHERE order_item_id = $1 AND kind = 'uv_tiff'", [item])).rows[0].n, 2);
});

test('other products, other file types and oversize orders are left alone, with the reason kept for staff', { skip }, async () => {
  const a = await upload(1, { qty: 100 }, 'card.png');
  assert.equal((await prepareUvFile(pool!, store, a.id)).status, 'skipped');
  const b = await upload(3, { qty: 10, sticker: { w: 5, h: 4 } }, 'logo.psd');
  const rb = await prepareUvFile(pool!, store, b.id);
  assert.equal(rb.status, 'skipped');
  assert.match((await pool!.query('SELECT meta FROM order_files WHERE id = $1', [b.id])).rows[0].meta.uv.reason, /PNG, JPG, PDF and AI/);
  const d = await upload(3, { qty: 10, sticker: { w: 5, h: 4 } }, 'not-really.ai');   // an .ai saved without PDF compatibility
  const rd = await prepareUvFile(pool!, store, d.id);
  assert.equal(rd.status, 'failed'); assert.match(rd.status === 'failed' ? rd.reason : '', /PDF compatible/);
  const c = await upload(3, { qty: 1, sticker: { w: 60, h: 40 } }, 'big.png');
  const rc = await prepareUvFile(pool!, store, c.id);
  assert.equal(rc.status, 'failed'); assert.match(rc.status === 'failed' ? rc.reason : '', /too large/);
});

test('the confirmed background is written on the order, at the same price; an order without the answer says nothing', { skip }, async () => {
  const line = async (background?: boolean) => { const { item } = await upload(3, { qty: 10, sticker: { w: 5, h: 4, ...(background === undefined ? {} : { background }) } }, `bg-${background}.png`);
    const r = (await pool!.query('SELECT spec, line_total, config FROM order_items WHERE id = $1', [item])).rows[0]; return [(r.spec as { group: { en: string }; value: { ar: string } }[]).find(x => x.group.en === 'Background')?.value.ar, Number(r.line_total), r.config.sticker.background]; };
  const [a, b, c] = [await line(true), await line(false), await line()];
  assert.deepEqual([a[0], a[2], b[0], b[2], c[0], c[2]], ['طباعة التصميم مع الخلفية', true, 'طباعة التصميم بدون الخلفية', false, undefined, undefined]);
  assert.deepEqual([a[1], b[1]], [c[1], c[1]]);
});
