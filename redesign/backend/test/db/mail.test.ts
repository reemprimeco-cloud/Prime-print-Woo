// Email through Resend: sign-in codes and order updates (npm run test:db). Resend is replaced by a fake.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createPool, withTx } from '../../src/db/pool.ts';
import { createOrder } from '../../src/orders.ts';
import { simulatePaid } from '../../src/orderFlow.ts';
import { createSealer } from '../../src/secrets.ts';
import { createSettings } from '../../src/settings.ts';
import { createMailer } from '../../src/mail/mailer.ts';
import { ensureSeed } from './seed.ts';

const url = process.env.DATABASE_URL;
const pool = url ? createPool(url) : null;
const skip = !url && 'DATABASE_URL not set (run npm run test:db)';
const address = { governorateId: 1, areaId: 1, block: '10', street: 'Baghdad St', recipient: 'Test', phone: '+96555501234' };
const sent: { headers: Record<string, string>; body: any }[] = [];   // eslint-disable-line @typescript-eslint/no-explicit-any
let refuse = false;
const fetchImpl = async (_u: string, i: { headers: Record<string, string>; body: string }) => { sent.push({ headers: i.headers, body: JSON.parse(i.body) }); return refuse ? { ok: false, status: 403, json: async () => ({ message: 'domain not verified' }) } : { ok: true, status: 200, json: async () => ({ id: 'msg_' + sent.length }) }; };
before(async () => { if (pool) await ensureSeed(pool); });
after(async () => { await pool?.end(); });

test('without a key: sign-in codes fail on production, print on the test site; with a key they are emailed', { skip }, async () => {
  const settings = createSettings(pool!, createSealer('mail-test-secret-1234'));
  const prod = createMailer({ settings, siteUrl: 'https://shop.test', pool: pool!, fetchImpl: fetchImpl as never });
  await assert.rejects(() => prod.sendLoginCode('a@example.com', '123456', 'en'));
  const test_ = createMailer({ settings, siteUrl: 'https://shop.test', pool: pool!, fetchImpl: fetchImpl as never, logCodes: true });
  await test_.sendLoginCode('a@example.com', '123456', 'en');
  assert.equal(sent.length, 0);
  await settings.save('resend', 1, { api_key: 're_test_key_9999', from: 'Prime Printing <sales@primekw.net>' }, []);
  await prod.sendLoginCode('a@example.com', '654321', 'ar');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].headers.Authorization, 'Bearer re_test_key_9999');
  assert.deepEqual(sent[0].body.to, ['a@example.com']);
  assert.equal(sent[0].body.from, 'Prime Printing <sales@primekw.net>');
  assert.ok(sent[0].body.html.includes('654321') && sent[0].body.html.includes('dir="rtl"'));
  assert.ok(sent[0].body.html.includes('cid:prime-logo') && sent[0].body.attachments[0].content_id === 'prime-logo');   // the logo travels inside the email
});

test('a paid order queues a confirmation that is emailed once, with the tracking link; a refusal is recorded, not thrown', { skip }, async () => {
  const settings = createSettings(pool!, createSealer('mail-test-secret-1234'));
  const m = createMailer({ settings, siteUrl: 'https://shop.test', pool: pool!, fetchImpl: fetchImpl as never });
  await pool!.query("DELETE FROM notifications");
  const o = await withTx(pool!, db => createOrder(db, { contact: { email: 'buyer@example.com', name: 'Sara <b>', phone: '+96555501234' }, paymentMethod: 'knet', lines: [{ productId: 1, qty: 100 }], delivery: { method: 'delivery', address } }));
  await withTx(pool!, db => simulatePaid(db, o.orderId));
  const before = sent.length;
  assert.deepEqual(await m.flush(), { sent: 1, failed: 0 });
  const mail = sent[before].body;
  assert.deepEqual(mail.to, ['buyer@example.com']);
  assert.ok(mail.subject.includes(o.number));
  assert.ok(mail.html.includes(`https://shop.test/#/track/${o.number}/${o.accessToken}`));
  assert.ok(!mail.html.includes('Sara <b>') && mail.html.includes('Sara &lt;b&gt;'));       // names are escaped
  assert.deepEqual(await m.flush(), { sent: 0, failed: 0 });                               // nothing is sent twice
  await pool!.query("INSERT INTO notifications (customer_id, order_id, channel, template, language) VALUES (NULL, $1, 'email', 'order_ready', 'en')", [o.orderId]);
  refuse = true;
  assert.deepEqual(await m.flush(), { sent: 0, failed: 1 });
  const row = (await pool!.query("SELECT status, error FROM notifications WHERE template = 'order_ready'")).rows[0];
  assert.equal(row.status, 'failed'); assert.match(row.error, /403/);
  refuse = false;
});
