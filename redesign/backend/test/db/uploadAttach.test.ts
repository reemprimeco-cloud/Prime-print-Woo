// Upload while shopping: the file goes up before the order exists, the order attaches it, abandoned files are cleaned (npm run test:db).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPool } from '../../src/db/pool.ts';
import { buildApp } from '../../src/http/app.ts';
import { localStore } from '../../src/storage.ts';
import { purgeAbandonedUploads, purgeOrphanOrderFiles } from '../../src/orderFiles.ts';
import { deleteOrder } from '../../src/deletion.ts';
import { ensureSeed } from './seed.ts';

const url = process.env.DATABASE_URL;
const pool = url ? createPool(url) : null;
const skip = !url && 'DATABASE_URL not set (run npm run test:db)';
const dir = mkdtempSync(join(tmpdir(), 'inc-'));
let app: ReturnType<typeof buildApp>;
const json = (method: string, body?: unknown) => ({ method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
before(async () => {
  if (!pool) return;
  await ensureSeed(pool);
  app = buildApp({ pool, mailer: { sendLoginCode: async () => {} }, apple: { verify: async () => { throw new Error('no'); } }, config: { cookieSecure: true, allowedOrigins: [], codePepper: 'pepper-x', sessionDays: 30, rateLimit: false, trustProxy: false, digitalDir: dir, fileRetentionDays: 90 } });
  await pool.query("UPDATE products SET status = 'published' WHERE id = 1");
});
after(async () => { await pool?.end(); });

test('a file uploaded before ordering is attached to the order line; forged or reused keys are refused', { skip }, async () => {
  const prep = await (await app.request('/uploads/prepare', json('POST', { fileName: 'My Logo.pdf', size: 5 }))).json() as { key: string; token: string; upload: { url: string; headers: Record<string, string> } };
  assert.match(prep.key, /^incoming\/\d{8}\/[0-9a-f]{24}-My_Logo\.pdf$/);
  assert.equal((await app.request(prep.upload.url, { method: 'PUT', headers: prep.upload.headers, body: 'hello' })).status, 200);
  assert.equal((await app.request('/uploads/prepare', json('POST', { fileName: 'x.exe', size: 5 }))).status >= 400, true);
  const ord = await (await app.request('/orders', json('POST', { contact: { email: 'up@example.com', name: 'Up', phone: '+96555501234' }, paymentMethod: 'knet', lines: [{ productId: 1, qty: 100, options: { sides: 's1', finish: 'none' } }], delivery: { method: 'pickup' } }))).json() as { order: { number: string; accessToken: string; orderId: number } };
  const item = (await pool!.query('SELECT id FROM order_items WHERE order_id = $1', [ord.order.orderId])).rows[0].id;
  const at = `/orders/${ord.order.number}/items/${item}/files/attach?token=${ord.order.accessToken}`;
  assert.equal((await app.request(at, json('POST', { key: prep.key, token: 'x'.repeat(43), fileName: 'My Logo.pdf' }))).status, 403);              // forged token
  assert.equal((await app.request(at, json('POST', { key: 'orders/1/1/other.pdf', token: prep.token, fileName: 'a.pdf' }))).status, 403);          // not an upload key
  assert.equal((await app.request(`/orders/${ord.order.number}/items/${item}/files/attach?token=wrong`, json('POST', { key: prep.key, token: prep.token, fileName: 'a.pdf' }))).status, 404);   // not the buyer
  assert.equal((await app.request(at, json('POST', { key: prep.key, token: prep.token, fileName: 'My Logo.pdf' }))).status, 200);
  const f = (await pool!.query("SELECT storage_key, bytes, original_name FROM order_files WHERE order_item_id = $1 AND kind = 'artwork'", [item])).rows;
  assert.deepEqual(f.map(r => [r.storage_key, Number(r.bytes), r.original_name]), [[prep.key, 5, 'My_Logo.pdf']]);
  assert.equal((await pool!.query('SELECT artwork_kind::text AS k FROM order_items WHERE id = $1', [item])).rows[0].k, 'uploaded');
  assert.equal((await app.request(at, json('POST', { key: prep.key, token: prep.token, fileName: 'My Logo.pdf' }))).status, 200);               // sent twice: still one file
  assert.equal((await pool!.query("SELECT count(*)::int AS n FROM order_files WHERE order_item_id = $1", [item])).rows[0].n, 1);
  // back from the payment page, a second order from the same cart: it gets its own copy, and deleting the first unpaid order does not take the file away
  const two = await (await app.request('/orders', json('POST', { contact: { email: 'up@example.com', name: 'Up', phone: '+96555501234' }, paymentMethod: 'knet', lines: [{ productId: 1, qty: 100, options: { sides: 's1', finish: 'none' } }], delivery: { method: 'pickup' } }))).json() as { order: { number: string; accessToken: string; orderId: number; items: { id: number }[] } };
  assert.equal(two.order.items.length, 1);
  const again = `/orders/${two.order.number}/items/${two.order.items[0].id}/files/attach?token=${two.order.accessToken}`;
  assert.equal((await app.request(again, json('POST', { key: prep.key, token: prep.token, fileName: 'My Logo.pdf' }))).status, 200);
  const copy = (await pool!.query('SELECT storage_key FROM order_files WHERE order_item_id = $1', [two.order.items[0].id])).rows;
  assert.equal(copy.length, 1); assert.match(copy[0].storage_key, new RegExp(`^orders/${two.order.orderId}/${two.order.items[0].id}/cart-`)); assert.ok(existsSync(join(dir, copy[0].storage_key)));
  await deleteOrder(pool!, two.order.orderId, { testMode: false, orderFiles: localStore(dir) });
  assert.ok(!existsSync(join(dir, copy[0].storage_key)) && existsSync(join(dir, prep.key)));
});

test('order again: the earlier design file is copied to the new order; only with the pass, once, and not after it was deleted', { skip }, async () => {
  const order = async () => (await (await app.request('/orders', json('POST', { contact: { email: 'again@example.com', name: 'Again', phone: '+96555501234' }, paymentMethod: 'knet', lines: [{ productId: 1, qty: 100, options: { sides: 's1', finish: 'none' } }], delivery: { method: 'pickup' } }))).json() as { order: { number: string; accessToken: string; orderId: number } }).order;
  const itemOf = async (id: number) => Number((await pool!.query('SELECT id FROM order_items WHERE order_id = $1', [id])).rows[0].id);
  const again = async (o: { number: string; accessToken: string }) => (await (await app.request(`/orders/${o.number}/reorder?token=${o.accessToken}`, json('POST', {}))).json() as { lines: { files: string[]; filesGone: boolean; reuse: { item: number; pass: string } | null }[] }).lines[0];
  const first = await order(), firstItem = await itemOf(first.orderId);
  assert.deepEqual([(await again(first)).files, (await again(first)).reuse, (await again(first)).filesGone], [[], null, false]);   // nothing was sent
  const prep = await (await app.request('/uploads/prepare', json('POST', { fileName: 'logo.pdf', size: 5 }))).json() as { key: string; token: string; upload: { url: string; headers: Record<string, string> } };
  await app.request(prep.upload.url, { method: 'PUT', headers: prep.upload.headers, body: 'hello' });
  assert.equal((await app.request(`/orders/${first.number}/items/${firstItem}/files/attach?token=${first.accessToken}`, json('POST', { key: prep.key, token: prep.token, fileName: 'logo.pdf' }))).status, 200);
  const line = await again(first);
  assert.deepEqual([line.files, line.filesGone, line.reuse!.item], [['logo.pdf'], false, firstItem]);

  const second = await order(), item = await itemOf(second.orderId);
  const reuse = (body: unknown, o = second, it = item) => app.request(`/orders/${o.number}/items/${it}/files/reuse?token=${o.accessToken}`, json('POST', body));
  assert.equal((await reuse({ item: firstItem, pass: `9999999999.${'x'.repeat(43)}` })).status, 403);
  assert.equal((await reuse({ item: firstItem + 1, pass: line.reuse!.pass })).status, 403);          // the pass is for one item only
  assert.equal((await app.request(`/orders/${second.number}/items/${item}/files/reuse?token=wrong`, json('POST', line.reuse))).status, 404);
  assert.equal((await reuse(line.reuse)).status, 200);
  assert.equal((await reuse(line.reuse)).status, 200);                                                // a repeated request adds nothing
  const f = (await pool!.query("SELECT storage_key, original_name, bytes FROM order_files WHERE order_item_id = $1 AND kind = 'artwork'", [item])).rows;
  assert.deepEqual(f.map(r => [r.original_name, Number(r.bytes)]), [['logo.pdf', 5]]);
  assert.notEqual(f[0].storage_key, prep.key);                                                        // its own copy
  assert.equal(existsSync(join(dir, f[0].storage_key)), true);

  await pool!.query('UPDATE order_files SET purged_at = now() WHERE order_item_id = $1', [firstItem]);
  const late = await again(first);
  assert.deepEqual([late.files, late.reuse, late.filesGone], [[], null, true]);
  const third = await order();
  assert.equal((await reuse(line.reuse, third, await itemOf(third.orderId))).status, 404);             // deleted meanwhile
});

test('uploads never attached are removed after 15 days; attached ones and recent ones stay', { skip }, async () => {
  const store = localStore(dir);
  const old = '20200101', today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  mkdirSync(join(dir, 'incoming', old), { recursive: true }); mkdirSync(join(dir, 'incoming', today), { recursive: true });
  writeFileSync(join(dir, 'incoming', old, 'lost.png'), 'x'); writeFileSync(join(dir, 'incoming', old, 'kept.png'), 'x'); writeFileSync(join(dir, 'incoming', today, 'new.png'), 'x');
  const item = (await pool!.query('SELECT id FROM order_items ORDER BY id DESC LIMIT 1')).rows[0].id;
  await pool!.query("INSERT INTO order_files (order_item_id, storage_key, original_name, bytes, expires_at) VALUES ($1, 'incoming/20200101/kept.png', 'kept.png', 1, now() + interval '90 days')", [item]);
  void utimesSync;
  assert.deepEqual(await purgeAbandonedUploads(pool!, store), { removed: 1 });
  assert.deepEqual([existsSync(join(dir, 'incoming', old, 'lost.png')), existsSync(join(dir, 'incoming', old, 'kept.png')), existsSync(join(dir, 'incoming', today, 'new.png'))], [false, true, true]);
});

test('files of an order that no longer exists are removed; files of existing orders stay', { skip }, async () => {
  const store = localStore(dir);
  const live = (await pool!.query('SELECT id FROM orders ORDER BY id LIMIT 1')).rows[0].id;
  mkdirSync(join(dir, 'orders', '999999', '5', 'pop'), { recursive: true }); mkdirSync(join(dir, 'orders', String(live), '1'), { recursive: true });
  writeFileSync(join(dir, 'orders', '999999', '5', 'a.png'), 'x'); writeFileSync(join(dir, 'orders', '999999', '5', 'pop', 'b.pdf'), 'x'); writeFileSync(join(dir, 'orders', String(live), '1', 'c.png'), 'x');
  assert.deepEqual(await purgeOrphanOrderFiles(pool!, store), { removed: 2 });
  assert.deepEqual([existsSync(join(dir, 'orders', '999999', '5', 'a.png')), existsSync(join(dir, 'orders', '999999', '5', 'pop', 'b.pdf')), existsSync(join(dir, 'orders', String(live), '1', 'c.png'))], [false, false, true]);
});
