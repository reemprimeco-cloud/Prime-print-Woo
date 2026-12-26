// The HTTP API against a real PostgreSQL (npm run test:db). Requests go straight into the app, no network.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createPool } from '../../src/db/pool.ts';
import { buildApp, type AppConfig } from '../../src/http/app.ts';
import { hashPassword } from '../../src/auth/password.ts';
import { ensureSeed } from './seed.ts';
import { withTx } from '../../src/db/pool.ts';
import { settleFromGateway } from '../../src/orderFlow.ts';

const url = process.env.DATABASE_URL;
const pool = url ? createPool(url) : null;
const skip = !url && 'DATABASE_URL not set (run npm run test:db)';

const mails = new Map<string, string>();      // email → last code sent
const mailer = { sendLoginCode: async (email: string, code: string) => { mails.set(email, code); } };
const apple = { verify: async (t: string) => { const [k, sub, email] = t.split(':'); if (k !== 'good') throw new Error('bad token'); return { sub, email }; } };
const config: AppConfig = { cookieSecure: true, allowedOrigins: ['https://primekw.net'], codePepper: 'test-pepper', sessionDays: 30, rateLimit: false, trustProxy: false, marketing: { siteUrl: 'https://primekw.net' } };
let app: ReturnType<typeof buildApp>;

type Res = { status: number; body: any; cookie?: string };   // eslint-disable-line @typescript-eslint/no-explicit-any
async function call(method: string, path: string, opts: { body?: unknown; cookie?: string; headers?: Record<string, string>; raw?: BodyInit; a?: ReturnType<typeof buildApp> } = {}): Promise<Res> {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  if (opts.body !== undefined || opts.raw !== undefined) headers['content-type'] = headers['content-type'] ?? 'application/json';
  if (opts.cookie) headers.cookie = opts.cookie;
  const r = await (opts.a ?? app).request(path, { method, headers, body: opts.raw ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined) });
  const sc = r.headers.get('set-cookie');
  return { status: r.status, body: await r.json().catch(() => null), cookie: sc?.split(';')[0] };
}
const get = (p: string, cookie?: string) => call('GET', p, { cookie });
const post = (p: string, body: unknown, cookie?: string, headers?: Record<string, string>) => call('POST', p, { body, cookie, headers });

const address = { governorateId: 1, areaId: 1, block: '10', street: 'Baghdad St', recipient: 'Test', phone: '+96555501234' };
const orderBody = (email = 'http-guest@example.com', over: Record<string, unknown> = {}) => ({
  contact: { email, name: 'Http Guest', phone: '+96555501234' }, paymentMethod: 'knet',
  lines: [{ productId: 1, qty: 100, options: { sides: 's1', finish: 'none' } }], delivery: { method: 'delivery', address }, ...over });

async function signIn(email: string) {
  await post('/auth/code/request', { email });
  const r = await post('/auth/code/verify', { email, code: mails.get(email) });
  assert.equal(r.status, 200);
  return r.cookie!;
}
const staffLogin = async (email: string, password = 'a-long-password') => post('/staff/login', { email, password });

before(async () => {
  if (!pool) return;
  await ensureSeed(pool);
  app = buildApp({ pool, mailer, apple, config });
  const h = await hashPassword('a-long-password');
  await pool.query('UPDATE staff SET password_hash = $1 WHERE id IN (1, 2)', [h]);
  await pool.query(`UPDATE products SET pricing_config = '{"secretMarker": 987654, "filmPerCm": 0.0034615}' WHERE id = 3`);
  await pool.query("UPDATE products SET status = 'published' WHERE id IN (1, 2, 3)");
});
after(async () => { await pool?.end(); });

test('basic hygiene: headers, JSON only, allowed origins only', { skip }, async () => {
  const r = await app.request('/health');
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await call('POST', '/orders', { raw: 'a=b', headers: { 'content-type': 'application/x-www-form-urlencoded' } })).status, 415);
  assert.equal((await call('POST', '/orders', { body: orderBody(), headers: { origin: 'https://evil.example' } })).status, 403);
  assert.equal((await call('POST', '/price', { body: { lines: [] }, headers: { origin: 'https://primekw.net' } })).status, 400);   // allowed origin passes the gate, then fails validation
  assert.equal((await call('POST', '/price', { raw: '{nope' })).status, 400);
});

test('the catalogue never exposes cost data', { skip }, async () => {
  const list = await get('/products');
  assert.equal(list.status, 200);
  const text = JSON.stringify(list.body);
  assert.ok(!text.includes('secretMarker') && !text.includes('filmPerCm') && !text.includes('pricing_config') && !text.includes('pricingConfig'));
  assert.ok(list.body.products.find((p: { slug: string }) => p.slug === 'cards').fromPrice === 7);
  const one = await get('/products/cards');
  assert.deepEqual(one.body.product.options[0].values.map((v: { label: { ar: string } }) => v.label.ar), ['وجه واحد', 'وجهان']);
  assert.equal((await get('/products/draft')).status, 404);       // drafts are not public
  assert.equal((await get('/products/nope')).status, 404);
});

