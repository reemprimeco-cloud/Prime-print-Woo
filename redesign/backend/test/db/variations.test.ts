// The back office saves a product's choices (each size its own price and specs) and its link; the old link still finds it (npm run test:db).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
  app = buildApp({ pool, mailer: { sendLoginCode: async () => {} }, apple: { verify: async () => { throw new Error('no'); } }, config: { cookieSecure: true, allowedOrigins: [], codePepper: 'p', sessionDays: 30, rateLimit: false, trustProxy: false, digitalDir: mkdtempSync(join(tmpdir(), 'var-')) } });
});
after(async () => { await pool?.end(); });
const login = async () => (await app.request('/staff/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'owner@example.com', password: 'a-long-password' }) })).headers.get('set-cookie')!.split(';')[0];
const post = (cookie: string, path: string, body: unknown) => app.request(path, { method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });

test('an agenda with two sizes, each with its own price and specs; the link moves to 2027 and the old one still works', { skip }, async () => {
  const owner = await login();
  const made = await (await post(owner, '/staff/products', { name: 'Private agenda 2024', kind: 'simple' })).json() as { id: number; slug: string };
  assert.equal((await post(owner, `/staff/products/${made.id}/details`, { kind: 'variable', tiers: [[1, 5], [10, 40]] })).status, 200);   // a simple product becomes variable, with its quantity tiers
  assert.equal((await pool!.query('SELECT count(*)::int AS n FROM price_tiers WHERE product_id = $1', [made.id])).rows[0].n, 2);
  const opts = await post(owner, `/staff/products/${made.id}/options`, { groups: [
    { label: { en: 'Size', ar: 'المقاس' }, values: [
      { label: { en: 'A5', ar: 'A5' }, isDefault: true, tiers: [[1, 6], [10, 50]], details: { en: '160 pages\nHard cover', ar: '160 صفحة\nغلاف مقوّى' } },
      { label: { en: 'A4', ar: 'A4' }, tiers: [[1, 9], [10, 80]] },
    ] },
    { label: { en: 'Cover', ar: 'الغلاف' }, values: [{ label: { en: 'Soft', ar: 'عادي' } }, { label: { en: 'Leather', ar: 'جلد' }, mult: 1.5 }] },
  ] });
  assert.equal(opts.status, 200, await opts.clone().text());
  assert.deepEqual(((await opts.json()) as { groups: unknown }).groups, [{ key: 'size', values: ['a5', 'a4'] }, { key: 'cover', values: ['soft', 'leather'] }]);
  // only one option may set its own prices
  assert.equal((await post(owner, `/staff/products/${made.id}/options`, { groups: [{ label: { en: 'Size', ar: '' }, values: [{ label: { en: 'A5', ar: '' }, tiers: [[1, 6]] }] }, { label: { en: 'Cover', ar: '' }, values: [{ label: { en: 'Soft', ar: '' }, tiers: [[1, 6]] }] }] })).status, 409);

  await pool!.query("UPDATE products SET status = 'published' WHERE id = $1", [made.id]);
  const price = await (await app.request('/price', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lines: [{ productId: made.id, qty: 10, options: { size: 'a4', cover: 'leather' } }] }) })).json() as { lines?: { total: number }[]; subtotal?: number };
  assert.equal(price.lines?.[0]?.total ?? price.subtotal, 120);

  const slug = await post(owner, `/staff/products/${made.id}/slug`, { slug: 'Private Agenda 2027' });
  assert.deepEqual(await slug.json(), { ok: true, slug: 'private-agenda-2027', oldSlugs: [made.slug] });
  assert.equal((await post(owner, '/staff/products/1/slug', { slug: 'private-agenda-2027' })).status, 409);   // taken
  const pub = await (await app.request('/products')).json() as { products: { id: number; slug: string; oldSlugs?: string[]; fromPrice: number; options: { key: string; label: { ar: string }; values: { key: string; details?: { ar: string }; tiers?: { qty: number; price: number }[] }[] }[] }[] };
  const p = pub.products.find(x => x.id === made.id)!;
  assert.equal(p.slug, 'private-agenda-2027'); assert.deepEqual(p.oldSlugs, [made.slug]); assert.equal(p.fromPrice, 6);   // the cheapest size, not the unused base
  assert.equal(p.options[0].values[0].details?.ar, '160 صفحة\nغلاف مقوّى');
  assert.deepEqual(p.options[0].values[1].tiers, [{ qty: 1, price: 9 }, { qty: 10, price: 80 }]);
  const old = await app.request(`/product/${made.slug}/`);
  assert.equal(old.status, 301); assert.equal(old.headers.get('location'), '/product/private-agenda-2027/');
});

test('a sale is saved with the product, shown to customers with the normal prices, and charged; impossible sales are refused', { skip }, async () => {
  const owner = await login();
  const day = (n: number) => new Date(Date.now() + 3 * 3600_000 + n * 864e5).toISOString().slice(0, 10);
  const made = await (await post(owner, '/staff/products', { name: 'Sale item', kind: 'simple' })).json() as { id: number; slug: string };
  const save = (sale: unknown, more = {}) => post(owner, `/staff/products/${made.id}/details`, { sale, ...more });
  assert.equal((await save({ kind: 'fixed', value: 6.8, endsOn: day(30) }, { tiers: [[1, 8.5]] })).status, 200);
  await pool!.query("UPDATE products SET status = 'published' WHERE id = $1", [made.id]);
  const shown = async () => ((await (await app.request('/products')).json()) as { products: { id: number; sale: unknown; tiers: { price: number }[] }[] }).products.find(p => p.id === made.id)!;
  assert.deepEqual([(await shown()).sale, (await shown()).tiers[0].price], [{ kind: 'fixed', value: 6.8, endsOn: day(30) }, 8.5]);
  const charge = async () => ((await (await app.request('/price', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lines: [{ productId: made.id, qty: 2 }] }) })).json()) as { totals: { subtotal: number } }).totals.subtotal;
  assert.equal(await charge(), 13.6);
  assert.match(await (await app.request('/feeds/meta-catalog.csv')).text().then(t => t), /./);
  for (const bad of [{ kind: 'fixed', value: 8.5, endsOn: null }, { kind: 'percent', value: 96, endsOn: null }, { kind: 'percent', value: 20, endsOn: '2027-02-31' }, { kind: 'percent', value: 0, endsOn: null }]) assert.ok((await save(bad)).status >= 400);
  await pool!.query("UPDATE products SET sale_ends_on = $2 WHERE id = $1", [made.id, day(-1)]);
  assert.deepEqual([(await shown()).sale, await charge()], [null, 17]);                                      // ended: back to normal by itself
  assert.equal((await save({ kind: 'percent', value: 20, endsOn: null }, { kind: 'variable', tiers: [[1, 5], [10, 40]] })).status, 200);
  assert.ok((await save({ kind: 'fixed', value: 3, endsOn: null })).status >= 400);                           // several prices: percentage only
  assert.equal((await save(null)).status, 200);
  assert.equal((await shown()).sale, null);
  await pool!.query("UPDATE products SET status = 'archived' WHERE id = $1", [made.id]);
});
