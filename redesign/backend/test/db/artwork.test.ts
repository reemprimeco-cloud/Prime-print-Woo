// Customer artwork: upload to an order, kept for a limited time, deleted automatically once the order is finished (npm run test:db).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPool, withTx } from '../../src/db/pool.ts';
import { createOrder } from '../../src/orders.ts';
import { buildApp } from '../../src/http/app.ts';
import { ensureSeed } from './seed.ts';

const url = process.env.DATABASE_URL;
const pool = url ? createPool(url) : null;
const skip = !url && 'DATABASE_URL not set (run npm run test:db)';
const dir = mkdtempSync(join(tmpdir(), 'artwork-'));
const contact = { email: 'art@example.com', name: 'Art Buyer', phone: '+96555501234' };
const address = { governorateId: 1, areaId: 1, block: '10', street: 'Baghdad St', recipient: 'Test', phone: '+96555501234' };
let app: ReturnType<typeof buildApp>;
before(async () => {
  if (!pool) return;
  await ensureSeed(pool);
  app = buildApp({ pool, mailer: { sendLoginCode: async () => {} }, apple: { verify: async () => { throw new Error('no'); } }, config: { cookieSecure: true, allowedOrigins: [], codePepper: 'p', sessionDays: 30, rateLimit: false, trustProxy: false, digitalDir: dir, fileRetentionDays: 90, cronSecret: 'cron-secret-for-tests' } });
});
after(async () => { await pool?.end(); });
const json = (body: unknown) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const newOrder = () => withTx(pool!, db => createOrder(db, { contact, paymentMethod: 'knet', lines: [{ productId: 1, qty: 100 }], delivery: { method: 'delivery', address } }));

test('a customer uploads artwork with the tracking link; it is kept 90 days; wrong files and strangers are refused', { skip }, async () => {
  const o = await newOrder();
  const item = (await pool!.query('SELECT id FROM order_items WHERE order_id = $1', [o.orderId])).rows[0].id as number;
  const base = `/orders/${o.number}/items/${item}/files`;
  assert.equal((await app.request(`${base}/prepare`, json({ fileName: 'a.pdf', size: 10 }))).status, 404);                              // no token
  assert.equal((await app.request(`${base}/prepare?token=wrong`, json({ fileName: 'a.pdf', size: 10 }))).status, 404);
  const exe = await app.request(`${base}/prepare?token=${o.accessToken}`, json({ fileName: 'virus.exe', size: 10 }));
  assert.equal(exe.status, 409);
  const plan = await (await app.request(`${base}/prepare?token=${o.accessToken}`, json({ fileName: 'My Design.pdf', size: 8 }))).json();
  assert.match(plan.key, new RegExp(`^orders/${o.orderId}/${item}/[0-9a-f]+-My_Design\\.pdf$`));
  const put = await app.request(plan.upload.url, { method: 'PUT', headers: plan.upload.headers, body: 'PDFBYTES' });
  assert.equal(put.status, 200);
  assert.equal((await app.request(`${base}/commit?token=${o.accessToken}`, json({ key: 'orders/999/1/x.pdf', fileName: 'x.pdf' }))).status, 409);   // a key that is not this item's
  const done = await app.request(`${base}/commit?token=${o.accessToken}`, json({ key: plan.key, fileName: 'My Design.pdf' }));
  assert.equal(done.status, 200);
  const row = (await pool!.query("SELECT original_name, bytes, (expires_at > now() + interval '89 days' AND expires_at < now() + interval '91 days') AS ninety FROM order_files WHERE order_item_id = $1", [item])).rows[0];
  assert.deepEqual([row.original_name, Number(row.bytes), row.ninety], ['My_Design.pdf', 8, true]);
  assert.equal((await pool!.query('SELECT artwork_kind FROM order_items WHERE id = $1', [item])).rows[0].artwork_kind, 'uploaded');
  // once printing has started the customer can no longer change the files
  await pool!.query("UPDATE orders SET stage = 'production' WHERE id = $1", [o.orderId]);
  assert.equal((await app.request(`${base}/prepare?token=${o.accessToken}`, json({ fileName: 'b.pdf', size: 8 }))).status, 409);
});

test('artwork is deleted two weeks after the order is finished, never while it is in progress; the scheduler needs its secret', { skip }, async () => {
  const o = await newOrder();
  const item = (await pool!.query('SELECT id FROM order_items WHERE order_id = $1', [o.orderId])).rows[0].id as number;
  const base = `/orders/${o.number}/items/${item}/files`;
  const plan = await (await app.request(`${base}/prepare?token=${o.accessToken}`, json({ fileName: 'old.png', size: 4 }))).json();
  await app.request(plan.upload.url, { method: 'PUT', headers: plan.upload.headers, body: 'PNG!' });
  await app.request(`${base}/commit?token=${o.accessToken}`, json({ key: plan.key, fileName: 'old.png' }));
  const file = join(dir, plan.key);
  assert.equal((await app.request('/internal/purge-files')).status, 401);
  assert.equal((await app.request('/internal/purge-files', { headers: { authorization: 'Bearer nope' } })).status, 401);
  const cron = { headers: { authorization: 'Bearer cron-secret-for-tests' } };
  await pool!.query("UPDATE orders SET placed_at = now() - interval '60 days' WHERE id = $1", [o.orderId]);
  await app.request('/internal/purge-files', cron);                        // order still in progress after 60 days: kept
  assert.ok(existsSync(file));
  assert.equal((await pool!.query('SELECT purged_at FROM order_files WHERE order_item_id = $1', [item])).rows[0].purged_at, null);
  await pool!.query("UPDATE orders SET stage = 'delivered' WHERE id = $1", [o.orderId]);
  await pool!.query("INSERT INTO order_events (order_id, kind, to_stage, at) VALUES ($1, 'stage_changed', 'delivered', now() - interval '10 days')", [o.orderId]);
  await app.request('/internal/purge-files', cron);                        // delivered 10 days ago: still kept
  assert.ok(existsSync(file));
  await pool!.query("UPDATE order_events SET at = now() - interval '15 days' WHERE order_id = $1 AND to_stage = 'delivered'", [o.orderId]);
  const r = await (await app.request('/internal/purge-files', cron)).json();   // 15 days: deleted
  assert.ok(r.removed >= 1);
  assert.ok(!existsSync(file));
  const left = (await pool!.query('SELECT original_name, purged_at IS NOT NULL AS purged FROM order_files WHERE order_item_id = $1', [item])).rows[0];
  assert.deepEqual([left.original_name, left.purged], ['old.png', true]);   // the order still shows what was sent
});