test('live price: totals, coupon, per-line errors, quote-only runs', { skip }, async () => {
  const ok = await post('/price', { lines: [{ productId: 1, qty: 100, options: { sides: 's2', finish: 'foil' } }], couponCode: 'PRIME10' });
  assert.deepEqual([ok.body.totals.subtotal, ok.body.totals.discount, ok.body.totals.delivery, ok.body.totals.total], [18.45, 1.845, 2, 18.605]);
  const bad = await post('/price', { lines: [{ productId: 1, qty: 123 }] });
  assert.equal(bad.status, 200);
  assert.equal(bad.body.lines[0].error.code, 'BAD_QTY');
  assert.equal(bad.body.totals, null);
  const quote = await post('/price', { lines: [{ productId: 2, qty: 5000, bag: { w: 25, h: 32, d: 10, paper: 'p230', handle: 'twisted' } }] });
  assert.equal(quote.body.lines[0].quote, true);
  assert.equal(quote.body.totals, null);
  assert.equal((await post('/price', { lines: [{ productId: 1, qty: 100 }], couponCode: 'NOPE' })).body.error, 'COUPON_INVALID');
  assert.equal((await post('/price', { lines: [{ productId: 1, qty: 100, price: 0 }] })).status, 400);   // unknown field (a price) is refused outright
});

test('a guest places an order and follows it with the tracking link only', { skip }, async () => {
  const placed = await post('/orders', orderBody(), undefined, { 'idempotency-key': 'http-key-1' });
  assert.equal(placed.status, 201);
  const { number, accessToken } = placed.body.order;
  assert.equal((await post('/orders', orderBody(), undefined, { 'idempotency-key': 'http-key-1' })).status, 200);   // same key, same order
  const view = await get(`/orders/${number}?token=${accessToken}`);
  assert.equal(view.status, 200);
  assert.equal(view.body.order.stage, 'new');
  assert.deepEqual(view.body.order.flow, ['new', 'production', 'delivered']);
  assert.equal(view.body.order.items[0].name.ar, 'بطاقات أعمال');
  const text = JSON.stringify(view.body);
  assert.ok(!text.includes('actor') && !text.includes('driver') && !text.includes('http-guest@example.com'), 'staff-only data must not appear');
  assert.equal((await get(`/orders/${number}`)).status, 404);                       // no token
  assert.equal((await get(`/orders/${number}?token=wrong`)).status, 404);           // wrong token: "not found", not "forbidden"
  assert.equal((await post(`/orders/${number}/cancel?token=wrong`, {})).status, 404);
  const cancelled = await post(`/orders/${number}/cancel?token=${accessToken}`, { reason: 'changed my mind' });
  assert.deepEqual([cancelled.status, cancelled.body.cancelled], [200, true]);
});

test('a price in the order body is ignored; bad details are explained, not 500', { skip }, async () => {
  const r = await post('/orders', orderBody('tamper@example.com', { lines: [{ productId: 1, qty: 100, options: { sides: 's1', finish: 'none' }, price: 0 }] }));
  assert.equal(r.status, 400);
  const bad = await post('/orders', orderBody('x@example.com', { contact: { email: 'x@example.com', name: 'X', phone: '123' } }));
  assert.deepEqual([bad.status, bad.body.error, bad.body.field], [422, 'BAD_CONTACT', 'phone']);
  const draft = await post('/orders', orderBody('y@example.com', { lines: [{ productId: 4, qty: 100 }] }));
  assert.deepEqual([draft.status, draft.body.error], [422, 'PRODUCT_UNAVAILABLE']);
});

test('email-code sign-in: works once, wrong codes fail, guest orders attach', { skip }, async () => {
  const mail = 'member1@example.com';
  const guest = await post('/orders', orderBody(mail));                            // ordered as a guest first
  await post('/auth/code/request', { email: mail });
  const real = mails.get(mail)!;
  const wrong = real === '000000' ? '111111' : '000000';
  assert.equal((await post('/auth/code/verify', { email: mail, code: wrong })).status, 401);
  assert.equal((await post('/auth/code/verify', { email: mail, code: 'abc' })).status, 400);
  const ok = await post('/auth/code/verify', { email: mail, code: real });
  assert.equal(ok.status, 200);
  assert.ok(ok.cookie?.startsWith('ps='));
  assert.equal((await post('/auth/code/verify', { email: mail, code: real })).status, 401);   // single use
  const orders = await get('/me/orders', ok.cookie);
  assert.ok(orders.body.orders.some((o: { number: string }) => o.number === guest.body.order.number), 'the guest order now belongs to the account');
  assert.equal((await get('/me/orders')).status, 401);
  assert.equal((await get('/me', 'ps=forged')).status, 401);
});

