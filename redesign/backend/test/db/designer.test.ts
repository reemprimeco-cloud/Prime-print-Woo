// Prime Designer: a design is saved by its session, signed callbacks only, and an approved design goes on its order line (npm run test:db).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPool } from '../../src/db/pool.ts';
import { buildApp } from '../../src/http/app.ts';
import { ensureSeed } from './seed.ts';

const url = process.env.DATABASE_URL;
const pool = url ? createPool(url) : null;
const skip = !url && 'DATABASE_URL not set (run npm run test:db)';
const dir = mkdtempSync(join(tmpdir(), 'des-'));
let app: ReturnType<typeof buildApp>;
const SESSION = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d', OTHER = 'ffffffff-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
const json = (method: string, body?: unknown, h: Record<string, string> = {}) => ({ method, headers: { 'content-type': 'application/json', ...h }, body: body === undefined ? undefined : JSON.stringify(body) });
before(async () => {
  if (!pool) return;
  await ensureSeed(pool);
  app = buildApp({ pool, mailer: { sendLoginCode: async () => {} }, apple: { verify: async () => { throw new Error('no'); } }, config: { cookieSecure: true, allowedOrigins: [], codePepper: 'pepper-x', sessionDays: 30, rateLimit: false, trustProxy: false, digitalDir: dir, fileRetentionDays: 90 } });
  await pool.query("UPDATE products SET status = 'published', designer_enabled = true WHERE id = 1");
});
after(async () => { await pool?.end(); });

const design = { mode: 'live', template: 'sticker', sticker: { w_mm: 50, h_mm: 50, shape: 'rectangle' }, canvas_mm: { w: 52, h: 52 }, elements: [] };   // as the editor saves it

test('a design is saved for its session only; an unsigned render callback is refused', { skip }, async () => {
  const saved = await app.request('/designer-api/design', json('POST', { product_id: 1, template: 'sticker', mode: 'live', design_json: design }, { 'x-binder-session': SESSION }));
  assert.equal(saved.status, 200, await saved.clone().text());
  const id = ((await saved.json()) as { design_id: number }).design_id;
  assert.equal((await app.request(`/designer-api/design/${id}`, { headers: { 'x-binder-session': SESSION } })).status, 200);
  assert.equal((await app.request(`/designer-api/design/${id}`, { headers: { 'x-binder-session': OTHER } })).status, 404);   // someone else's design
  assert.equal((await app.request(`/designer-api/design/${id}/finalize`, json('POST', {}, { 'x-binder-session': SESSION }))).status, 503);   // no print service set up
  const cb = await app.request('/designer-api/render-callback', json('POST', { design_id: id, job_id: 'x', status: 'ready' }, { 'x-binder-signature': 'sha256=' + '0'.repeat(64) }));
  assert.equal(cb.status, 401);
});

test('an approved design goes on its order line; drafts, other sessions and other products are refused', { skip }, async () => {
  const id = (await pool!.query<{ id: number }>("INSERT INTO designs (product_id, session_token, template, mode, design_json) VALUES (1, $1, 'sticker', 'live', $2) RETURNING id", [SESSION, design])).rows[0].id;
  const ord = await (await app.request('/orders', json('POST', { contact: { email: 'des@example.com', name: 'Des', phone: '+96555501299' }, paymentMethod: 'knet', lines: [{ productId: 1, qty: 100, options: { sides: 's1', finish: 'none' } }], delivery: { method: 'pickup' } }))).json() as { order: { number: string; accessToken: string; orderId: number } };
  const item = (await pool!.query('SELECT id FROM order_items WHERE order_id = $1', [ord.order.orderId])).rows[0].id;
  const at = `/orders/${ord.order.number}/items/${item}/design?token=${ord.order.accessToken}`;
  assert.equal((await app.request(at, json('POST', { designId: id, session: SESSION }))).status, 409);   // still a draft
  const key = `designs/${id}/print-${id}.pdf`;
  mkdirSync(join(dir, 'designs', String(id)), { recursive: true }); writeFileSync(join(dir, key), '%PDF-1.7 test');
  await pool!.query("UPDATE designs SET status = 'ready', print_key = $2, proof_key = $2 WHERE id = $1", [id, key]);
  assert.equal((await app.request(at, json('POST', { designId: id, session: OTHER }))).status, 404);    // not the designer's session
  assert.equal((await app.request(`/orders/${ord.order.number}/items/${item}/design?token=wrong`, json('POST', { designId: id, session: SESSION }))).status, 404);   // not the buyer
  const other = (await pool!.query<{ id: number }>("INSERT INTO designs (product_id, session_token, template, mode, design_json, status, print_key) VALUES (2, $1, 'sticker', 'live', $2, 'ready', $3) RETURNING id", [SESSION, design, key])).rows[0].id;
  assert.equal((await app.request(at, json('POST', { designId: other, session: SESSION }))).status, 409);   // another product's design
  const ok = await app.request(at, json('POST', { designId: id, session: SESSION }));
  assert.equal(ok.status, 200, await ok.clone().text());
  const f = (await pool!.query("SELECT storage_key, original_name FROM order_files WHERE order_item_id = $1", [item])).rows;
  assert.deepEqual(f.map(r => [r.storage_key, r.original_name]), [[key, `design-${id}-print.pdf`]]);
  assert.equal((await pool!.query('SELECT artwork_kind::text AS k FROM order_items WHERE id = $1', [item])).rows[0].k, 'designer');
});
