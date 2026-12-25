// Customer reviews: asked for once, a day after the order is completed; saved as pending; public only after the owner's approval and with consent.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createPool, withTx } from '../../src/db/pool.ts';
import { buildApp } from '../../src/http/app.ts';
import { createOrder } from '../../src/orders.ts';
import { advance, simulatePaid } from '../../src/orderFlow.ts';
import { createSealer } from '../../src/secrets.ts';
import { createSettings } from '../../src/settings.ts';
import { createMailer } from '../../src/mail/mailer.ts';
import { eraseCustomer } from '../../src/deletion.ts';
import { hashPassword } from '../../src/auth/password.ts';
import { ensureSeed } from './seed.ts';

const url = process.env.DATABASE_URL, pool = url ? createPool(url) : null, skip = !url && 'DATABASE_URL not set (run npm run test:db)';
const sent: { to: string[]; subject: string; html: string; text: string }[] = []; let refuse = false;
const fetchImpl = async (_u: string, i: { body: string }) => { if (!refuse) sent.push(JSON.parse(i.body)); return refuse ? { ok: false, status: 500, json: async () => ({ message: 'down' }) } : { ok: true, status: 200, json: async () => ({ id: 'r1' }) }; };
const settings = pool ? createSettings(pool, createSealer('review-test-secret-1')) : null!;
const mail = pool ? createMailer({ settings, siteUrl: 'https://shop.test', pool, fetchImpl: fetchImpl as never }) : null!;
const app = pool ? buildApp({ pool, mailer: { sendLoginCode: async () => {} }, apple: { verify: async () => { throw new Error('no'); } }, config: { cookieSecure: false, allowedOrigins: [], codePepper: 'x'.repeat(32), sessionDays: 30, rateLimit: false, testMode: true } as never }) : null!;
const json = (method: string, body: unknown, headers = {}) => ({ method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
const asReviews = async (path: string, init?: RequestInit) => { const r = await app.request(path, init); return { status: r.status, body: await r.json() as any, cache: r.headers.get('cache-control') }; };   // eslint-disable-line @typescript-eslint/no-explicit-any
let cookie = '', employee = '', owner = 0, slug = '';
const pass = 'review-test-pass-123';

const login = async (mailTo: string) => { const r = await app.request('/staff/login', json('POST', { email: mailTo, password: pass })); assert.equal(r.status, 200); return r.headers.get('set-cookie')!.split(';')[0]; };
before(async () => {
  if (!pool) return; await ensureSeed(pool);
  const h = await hashPassword(pass);
  owner = (await pool.query("INSERT INTO staff (id, name, email, role, password_hash) VALUES (9401, 'Rv Owner', 'rv-owner@example.com', 'owner', $1) RETURNING id", [h])).rows[0].id;
  await pool.query("INSERT INTO staff (id, name, email, role, password_hash) VALUES (9402, 'Rv Staff', 'rv-staff@example.com', 'employee', $1)", [h]);
  cookie = await login('rv-owner@example.com'); employee = await login('rv-staff@example.com');
  slug = (await pool.query('SELECT slug_en FROM products WHERE id = 1')).rows[0].slug_en;
  await settings.save('resend', owner, { api_key: 're_test_key_9999', from: 'Prime Printing <sales@primekw.net>' }, []);
  await pool.query("UPDATE notifications SET status = 'sent' WHERE status = 'queued'");
});
after(async () => { if (pool) { await pool.query("DELETE FROM review_requests"); await pool.query("DELETE FROM integration_settings WHERE key = 'resend'").catch(() => undefined); await pool.end(); } });

let n = 0;
/** A paid order that is marked completed; `aged`: a day has passed. */
async function completed(aged = true, isTest = false) {
  const email = `rv${++n}@example.com`;
  const o = await withTx(pool!, db => createOrder(db, { contact: { email, name: 'Sara <b> Al-Mutairi', phone: '+96555501234' }, paymentMethod: 'knet', lines: [{ productId: 1, qty: 100 }], delivery: { method: 'pickup' } }));
  await withTx(pool!, db => simulatePaid(db, o.orderId));
  await pool!.query("UPDATE notifications SET status = 'sent' WHERE status = 'queued'");
  await pool!.query("UPDATE orders SET stage = 'production', is_test = $2 WHERE id = $1", [o.orderId, isTest]);
  await withTx(pool!, db => advance(db, { kind: 'staff', id: owner, role: 'owner' }, o.orderId, { expectedStage: 'production' }));
  if (aged) await pool!.query("UPDATE notifications SET created_at = now() - interval '25 hours' WHERE order_id = $1 AND template = 'order_completed'", [o.orderId]);
  return { ...o, email };
}
const linkOf = (m: { text: string }) => /#\/review\/([A-Za-z0-9_-]+)/.exec(m.text)![1];
const form = (t: string) => asReviews('/api/reviews/form', { headers: { 'x-review-token': t } });
const submit = (token: string, more = {}) => asReviews('/api/reviews/submit', json('POST', { token, rating: 4, tags: ['print_quality', 'nope'], comment: ' Great <script> ', displayName: 'Sara M.', consent: true, website: '', ...more }));
const act = (id: string, body: unknown, c = cookie) => asReviews(`/api/admin/reviews/${id}`, json('PATCH', body, { cookie: c }));
const queue = async (s = 'pending') => (await asReviews(`/api/admin/reviews?status=${s}`, { headers: { cookie } })).body;

test('one email per order, a day after it is completed, with a link that is kept only as a hash', { skip }, async () => {
  const o = await completed(false); sent.length = 0;
  assert.deepEqual(await mail.flush(), { sent: 0, failed: 0 });                    // not yet
  await pool!.query("UPDATE notifications SET created_at = now() - interval '25 hours' WHERE order_id = $1", [o.orderId]);
  refuse = true; assert.deepEqual(await mail.flush(), { sent: 0, failed: 1 }); refuse = false;
  assert.equal((await pool!.query('SELECT 1 FROM review_requests WHERE order_id = $1', [String(o.orderId)])).rowCount, 0);   // a failed email leaves nothing behind
  await pool!.query("UPDATE notifications SET status = 'queued', error = NULL WHERE order_id = $1 AND template = 'order_completed'", [o.orderId]);
  assert.deepEqual(await mail.flush(), { sent: 1, failed: 0 }); assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].to, [o.email]); assert.ok(sent[0].subject.includes(o.number) && !sent[0].html.includes('<b>') && sent[0].html.includes('?rating=4'));
  const token = linkOf(sent[0]), row = JSON.stringify((await pool!.query('SELECT * FROM review_requests WHERE order_id = $1', [String(o.orderId)])).rows[0]);
  assert.ok(!row.includes(token));
  await pool!.query("INSERT INTO notifications (order_id, channel, template, language, created_at) VALUES ($1, 'email', 'order_completed', 'en', now() - interval '2 days')", [o.orderId]);
  assert.deepEqual(await mail.flush(), { sent: 0, failed: 0 }); assert.equal(sent.length, 1);   // completed again: silence
});

