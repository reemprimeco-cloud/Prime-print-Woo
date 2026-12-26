import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import type { Hono } from 'hono';
import { buildApp, type AppConfig } from '../../src/http/app.ts';
import { cancelOrder, markPaid, type Actor } from '../../src/orderFlow.ts';
import { publicProducts } from '../../src/serialize.ts';
import { ensureSeed } from './seed.ts';
import { withTx } from '../../src/db/pool.ts';

const url = process.env.DATABASE_URL, skip = url ? false : 'set DATABASE_URL';
const pool = url ? new pg.Pool({ connectionString: url, max: 6 }) : null;
if (pool) { pg.types.setTypeParser(1700, Number); pg.types.setTypeParser(20, Number); }
const owner: Actor = { kind: 'staff', id: 1, role: 'owner' } as Actor;
let app: Hono, pid = 0;
const post = async (path: string, b: unknown) => { const r = await app.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json() as any }; };   // eslint-disable-line @typescript-eslint/no-explicit-any
const order = (...qtys: number[]) => post('/orders', { contact: { email: 'stock@example.com', name: 'Buyer', phone: '+96555501234' }, paymentMethod: 'knet', lines: qtys.map(qty => ({ productId: pid, qty })), delivery: { method: 'pickup' } });
const left = async () => (await pool!.query('SELECT stock_qty FROM products WHERE id = $1', [pid])).rows[0].stock_qty as number | null;
const set = (n: number | null) => pool!.query('UPDATE products SET stock_qty = $2 WHERE id = $1', [pid, n]);
const pay = (id: number) => withTx(pool!, db => markPaid(db, owner, id, 'cash'));

before(async () => {
  if (!pool) return;
  await ensureSeed(pool);
  app = buildApp({ pool, mailer: { sendLoginCode: async () => {} }, apple: { verify: async () => { throw new Error('no'); } }, config: { cookieSecure: false, allowedOrigins: [], codePepper: 'x'.repeat(32), sessionDays: 30, rateLimit: false, trustProxy: false } as unknown as AppConfig });
  pid = Number((await pool.query("INSERT INTO products (slug_en, name_en, kind, status, pricing_model) VALUES ('stock-test', 'Planner', 'simple', 'published', 'tiered') RETURNING id")).rows[0].id);
  await pool.query('INSERT INTO price_tiers (product_id, qty, base_price) VALUES ($1, 1, 12)', [pid]);
});
after(async () => { if (pool) { await pool.query("UPDATE products SET status = 'archived' WHERE id = $1", [pid]); await pool.end(); } });

test('a product whose stock is not counted sells as before', { skip }, async () => {
  await set(null); const o = await order(500); assert.equal(o.status, 201); await pay(o.body.order.orderId); assert.equal(await left(), null);
});
test('no more than what is left can be ordered, all lines together; placing an order holds nothing, paying takes it, cancelling gives it back', { skip }, async () => {
  await set(3);
  const no = await order(2, 2); assert.equal(no.status, 422); assert.equal(no.body.error, 'OUT_OF_STOCK'); assert.equal(no.body.message, 'Only 3 left'); assert.equal(no.body.field, String(pid));
  const price = await post('/price', { lines: [{ productId: pid, qty: 4 }] }); assert.equal(price.status, 422); assert.equal(price.body.error, 'OUT_OF_STOCK');
  const o = await order(1, 1); assert.equal(o.status, 201); assert.equal(await left(), 3);
  await pay(o.body.order.orderId); assert.equal(await left(), 1);
  await withTx(pool!, db => cancelOrder(db, owner, o.body.order.orderId, 'test')); assert.equal(await left(), 3);
  assert.deepEqual((await pool!.query('SELECT stock_taken FROM order_items WHERE order_id = $1', [o.body.order.orderId])).rows.map(r => r.stock_taken), [0, 0]);
  const unpaid = await order(1); await withTx(pool!, db => cancelOrder(db, owner, unpaid.body.order.orderId, 'test')); assert.equal(await left(), 3);   // it had taken nothing
});
test('two people pay for the last one: the count stops at 0, the order says so, and cancelling gives back only what was taken', { skip }, async () => {
  await set(1); const a = await order(1), b = await order(1);
  await Promise.all([pay(a.body.order.orderId), pay(b.body.order.orderId)]); assert.equal(await left(), 0);
  const notes = (await pool!.query("SELECT order_id, note FROM order_events WHERE kind = 'stock_short' AND order_id = ANY($1)", [[a.body.order.orderId, b.body.order.orderId]])).rows; assert.equal(notes.length, 1); assert.match(notes[0].note, /only 0 were left/);
  await withTx(pool!, db => cancelOrder(db, owner, Number(notes[0].order_id), 'sold out')); assert.equal(await left(), 0);
});
test('at 0 it is sold out in the store and cannot be ordered; it sells again when more arrive', { skip }, async () => {
  await set(0); const shown = async () => (await publicProducts(pool!, { slug: 'stock-test' }))[0];
  assert.deepEqual([(await shown()).inStock, (await shown()).stockQty], [false, 0]); assert.equal((await order(1)).body.error, 'PRODUCT_UNAVAILABLE');
  await set(8); assert.deepEqual([(await shown()).inStock, (await shown()).stockQty], [true, 8]); assert.equal((await order(1)).status, 201);
});
test('a test order takes nothing', { skip }, async () => {
  await set(5); const o = await order(2); await pool!.query('UPDATE orders SET is_test = true WHERE id = $1', [o.body.order.orderId]); await pay(o.body.order.orderId); assert.equal(await left(), 5);
});
