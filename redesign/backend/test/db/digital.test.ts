// Digital and simple products, from cart to download (npm run test:db).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPool, withTx } from '../../src/db/pool.ts';
import { createOrder } from '../../src/orders.ts';
import { simulatePaid } from '../../src/orderFlow.ts';
import { buildApp } from '../../src/http/app.ts';
import { ensureSeed } from './seed.ts';

const url = process.env.DATABASE_URL;
const pool = url ? createPool(url) : null;
const skip = !url && 'DATABASE_URL not set (run npm run test:db)';
const dir = mkdtempSync(join(tmpdir(), 'digital-'));
const contact = { email: 'dl@example.com', name: 'Dl Buyer', phone: '+96555501234' };
const address = { governorateId: 1, areaId: 1, block: '10', street: 'Baghdad St', recipient: 'Test', phone: '+96555501234' };
const code = async (f: () => Promise<unknown>) => { try { await f(); } catch (e) { return (e as { code?: string }).code ?? 'OTHER'; } return 'NONE'; };
let app: ReturnType<typeof buildApp>;
before(async () => {
  if (!pool) return;
  await ensureSeed(pool);
  writeFileSync(join(dir, 'guide.pdf'), 'PDFDATA');
  app = buildApp({ pool, mailer: { sendLoginCode: async () => {} }, apple: { verify: async () => { throw new Error('no'); } }, config: { cookieSecure: true, allowedOrigins: [], codePepper: 'p', sessionDays: 30, rateLimit: false, trustProxy: false, digitalDir: dir } });
});
after(async () => { await pool?.end(); });
const tx = <T>(f: (db: import('../../src/db/types.ts').Db) => Promise<T>) => withTx(pool!, f);
const viewOf = async (o: { number: string; accessToken: string }) => (await (await app.request(`/orders/${o.number}?token=${o.accessToken}`)).json()).order;

test('a cart of downloads needs no address, has no delivery fee, and finishes when paid', { skip }, async () => {
  const o = await tx(db => createOrder(db, { contact, paymentMethod: 'knet', lines: [{ productId: 5, qty: 1 }], delivery: { method: 'pickup' } }));
  assert.deepEqual([o.total, o.delivery, o.proofRequired], [3.5, 0, false]);
  const row = (await pool!.query('SELECT delivery_method, stage FROM orders WHERE id = $1', [o.orderId])).rows[0];
  assert.deepEqual([row.delivery_method, row.stage], ['digital', 'new']);
  await tx(db => simulatePaid(db, o.orderId));
  assert.equal((await pool!.query('SELECT stage FROM orders WHERE id = $1', [o.orderId])).rows[0].stage, 'delivered');
  const v = await viewOf(o);
  assert.equal(v.downloads.length, 1);
  assert.equal(v.downloads[0].remaining, 2);
  assert.deepEqual(v.flow, ['new', 'delivered']);
});

test('unpaid orders show no link; a link works twice then stops; bad tokens are 404', { skip }, async () => {
  const o = await tx(db => createOrder(db, { contact, paymentMethod: 'knet', lines: [{ productId: 5, qty: 1 }], delivery: { method: 'digital' } }));
  assert.equal((await viewOf(o)).downloads.length, 0);
  await tx(db => simulatePaid(db, o.orderId));
  const link = (await viewOf(o)).downloads[0].url as string;
  const first = await app.request(link);
  assert.equal(first.status, 200);
  assert.equal(await first.text(), 'PDFDATA');
  assert.match(first.headers.get('content-disposition') ?? '', /attachment; filename="print-guide.pdf"/);
  assert.equal((await app.request(link)).status, 200);
  assert.equal((await app.request(link)).status, 410);                                  // limit of 2 reached
  assert.equal((await app.request('/downloads/' + 'a'.repeat(48))).status, 404);
  assert.equal((await app.request('/downloads/..%2F..%2Fetc%2Fpasswd')).status, 404);
});

test('a download link past its expiry is refused', { skip }, async () => {
  const o = await tx(db => createOrder(db, { contact, paymentMethod: 'knet', lines: [{ productId: 5, qty: 1 }], delivery: { method: 'digital' } }));
  await tx(db => simulatePaid(db, o.orderId));
  await pool!.query("UPDATE downloads SET expires_at = now() - interval '1 day' WHERE order_item_id IN (SELECT id FROM order_items WHERE order_id = $1)", [o.orderId]);
  const link = (await viewOf(o)).downloads[0].url as string;
  assert.equal((await app.request(link)).status, 410);
});

test('downloads are bought once, simple products take a quantity, options are refused, mixed carts still need an address', { skip }, async () => {
  assert.equal(await code(() => tx(db => createOrder(db, { contact, paymentMethod: 'knet', lines: [{ productId: 5, qty: 2 }], delivery: { method: 'digital' } }))), 'BAD_QTY');
  const pen = await tx(db => createOrder(db, { contact, paymentMethod: 'knet', lines: [{ productId: 6, qty: 4 }], delivery: { method: 'pickup' } }));
  assert.equal(pen.subtotal, 9);                                                         // 4 pens at 2.250
  assert.equal(await code(() => tx(db => createOrder(db, { contact, paymentMethod: 'knet', lines: [{ productId: 6, qty: 1, options: { x: 'y' } }], delivery: { method: 'pickup' } }))), 'UNKNOWN_OPTION');
  assert.equal(await code(() => tx(db => createOrder(db, { contact, paymentMethod: 'knet', lines: [{ productId: 6, qty: 1 }], delivery: { method: 'digital' } }))), 'BAD_DELIVERY');
  const mixed = await tx(db => createOrder(db, { contact, paymentMethod: 'knet', lines: [{ productId: 5, qty: 1 }, { productId: 1, qty: 100, options: { sides: 's1', finish: 'none' } }], delivery: { method: 'delivery', address } }));
  assert.equal(mixed.delivery, 2);
  assert.equal((await pool!.query('SELECT delivery_method FROM orders WHERE id = $1', [mixed.orderId])).rows[0].delivery_method, 'delivery');
});
