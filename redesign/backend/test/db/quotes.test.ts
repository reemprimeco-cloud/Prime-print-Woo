// Quotes asked for on the site, and proofs on the customer's order page (npm run test:db).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPool, withTx } from '../../src/db/pool.ts';
import { buildApp } from '../../src/http/app.ts';
import { hashPassword } from '../../src/auth/password.ts';
import { localStore } from '../../src/storage.ts';
import { advance, simulatePaid } from '../../src/orderFlow.ts';
import type { Mail } from '../../src/mail/templates.ts';
import { ensureSeed } from './seed.ts';

const url = process.env.DATABASE_URL, pool = url ? createPool(url) : null, skip = !url && 'DATABASE_URL not set (run npm run test:db)';
const dir = mkdtempSync(join(tmpdir(), 'prime-quotes-'));
const sent: { to: string | string[]; mail: Mail }[] = [];
let app: ReturnType<typeof buildApp>, owner = '', worker = '';
const call = async (method: string, path: string, body?: unknown, cookie?: string) => { const r = await app.request(path, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) as any }; };   // eslint-disable-line @typescript-eslint/no-explicit-any
const contact = { email: 'quote-buyer@example.com', name: 'Quote Buyer', phone: '+96555501234' };
let buyer = '';
const ask = (over: object = {}, who?: string) => call('POST', '/quotes', { ...contact, language: 'en', message: 'Gold foil on the lid', line: { productId: 1, qty: 5000, options: { sides: 's1', finish: 'none' } }, ...over }, who ?? buyer);
const order = (lines: unknown[], over: object = {}) => call('POST', '/orders', { contact, paymentMethod: 'knet', lines, delivery: { method: 'pickup' }, ...over });

const signIn = async (mail: string, verified = true) => {
  const id = (await pool!.query('INSERT INTO customers (email, email_verified) VALUES ($1, $2) ON CONFLICT (email) DO UPDATE SET email_verified = $2 RETURNING id', [mail, verified])).rows[0].id;
  const r = await app.request('/auth/apple', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identityToken: `t:${id}:${mail}` }) });
  assert.equal(r.status, 200); return /(?:^|, )(ps=[^;]+)/.exec(r.headers.get('set-cookie')!)![1];
};

