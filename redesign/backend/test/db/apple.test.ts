// Sign in with Apple (website form flow and the app's identity token), with a stand-in for Apple itself (npm run test:db).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';
import { createPool } from '../../src/db/pool.ts';
import { buildApp } from '../../src/http/app.ts';
import { createSettings } from '../../src/settings.ts';
import { createSealer } from '../../src/secrets.ts';
import { createAppleVerifier } from '../../src/auth/apple.ts';
import { ensureSeed } from './seed.ts';

const url = process.env.DATABASE_URL, pool = url ? createPool(url) : null, skip = !url && 'DATABASE_URL not set (run npm run test:db)';
const WEB = 'com.primeprintco.web', APP = 'com.primeprintco.app';
const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' }), p8 = ec.privateKey.export({ type: 'pkcs8', format: 'pem' }) as string;
const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }), other = generateKeyPairSync('rsa', { modulusLength: 2048 });
const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (c: object, key = rsa.privateKey) => { const b = `${enc({ alg: 'RS256', kid: 'k1' })}.${enc(c)}`; return `${b}.${sign('RSA-SHA256', Buffer.from(b), key).toString('base64url')}`; };
const now = () => Math.floor(Date.now() / 1000);
const good = (over: object = {}) => ({ iss: 'https://appleid.apple.com', aud: WEB, iat: now(), exp: now() + 600, sub: 'a-1', email: 'Apple.Buyer@example.com', email_verified: 'true', ...over });
let app: ReturnType<typeof buildApp>, claims: object = {}, calls: { url: string; body: URLSearchParams }[] = [];
const settings = pool ? createSettings(pool, createSealer('apple-test-secret-1')) : null;
const appleFetch = async (u: string, i?: { body?: string }) => {
  if (u.endsWith('/auth/keys')) return { ok: true, status: 200, json: async () => ({ keys: [{ ...rsa.publicKey.export({ format: 'jwk' }), kid: 'k1' }] }) };
  const body = new URLSearchParams(i?.body); calls.push({ url: u, body });
  if (body.get('code') === 'test') return { ok: false, status: 400, json: async () => ({ error: 'invalid_grant' }) };
  return { ok: true, status: 200, json: async () => ({ id_token: jwt(claims), refresh_token: 'r-secret' }) };
};
const start = async (q = '') => { const r = await app.request(`/auth/apple/start${q}`), to = new URL(r.headers.get('location')!), set = r.headers.get('set-cookie') ?? ''; return { to, set, cookie: set.split(';')[0], state: to.searchParams.get('state')!, nonce: to.searchParams.get('nonce')! }; };
const finish = (t: { cookie: string; state: string }, form: Record<string, string> = {}, origin = 'https://appleid.apple.com') => app.request('/auth/apple/callback', { method: 'POST', headers: { cookie: t.cookie, origin, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ code: 'abc', state: t.state, ...form }).toString() });
const session = (r: Response) => /(?:^|, )(ps=[^;]+)/.exec(r.headers.get('set-cookie') ?? '')?.[1];
const me = async (c: string) => ((await (await app.request('/me', { headers: { cookie: c } })).json()) as { customer: { id: number; email: string; name: string } }).customer;

before(async () => {
  if (!pool) return;
  await ensureSeed(pool);
  app = buildApp({ pool, mailer: { sendLoginCode: async () => {} }, apple: createAppleVerifier(appleFetch as never), config: { cookieSecure: true, allowedOrigins: [], codePepper: 'pepper-for-the-apple-test', sessionDays: 30, rateLimit: false, trustProxy: false, settings: settings!, appleFetch, marketing: { siteUrl: 'https://primekw.net' } } } as never);
});
after(async () => { await pool?.query("DELETE FROM integration_settings WHERE provider IN ('applelogin', 'apns')").catch(() => undefined); await pool?.end(); });

test('off until the Services ID and the key are saved; the push key is reused', { skip }, async () => {
  const on = async () => ((await (await app.request('/config/public')).json()) as { appleLogin: boolean }).appleLogin;
  await settings!.save('applelogin', null as never, { services_id: WEB }, []);
  assert.equal(await on(), false); assert.equal((await start()).to.href, 'https://primekw.net/#/account');
  await settings!.save('apns', null as never, { key_id: 'ABCDE12345', team_id: 'QG9799FGXB', private_key: p8, environment: 'production' }, []);
  assert.equal(await on(), true);
  await settings!.save('applelogin', null as never, { services_id: APP }, []); assert.equal(await on(), false);   // the app's own id is a common mix-up
  await settings!.save('applelogin', null as never, { services_id: WEB }, []);
});

