// Staff accounts: own password and the team (npm run test:db).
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
const login = async (email: string, password = 'a-long-password') => { const r = await app.request('/staff/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) }); return r.status === 200 ? r.headers.get('set-cookie')!.split(';')[0] : ''; };

test('anyone can change their own password; other devices are signed out; weak or wrong ones are refused', { skip }, async () => {
  const a = await login('staff@example.com'), b = await login('staff@example.com');
  assert.equal((await post(a, '/staff/password', { current: 'wrong-password-1', next: 'a-new-long-password' })).status, 422);
  assert.equal((await post(a, '/staff/password', { current: 'a-long-password', next: 'short' })).status, 400);
  assert.equal((await post(a, '/staff/password', { current: 'a-long-password', next: 'a-new-long-password' })).status, 200);
  assert.equal((await app.request('/staff/me', { headers: { cookie: a } })).status, 200);       // this device stays signed in
  assert.equal((await app.request('/staff/me', { headers: { cookie: b } })).status, 401);       // the other one does not
  assert.equal(await login('staff@example.com'), '');                                            // the old password no longer works
  assert.ok(await login('staff@example.com', 'a-new-long-password'));
  await pool!.query('UPDATE staff SET password_hash = $1 WHERE email = $2', [await hashPassword('a-long-password'), 'staff@example.com']);
});

test('only the owner manages the team; the last owner cannot be removed; deactivating ends sessions', { skip }, async () => {
  await pool!.query("SELECT setval(pg_get_serial_sequence('staff', 'id'), (SELECT max(id) FROM staff))");   // the seed inserts fixed ids
  const owner = await login('owner@example.com'), worker = await login('staff@example.com');
  assert.equal((await app.request('/staff/team', { headers: { cookie: worker } })).status, 403);
  assert.equal((await post(worker, '/staff/team', { email: 'x@example.com', name: 'X', role: 'owner', password: 'a-long-password-1' })).status, 403);
  const made = await post(owner, '/staff/team', { email: 'new@example.com', name: 'New Person', role: 'employee', password: 'a-long-password-1' });
  assert.equal(made.status, 201);
  assert.equal((await post(owner, '/staff/team', { email: 'new@example.com', name: 'Dup', role: 'employee', password: 'a-long-password-1' })).status, 409);
  assert.equal((await post(owner, '/staff/team', { email: 'weak@example.com', name: 'Weak', role: 'employee', password: 'short' })).status, 400);
  const mine = await login('new@example.com', 'a-long-password-1'); assert.ok(mine);
  const id = (await made.json()).id;
  assert.equal((await post(owner, `/staff/team/${id}`, { active: false })).status, 200);
  assert.equal((await app.request('/staff/me', { headers: { cookie: mine } })).status, 401);    // signed out at once
  assert.equal(await login('new@example.com', 'a-long-password-1'), '');                         // and cannot sign in again
  const ownerId = (await pool!.query("SELECT id FROM staff WHERE email = 'owner@example.com'")).rows[0].id;
  assert.equal((await post(owner, `/staff/team/${ownerId}`, { role: 'employee' })).status, 422);  // not even themselves
  const list = await (await app.request('/staff/team', { headers: { cookie: owner } })).text();
  assert.ok(!list.includes('password'), 'no password data in the team list');
});

test('the owner can delete an account; never themselves or the last owner; employees cannot', { skip }, async () => {
  const owner = await login('owner@example.com'), worker = await login('staff@example.com');
  const made = await post(owner, '/staff/team', { email: 'gone@example.com', name: 'Gone', role: 'employee', password: 'a-long-password-1' });
  const id = (await made.json()).id;
  const del = (cookie: string, i: number) => app.request(`/staff/team/${i}`, { method: 'DELETE', headers: { cookie, 'content-type': 'application/json' } });
  assert.equal((await del(worker, id)).status, 403);
  assert.equal((await del(owner, id)).status, 200);
  assert.equal(await login('gone@example.com', 'a-long-password-1'), '');
  assert.equal((await del(owner, id)).status, 404);
  const ownerId = (await pool!.query("SELECT id FROM staff WHERE email = 'owner@example.com'")).rows[0].id;
  assert.equal((await del(owner, ownerId)).status, 422);
  assert.ok((await pool!.query("SELECT 1 FROM audit_log WHERE action = 'staff.delete'")).rowCount);
});
