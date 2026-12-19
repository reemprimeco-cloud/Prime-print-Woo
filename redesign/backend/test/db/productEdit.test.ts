// The admin product page saves texts, details and table prices; calculator products keep their formula (npm run test:db).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createPool } from '../../src/db/pool.ts';
import { buildApp } from '../../src/http/app.ts';
import { hashPassword } from '../../src/auth/password.ts';
import { ensureSeed } from './seed.ts';

const url = process.env.DATABASE_URL;
const pool = url ? createPool(url) : null;
const skip = !url && 'DATABASE_URL not set (run npm run test:db)';
let app: ReturnType<typeof buildApp>;
before(async () => {
  if (!pool) return;
  await ensureSeed(pool);
  await pool.query('UPDATE staff SET password_hash = $1 WHERE id IN (1, 2)', [await hashPassword('a-long-password')]);
  app = buildApp({ pool, mailer: { sendLoginCode: async () => {} }, apple: { verify: async () => { throw new Error('no'); } }, config: { cookieSecure: true, allowedOrigins: [], codePepper: 'p', sessionDays: 30, rateLimit: false, trustProxy: false } });
});
after(async () => { await pool?.end(); });
const post = (cookie: string, path: string, body: unknown) => app.request(path, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });
const login = async (email: string) => { const r = await app.request('/staff/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'a-long-password' }) }); return r.status === 200 ? r.headers.get('set-cookie')!.split(';')[0] : ''; };

test('the owner saves texts, details and quantity prices; employees cannot; bad input is refused', { skip }, async () => {
  const owner = await login('owner@example.com'), worker = await login('staff@example.com');
  const before = (await pool!.query('SELECT turnaround_days, requires_proof, in_stock FROM products WHERE id = 1')).rows[0];
  assert.equal((await post(worker, '/staff/products/1/details', { turnaround: 9 })).status, 403);
  assert.equal((await post(owner, '/staff/products/1/texts', { name: { en: 'Cards', ar: 'بطاقات' }, short: { en: 'Short', ar: '' }, description: { en: 'Line one\r\n\r\n- a point', ar: 'وصف' } })).status, 200);
  const t = (await pool!.query('SELECT name_en, name_ar, short_ar, description_en, description_ar FROM products WHERE id = 1')).rows[0];
  assert.deepEqual([t.name_en, t.name_ar, t.short_ar, t.description_en, t.description_ar], ['Cards', 'بطاقات', null, 'Line one\n\n- a point', 'وصف']);
  const r = await post(owner, '/staff/products/1/details', { turnaround: 5, proof: !before.requires_proof, inStock: false, tags: ['b', 'a', 'a'], tiers: [[500, 12.5], [100, 4.25]] });
  assert.equal(r.status, 200); assert.equal((await r.json()).prices, 'saved');
  const d = (await pool!.query('SELECT turnaround_days, requires_proof, in_stock, tags FROM products WHERE id = 1')).rows[0];
  assert.deepEqual([d.turnaround_days, d.requires_proof, d.in_stock, d.tags], [5, !before.requires_proof, false, ['a', 'b']]);
  assert.deepEqual((await pool!.query('SELECT qty, base_price FROM price_tiers WHERE product_id = 1 ORDER BY qty')).rows.map(x => [x.qty, Number(x.base_price)]), [[100, 4.25], [500, 12.5]]);
  assert.equal((await post(owner, '/staff/products/1/details', { tiers: [[100, 1], [100, 2]] })).status, 409);   // same quantity twice
  assert.equal((await post(owner, '/staff/products/1/details', { category: 'no-such-category' })).status, 404);
  assert.equal((await post(owner, '/staff/products/1/details', { tiers: [[100, -1]] })).status, 400);
  await pool!.query('UPDATE products SET in_stock = true, turnaround_days = $1, requires_proof = $2 WHERE id = 1', [before.turnaround_days, before.requires_proof]);
});

test('a calculator product keeps its formula when the page is saved', { skip }, async () => {
  const owner = await login('owner@example.com');
  const r = await post(owner, '/staff/products/3/details', { turnaround: 2, tiers: [[1, 99]] });
  assert.equal((await r.json()).prices, 'calculator');
  assert.equal((await pool!.query('SELECT count(*)::int AS n FROM price_tiers WHERE product_id = 3 AND base_price = 99')).rows[0].n, 0);
});
