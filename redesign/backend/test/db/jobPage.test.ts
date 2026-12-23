// The job page: a signed link the team opens from WhatsApp, with the products, choices, the customer's files and no customer details (npm run test:db).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPool } from '../../src/db/pool.ts';
import { buildApp } from '../../src/http/app.ts';
import { hashPassword } from '../../src/auth/password.ts';
import { ensureSeed } from './seed.ts';

const url = process.env.DATABASE_URL;
const pool = url ? createPool(url) : null;
const skip = !url && 'DATABASE_URL not set (run npm run test:db)';
const dir = mkdtempSync(join(tmpdir(), 'job-'));
let app: ReturnType<typeof buildApp>;
before(async () => {
  if (!pool) return;
  await ensureSeed(pool);
  await pool.query('UPDATE staff SET password_hash = $1 WHERE id IN (1, 2)', [await hashPassword('a-long-password')]);
  app = buildApp({ pool, mailer: { sendLoginCode: async () => {} }, apple: { verify: async () => { throw new Error('no'); } }, config: { cookieSecure: true, allowedOrigins: [], codePepper: 'pepper-job', sessionDays: 30, rateLimit: false, trustProxy: false, digitalDir: dir } });
  await pool.query("UPDATE products SET status = 'published' WHERE id = 1");
});
after(async () => { await pool?.end(); });
const json = (body: unknown, cookie = '') => ({ method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });

