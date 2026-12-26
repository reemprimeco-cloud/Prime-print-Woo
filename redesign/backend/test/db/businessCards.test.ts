// Business cards: prices per side, lamination and quantity, and the approved faces on the shop's 33 x 23 cm sheet (npm run test:db).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { createPool } from '../../src/db/pool.ts';
import { buildApp } from '../../src/http/app.ts';
import { localStore } from '../../src/storage.ts';
import { facesOf, flatLayout, type Faces } from '../../src/print/faces.ts';
import { publicProducts } from '../../src/serialize.ts';
import { ensureSeed } from './seed.ts';

const url = process.env.DATABASE_URL, pool = url ? createPool(url) : null, skip = !url && 'DATABASE_URL not set';
const store = localStore(mkdtempSync(join(tmpdir(), 'bc-')));
let app: ReturnType<typeof buildApp>, product = 0;
const faces: Faces = { size: 'size', sizes: { '9x5': { w: 90, h: 50 }, '8.5x4.5': { w: 85, h: 45 } }, turn: 'layout', tall: 'tall', print: 'print', both: ['both', 'both-matt'] };
const PRICES = { one: [6.75, 11.5, 19.5], 'one-matt': [9, 15.75, 26.75], both: [9.5, 17, 28.75], 'both-matt': [14, 22, 43.5] }, QTY = [250, 500, 1000];
const json = (method: string, body?: unknown) => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
before(async () => {
  if (!pool) return;
  await ensureSeed(pool);
  await pool.query("SELECT setval('products_id_seq', greatest((SELECT max(id) FROM products), 1)), setval('option_groups_id_seq', 50000), setval('option_values_id_seq', 50000)");   // clear of the ids the seed gives itself and starts again from
  product = Number((await pool.query("INSERT INTO products (slug_en, name_en, kind, status, pricing_model, pricing_config) VALUES ('bc-test', 'Business Cards', 'variable', 'published', 'tiered', $1) RETURNING id", [JSON.stringify({ faces })])).rows[0].id);
  for (let i = 0; i < 3; i++) await pool.query('INSERT INTO price_tiers (product_id, qty, base_price) VALUES ($1,$2,$3)', [product, QTY[i], PRICES.one[i]]);
  const group = async (key: string, values: [string, unknown][]) => { const g = (await pool.query('INSERT INTO option_groups (product_id, key, label_en, label_ar) VALUES ($1,$2,$2,$2) RETURNING id', [product, key])).rows[0].id; for (let i = 0; i < values.length; i++) await pool.query('INSERT INTO option_values (group_id, key, label_en, label_ar, is_default, position, price_tiers) VALUES ($1,$2,$2,$2,$3,$4,$5)', [g, values[i][0], i === 0, i, values[i][1] ? JSON.stringify(values[i][1]) : null]); };
  await group('size', [['9x5', null], ['8.5x4.5', null]]); await group('layout', [['wide', null], ['tall', null]]);
  await group('print', Object.entries(PRICES).map(([k, p]) => [k, p.map((v, i) => [QTY[i], v])]));
  app = buildApp({ pool, mailer: { sendLoginCode: async () => {} }, apple: { verify: async () => { throw new Error('no'); } }, config: { cookieSecure: true, allowedOrigins: [], codePepper: 'p'.repeat(32), sessionDays: 30, rateLimit: false, trustProxy: false, testMode: true, orderFileStore: store, orderFileDays: 15 } as never });
});
after(async () => { if (pool) { await pool.query("UPDATE products SET status = 'archived' WHERE id = $1", [product]); await pool.end(); } });

