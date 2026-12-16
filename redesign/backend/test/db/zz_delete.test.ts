// Deleting products, orders and customer data (npm run test:db). Named zz_ so it runs last: it removes seeded rows.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createPool, withTx } from '../../src/db/pool.ts';
import { createOrder } from '../../src/orders.ts';
import { simulatePaid } from '../../src/orderFlow.ts';
import { buildApp } from '../../src/http/app.ts';
import { hashPassword } from '../../src/auth/password.ts';
import { ensureSeed } from './seed.ts';

const url = process.env.DATABASE_URL;
const pool = url ? createPool(url) : null;
const skip = !url && 'DATABASE_URL not set (run npm run test:db)';
const address = { governorateId: 1, areaId: 1, block: '10', street: 'Baghdad St', recipient: 'Test', phone: '+96555501234' };
let app: ReturnType<typeof buildApp>, testApp: ReturnType<typeof buildApp>;
const mk = (testMode: boolean) => buildApp({ pool: pool!, mailer: { sendLoginCode: async () => {} }, apple: { verify: async () => { throw new Error('no'); } }, config: { cookieSecure: true, allowedOrigins: [], codePepper: 'p', sessionDays: 30, rateLimit: false, trustProxy: false, testMode } });
before(async () => {
  if (!pool) return;
  await ensureSeed(pool);
  await pool.query('UPDATE staff SET password_hash = $1 WHERE id IN (1, 2)', [await hashPassword('a-long-password')]);
  app = mk(false); testApp = mk(true);
});
after(async () => { await pool?.end(); });
const login = async (a: typeof app, email: string) => (await a.request('/staff/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'a-long-password' }) })).headers.get('set-cookie')!.split(';')[0];
const post = (a: typeof app, cookie: string, path: string, body: unknown) => a.request(path, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });
const del = (a: typeof app, cookie: string, path: string) => a.request(path, { method: 'DELETE', headers: { cookie, 'content-type': 'application/json' } });
const order = (email: string, productId = 1) => withTx(pool!, db => createOrder(db, { contact: { email, name: 'Del Tester', phone: '+96555501234' }, paymentMethod: 'knet', lines: [{ productId, qty: 100 }], delivery: { method: 'delivery', address } }));

test('orders: unpaid ones can be deleted; paid ones only on a test site; employees cannot', { skip }, async () => {
  const owner = await login(app, 'owner@example.com'), worker = await login(app, 'staff@example.com');
  const unpaid = await order('o1@example.com', 1);
  assert.equal((await del(app, worker, `/staff/orders/${unpaid.orderId}`)).status, 403);
  assert.equal((await del(app, owner, `/staff/orders/${unpaid.orderId}`)).status, 200);
  assert.equal((await pool!.query('SELECT 1 FROM orders WHERE id = $1', [unpaid.orderId])).rowCount, 0);
  const paid = await order('o2@example.com', 1);
  await withTx(pool!, db => simulatePaid(db, paid.orderId));
  const blocked = await del(app, owner, `/staff/orders/${paid.orderId}`);
  assert.equal(blocked.status, 409);
  assert.match((await blocked.json()).message, /refund/i);
  const ownerT = await login(testApp, 'owner@example.com');
  assert.equal((await del(testApp, ownerT, `/staff/orders/${paid.orderId}`)).status, 200);
  assert.equal((await del(testApp, ownerT, `/staff/orders/${paid.orderId}`)).status, 404);
});

test('customers: personal data is erased, orders stay without it, open orders block it', { skip }, async () => {
  const owner = await login(app, 'owner@example.com'), worker = await login(app, 'staff@example.com');
  const o = await order('erase-me@example.com', 1);
  assert.equal((await post(app, worker, '/staff/customers/erase', { email: 'erase-me@example.com' })).status, 403);
  assert.equal((await post(app, owner, '/staff/customers/erase', { email: 'erase-me@example.com' })).status, 409);   // still open
  await pool!.query("UPDATE orders SET stage = 'delivered', customer_note = 'secret note' WHERE id = $1", [o.orderId]);
  const r = await post(app, owner, '/staff/customers/erase', { email: 'erase-me@example.com' });
  assert.equal(r.status, 200);
  const row = (await pool!.query('SELECT contact_name, contact_phone, guest_email, address_snapshot, customer_note, total FROM orders WHERE id = $1', [o.orderId])).rows[0];
  assert.deepEqual([row.contact_name, row.contact_phone, row.address_snapshot, row.customer_note], ['Deleted customer', null, null, null]);
  assert.match(row.guest_email, /@erased\.invalid$/);
  assert.ok(Number(row.total) > 0);                                                          // the amount stays for accounting
  assert.equal((await post(app, owner, '/staff/customers/erase', { email: 'erase-me@example.com' })).status, 404);
  const audit = JSON.stringify((await pool!.query("SELECT after FROM audit_log WHERE action = 'customer.delete'")).rows);
  assert.ok(!audit.includes('erase-me'));
});

test('products: owner deletes; past orders keep the name; employees cannot', { skip }, async () => {
  const owner = await login(app, 'owner@example.com'), worker = await login(app, 'staff@example.com');
  const o = await order('p@example.com', 1);
  assert.equal((await post(app, worker, '/staff/products/delete', { ids: [1] })).status, 403);
  const r = await post(app, owner, '/staff/products/delete', { ids: [1] });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).deleted, 1);
  const item = (await pool!.query('SELECT product_id, product_name_en FROM order_items WHERE order_id = $1', [o.orderId])).rows[0];
  assert.equal(item.product_id, null);
  assert.ok(item.product_name_en);
  assert.equal((await post(app, owner, '/staff/products/delete', { ids: [1] })).status, 404);
  assert.equal((await post(app, owner, '/staff/products/delete', { ids: [] })).status, 400);
});