test('job page: staff make the link; it shows the job and its files, never the customer; forged or other-order links fail', { skip }, async () => {
  const ord = await (await app.request('/orders', json({ contact: { email: 'secret-customer@example.com', name: 'Hidden Name', phone: '+96555512345' }, paymentMethod: 'knet', lines: [{ productId: 1, qty: 100, options: { sides: 's1', finish: 'none' } }], delivery: { method: 'pickup' } }))).json() as { order: { number: string; orderId: number } };
  const item = (await pool!.query('SELECT id FROM order_items WHERE order_id = $1', [ord.order.orderId])).rows[0].id;
  mkdirSync(join(dir, 'orders', String(ord.order.orderId)), { recursive: true }); writeFileSync(join(dir, 'orders', String(ord.order.orderId), 'logo.pdf'), '%PDF-1.4 test');
  const fid = (await pool!.query("INSERT INTO order_files (order_item_id, storage_key, original_name, bytes, expires_at) VALUES ($1, $2, 'Logo final.pdf', 13, now() + interval '30 days') RETURNING id", [item, `orders/${ord.order.orderId}/logo.pdf`])).rows[0].id;

  assert.equal((await app.request(`/staff/orders/${ord.order.orderId}/job-link`, json({}))).status, 401);
  const cookie = (await app.request('/staff/login', json({ email: 'staff@example.com', password: 'a-long-password' }))).headers.get('set-cookie')!.split(';')[0];
  const { path } = await (await app.request(`/staff/orders/${ord.order.orderId}/job-link`, json({}, cookie))).json() as { path: string };
  assert.match(path, /^\/job\/\d+\/\d+\/[\w-]+$/);

  const page = await app.request(path);
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.ok(html.includes(ord.order.number) && html.includes('Logo final.pdf') && html.includes(`${path}/file/${fid}`));
  assert.ok(!/secret-customer|Hidden Name|55512345|KWD/.test(html));   // no customer details, no prices
  assert.equal(page.headers.get('x-robots-tag'), 'noindex, nofollow');

  assert.equal((await app.request(`${path}/file/${fid}`)).status, 200);
  assert.equal((await app.request(path.replace(/[\w-]+$/, 'forged-signature-xxxxxxxxxxxxxxxxxxxxxxxxxxx'))).status, 403);
  const other = (await pool!.query('SELECT f.id FROM order_files f JOIN order_items i ON i.id = f.order_item_id WHERE i.order_id <> $1 LIMIT 1', [ord.order.orderId])).rows[0]?.id;
  if (other) assert.equal((await app.request(`${path}/file/${other}`)).status, 404);   // the link opens only its own order's files
  const expired = path.replace(/\/(\d+)\//, (_m, _e) => '/1000/');
  assert.equal((await app.request(expired)).status, 403);
});

test('invoices of the ticked orders: staff only, one PDF, unknown orders refused', { skip }, async () => {
  const ids: number[] = [];
  for (const n of ['One', 'Two']) ids.push(((await (await app.request('/orders', json({ contact: { email: 'inv@example.com', name: n, phone: '+96555512345' }, paymentMethod: 'knet', lines: [{ productId: 1, qty: 100, options: { sides: 's1', finish: 'none' } }], delivery: { method: 'pickup' } }))).json()) as { order: { orderId: number } }).order.orderId);
  assert.equal((await app.request('/staff/orders/invoices', json({ ids }))).status, 401);
  const cookie = (await app.request('/staff/login', json({ email: 'staff@example.com', password: 'a-long-password' }))).headers.get('set-cookie')!.split(';')[0];
  const r = await app.request('/staff/orders/invoices', json({ ids }, cookie));
  assert.equal(r.status, 200, r.status === 200 ? '' : await r.text()); assert.equal(r.headers.get('content-type'), 'application/pdf');
  assert.equal(Buffer.from(await r.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
  assert.equal((await app.request('/staff/orders/invoices', json({ ids: [...ids, 99999999] }, cookie))).status, 404);
  assert.ok((await app.request('/staff/orders/invoices', json({ ids: [] }, cookie))).status >= 400);
});

test('a product that takes no customer file is never shown as missing one: back office, job page, customer page', { skip }, async () => {
  const ord = (await (await app.request('/orders', json({ contact: { email: 'ready@example.com', name: 'Ready', phone: '+96555512345' }, paymentMethod: 'knet', lines: [{ productId: 1, qty: 100, options: { sides: 's1', finish: 'none' } }], delivery: { method: 'pickup' } }))).json() as { order: { number: string; orderId: number; accessToken: string } }).order;
  await pool!.query("UPDATE payments SET status = 'paid', paid_at = now() WHERE order_id = $1", [ord.orderId]);   // the board only carries paid orders
  const cookie = (await app.request('/staff/login', json({ email: 'staff@example.com', password: 'a-long-password' }))).headers.get('set-cookie')!.split(';')[0];
  const { path } = await (await app.request(`/staff/orders/${ord.orderId}/job-link`, json({}, cookie))).json() as { path: string };
  const seen = async () => {
    const { staffBoard } = await import('../../src/staffViews.ts');
    const board = (await staffBoard(pool!, 200)).orders.find(o => o.id === ord.orderId)!.items[0].artwork;
    const mine = (await (await app.request(`/orders/${ord.number}?token=${ord.accessToken}`)).json() as { order: { items: { artwork: string; canUpload: boolean }[] } }).order.items[0];
    return [board, mine.artwork, mine.canUpload, /File not received yet/.test(await (await app.request(path)).text())];
  };
  const set = (sql: string) => pool!.query(`UPDATE products SET ${sql} WHERE id = 1`);
  const before = (await pool!.query('SELECT upload_enabled u, later_enabled l, designer_enabled d, ready_made r FROM products WHERE id = 1')).rows[0];
  try {
    await set('upload_enabled = true, later_enabled = true, designer_enabled = false, ready_made = false');
    assert.deepEqual(await seen(), ['later', 'later', true, true]);          // takes a file, and it has not come yet
    await set('upload_enabled = false, later_enabled = false');
    assert.deepEqual(await seen(), ['none', 'none', false, false]);          // every design switch is off
    await set('upload_enabled = true, later_enabled = true, ready_made = true');
    assert.deepEqual(await seen(), ['none', 'none', false, false]);          // ready-made
  } finally { await pool!.query('UPDATE products SET upload_enabled = $1, later_enabled = $2, designer_enabled = $3, ready_made = $4 WHERE id = 1', [before.u, before.l, before.d, before.r]); }
});