test('the link works once; the review waits for the owner; approval, featuring, editing and rejection', { skip }, async () => {
  const o = await completed(); sent.length = 0; await mail.flush(); const token = linkOf(sent[0]);
  const f = await form(token); assert.equal(f.status, 200); assert.equal(f.cache, 'no-store');
  assert.deepEqual([f.body.orderNumber, f.body.firstName, f.body.suggestedName, f.body.products[0].slug], [o.number, 'Sara', 'Sara M.', slug]);
  assert.equal((await form('made-up-token-made-up-token')).status, 404); assert.equal((await form('')).status, 404);
  assert.equal((await submit(token, { website: 'http://bot' })).status, 200); assert.equal((await form(token)).status, 200);   // the bot's answer was not kept
  assert.equal((await submit(token, { rating: 6 })).status, 400); assert.equal((await submit(token, { displayName: ' ' })).status, 400); assert.equal((await submit(token, { comment: 'x'.repeat(11_000) })).status, 400);
  const two = await Promise.all([submit(token), submit(token)]); assert.deepEqual(two.map(x => x.status).sort(), [200, 409]);
  assert.equal((await form(token)).status, 409);
  const pub = async (q = '') => (await asReviews(`/api/reviews/public${q}`)).body;
  assert.equal((await pub()).summary.count, 0);
  const r = (await queue()).items[0]; assert.deepEqual([r.orderNumber, r.rating, r.tags, r.commentOriginal, r.status], [o.number, 4, ['print_quality'], 'Great <script>', 'pending']);
  assert.equal((await asReviews('/api/admin/reviews')).status, 401); assert.equal((await asReviews('/api/admin/reviews', { headers: { cookie: employee } })).status, 403);
  assert.equal((await act(r.id, { action: 'approve' }, employee)).status, 403); assert.equal((await act(r.id, { action: 'feature', featured: true })).status, 404);   // not published yet
  assert.equal((await act(r.id, { action: 'approve' })).status, 200); assert.equal((await act(r.id, { action: 'feature', featured: true })).status, 200);
  assert.equal((await act(r.id, { action: 'edit', commentPublic: 'Great', displayName: 'Sara' })).status, 200);
  const p = await pub(`?product=${slug}&featured=1&rating=4`); assert.equal(p.items.length, 1); assert.deepEqual([p.items[0].comment, p.items[0].displayName, p.summary.average], ['Great', 'Sara', 4]);
  assert.ok(![o.number, o.email, 'Mutairi', 'orderId', 'order_id', '55501234'].some(x => JSON.stringify(p).includes(x)));   // nobody is identified
  assert.equal((await pub('?product=no-such-product')).summary.count, 0); assert.equal((await queue('approved')).items[0].commentOriginal, 'Great <script>');
  await pool!.query("UPDATE products SET slug_en = 'rv-renamed', old_slugs = ARRAY[$1] WHERE id = 1", [slug]);
  try { assert.equal((await pub('?product=rv-renamed')).summary.count, 1); } finally { await pool!.query("UPDATE products SET slug_en = $1, old_slugs = '{}' WHERE id = 1", [slug]); }
  assert.equal((await act(r.id, { action: 'reject', rejectReason: 'x' })).status, 200); assert.equal((await pub()).summary.count, 0);
  assert.equal((await act('not-an-id', { action: 'approve' })).status, 400);
});

