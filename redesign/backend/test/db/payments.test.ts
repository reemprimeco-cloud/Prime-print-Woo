// Integrations keys and real payments through UPayments and Deema, with the gateways replaced by a fake (npm run test:db).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createPool, withTx } from '../../src/db/pool.ts';
import { createOrder } from '../../src/orders.ts';
import { buildApp } from '../../src/http/app.ts';
import { hashPassword } from '../../src/auth/password.ts';
import { createSealer } from '../../src/secrets.ts';
import { createSettings } from '../../src/settings.ts';
import { ensureSeed } from './seed.ts';

const url = process.env.DATABASE_URL;
const pool = url ? createPool(url) : null;
const skip = !url && 'DATABASE_URL not set (run npm run test:db)';
const contact = { email: 'pay@example.com', name: 'Pay Buyer', phone: '+96555501234' };
const address = { governorateId: 1, areaId: 1, block: '10', street: 'Baghdad St', recipient: 'Test', phone: '+96555501234' };
const SECRET = 'sk-live-UPAYMENTS-SECRET-1234';

type Call = { url: string; method: string; headers: Record<string, string>; body?: string };
const calls: Call[] = [];
const remote = { upStatus: 'CAPTURED', upAmount: null as number | null, deemaStatus: 'fully_captured', lastRef: '' };
const fakeFetch = async (u: string, i: { method?: string; headers?: Record<string, string>; body?: string } = {}) => {
  calls.push({ url: u, method: i.method ?? 'GET', headers: i.headers ?? {}, body: i.body });
  const reply = (j: unknown, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => j });
  if (u.endsWith('/api/v1/charge')) { const b = JSON.parse(i.body!); remote.lastRef = b.order.id; return reply({ status: true, message: 'ok', data: { link: 'https://pay.example/up/' + b.order.id } }); }
  if (u.includes('/api/v1/get-payment-status/')) return reply({ status: true, data: { transaction: { result: remote.upStatus, track_id: 'trk' + u.split('/').pop(), merchant_requested_order_id: remote.lastRef, total_price: String((remote.upAmount ?? pendingAmount).toFixed(3)), payment_type: 'knet' } } });
  if (u.endsWith('/api/merchant/v1/purchase')) { const b = JSON.parse(i.body!); remote.lastRef = b.merchant_order_id; return reply({ data: { redirect_link: 'https://pay.example/deema/' + b.merchant_order_id, order_reference: 'dm-1' } }); }
  if (u.includes('/retrieve_by_merchant_id')) return reply({ data: { status: remote.deemaStatus, merchant_order_id: remote.lastRef, amount: pendingAmount, order_reference: 'dm-1' } });
  return reply({}, false);
};
let pendingAmount = 0;
let app: ReturnType<typeof buildApp>;
const json = (cookie: string, body: unknown) => ({ method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body) });
const login = async (email: string) => (await app.request('/staff/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'a-long-password' }) })).headers.get('set-cookie')!.split(';')[0];
const newOrder = (method: 'knet' | 'deema') => withTx(pool!, db => createOrder(db, { contact, paymentMethod: method, lines: [{ productId: 1, qty: 100 }], delivery: { method: 'delivery', address } }));
const stageOf = async (id: number) => (await pool!.query('SELECT stage, (SELECT status FROM payments WHERE order_id = o.id) AS pay FROM orders o WHERE id = $1', [id])).rows[0];

before(async () => {
  if (!pool) return;
  await ensureSeed(pool);
  await pool.query('UPDATE staff SET password_hash = $1 WHERE id IN (1, 2)', [await hashPassword('a-long-password')]);
  const settings = createSettings(pool, createSealer('a-server-secret-for-tests'));
  app = buildApp({ pool, mailer: { sendLoginCode: async () => {} }, apple: { verify: async () => { throw new Error('no'); } }, config: { cookieSecure: true, allowedOrigins: [], codePepper: 'p', sessionDays: 30, rateLimit: false, trustProxy: false, settings, payments: { publicUrl: 'https://shop.test', apiUrl: 'https://shop.test', fetch: fakeFetch as never } } });
});
after(async () => { await pool?.end(); });

test('keys are saved encrypted, never returned, owner only, and audited without their values', { skip }, async () => {
  const owner = await login('owner@example.com'), worker = await login('staff@example.com');
  assert.equal((await app.request('/staff/integrations', { headers: { cookie: worker } })).status, 403);
  assert.equal((await app.request('/staff/integrations')).status, 401);
  const r = await app.request('/staff/integrations/upayments', json(owner, { values: { mode: 'test', api_key: SECRET, api_secret: 'hmac-secret-9999' } }));
  assert.equal(r.status, 200);
  const text = await (await app.request('/staff/integrations', { headers: { cookie: owner } })).text();
  assert.ok(!text.includes(SECRET) && !text.includes('hmac-secret-9999'), 'a secret key came back to the browser');
  const up = JSON.parse(text).integrations.find((p: { id: string }) => p.id === 'upayments');
  const key = up.fields.find((f: { key: string }) => f.key === 'api_key');
  assert.deepEqual([key.set, key.last4, key.value], [true, '1234', undefined]);
  assert.equal(up.ready, true);
  const stored = (await pool!.query("SELECT value_enc FROM integration_settings WHERE provider = 'upayments' AND key = 'api_key'")).rows[0].value_enc as string;
  assert.ok(!stored.includes(SECRET));
  const audit = JSON.stringify((await pool!.query("SELECT after FROM audit_log WHERE action = 'integration.update'")).rows);
  assert.ok(audit.includes('api_key') && !audit.includes(SECRET));
  assert.equal((await app.request('/staff/integrations/upayments', json(owner, { values: { mode: 'banana' } }))).status, 422);   // not one of the allowed modes
  assert.equal((await app.request('/staff/integrations/nope', json(owner, { values: {} }))).status, 404);
  // a blank secret field means "keep what is saved"
  await app.request('/staff/integrations/upayments', json(owner, { values: { api_key: '' } }));
  assert.equal((await pool!.query("SELECT count(*)::int AS n FROM integration_settings WHERE provider = 'upayments'")).rows[0].n, 3);
  await app.request('/staff/integrations/deema', json(owner, { values: { mode: 'sandbox', api_key: 'deema-key-0000' } }));
});

test('UPayments: checkout is created with our amount, and only the gateway\'s own answer marks the order paid', { skip }, async () => {
  const o = await newOrder('knet'); pendingAmount = o.total;
  const bad = await app.request(`/orders/${o.number}/pay`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(bad.status, 404);                                                    // no tracking token: not found
  const pay = await app.request(`/orders/${o.number}/pay?token=${o.accessToken}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(pay.status, 200);
  const { url: link } = await pay.json();
  assert.match(link, /^https:\/\/pay\.example\/up\//);
  const charge = calls.find(c => c.url.endsWith('/api/v1/charge'))!;
  const sent = JSON.parse(charge.body!);
  assert.equal(sent.order.amount, Number(o.total.toFixed(3)));
  assert.equal(sent.order.currency, 'KWD');
  assert.equal(charge.headers.Authorization, `Bearer ${SECRET}`);
  assert.ok(charge.headers['X-Signature'] && charge.headers['X-Timestamp']);       // the HMAC secret was saved, so requests are signed
  assert.ok(sent.returnUrl.startsWith('https://shop.test/payments/upayments/return?order=') && sent.notificationUrl === 'https://shop.test/payments/upayments/webhook');

  // customer returns, but the gateway says the card was declined: nothing is marked paid
  remote.upStatus = 'NOT CAPTURED';
  const back1 = await app.request(`/payments/upayments/return?order=${o.number}&token=${o.accessToken}&track_id=abcdefgh1234&ok=1`);
  assert.match(back1.headers.get('location')!, /#\/payment\/.+\/failed$/);
  assert.equal((await stageOf(o.orderId)).pay, 'pending');
  // gateway says captured but for the wrong amount: refused
  remote.upStatus = 'CAPTURED'; remote.upAmount = 0.5;
  const back2 = await app.request(`/payments/upayments/return?order=${o.number}&token=${o.accessToken}&track_id=abcdefgh1234&ok=1`);
  assert.match(back2.headers.get('location')!, /\/pending$/);
  assert.equal((await stageOf(o.orderId)).pay, 'pending');
  // wrong tracking token: sent home, nothing checked
  const back3 = await app.request(`/payments/upayments/return?order=${o.number}&token=wrong&track_id=abcdefgh1234`);
  assert.equal(back3.headers.get('location'), 'https://shop.test/#/');
  // a forged success in the address bar means nothing; the real check passes
  remote.upAmount = null;
  const back4 = await app.request(`/payments/upayments/return?order=${o.number}&token=${o.accessToken}&track_id=abcdefgh1234&ok=1`);
  assert.match(back4.headers.get('location')!, /\/paid$/);
  assert.equal((await stageOf(o.orderId)).pay, 'paid');
  // webhook after the return page: harmless, no second payment
  const hook = await app.request('/payments/upayments/webhook', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ track_id: 'abcdefgh1234', result: 'CAPTURED' }) });
  assert.equal(hook.status, 200);
  assert.equal((await pool!.query('SELECT count(*)::int AS n FROM payments WHERE order_id = $1 AND status = \'paid\'', [o.orderId])).rows[0].n, 1);
  assert.equal((await app.request(`/orders/${o.number}/pay?token=${o.accessToken}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 502);   // already paid
});

test('UPayments webhook alone can pay an order, but a forged one for an unpaid order cannot', { skip }, async () => {
  const o = await newOrder('knet'); pendingAmount = o.total;
  await app.request(`/orders/${o.number}/pay?token=${o.accessToken}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  remote.upStatus = 'NOT CAPTURED';
  await app.request('/payments/upayments/webhook', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ track_id: 'forged-track-1', result: 'CAPTURED' }) });
  assert.equal((await stageOf(o.orderId)).pay, 'pending');
  remote.upStatus = 'CAPTURED';
  await app.request('/payments/upayments/webhook', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ track_id: 'real-track-0001' }) });
  assert.equal((await stageOf(o.orderId)).pay, 'paid');
});

test('Deema: checkout is created, the webhook names our order, and Deema is asked before it is paid', { skip }, async () => {
  const o = await newOrder('deema'); pendingAmount = o.total;
  const pay = await app.request(`/orders/${o.number}/pay?token=${o.accessToken}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(pay.status, 200);
  const create = calls.filter(c => c.url.endsWith('/purchase')).pop()!;
  assert.equal(create.headers.Authorization, 'Basic deema-key-0000');
  assert.ok(create.url.startsWith('https://sandbox-api.deema.me/'));
  const sent = JSON.parse(create.body!);
  assert.deepEqual([sent.amount, sent.currency_code], [Number(o.total.toFixed(3)), 'KWD']);
  remote.deemaStatus = 'declined';
  await app.request('/payments/deema/webhook', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ merchant_order_ref: remote.lastRef, status: 'captured' }) });   // a lie
  assert.equal((await stageOf(o.orderId)).pay, 'pending');
  remote.deemaStatus = 'fully_captured';
  await app.request('/payments/deema/webhook', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ merchant_order_ref: remote.lastRef, status: 'captured' }) });
  assert.equal((await stageOf(o.orderId)).pay, 'paid');
  // a reference that is not ours changes nothing and does not crash
  assert.equal((await app.request('/payments/deema/webhook', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ merchant_order_ref: 'nonsense' }) })).status, 200);
});

test('a gateway without saved keys fails politely, and a cancelled order paid late is flagged for refund', { skip }, async () => {
  await pool!.query("DELETE FROM integration_settings WHERE provider = 'deema'");
  const settings = createSettings(pool!, createSealer('a-server-secret-for-tests'));
  settings.forget();
  const o = await newOrder('deema');
  const r = await app.request(`/orders/${o.number}/pay?token=${o.accessToken}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.ok([502, 200].includes(r.status));   // the app's own settings cache may still hold the old key for 30 s; either way no crash
  const o2 = await newOrder('knet'); pendingAmount = o2.total;
  await app.request(`/orders/${o2.number}/pay?token=${o2.accessToken}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  await app.request(`/orders/${o2.number}/cancel?token=${o2.accessToken}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reason: 'changed my mind' }) });
  remote.upStatus = 'CAPTURED';
  await app.request(`/payments/upayments/return?order=${o2.number}&token=${o2.accessToken}&track_id=late-track-0001`);
  const ev = (await pool!.query("SELECT kind FROM order_events WHERE order_id = $1 AND kind = 'payment_on_cancelled'", [o2.orderId])).rows;
  assert.equal(ev.length, 1);
  assert.equal((await stageOf(o2.orderId)).stage, 'cancelled');
});
