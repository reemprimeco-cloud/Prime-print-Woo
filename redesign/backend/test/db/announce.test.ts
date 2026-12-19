// Announcement emails to past customers: daily batches, unsubscribe, provider limits (npm run test:db).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createPool } from '../../src/db/pool.ts';
import { buildApp, type AppConfig } from '../../src/http/app.ts';
import { sendAnnouncementBatch, unsubUrl } from '../../src/announce.ts';
import { newSiteMail } from '../../src/mail/templates.ts';
import { ensureSeed } from './seed.ts';

const url = process.env.DATABASE_URL;
const pool = url ? createPool(url) : null;
const skip = !url && 'DATABASE_URL not set (run npm run test:db)';
const secret = 'test-pepper';
const site = 'https://primekw.net';

before(async () => {
  if (!pool) return;
  await ensureSeed(pool);
  await pool.query("DELETE FROM announcements WHERE slug LIKE 'test-%'");
  await pool.query("DELETE FROM email_suppressions WHERE email LIKE '%@announce.test'");
});
after(async () => { await pool?.end(); });

const make = async (slug: string, emails: string[]) => {
  const id = (await pool!.query<{ id: number }>("INSERT INTO announcements (slug, released, meta) VALUES ($1, true, '{\"code\":\"NEWPRIME10\",\"percent\":10,\"until\":\"2027-01-31\"}') RETURNING id", [slug])).rows[0].id;
  for (const e of emails) await pool!.query('INSERT INTO announcement_recipients (announcement_id, email, name) VALUES ($1, $2, $3)', [id, e, 'Test Person']);
  return id;
};
const deps = (send: (to: string) => Promise<string>) => ({
  pool: pool!, siteUrl: site, secret,
  send: (to: string) => send(to),
  build: (r: { email: string; name: string | null; unsubscribe: string }) => newSiteMail({ name: r.name, code: 'NEWPRIME10', percent: 10, until: '2027-01-31', siteUrl: site, unsubscribe: r.unsubscribe }),
});

test('sends in daily batches, skips unsubscribed people, stops at the provider limit', { skip }, async () => {
  await pool!.query("UPDATE announcement_recipients SET sent_at = now() - interval '2 days' WHERE status = 'sent'");   // earlier runs do not use up today's allowance
  const emails = ['a@announce.test', 'b@announce.test', 'c@announce.test', 'd@announce.test', 'e@announce.test'];
  await make('test-batches', emails);
  await pool!.query("INSERT INTO email_suppressions (email) VALUES ('b@announce.test')");
  const sent: string[] = [];
  const r1 = await sendAnnouncementBatch(deps(async to => { sent.push(to); return 'id'; }), 'test-batches', 2);
  assert.deepEqual([r1.sent, r1.left], [2, 2]);                                         // two today, b skipped, two waiting
  assert.ok(!sent.includes('b@announce.test'));
  const r2 = await sendAnnouncementBatch(deps(async to => { sent.push(to); return 'id'; }), 'test-batches', 2);
  assert.equal(r2.sent, 0);                                                             // today's allowance is used up
  const r3 = await sendAnnouncementBatch(deps(async () => { throw new Error('Email provider refused the message (HTTP 429: daily quota)'); }), 'test-batches', 10);
  assert.deepEqual([r3.sent, r3.failed, r3.left], [0, 0, 2]);                           // a 429 marks nothing failed: tomorrow it carries on
  await pool!.query("UPDATE announcements SET released = false WHERE slug = 'test-batches'");
  assert.equal((await sendAnnouncementBatch(deps(async () => 'id'), 'test-batches', 10)).skipped, 'not_released');
});

test('the email carries the code link, the app link and a one-click unsubscribe', { skip }, () => {
  const m = newSiteMail({ name: 'Sara Ali', code: 'NEWPRIME10', percent: 10, until: '2027-01-31', siteUrl: site, unsubscribe: unsubUrl(site, secret, 'x@announce.test') });
  assert.ok(m.html.includes(`${site}/?code=NEWPRIME10`) && m.html.includes('apps.apple.com') && m.html.includes('مرحباً Sara'));
  assert.ok(m.headers?.['List-Unsubscribe']?.includes('/unsubscribe?e=') && m.headers['List-Unsubscribe-Post'] === 'List-Unsubscribe=One-Click');
});

test('unsubscribe: opening the link only asks; confirming (or the one-click post) unsubscribes; a forged link does nothing', { skip }, async () => {
  const config: AppConfig = { cookieSecure: true, allowedOrigins: [site], codePepper: secret, sessionDays: 30, rateLimit: false, trustProxy: false } as AppConfig;
  const app = buildApp({ pool: pool!, mailer: { sendLoginCode: async () => undefined }, apple: { verify: async () => ({ sub: 'x' }) }, config });
  const link = new URL(unsubUrl(site, secret, 'z@announce.test'));
  const path = link.pathname + link.search;
  const opened = await app.request(path);
  assert.equal(opened.status, 200);
  assert.ok((await opened.text()).includes('<form method="post"'));
  const isOut = async () => (await pool!.query("SELECT 1 FROM email_suppressions WHERE email = 'z@announce.test'")).rows.length === 1;
  assert.equal(await isOut(), false);
  const confirmed = await app.request(path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' });
  assert.equal(confirmed.status, 200);
  assert.equal(await isOut(), true);
  assert.equal((await app.request('/unsubscribe?e=y%40announce.test&t=forged', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: '' })).status, 400);
});