test('without consent, or from a test order, a review is never published; expired links; a deleted customer takes the review along', { skip }, async () => {
  const get = async (isTest = false) => { const o = await completed(true, isTest); sent.length = 0; await mail.flush(); return { o, token: linkOf(sent[0]) }; };
  const a = await get(); assert.equal((await submit(a.token, { consent: false })).status, 200);
  let r = (await queue()).items.find((x: { orderNumber: string }) => x.orderNumber === a.o.number); assert.equal((await act(r.id, { action: 'approve' })).status, 409);
  await assert.rejects(() => pool!.query("UPDATE reviews SET status = 'approved' WHERE id = $1", [r.id]));   // the database refuses too
  const t = await get(true); await submit(t.token); r = (await queue()).items.find((x: { orderNumber: string }) => x.orderNumber === t.o.number); assert.equal(r.isTest, true); assert.equal((await act(r.id, { action: 'approve' })).status, 409);
  const e = await get(); await pool!.query("UPDATE review_requests SET expires_at = now() - interval '1 minute' WHERE order_id = $1", [String(e.o.orderId)]);
  assert.equal((await form(e.token)).status, 410); assert.equal((await submit(e.token)).status, 409);
  await eraseCustomer(pool!, a.o.email, {}); assert.equal((await pool!.query('SELECT 1 FROM reviews WHERE order_id = $1', [String(a.o.orderId)])).rowCount, 0);
});

test('the orders board: due 48 working hours after the payment, nothing while a file is missing, and when the review email went out', { skip }, async () => {
  const { staffBoard } = await import('../../src/staffViews.ts');
  const o = await completed(); sent.length = 0; await mail.flush();
  const card = async () => (await staffBoard(pool!, 300)).orders.find(x => x.id === o.orderId)!;
  await pool!.query("UPDATE payments SET paid_at = '2026-12-23T11:00Z' WHERE order_id = $1", [o.orderId]);   // Wednesday 14:00 in Kuwait
  await pool!.query("UPDATE order_items SET artwork_kind = 'uploaded' WHERE order_id = $1", [o.orderId]);
  let c = await card(); assert.equal(c.promisedAt?.toISOString(), '2026-12-26T11:00:00.000Z'); assert.ok(c.reviewSentAt && c.completedAt);
  await pool!.query("UPDATE order_items SET artwork_kind = 'later' WHERE order_id = $1", [o.orderId]);
  c = await card(); assert.equal(c.promisedAt, null);
});