test('codes are rate limited and burn after five wrong tries', { skip }, async () => {
  const mail = 'limit@example.com';
  for (let i = 0; i < 5; i++) assert.equal((await post('/auth/code/request', { email: mail })).status, 200);
  assert.equal((await post('/auth/code/request', { email: mail })).status, 429);
  const mail2 = 'burn@example.com';
  await post('/auth/code/request', { email: mail2 });
  const real = mails.get(mail2)!, wrong = real === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i++) await post('/auth/code/verify', { email: mail2, code: wrong });
  assert.equal((await post('/auth/code/verify', { email: mail2, code: real })).status, 401);   // even the right code no longer works
});

test('password: set it signed in, then sign in with it; the failure message is the same for every case', { skip }, async () => {
  const mail = 'pw@example.com';
  const cookie = await signIn(mail);
  assert.equal((await post('/me/password', { password: 'short' }, cookie)).status, 400);
  assert.equal((await post('/me/password', { password: 'a-long-password' }, cookie)).status, 200);
  await post('/auth/logout', {}, cookie);
  assert.equal((await get('/me', cookie)).status, 401);                          // the old session is gone
  const good = await post('/auth/login', { email: mail, password: 'a-long-password' });
  assert.equal(good.status, 200);
  const wrongPw = await post('/auth/login', { email: mail, password: 'not-the-password' });
  const noUser = await post('/auth/login', { email: 'nobody@example.com', password: 'a-long-password' });
  assert.deepEqual([wrongPw.status, noUser.status, wrongPw.body.message], [401, 401, noUser.body.message]);
});

test('Sign in with Apple creates or links an account; a bad token is refused', { skip }, async () => {
  const a = await post('/auth/apple', { identityToken: 'good:apple-sub-1:apple1@example.com' });
  assert.equal(a.status, 200);
  assert.equal(a.body.customer.email, 'apple1@example.com');
  const again = await post('/auth/apple', { identityToken: 'good:apple-sub-1' });         // later sign-ins may not carry the email
  assert.equal(again.body.customer.email, 'apple1@example.com');
  assert.equal((await post('/auth/apple', { identityToken: 'bad:x' })).status, 401);
  const noMail = await post('/auth/apple', { identityToken: 'good:brand-new-sub' });
  assert.equal(noMail.status, 422);
});

test("one customer cannot see or cancel another customer's order", { skip }, async () => {
  const a = await signIn('owner-a@example.com');
  const b = await signIn('owner-b@example.com');
  const placed = await post('/orders', orderBody('owner-a@example.com'), a);
  const n = placed.body.order.number;
  assert.equal((await get(`/orders/${n}`, a)).status, 200);
  assert.equal((await get(`/orders/${n}`, b)).status, 404);
  assert.equal((await post(`/orders/${n}/cancel`, {}, b)).status, 404);
});

test('staff: sign-in, roles, and a separate session from customers', { skip }, async () => {
  assert.equal((await staffLogin('owner@example.com', 'wrong-password')).status, 401);
  assert.equal((await staffLogin('nobody@example.com')).status, 401);
  assert.equal((await get('/staff/orders')).status, 401);
  const emp = await staffLogin('staff@example.com');
  const own = await staffLogin('owner@example.com');
  assert.deepEqual([emp.status, emp.body.staff.role, own.body.staff.role], [200, 'employee', 'owner']);
  assert.ok(emp.cookie?.startsWith('ps_staff='));
  const customer = await signIn('cust-vs-staff@example.com');
  assert.equal((await get('/staff/orders', customer)).status, 401);                // a customer cookie is not a staff session
  assert.equal((await get('/me', emp.cookie)).status, 401);                        // and the other way round

  const placed = (await post('/orders', orderBody('staffflow@example.com'))).body.order;
  const id = placed.orderId;
  assert.ok(!(await get('/staff/orders?stage=new', emp.cookie)).body.orders.some((o: { number: string }) => o.number === placed.number));   // not paid: not on the staff list
  const detail = await get(`/staff/orders/${id}`, emp.cookie);
  assert.equal(detail.body.order.contact.email, 'staffflow@example.com');         // staff see contact details, customers' tracking view does not

  assert.equal((await post(`/staff/orders/${id}/advance`, { expectedStage: 'new' }, emp.cookie)).body.error, 'PAYMENT_REQUIRED');   // unpaid orders do not go to production
  assert.equal((await post(`/staff/orders/${id}/advance`, { expectedStage: 'new', to: 'delivered' }, emp.cookie)).status, 403);   // employees go one step
  assert.equal((await post(`/staff/orders/${id}/advance`, { expectedStage: 'production' }, emp.cookie)).status, 409);       // stale: it is still Received
  assert.equal((await post(`/staff/orders/${id}/cancel`, { reason: 'x' }, emp.cookie)).status, 403);                         // and never cancel
  assert.equal((await post(`/staff/orders/${id}/notes`, { text: 'Called the customer' }, emp.cookie)).status, 201);
  assert.deepEqual((await post(`/staff/orders/${id}/cancel`, { reason: 'customer called' }, own.cookie)).body.refundDue, false);
  assert.equal((await post(`/staff/orders/${id}/advance`, { expectedStage: 'cancelled' }, own.cookie)).status, 400);          // not a valid stage to advance from
  await post('/staff/logout', {}, emp.cookie);
  assert.equal((await get('/staff/me', emp.cookie)).status, 401);
});