before(async () => {
  if (!pool) return;
  await ensureSeed(pool);
  for (const [e, role] of [['q-owner@example.com', 'owner'], ['q-staff@example.com', 'employee']]) await pool.query('INSERT INTO staff (id, email, name, role, password_hash) VALUES ($5,$1,$2,$3,$4) ON CONFLICT (email) DO NOTHING', [e, 'Q', role, await hashPassword('a-long-password'), role === 'owner' ? 9001 : 9002]);
  const mail = { flush: async () => 0, send: async (to: string | string[], m: Mail) => { sent.push({ to, mail: m }); return 'x'; } };
  app = buildApp({ pool, mailer: { sendLoginCode: async () => {} }, apple: { verify: async (t: string) => { const [, sub, email] = t.split(':'); return { sub: `q-${sub}`, email }; } }, config: { cookieSecure: true, allowedOrigins: [], codePepper: 'p', sessionDays: 30, rateLimit: false, trustProxy: false, orderFileStore: localStore(dir), mail: mail as never, marketing: { siteUrl: 'https://shop.test' } } } as never);
  const login = async (email: string) => (await app.request('/staff/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'a-long-password' }) })).headers.get('set-cookie')!.split(';')[0];
  owner = await login('q-owner@example.com'); worker = await login('q-staff@example.com'); buyer = await signIn(contact.email);
});
after(async () => { await pool?.query("DELETE FROM staff WHERE email LIKE 'q-%@example.com'").catch(() => undefined); await pool?.end(); rmSync(dir, { recursive: true, force: true }); });

test('a quote: asked, answered, paid through the normal checkout at the quoted price, once', { skip }, async () => {
  const r = await ask(); assert.equal(r.status, 201);
  const token = r.body.quote.token as string;
  assert.ok(sent.some(s => s.to === contact.email && s.mail.html.includes(`https://shop.test/#/quote/${token}`)));
  assert.ok(sent.some(s => Array.isArray(s.to) && s.mail.subject.includes('Quote request') && s.mail.html.includes('Gold foil on the lid')));
  assert.deepEqual([(await call('GET', `/quotes/${token}`)).body.quote.state, (await call('GET', `/quotes/${token}`)).body.quote.total], ['open', null]);
  assert.equal((await order([{ productId: 1, qty: 5000, quote: token }])).status >= 400, true);           // no price yet

  assert.equal((await call('GET', '/staff/quotes', undefined, worker)).status, 403);
  const row = (await call('GET', '/staff/quotes', undefined, owner)).body.quotes.find((q: { token: string }) => q.token === token);
  assert.equal(row.message, 'Gold foil on the lid');
  sent.length = 0;
  assert.equal((await call('POST', `/staff/quotes/${row.id}/answer`, { total: 180.5, note: 'Includes foil', days: 7 }, owner)).body.mailed, true);
  assert.ok(sent[0].mail.html.includes('180.500') && sent[0].mail.html.includes('Includes foil'));

  // the browser cannot change the product, the quantity or the price; discount codes do not touch it
  const price = await call('POST', '/price', { lines: [{ productId: 1, qty: 1, quote: token }], delivery: 'pickup' });
  assert.equal(price.body.totals.total, 180.5);
  const o = await order([{ productId: 1, qty: 1, artwork: 'later', quote: token }]); assert.equal(o.status, 201);
  assert.equal(o.body.order.total, 180.5);
  const item = (await pool!.query('SELECT qty, line_total::float8 AS t, spec FROM order_items WHERE order_id = $1', [o.body.order.orderId])).rows[0];
  assert.deepEqual([item.qty, item.t], [5000, 180.5]);
  assert.ok(JSON.stringify(item.spec).includes(row.number) && JSON.stringify(item.spec).includes('Gold foil'));
  assert.equal((await order([{ productId: 1, qty: 1, quote: token }, { productId: 1, qty: 1, quote: token }])).status >= 400, true);   // not twice in one cart

  await withTx(pool!, db => simulatePaid(db, o.body.order.orderId));
  assert.equal((await call('GET', `/quotes/${token}`)).body.quote.state, 'paid');
  assert.equal((await order([{ productId: 1, qty: 1, quote: token }])).status >= 400, true);
});

test('an expired or declined quote cannot be bought; a wrong token or a bad phone is refused', { skip }, async () => {
  const token = (await ask()).body.quote.token as string;
  const id = (await call('GET', '/staff/quotes', undefined, owner)).body.quotes.find((q: { token: string }) => q.token === token).id;
  await call('POST', `/staff/quotes/${id}/answer`, { total: 90, days: 1 }, owner);
  await pool!.query("UPDATE quote_requests SET valid_until = current_date - 3 WHERE id = $1", [id]);
  assert.equal((await call('GET', `/quotes/${token}`)).body.quote.state, 'expired');
  assert.ok((await order([{ productId: 1, qty: 1, quote: token }])).status >= 400);
  assert.equal((await call('POST', `/staff/quotes/${id}/decline`, {}, owner)).body.ok, true);
  assert.equal((await call('GET', `/quotes/${token}`)).body.quote.state, 'declined');
  assert.equal((await call('GET', '/quotes/nope')).status, 404);
  assert.ok((await order([{ productId: 1, qty: 1, quote: 'nope' }])).status >= 400);
  assert.equal((await ask({ phone: '123' })).status, 400);
});

test('only a signed-in customer can ask; a product chosen from the list needs no options, and staff see no price to compare with', { skip }, async () => {
  assert.equal((await ask({}, 'x=1')).status, 401);
  const r = await ask({ email: undefined, message: 'A3 folded to A5, 300 pieces', line: { productId: 1, qty: 300 } }); assert.equal(r.status, 201);
  const row = (await call('GET', '/staff/quotes', undefined, owner)).body.quotes.find((q: { token: string }) => q.token === r.body.quote.token);
  assert.deepEqual([row.email, row.qty, row.spec, row.sitePrice], [contact.email, 300, [], null]);
});

test('the account shows its own quotes, also those asked for before signing in, and nobody else\'s; deleting the account removes them', { skip }, async () => {
  const mail = 'quotes-mine@example.com', guest = async (email: string, i: number) => { const token = `guest-${i}-${Date.now()}`; await pool!.query("INSERT INTO quote_requests (token, contact, name, email, phone, product_id, qty) VALUES ($1, $2, 'Guest', $2, '+96555501234', 1, 500)", [token, email]); return token; };
  const token = await guest('Quotes-Mine@example.com', 1), foreign = await guest('quotes-other@example.com', 2);   // asked as a guest, before an account was needed
  assert.equal((await call('GET', '/me/quotes')).status, 401);
  const me = await signIn(mail), mine = async () => (await call('GET', '/me/quotes', undefined, me)).body.quotes as { token: string; state: string; total: number | null }[];
  assert.deepEqual((await mine()).map(q => [q.token, q.state, q.total]), [[token, 'open', null]]);
  const id = (await call('GET', '/staff/quotes', undefined, owner)).body.quotes.find((q: { token: string }) => q.token === token).id;
  await call('POST', `/staff/quotes/${id}/answer`, { total: 300, days: 14 }, owner);
  assert.deepEqual((await mine()).map(q => [q.state, q.total]), [['quoted', 300]]);
  const inside = (await call('POST', '/quotes', { ...contact, email: 'quotes-third@example.com', language: 'ar', line: { productId: 1, qty: 500, options: { sides: 's1', finish: 'none' } } }, me)).body.quote.token;
  assert.equal((await pool!.query('SELECT email FROM quote_requests WHERE token = $1', [inside])).rows[0].email, mail);   // whatever address the browser sent, the price goes to the account's
  assert.deepEqual((await mine()).map(q => q.token), [inside, token]);                                     
  await pool!.query('UPDATE customers SET email_verified = false WHERE email = $1', [mail]);
  assert.deepEqual((await mine()).map(q => q.token), [inside]);                                              // an address nobody has proved is theirs opens nothing
  assert.equal((await call('POST', '/me/delete', { confirm: 'DELETE' }, me)).status, 200);
  assert.deepEqual((await pool!.query('SELECT token FROM quote_requests WHERE token = ANY($1)', [[token, inside, foreign]])).rows.map(r => r.token), [foreign]);
});

test('a proof: sent from the back office, seen on the order page, changes asked, approved; printing waits for the answer', { skip }, async () => {
  const o = (await order([{ productId: 1, qty: 100, options: { sides: 's1', finish: 'none' } }])).body.order, t = `?token=${o.accessToken}`;
  await withTx(pool!, db => simulatePaid(db, o.orderId));
  const { default: sharp } = await import('sharp');
  const png = await sharp({ create: { width: 60, height: 40, channels: 3, background: '#123456' } }).png().toBuffer();
  const send = async () => {
    const p = await call('POST', `/staff/orders/${o.orderId}/proof/prepare`, { fileName: 'proof.png', size: png.length, contentType: 'image/png' }, worker); assert.equal(p.status, 200);
    assert.equal((await app.request(p.body.upload.url, { method: 'PUT', headers: { ...p.body.upload.headers, cookie: worker }, body: new Uint8Array(png) })).status, 200);
    return call('POST', `/staff/orders/${o.orderId}/proof`, { storageKey: p.body.key }, worker);
  };
  assert.equal((await call('GET', `/orders/${o.number}/proof/image${t}`)).status, 404);
  assert.equal((await send()).body.version, 1);
  const view = async () => (await call('GET', `/orders/${o.number}${t}`)).body.order;
  assert.deepEqual([(await view()).stage, (await view()).proof.status], ['new', 'sent']);                   // still in Received, so it stays on the board
  assert.equal((await app.request(`/orders/${o.number}/proof/image${t}`)).headers.get('content-type'), 'image/jpeg');
  assert.equal((await app.request(`/orders/${o.number}/proof/image?token=wrong`)).status, 404);
  const who = { kind: 'staff', id: 1, role: 'owner' } as never;
  await assert.rejects(withTx(pool!, db => advance(db, who, o.orderId, { expectedStage: 'new' })), /has not approved/);
  assert.ok((await call('POST', `/orders/${o.number}/proof${t}`, { decision: 'changes' })).status >= 400);  // say what to change
  assert.equal((await call('POST', `/orders/${o.number}/proof${t}`, { decision: 'changes', comment: 'Bigger logo' })).status, 200);
  assert.equal((await call('GET', `/staff/orders/${o.orderId}/proofs`, undefined, worker)).body.proofs[0].comment, 'Bigger logo');
  assert.equal((await send()).body.version, 2);
  assert.equal((await call('POST', `/orders/${o.number}/proof${t}`, { decision: 'approved' })).status, 200);
  assert.equal((await view()).proof.status, 'approved');
  assert.ok((await call('POST', `/orders/${o.number}/proof${t}`, { decision: 'approved' })).status >= 400); // answered already
  await withTx(pool!, db => advance(db, who, o.orderId, { expectedStage: 'new' }));
  assert.ok((await call('POST', `/staff/orders/${o.orderId}/proof`, { storageKey: 'orders/999/proof/x.png' }, worker)).status >= 400);
});