test('a key that is not a .p8 is refused when it is saved', { skip }, async () => {
  await assert.rejects(settings!.save('apns', null as never, { private_key: 'ABCDE12345' }, []), /not the text of a .p8 key/);
});

test('the website: a new customer signs in, keeps the account later, and the client secret is signed with the key', { skip }, async () => {
  const t = await start('?back=checkout');
  assert.deepEqual([t.to.origin, t.to.searchParams.get('client_id'), t.to.searchParams.get('redirect_uri'), t.to.searchParams.get('response_mode')], ['https://appleid.apple.com', WEB, 'https://primekw.net/auth/apple/callback', 'form_post']);
  assert.match(t.set, /SameSite=None/); assert.match(t.set, /Secure/); assert.match(t.set, /HttpOnly/);
  claims = good({ nonce: t.nonce }); calls = [];
  const r = await finish(t, { user: JSON.stringify({ name: { firstName: 'Apple', lastName: 'Buyer' } }) });
  assert.deepEqual([r.status, r.headers.get('location')], [303, 'https://primekw.net/#/checkout']);
  const [h, p, s] = calls[0].body.get('client_secret')!.split('.');
  assert.ok(verify('sha256', Buffer.from(`${h}.${p}`), { key: createPublicKey(ec.publicKey.export({ type: 'spki', format: 'pem' })), dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')));
  const a = await me(session(r)!); assert.deepEqual([a.email, a.name], ['apple.buyer@example.com', 'Apple Buyer']);
  const kept = (await pool!.query('SELECT apple_refresh FROM customers WHERE id = $1', [a.id])).rows[0].apple_refresh as string;
  assert.ok(kept && !kept.includes('r-secret'));                                                               // never stored readable
  const t2 = await start(); claims = good({ nonce: t2.nonce, email: undefined });                               // later answers may come without an email or a name
  assert.equal((await me(session(await finish(t2))!)).id, a.id);
});

test('a forged, stale or cancelled answer signs nobody in', { skip }, async () => {
  const refused = (r: Response) => { assert.equal(r.headers.get('location'), 'https://primekw.net/#/account?apple=failed'); assert.equal(session(r), undefined); };
  for (const bad of [{ aud: APP }, { iss: 'https://evil.example' }, { nonce: 'x' }, { exp: 1 }, { sub: 'a-9', email_verified: 'false' }]) { const t = await start(); claims = good({ nonce: t.nonce, ...bad }); refused(await finish(t)); }
  const t = await start(); claims = good({ nonce: t.nonce });
  refused(await finish(t, { state: 'other' })); refused(await finish({ ...t, cookie: '' }));
  assert.equal((await finish(t, {}, 'https://evil.example')).status, 403);
  const no = await finish(t, { error: 'user_cancelled_authorize' }); assert.equal(no.headers.get('location'), 'https://primekw.net/#/account'); assert.equal(session(no), undefined);
});

test('the app: only a fresh token that Apple signed for our app is accepted, and deleting the account tells Apple', { skip }, async () => {
  const send = (identityToken: string) => app.request('/auth/apple', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ identityToken, authorizationCode: 'c', firstName: 'App', lastName: 'Buyer' }) });
  const mine = { aud: APP, sub: 'a-2', email: 'app.buyer@example.com' };
  for (const bad of [jwt(good()), jwt(good(mine), other.privateKey), jwt(good({ ...mine, exp: 1 })), jwt(good({ ...mine, iat: now() - 3600 })), 'x.y.z', `${enc({ alg: 'none', kid: 'k1' })}.${enc(good(mine))}.x`]) assert.equal((await send(bad)).status, 401);
  claims = good(mine); calls = [];
  const r = await send(jwt(good(mine))); assert.equal(r.status, 200);
  assert.deepEqual([calls[0].body.get('client_id'), calls[0].body.get('redirect_uri')], [APP, null]);
  const cookie = session(r)!; assert.equal((await me(cookie)).name, 'App Buyer');
  calls = [];
  const del = await app.request('/me/delete', { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ confirm: 'DELETE' }) });
  assert.equal(del.status, 200, await del.text());
  assert.deepEqual([calls[0]?.url, calls[0]?.body.get('token'), calls[0]?.body.get('client_id')], ['https://appleid.apple.com/auth/revoke', 'r-secret', APP]);
});