test('the owner corrects a name, phone or address on one order; the board shows it and the payment numbers', { skip }, async () => {
  const { staffBoard } = await import('../../src/staffViews.ts');
  const address = { governorateId: 1, areaId: 1, block: '10', street: 'Bagdad', house: '5', recipient: 'Sra', phone: '+96555501234', lat: 29.3, lng: 47.9 };
  const make = () => withTx(pool!, db => createOrder(db, { contact: { email: 'fix@example.com', name: 'Sra', phone: '+96555501234' }, paymentMethod: 'knet', lines: [{ productId: 1, qty: 100 }], delivery: { method: 'delivery', address } }));
  const a = await make(), b = await make();
  for (const o of [a, b]) await withTx(pool!, db => simulatePaid(db, o.orderId));
  await pool!.query(`UPDATE payments SET raw_webhook = '{"tran_id":"635825010117425","track_id":"trk1"}' WHERE order_id = $1`, [a.orderId]);
  const edit = (body: unknown, c = cookie) => asReviews(`/staff/orders/${a.orderId}/contact`, json('POST', body, { cookie: c }));
  const to = { governorateId: 1, areaId: 1, block: '١٢', street: 'Baghdad St', house: '5', floor: '2', keepPin: true };
  assert.equal((await edit({ name: 'Sara', phone: '55509999' }, employee)).status, 403);
  assert.equal((await edit({ name: 'Sara', phone: '1234' })).status, 422); assert.equal((await edit({ name: 'Sara', phone: '55509999', address: { ...to, areaId: 999999 } })).status, 422);
  const r = await edit({ name: 'Sara', phone: '5550 9999', address: to }); assert.deepEqual([r.status, r.body], [200, { changed: ['name', 'phone', 'address'], atPrimeFlow: false }]);
  assert.deepEqual((await edit({ name: 'Sara', phone: '+96555509999', address: to })).body.changed, []);
  const board = (await staffBoard(pool!, 300)).orders, x = board.find(o => o.id === a.orderId)!, y = board.find(o => o.id === b.orderId)!, ad = x.address as Record<string, unknown>;
  assert.deepEqual([x.contact.name, x.contact.phone, ad.block, ad.street, ad.floor, ad.recipient, ad.phone, !!ad.location], ['Sara', '+96555509999', '12', 'Baghdad St', '2', 'Sara', '+96555509999', true]);
  assert.deepEqual([x.payment!.tranId, x.payment!.trackId, y.contact.name], ['635825010117425', 'trk1', 'Sra']);   // the other order is not touched
  await edit({ name: 'Sara', phone: '55509999', address: { ...to, keepPin: false } });
  const e = (await pool!.query("SELECT address_snapshot ? 'location' AS pin, (SELECT string_agg(note, '|' ORDER BY id) FROM order_events WHERE order_id = o.id AND kind = 'contact_edited') AS log, total FROM orders o WHERE id = $1", [a.orderId])).rows[0];
  assert.equal(e.pin, false); assert.equal(e.log, 'Customer details corrected: name, phone, address|Customer details corrected: address'); assert.equal(Number(e.total), a.total);
});

test('product Arabic: a missing one is shown as missing, the review state is saved, and translating needs the key and the owner', { skip }, async () => {
  const read = async () => (await pool!.query('SELECT name_en, name_ar, short_en, short_ar, description_en, description_ar, ar_status FROM products WHERE id = 1')).rows[0], was = await read();
  const save = (nameAr: string, arStatus?: string) => asReviews('/staff/products/1/texts', json('POST', { name: { en: was.name_en, ar: nameAr }, short: { en: '', ar: '' }, description: { en: '', ar: '' }, ...(arStatus ? { arStatus } : {}) }, { cookie }));
  assert.equal((await save('', 'reviewed')).status, 200); assert.equal((await read()).name_ar, null); assert.equal((await read()).ar_status, 'reviewed');
  assert.equal((await asReviews('/staff/products', { headers: { cookie } })).body.products.find((p: { id: number }) => p.id === 1).name.ar, '');   // the editor must not take the English for Arabic
  assert.equal((await save('بطاقات')).status, 200); assert.equal((await read()).ar_status, 'reviewed'); assert.equal((await save('x', 'bogus')).status, 400);
  const body = { name: 'Box', short: '', description: '', labels: [] };
  assert.equal((await asReviews('/staff/translate', json('POST', body))).status, 401);
  const r = await asReviews('/staff/translate', json('POST', body, { cookie })); assert.equal(r.status, 503); assert.equal(r.body.error, 'NOT_SET');
  await pool!.query('UPDATE products SET name_ar = $1, short_en = $2, short_ar = $3, description_en = $4, description_ar = $5, ar_status = $6 WHERE id = 1', [was.name_ar, was.short_en, was.short_ar, was.description_en, was.description_ar, was.ar_status]);
});

