// Test orders: the owner's code places an order without the payment gateway, marked TEST and kept out of accounting (npm run test:db).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createPool } from '../../src/db/pool.ts';
import { buildApp, type AppConfig } from '../../src/http/app.ts';
import { createSettings } from '../../src/settings.ts';
import { createSealer } from '../../src/secrets.ts';
import { deleteOrder } from '../../src/deletion.ts';
import { ensureSeed } from './seed.ts';

const url = process.env.DATABASE_URL;
const pool = url ? createPool(url) : null;
const skip = !url && 'DATABASE_URL not set (run npm run test:db)';
const mailer = { sendLoginCode: async () => undefined };
const apple = { verify: async () => { throw new Error('no'); } };
let app: ReturnType<typeof buildApp>;
let settings: ReturnType<typeof createSettings>;

const address = { governorateId: 1, areaId: 1, block: '10', street: 'Baghdad St', recipient: 'Test', phone: '+96555501234' };
const body = (over: Record<string, unknown> = {}) => ({
  contact: { email: 'tester@example.com', name: 'Tester', phone: '+96555501234' }, paymentMethod: 'knet',
  lines: [{ productId: 1, qty: 100, options: { sides: 's1', finish: 'none' } }], delivery: { method: 'delivery', address }, ...over });
const post = async (path: string, b: unknown) => {
  const r = await app.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
  return { status: r.status, body: await r.json() as any };   // eslint-disable-line @typescript-eslint/no-explicit-any
};

before(async () => {
  if (!pool) return;
  await ensureSeed(pool);
  settings = createSettings(pool, createSealer('test-orders-secret-123'));
  const config: AppConfig = { cookieSecure: true, allowedOrigins: [], codePepper: 'test-pepper', sessionDays: 30, rateLimit: false, trustProxy: false, settings };
  app = buildApp({ pool, mailer, apple, config });
  await pool.query("UPDATE products SET status = 'published' WHERE id = 1");
});
after(async () => { if (pool) { await settings.save('testorders', 1, {}, ['code']); await pool.end(); } });

test('no code saved: test codes do nothing and test orders are refused', { skip }, async () => {
  await settings.save('testorders', 1, {}, ['code']);
  const r = await post('/orders', body({ testCode: 'ANYTHING-123' }));
  assert.equal(r.status, 403);
  assert.equal((await post('/price', { lines: body().lines, couponCode: 'ANYTHING-123' })).status, 422);
});

test('the code is at least 6 characters', { skip }, async () => {
  await assert.rejects(settings.save('testorders', 1, { code: 'abc12' }, []), /6 to 40/);
  assert.deepEqual(await settings.save('testorders', 1, { code: 'pt2026' }, []), ['code']);
});

test('with the code: the cart recognises it, the order is placed paid as a test, marked TEST, and never queued for QuickBooks or Prime Flow', { skip }, async () => {
  await settings.save('testorders', 1, { code: 'Prime-Test-2026' }, []);
  const q = await post('/price', { lines: body().lines, couponCode: 'PRIME-TEST-2026' });   // the cart upper-cases what was typed
  assert.equal(q.status, 200); assert.equal(q.body.testOrder, true); assert.equal(q.body.totals.discount, 0);
  assert.equal((await post('/orders', body({ testCode: 'wrong-code-000' }))).status, 403);
  const r = await post('/orders', body({ testCode: 'PRIME-TEST-2026', couponCode: 'PRIME10', tracking: { consent: true } }));
  assert.equal(r.status, 201); assert.equal(r.body.order.test, true);
  const o = (await pool!.query('SELECT id, is_test, tracking, discount FROM orders WHERE number = $1', [r.body.order.number])).rows[0];
  assert.deepEqual([o.is_test, o.tracking, Number(o.discount)], [true, null, 0]);
  const pay = async () => (await pool!.query('SELECT status, method::text, gateway FROM payments WHERE order_id = $1', [o.id])).rows[0];
  assert.deepEqual(await pay(), { status: 'pending', method: 'other', gateway: 'test' });        // waits for the design files
  const done = `/orders/${r.body.order.number}/test-complete?token=${r.body.order.accessToken}`;
  assert.equal((await post(done, {})).status, 200);
  assert.equal((await post(done, {})).status, 200);                                                // a second tap changes nothing
  assert.deepEqual(await pay(), { status: 'paid', method: 'other', gateway: 'test' });
  const ok = await pool!.query("SELECT 1 FROM orders o JOIN payments p ON p.order_id = o.id AND p.status = 'paid' WHERE o.id = $1 AND NOT o.is_test", [o.id]);
  assert.equal(ok.rowCount, 0);                                                          // the filter both sync queues use
  await deleteOrder(pool!, o.id, { testMode: false });                                    // paid, but a test: the owner can delete it
  assert.equal((await pool!.query('SELECT 1 FROM orders WHERE id = $1', [o.id])).rowCount, 0);
});

test('a normal order with the same body stays a real, unpaid order', { skip }, async () => {
  const r = await post('/orders', body());
  assert.equal(r.status, 201); assert.equal(r.body.order.test, false);
  const o = (await pool!.query("SELECT o.is_test, p.status FROM orders o JOIN payments p ON p.order_id = o.id WHERE o.number = $1", [r.body.order.number])).rows[0];
  assert.deepEqual(o, { is_test: false, status: 'pending' });
  assert.equal((await post(`/orders/${r.body.order.number}/test-complete?token=${r.body.order.accessToken}`, {})).status, 403);   // a real order cannot be "paid" this way
});