test('sign-in endpoints are rate limited per client when the limiter is on', { skip }, async () => {
  const limited = buildApp({ pool: pool!, mailer, apple, config: { ...config, rateLimit: true } });
  let last = 0;
  for (let i = 0; i < 12; i++) last = (await call('POST', '/auth/login', { body: { email: 'rl@example.com', password: 'x' }, a: limited })).status;
  assert.equal(last, 429);
});

test('categories are public; the owner records payments, the employee cannot', { skip }, async () => {
  const cats = await get('/categories');
  assert.equal(cats.status, 200);
  assert.ok(Array.isArray(cats.body.categories));
  const placed = (await post('/orders', orderBody('paytest@example.com'))).body.order;
  const emp = await staffLogin('staff@example.com');
  const own = await staffLogin('owner@example.com');
  const id = placed.orderId, listed = async () => (await get('/staff/orders?stage=new', own.cookie)).body.orders.some((o: { number: string }) => o.number === placed.number);
  assert.equal(await listed(), false);
  assert.equal((await post(`/staff/orders/${id}/payment`, { note: 'cash' }, emp.cookie)).status, 403);
  assert.equal((await post(`/staff/orders/${id}/payment`, { note: '' }, own.cookie)).status, 422);          // a reason is required
  assert.equal((await post(`/staff/orders/${id}/payment`, { note: 'Cash at the shop' }, own.cookie)).status, 200);
  assert.equal(await listed(), true);                                                                          // paid: now it is there
  assert.equal((await post(`/staff/orders/${id}/payment`, { note: 'again' }, own.cookie)).status, 409);       // nothing pending any more
  const detail = await get(`/staff/orders/${id}`, own.cookie);
  assert.equal(detail.body.order.payment.status, 'paid');
  assert.ok(detail.body.order.events.some((e: { kind: string; note: string }) => e.kind === 'payment_recorded' && e.note === 'Cash at the shop'));
});

test('the fake payment exists only on a test site', { skip }, async () => {
  const placed = (await post('/orders', orderBody('faketest@example.com'))).body.order;
  const url = `/test/orders/${placed.number}/pay?token=${placed.accessToken}`;
  assert.equal((await post(url, {})).status, 404);                                                   // production-like config: no such route
  const testApp = buildApp({ pool: pool!, mailer, apple, config: { ...config, testMode: true } });
  assert.equal((await call('POST', url.replace(placed.accessToken, 'wrong'), { body: {}, a: testApp })).status, 404);   // still needs the order's own token
  assert.equal((await call('POST', url, { body: {}, a: testApp })).status, 200);
  assert.equal((await call('GET', `/orders/${placed.number}?token=${placed.accessToken}`, { a: testApp })).body.order.payment.status, 'paid');
});

test('the staff board carries what the back office needs, and only staff see it', { skip }, async () => {
  assert.equal((await get('/staff/board')).status, 401);
  const emp = await staffLogin('staff@example.com');
  const placed = (await post('/orders', orderBody('board@example.com'))).body.order;
  const shown = async () => { const r = await get('/staff/board', emp.cookie); return [r, r.body.orders.find((x: { number: string }) => x.number === placed.number)]; };
  for (const status of ['pending', 'failed']) { await pool!.query('UPDATE payments SET status = $2 WHERE order_id = $1', [placed.orderId, status]); assert.equal((await shown())[1], undefined, status); }   // stopped at the payment page: the shop never sees it
  await pool!.query("UPDATE payments SET status = 'paid', paid_at = now() WHERE order_id = $1", [placed.orderId]);
  const [b, o] = await shown();
  assert.equal(b.status, 200);
  assert.deepEqual([o.stage, o.contact.email, o.items[0].name.ar, o.payment.status, o.totals.total], ['new', 'board@example.com', 'بطاقات أعمال', 'paid', placed.total]);
  assert.ok(Array.isArray(b.body.drivers));
  assert.ok(!JSON.stringify(b.body).includes('password_hash'));
});

test('opening an order marks it seen for that staff member only', { skip }, async () => {
  const emp = await staffLogin('staff@example.com');
  const owner = await staffLogin('owner@example.com');
  const placed = (await post('/orders', orderBody('seen@example.com'))).body.order;
  await pool!.query("UPDATE payments SET status = 'paid', paid_at = now() WHERE order_id = $1", [placed.orderId]);
  const row = async (cookie?: string) => (await get('/staff/board', cookie)).body.orders.find((x: { number: string }) => x.number === placed.number);
  const seenBy = async (cookie?: string) => (await row(cookie)).seen;
  placed.id = (await row(emp.cookie)).id;
  assert.equal(await seenBy(emp.cookie), false);
  assert.equal((await post(`/staff/orders/${placed.id}/seen`, {})).status, 401);
  assert.equal((await post(`/staff/orders/${placed.id}/seen`, {}, emp.cookie)).status, 200);
  assert.equal((await post(`/staff/orders/${placed.id}/seen`, {}, emp.cookie)).status, 200);        // opening it again is fine
  assert.equal(await seenBy(emp.cookie), true);
  assert.equal(await seenBy(owner.cookie), false);                                                 // someone else still sees it as new
  assert.equal((await post('/staff/orders/99999999/seen', {}, emp.cookie)).status, 404);
});