test('the owner sets how many pieces are in a pack; the store gets it and other settings stay', { skip }, async () => {
  const cfg = async () => (await pool!.query('SELECT pricing_config FROM products WHERE id = 1')).rows[0].pricing_config, was = await cfg();
  const set = (pack: unknown) => asReviews('/staff/products/1/details', json('POST', { pack }, { cookie }));
  const shown = async () => (await asReviews('/products')).body.products.find((p: { id: number }) => p.id === 1).pack;
  assert.equal((await set(4)).status, 200); assert.deepEqual(await cfg(), { ...was, pack: 4 }); assert.equal(await shown(), 4);
  for (const bad of [1, 0, 2.5, '4', 10_001]) assert.equal((await set(bad)).status, 400);
  assert.equal((await asReviews('/staff/products/1/details', json('POST', { pack: 12, packUnit: 'set' }, { cookie }))).status, 200); assert.deepEqual(await cfg(), { ...was, pack: 12, packUnit: 'set' });
  assert.equal((await asReviews('/products')).body.products.find((p: { id: number }) => p.id === 1).packUnit, 'set');
  assert.equal((await asReviews('/staff/products/1/details', json('POST', { packUnit: 'box' }, { cookie }))).status, 400);
  assert.equal((await asReviews('/staff/products/1/details', json('POST', { packUnit: 'cup', packIn: 'carton' }, { cookie }))).status, 200); assert.deepEqual(await cfg(), { ...was, pack: 12, packUnit: 'cup', packIn: 'carton' });
  assert.equal((await asReviews('/staff/products/1/details', json('POST', { packUnit: null, packIn: null }, { cookie }))).status, 200);
  // the admin's Save sends both settings together
  assert.equal((await asReviews('/staff/products/1/details', json('POST', { readyOn: '2027-01-03', pack: 6 }, { cookie }))).status, 200); assert.deepEqual(await cfg(), { ...was, readyOn: '2027-01-03', pack: 6 });
  assert.equal((await asReviews('/staff/products/1/details', json('POST', { readyOn: null, pack: 6 }, { cookie }))).status, 200); assert.deepEqual(await cfg(), { ...was, pack: 6 });
  assert.equal((await set(null)).status, 200); assert.deepEqual(await cfg(), was); assert.equal(await shown(), undefined);
});

test('a pre-order counts down to its ready day; the owner sets and clears it without touching the other settings', { skip }, async () => {
  const { staffBoard } = await import('../../src/staffViews.ts');
  const o = await completed(); await pool!.query("UPDATE payments SET paid_at = '2026-12-22T07:00Z' WHERE order_id = $1", [o.orderId]);
  await pool!.query("UPDATE order_items SET artwork_kind = 'uploaded' WHERE order_id = $1", [o.orderId]);
  const cfg = async () => (await pool!.query('SELECT pricing_config FROM products WHERE id = 1')).rows[0].pricing_config, was = await cfg();
  const set = (readyOn: unknown) => asReviews('/staff/products/1/details', json('POST', { readyOn }, { cookie }));
  const due = async () => (await staffBoard(pool!, 300)).orders.find(x => x.id === o.orderId)!.promisedAt!.toISOString();
  assert.equal(await due(), '2026-12-24T07:00:00.000Z');
  assert.equal((await set('2027-01-03')).status, 200); assert.equal(await due(), '2027-01-03T15:00:00.000Z'); assert.deepEqual(await cfg(), { ...was, readyOn: '2027-01-03' });
  assert.equal((await asReviews('/products')).body.products.find((p: { id: number }) => p.id === 1).readyOn, '2027-01-03');
  assert.equal((await set('2027-02-31')).status, 400);
  assert.equal((await set(null)).status, 200); assert.deepEqual(await cfg(), was);
});