test('every price on the list, the same for both sizes and directions', { skip }, async () => {
  for (const [print, list] of Object.entries(PRICES)) for (let i = 0; i < 3; i++) for (const size of ['9x5', '8.5x4.5']) for (const layout of ['wide', 'tall']) {
    const r = await (await app.request('/price', json('POST', { lines: [{ productId: product, qty: QTY[i], options: { size, layout, print } }], delivery: 'pickup' }))).json() as { totals: { total: number } };
    assert.equal(r.totals.total, list[i], `${print} ${QTY[i]} ${size}`);
  }
  assert.equal(((await (await app.request('/price', json('POST', { lines: [{ productId: product, qty: 300 }], delivery: 'pickup' }))).json()) as { totals: unknown }).totals, null);   // only the three quantities
  assert.equal((await publicProducts(pool!, { slug: 'bc-test' }))[0].fromPrice, 6.75);
});
test('12 cards of either size on a 33 x 23 sheet, lying down or upright: 21, 42 and 84 sheets', () => {
  for (const [w, h] of [[90, 50], [50, 90], [85, 45], [45, 85]]) for (const [q, sheets] of [[250, 21], [500, 42], [1000, 84]]) { const l = flatLayout({ w, h, bleed: 1.5 }, q)!; assert.deepEqual([l.perSheet, l.sheets], [12, sheets], `${w}x${h} ${q}`); assert.ok(l.x >= 5 && l.y >= 5); }
});
test('the choices give the size, the direction and the sides; an unknown choice gives no preview', () => {
  assert.deepEqual(facesOf(faces, { size: '9x5', layout: 'wide', print: 'one' }), { w: 90, h: 50, both: false });
  assert.deepEqual(facesOf(faces, { size: '8.5x4.5', layout: 'tall', print: 'both-matt' }), { w: 45, h: 85, both: true });
  for (const bad of [{ size: 'constructor', print: 'one' }, { size: 'a4', print: 'one' }, { size: '9x5' }, null]) assert.equal(facesOf(faces, bad), null);
});
test('both approved faces become one print PDF and a proof, with no cut file', { skip }, async () => {
  const face = { x: 0, y: 0, w: 90, h: 50, bg: '#f6dfe3' };
  const r = await app.request('/orders', json('POST', { contact: { email: 'bc@example.com', name: 'BC', phone: '+96555501234' }, paymentMethod: 'knet', delivery: { method: 'pickup' },
    lines: [{ productId: product, qty: 250, options: { size: '9x5', layout: 'wide', print: 'both-matt' }, artwork: 'uploaded', design: { front: face, back: { ...face, bg: '#224488' }, approved: true } }] }));
  assert.equal(r.status, 201, await r.clone().text());
  const o = (await r.json() as { order: { number: string; accessToken: string; total: number; items: { id: number }[] } }).order, item = o.items[0].id; assert.equal(o.total, 14);
  const pic = (c: string, t: string) => sharp({ create: { width: 1200, height: 667, channels: 3, background: c } }).composite([{ input: Buffer.from(`<svg width="1200" height="667"><text x="80" y="380" font-size="180" fill="#10254a" font-family="sans-serif">${t}</text></svg>`) }]).png().toBuffer();
  for (const side of ['front', 'back']) {
    const body = await pic(side === 'front' ? '#f6dfe3' : '#99bbee', side.toUpperCase()), p = await (await app.request('/uploads/prepare', json('POST', { fileName: `${side}.png`, size: body.length }))).json() as { key: string; token: string; upload: { url: string; headers: Record<string, string> } };
    await app.request(p.upload.url, { method: 'PUT', headers: p.upload.headers, body: new Uint8Array(body) });
    assert.equal((await app.request(`/orders/${o.number}/items/${item}/files/attach?token=${o.accessToken}`, json('POST', { key: p.key, token: p.token, fileName: `${side}.png`, side }))).status, 200);
  }
  const f = (await pool!.query("SELECT kind, original_name, storage_key, meta FROM order_files WHERE order_item_id = $1 AND kind <> 'artwork' ORDER BY id", [item])).rows;
  assert.deepEqual(f.map(x => x.kind), ['print_pdf', 'proof']); assert.equal(f[0].original_name, `${o.number}_${item}_card-90x50mm_250.pdf`);
  assert.deepEqual([f[0].meta.sheet, f[0].meta.sheets, f[0].meta.perSheet, f[0].meta.sides, f[0].meta.approved], ['33 × 23', 21, 12, 2, true]);
  const pdf = (await store.read(f[0].storage_key, 1e9))!; assert.match(pdf.toString('latin1'), /\/Count 2/); assert.match(pdf.toString('latin1'), /MediaBox \[0 0 651\.969 935\.433\]/);
  if (process.env.KEEP) { writeFileSync(join(process.env.KEEP, 'bc.pdf'), pdf); writeFileSync(join(process.env.KEEP, 'bc-proof.png'), (await store.read(f[1].storage_key, 1e9))!); }
});