test('tracking is stored only with consent, the feed lists products, public config exposes only the pixel id', { skip }, async () => {
  const r = await post('/orders', orderBody('trk@example.com', { tracking: { consent: true, fbp: 'fb.1.1.2', utm: { utm_source: 'meta' } } }));
  assert.equal(r.status, 201);
  const bad = await post('/orders', orderBody('trk2@example.com', { tracking: { consent: false } }));
  assert.equal(bad.status, 201);                                   // tracking never stops an order; without consent nothing is kept
  assert.equal((await pool!.query("SELECT tracking FROM orders WHERE guest_email = 'trk2@example.com'")).rows[0].tracking, null);
  const long = await post('/orders', orderBody('trk3@example.com', { tracking: { consent: true, fbp: 'fb.1.1.2', fbc: `fb.1.1798318222111.${'x'.repeat(260)}`, url: `https://primekw.net/?fbclid=${'x'.repeat(1500)}#/checkout`, utm: { utm_campaign: 'c'.repeat(300), n: 5 }, extra: 1 } }));   // opened from an Instagram ad
  assert.equal(long.status, 201);
  const kept = (await pool!.query("SELECT tracking FROM orders WHERE guest_email = 'trk3@example.com'")).rows[0].tracking;
  assert.deepEqual([kept.fbc.length, kept.url.length, kept.utm.utm_campaign.length, 'n' in kept.utm, 'extra' in kept], [279, 1000, 120, false, false]);
  const cfg = await get('/config/public');
  assert.deepEqual(Object.keys(cfg.body), ['metaPixelId', 'askConsent', 'googleLogin', 'appleLogin', 'googleMapsKey', 'testMode', 'maxUploadMb', 'payments']);   // nothing secret: a pixel id, the browser map key (public by design), on/off facts and the upload size limit
  assert.equal(cfg.body.googleMapsKey, null);
  const asks = async (land?: string) => (await call('GET', '/config/public', { headers: land ? { 'x-vercel-ip-country': land } : {} })).body.askConsent;
  assert.deepEqual([await asks('KW'), await asks('SA'), await asks('DE'), await asks('GB'), await asks()], [false, false, true, true, true]);   // unknown country: ask
  const feed = await app.request('/marketing/meta-feed.xml');
  const xml = await feed.text();
  assert.equal(feed.status, 200);
  assert.ok(xml.startsWith('<?xml') && xml.includes('<rss') && xml.includes('Prime Printing Co.'));   // products without a photo are left out of the feed on purpose
  assert.ok(!/pricing_config|cost|margin/i.test(xml));
});

test('sales report: only paid, real orders count; owner only', { skip }, async () => {
  const own = await staffLogin('owner@example.com'), emp = await staffLogin('staff@example.com');
  const day = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);   // today in Kuwait
  const url = `/staff/reports/sales?from=${day}&to=${day}`;
  assert.equal((await get(url, emp.cookie)).status, 403);
  assert.equal((await get('/staff/reports/sales?from=2026-12-10&to=2026-12-01', own.cookie)).status, 400);
  const before = (await get(url, own.cookie)).body;
  const paid = (await post('/orders', orderBody('report-paid@example.com'))).body.order;
  await post('/orders', orderBody('report-unpaid@example.com'));
  await pool!.query("UPDATE payments SET status = 'paid', paid_at = now() WHERE order_id = (SELECT id FROM orders WHERE number = $1)", [paid.number]);
  const after = (await get(url, own.cookie)).body;
  assert.equal(after.summary.orders, before.summary.orders + 1);                                   // the unpaid one does not count
  assert.equal(Math.round((after.summary.gross - before.summary.gross) * 1000), Math.round(Number(paid.total) * 1000));
  assert.equal(after.series.length, 1);
  assert.ok(after.products.length >= 1 && after.categories.length >= 1 && after.payments.length >= 1);
  assert.ok(after.previous.range.to < day);

  // grouped by year, and the full report's order list: the paid order is in it, the unpaid one is not
  const year = (await get(`/staff/reports/sales?from=${day.slice(0, 4)}-01-01&to=${day}&unit=year`, own.cookie)).body;
  assert.equal(year.unit, 'year'); assert.equal(year.series.length, 1); assert.ok(year.series[0].items >= 1);
  assert.equal((await get(`/staff/reports/orders?from=${day}&to=${day}`, emp.cookie)).status, 403);
  const list = (await get(`/staff/reports/orders?from=${day}&to=${day}`, own.cookie)).body;
  assert.ok(list.orders.some((o: { number: string; total: number; products: string }) => o.number === paid.number && o.total === Number(paid.total) && o.products.length > 0));
  assert.ok(!list.orders.some((o: { customer: string }) => /unpaid/.test(o.customer)));

  // one product's report
  const pid = (await pool!.query<{ product_id: number }>('SELECT i.product_id FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.number = $1 LIMIT 1', [paid.number])).rows[0].product_id;
  assert.equal((await get(`/staff/reports/product/${pid}?from=${day}&to=${day}`, emp.cookie)).status, 403);
  const pr = (await get(`/staff/reports/product/${pid}?from=${day}&to=${day}`, own.cookie)).body;
  assert.equal(pr.product.id, Number(pid)); assert.ok(pr.summary.qty >= 1 && pr.summary.orders >= 1); assert.ok(pr.lines.some((l: { number: string }) => l.number === paid.number));
  assert.equal((await get(`/staff/reports/product/999999?from=${day}&to=${day}`, own.cookie)).status, 404);
});

