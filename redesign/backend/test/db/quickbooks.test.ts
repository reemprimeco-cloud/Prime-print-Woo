// Paid orders reach QuickBooks as sales receipts, once, with retries (QuickBooks replaced by a fake; npm run test:db).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createPool, withTx } from '../../src/db/pool.ts';
import { createOrder } from '../../src/orders.ts';
import { createSealer } from '../../src/secrets.ts';
import { createSettings } from '../../src/settings.ts';
import { runSync, qbStatus } from '../../src/quickbooks.ts';
import { ensureSeed } from './seed.ts';

const url = process.env.DATABASE_URL;
const pool = url ? createPool(url) : null;
const skip = !url && 'DATABASE_URL not set (run npm run test:db)';
const contact = { email: 'qb@example.com', name: 'QB Buyer', phone: '+96555501234' };
const address = { governorateId: 1, areaId: 1, block: '10', street: 'Baghdad St', recipient: 'Test', phone: '+96555501234' };

const posted: { path: string; body: any }[] = [];
const remote = { failReceipt: false, existingReceipt: false };
const fakeFetch = (async (u: string, i: { method?: string; body?: string } = {}) => {
  const reply = (j: unknown, status = 200) => ({ ok: status < 300, status, json: async () => j });
  if (u.includes('oauth.platform.intuit.com')) return reply({ access_token: 'at', refresh_token: 'rt-new', expires_in: 3600 });
  const path = new URL(u).pathname.split('/').pop()!;
  if (path === 'query') { const sql = new URL(u).searchParams.get('query')!; return reply({ QueryResponse: sql.includes('SalesReceipt') && remote.existingReceipt ? { SalesReceipt: [{ Id: '900' }] } : {} }); }
  if (i.method === 'POST') {
    const body = JSON.parse(i.body!); posted.push({ path, body });
    if (path === 'customer') return reply({ Customer: { Id: '55' } });
    if (path === 'salesreceipt') return remote.failReceipt ? reply({ Fault: { Error: [{ Message: 'Business Validation Error', Detail: 'bad item', code: '6000' }] } }, 400) : reply({ SalesReceipt: { Id: '321' } });
  }
  return reply({}, 404);
}) as unknown as typeof fetch;

let settings: ReturnType<typeof createSettings>;
before(async () => {
  if (!pool) return;
  await ensureSeed(pool);
  settings = createSettings(pool, createSealer('a-server-secret-for-tests'));
  await settings.save('quickbooks', 1, { environment: 'sandbox', client_id: 'cid', client_secret: 'csec', item_id: '12', sync_from: '2020-01-01' }, []);
  await settings.putInternal('quickbooks', 'realm_id', '123456789');
  await settings.putInternal('quickbooks', 'refresh_token', 'rt-old');
  await pool.query("INSERT INTO quickbooks_sync (order_id, status) SELECT id, 'synced' FROM orders ON CONFLICT DO NOTHING");   // orders from the other test files are not part of this one
});
after(async () => { await pool?.end(); });
const paidOrder = async () => {
  const o = await withTx(pool!, db => createOrder(db, { contact, paymentMethod: 'knet', lines: [{ productId: 1, qty: 100 }], delivery: { method: 'delivery', address } } as never));
  await pool!.query("UPDATE payments SET status = 'paid', paid_at = now(), gateway = 'upayments', gateway_ref = $2 WHERE order_id = $1", [o.orderId, 'trk-' + o.orderId]);
  return o;
};

test('a paid order becomes one sales receipt, stored once, and the rotated refresh token is saved', { skip }, async () => {
  const o = await paidOrder();
  const d = { pool: pool!, settings, fetch: fakeFetch };
  const r = await runSync(d, { limit: 100 });
  assert.equal(r.failed, 0); assert.ok(r.synced >= 1);
  const row = (await pool!.query('SELECT status, receipt_id FROM quickbooks_sync WHERE order_id = $1', [o.orderId])).rows[0];
  assert.deepEqual([row.status, row.receipt_id], ['synced', '321']);
  const receipt = posted.filter(p => p.path === 'salesreceipt').at(-1)!.body;
  assert.equal(receipt.DocNumber, o.number);
  assert.match(receipt.PrivateNote, /^paid via Upayments/);
  assert.equal((await settings.values('quickbooks')).refresh_token, 'rt-new');
  const before = posted.length; await runSync(d, { limit: 100 });   // nothing new to send
  assert.equal(posted.length, before);
});

test('a failure is kept, shown, and retried; a receipt already in QuickBooks is linked, not duplicated', { skip }, async () => {
  const d = { pool: pool!, settings, fetch: fakeFetch };
  const o = await paidOrder();
  remote.failReceipt = true;
  const r = await runSync(d, { limit: 100 });
  assert.ok(r.failed >= 1);
  const row = (await pool!.query('SELECT status, attempts, last_error FROM quickbooks_sync WHERE order_id = $1', [o.orderId])).rows[0];
  assert.deepEqual([row.status, row.attempts], ['failed', 1]); assert.match(row.last_error, /Business Validation/);
  assert.ok((await qbStatus(d)).errors.some(e => e.number === o.number));
  remote.failReceipt = false; remote.existingReceipt = true;
  const posts = posted.filter(p => p.path === 'salesreceipt').length;
  await runSync(d, { retryFailed: true, limit: 100 });
  assert.equal((await pool!.query('SELECT receipt_id FROM quickbooks_sync WHERE order_id = $1', [o.orderId])).rows[0].receipt_id, '900');
  assert.equal(posted.filter(p => p.path === 'salesreceipt').length, posts);   // linked to the existing receipt
});

test('nothing is sent while QuickBooks is not connected', { skip }, async () => {
  await settings.putInternal('quickbooks', 'refresh_token', null);
  assert.equal((await runSync({ pool: pool!, settings, fetch: fakeFetch })).skipped, 'not_connected');
});