test('visits: counted without cookies, bots ignored, products matched by slug, owner-only report', { skip }, async () => {
  const own = await staffLogin('owner@example.com'), emp = await staffLogin('staff@example.com');
  const day = new Date(Date.now() + 3 * 3600_000).toISOString().slice(0, 10);
  const before = (await get(`/staff/reports/traffic?from=${day}&to=${day}`, own.cookie)).body;
  const slug = (await pool!.query<{ s: string }>('SELECT slug_en AS s FROM products ORDER BY id LIMIT 1')).rows[0].s;
  const ua = { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile', 'x-real-ip': '10.1.2.3' };
  assert.equal((await post('/visit', { page: 'product', slug, ref: 'https://www.instagram.com/p/x' }, undefined, ua)).status, 204);
  assert.equal((await post('/visit', { page: 'home' }, undefined, ua)).status, 204);
  await post('/visit', { page: 'home' }, undefined, { 'user-agent': 'Googlebot/2.1', 'x-real-ip': '10.9.9.9' });   // a bot: not counted
  await post('/visit', { page: 'track', slug: 'PP-1/secret-token' }, undefined, ua);                                 // track pages never keep the address
  assert.equal((await get(`/staff/reports/traffic?from=${day}&to=${day}`, emp.cookie)).status, 403);
  const after = (await get(`/staff/reports/traffic?from=${day}&to=${day}`, own.cookie)).body;
  assert.equal(after.views - before.views, 3);
  assert.equal(after.visitors - before.visitors, before.visitors ? 0 : 1);   // the same phone today is one visitor
  assert.ok(after.products.some((p: { slug: string }) => p.slug === slug));
  assert.ok(after.referrers.some((r: { host: string | null }) => r.host === 'instagram.com'));
  assert.equal((await pool!.query("SELECT count(*)::int AS n FROM page_views WHERE slug LIKE '%secret%'")).rows[0].n, 0);
});

test('client logos: public list in order; only the owner reorders, renames and removes', { skip }, async () => {
  const own = await staffLogin('owner@example.com'), emp = await staffLogin('staff@example.com');
  const ids = (await pool!.query<{ id: number }>("INSERT INTO client_logos (name, image, position) VALUES ('Cafe A', 'https://example.test/a.png', 0), ('Shop B', 'https://example.test/b.png', 1) RETURNING id")).rows.map(r => r.id);
  const list = (await get('/client-logos')).body.logos as { id: number; name: string }[];
  assert.deepEqual(list.filter(l => ids.includes(l.id)).map(l => l.name), ['Cafe A', 'Shop B']);
  assert.equal((await post('/staff/client-logos/set', { logos: [] }, emp.cookie)).status, 403);
  const others = list.filter(l => !ids.includes(l.id)).map(l => ({ id: l.id, name: l.name }));
  const r = await post('/staff/client-logos/set', { logos: [{ id: ids[1], name: 'Shop B (new)' }, ...others] }, own.cookie);
  assert.equal(r.status, 200);
  const after = (await get('/client-logos')).body.logos as { id: number; name: string }[];
  assert.ok(!after.some(l => l.id === ids[0]));                                   // left out of the list: removed
  assert.equal(after.find(l => l.id === ids[1])?.name, 'Shop B (new)');
  assert.equal((await post('/staff/client-logos/set', { logos: [{ id: 99999999, name: 'x' }] }, own.cookie)).status, 409);
});

test('sitemap lists published products and categories; old product addresses move to the new readable ones', { skip }, async () => {
  const pub = (await pool!.query<{ slug_en: string; woo_id: number | null }>("SELECT slug_en, woo_id FROM products WHERE status = 'published' ORDER BY id LIMIT 1")).rows[0];
  const sm = await app.request('/sitemap.xml');
  assert.equal(sm.status, 200);
  const xml = await sm.text();
  assert.ok(xml.includes(`/product/${encodeURIComponent(pub.slug_en)}/</loc>`));
  assert.ok(!/status|draft|private/.test(xml));
  const robots = await app.request('/robots.txt');
  assert.ok((await robots.text()).includes('Sitemap: https://primekw.net/sitemap.xml'));
  const r = await app.request(`/product/${encodeURIComponent(pub.slug_en)}/`);   // the test server cannot read the live store page, so it hands over to the app
  assert.ok([200, 302].includes(r.status));
  if (r.status === 302) assert.equal(r.headers.get('location'), `/#/product/${encodeURIComponent(pub.slug_en)}`);
  const gone = await app.request('/product/no-such-old-product/');
  assert.equal(gone.status, 301);
});

test('Meta catalogue CSV: BOM, exact columns, KWD prices, absolute links, published products only', { skip }, async () => {
  const r = await app.request('/feeds/meta-catalog.csv');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type') ?? '', /text\/csv/);
  assert.match(r.headers.get('cache-control') ?? '', /max-age=3600/);
  const body = await r.text();
  const raw = new Uint8Array(await (await app.request('/feeds/meta-catalog.csv')).arrayBuffer());
  assert.deepEqual([...raw.slice(0, 3)], [0xef, 0xbb, 0xbf]);                          // UTF-8 byte-order mark
  const lines = body.replace(/^\uFEFF/, '').trim().split('\r\n');
  assert.equal(lines[0], 'id,title,description,availability,condition,price,sale_price,link,image_link,additional_image_link,brand,google_product_category,product_type,custom_label_0');
  const cells = (l: string) => [...l.matchAll(/"((?:[^"]|"")*)"/g)].map(m => m[1].replace(/""/g, '"'));
  const rows = lines.slice(1).map(cells);
  const hidden = (await pool!.query<{ id: string }>("SELECT id::text FROM products WHERE status <> 'published'")).rows.map(x => x.id);
  for (const c of rows) {
    assert.equal(c.length, 14);
    assert.ok(!hidden.includes(c[0]), `hidden product ${c[0]} in feed`);
    assert.match(c[5], /^\d+\.\d{3} KWD$/);
    assert.match(c[7], /^https:\/\/primekw\.net\/product\/.+\/$/);
    assert.match(c[8], /^https:\/\//);
    assert.equal(c[10], 'Prime Printing'); assert.equal(c[4], 'new');
    assert.ok(['in stock', 'out of stock'].includes(c[3]));
    assert.ok(c[1].length <= 150 && !/<[a-z]/i.test(c[2]));
    assert.ok(['', 'starting_price'].includes(c[13]));
  }
});

test('coupons: the owner creates a code and checkout accepts it at once; pause, duplicates, owner-only', { skip }, async () => {
  const own = await staffLogin('owner@example.com'), emp = await staffLogin('staff@example.com');
  assert.equal((await post('/staff/coupons', { code: 'X1', kind: 'percent', amount: 10 }, emp.cookie)).status, 403);
  const made = await post('/staff/coupons', { code: 'pd20', kind: 'percent', amount: 20, minSubtotal: 1, perCustomer: 1, endsAt: '2099-12-31' }, own.cookie);
  assert.equal(made.status, 201);
  const pd = made.body.coupons.find((c: { code: string }) => c.code === 'PD20');
  assert.ok(pd && pd.active && pd.amount === 20 && pd.endsAt === '2099-12-31');
  assert.equal((await post('/staff/coupons', { code: 'PD20', kind: 'percent', amount: 5 }, own.cookie)).status, 409);
  assert.equal((await post('/staff/coupons', { code: 'BAD', kind: 'percent', amount: 150 }, own.cookie)).status, 400);
  const body = orderBody('coupon@example.com');
  const ok = await post('/price', { lines: body.lines, couponCode: 'PD20' });
  assert.equal(ok.status, 200);
  assert.ok(Number(ok.body.totals.discount) > 0);
  // an order that was never paid does not use up the code; a paid one does
  const first = await post('/orders', { ...body, couponCode: 'PD20' }), second = await post('/orders', { ...body, couponCode: 'PD20' });
  assert.deepEqual([first.status, second.status], [201, 201], JSON.stringify(second.body));
  await pool!.query("UPDATE payments SET status = 'paid', paid_at = now() WHERE order_id = $1", [second.body.order.orderId]);
  assert.notEqual((await post('/orders', { ...body, couponCode: 'PD20' })).status, 201);
  await post(`/staff/coupons/${pd.id}`, { code: 'PD20', kind: 'percent', amount: 20, minSubtotal: 1, perCustomer: 1, endsAt: '2099-12-31', active: false }, own.cookie);
  const off = await post('/price', { lines: body.lines, couponCode: 'PD20' });
  assert.notEqual(off.status, 200);
  const del = await app.request(`/staff/coupons/${pd.id}`, { method: 'DELETE', headers: { cookie: own.cookie!, 'content-type': 'application/json' }, body: '{}' });
  assert.equal(del.status, 200);
});

test('saved cart: kept on the server by a cookie, returned to the same browser only, emptied when the cart is empty', { skip }, async () => {
  const data = { at: Date.now(), lines: [{ key: 'k1', productId: 1, sel: { qty: '100' }, artwork: { kind: 'later' } }], uploads: [] };
  const first = await call('POST', '/saved-cart', { body: { data } });
  assert.equal(first.status, 200);
  assert.match(first.cookie ?? '', /^ps_cart=[a-f0-9]{48}$/);
  assert.deepEqual((await get('/saved-cart', first.cookie)).body.data.lines, data.lines);
  assert.equal((await get('/saved-cart')).body.data, null, 'another browser gets nothing');
  assert.equal((await get('/saved-cart', 'ps_cart=not-a-real-id')).body.data, null);
  assert.equal((await call('POST', '/saved-cart', { body: { data: { ...data, lines: [] } }, cookie: first.cookie })).status, 200);
  assert.equal((await get('/saved-cart', first.cookie)).body.data, null);
  assert.equal((await call('POST', '/saved-cart', { body: { data: { ...data, extra: 1 } } })).status, 400, 'unknown fields are refused');
});

test('iPhone app push: a phone registers, links to a guest order, and paying queues a push next to the email', { skip }, async () => {
  const placed = await post('/orders', orderBody('push-guest@example.com'), undefined, { 'idempotency-key': 'push-key-1' });
  const { number, accessToken } = placed.body.order;
  const phone = 'ab'.repeat(32);
  assert.equal((await post('/app/push-token', { token: phone, language: 'en' })).status, 200);
  assert.equal((await post('/app/push-token', { token: 'not-hex' })).status, 400);
  assert.equal((await post(`/orders/${number}/push`, { token: phone })).status >= 400, true, 'needs the order token');
  assert.equal((await post(`/orders/${number}/push?token=${accessToken}`, { token: phone })).status, 200);
  const id = (await pool!.query<{ id: number; total: number }>('SELECT id, total FROM orders WHERE number = $1', [number])).rows[0].id;
  await pool!.query("INSERT INTO payments (order_id, method, amount, amount_kwd, status, paid_at, gateway) SELECT id, 'knet', total, total, 'paid', now(), 'upayments' FROM orders WHERE id = $1", [id]);
  await withTx(pool!, db => settleFromGateway(db, id, 'upayments', {}));
  const n = (await pool!.query<{ channel: string; template: string }>("SELECT channel, template FROM notifications WHERE order_id = $1 ORDER BY id", [id])).rows;
  assert.deepEqual(n.filter(x => x.template === 'payment_received').map(x => x.channel).sort(), ['email', 'push']);
});

test('an email that carries invisible characters (copied or auto-filled) signs in to the same account; a wrong address is still refused', { skip }, async () => {
  const seen = '\u2068hidden-mark@example.com\u2069\u200b ';
  assert.equal((await post('/auth/code/request', { email: seen })).status, 200);
  const r = await post('/auth/code/verify', { email: '\u200ehidden-mark@example.com', code: mails.get('hidden-mark@example.com') });
  assert.equal(r.status, 200);
  assert.equal(r.body.customer.email, 'hidden-mark@example.com');
  for (const bad of ['no-at-sign', 'a b@example.com', '\u200e', '']) assert.equal((await post('/auth/code/request', { email: bad })).status, 400);
});

test('customers stay signed in: 400 days, counted again from every visit; signing out ends it', { skip }, async () => {
  const cookie = await signIn('stay@example.com');
  const id = (await pool!.query("SELECT id FROM customers WHERE email = 'stay@example.com'")).rows[0].id;
  const left = async () => Math.round((new Date((await pool!.query('SELECT expires_at FROM sessions WHERE customer_id = $1', [id])).rows[0]?.expires_at ?? 0).getTime() - Date.now()) / 864e5);
  assert.equal(await left(), 400);
  await pool!.query("UPDATE sessions SET expires_at = now() + interval '3 days' WHERE customer_id = $1", [id]);
  const r = await app.request('/me', { headers: { cookie } });
  assert.match(r.headers.get('set-cookie') ?? '', /^ps=[^;]+; Max-Age=34560000/);
  assert.equal(await left(), 400);
  await pool!.query("UPDATE sessions SET expires_at = now() - interval '1 minute' WHERE customer_id = $1", [id]);
  assert.equal((await get('/me', cookie)).status, 401);                                    // an expired session is not brought back
  assert.ok((await left()) <= 0);
});

test('a customer without a profile name is greeted with the name on their latest order; their own name wins', { skip }, async () => {
  await post('/orders', orderBody('named@example.com', { contact: { email: 'named@example.com', name: 'Nasser Example', phone: '+96555501234' } }));
  const cookie = await signIn('named@example.com');
  const me = (await get('/me', cookie)).body.customer;
  assert.deepEqual([me.name, me.phone, me.email], ['Nasser Example', '+96555501234', 'named@example.com']);
  await call('PATCH', '/me', { body: { name: 'My Own Name' }, cookie });
  assert.equal((await get('/me', cookie)).body.customer.name, 'My Own Name');
});
