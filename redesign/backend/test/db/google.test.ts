// Continue with Google, with a stand-in for Google itself (npm run test:db).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createPool } from '../../src/db/pool.ts';
import { buildApp } from '../../src/http/app.ts';
import { createSettings } from '../../src/settings.ts';
import { createSealer } from '../../src/secrets.ts';
import { ensureSeed } from './seed.ts';

const url = process.env.DATABASE_URL, pool = url ? createPool(url) : null, skip = !url && 'DATABASE_URL not set (run npm run test:db)';
const CLIENT = '123-abc.apps.googleusercontent.com';
let app: ReturnType<typeof buildApp>, claims: Record<string, unknown> = {}, asked: URLSearchParams | null = null;
const settings = pool ? createSettings(pool, createSealer('google-test-secret-1')) : null;
const jwt = (c: object) => `x.${Buffer.from(JSON.stringify(c)).toString('base64url')}.y`;
const start = async (q = '') => {
  const r = await app.request(`/auth/google/start${q}`), to = new URL(r.headers.get('location')!);
  return { to, cookie: (r.headers.get('set-cookie') ?? '').split(';')[0], state: to.searchParams.get('state')!, nonce: to.searchParams.get('nonce')! };
};
const finish = (t: { cookie: string; state: string }, over = '') => app.request(`/auth/google/callback?code=abc&state=${encodeURIComponent(over || t.state)}`, { headers: { cookie: t.cookie } });
const session = (r: Response) => /(?:^|, )(ps=[^;]+)/.exec(r.headers.get('set-cookie') ?? '')?.[1];
const good = (nonce: string, over: object = {}) => ({ iss: 'https://accounts.google.com', aud: CLIENT, exp: Date.now() / 1000 + 600, nonce, sub: 'g-1', email: 'Google.Buyer@example.com', email_verified: true, name: 'Google Buyer', ...over });

before(async () => {
  if (!pool) return;
  await ensureSeed(pool);
  const googleFetch = async (_u: string, i: { body: string }) => { asked = new URLSearchParams(i.body); return { ok: true, status: 200, json: async () => ({ id_token: jwt(claims) }) }; };
  app = buildApp({ pool, mailer: { sendLoginCode: async () => {} }, apple: { verify: async () => { throw new Error('no'); } }, config: { cookieSecure: true, allowedOrigins: [], codePepper: 'p', sessionDays: 30, rateLimit: false, trustProxy: false, settings: settings!, googleFetch, marketing: { siteUrl: 'https://primekw.net' } } } as never);
});
after(async () => { await pool?.query("DELETE FROM integration_settings WHERE provider = 'googlelogin'").catch(() => undefined); await pool?.end(); });

test('off until both values are saved', { skip }, async () => {
  assert.equal(((await (await app.request('/config/public')).json()) as { googleLogin: boolean }).googleLogin, false);
  assert.equal((await start()).to.href, 'https://primekw.net/#/account');
  await settings!.save('googlelogin', null as never, { client_id: CLIENT, client_secret: 'shh' }, []);
  const pub = await (await app.request('/config/public')).text();
  assert.ok(pub.includes('"googleLogin":true') && !pub.includes('shh'));
});

test('a new customer signs in, returns to the same account, and an existing email account is linked', { skip }, async () => {
  const t = await start('?back=checkout&lang=en');
  assert.deepEqual([t.to.origin, t.to.searchParams.get('client_id'), t.to.searchParams.get('redirect_uri'), t.to.searchParams.get('code_challenge_method')], ['https://accounts.google.com', CLIENT, 'https://primekw.net/auth/google/callback', 'S256']);
  claims = good(t.nonce);
  const r = await finish(t); assert.equal(r.headers.get('location'), 'https://primekw.net/#/checkout');
  assert.ok(asked!.get('code_verifier')!.length >= 43 && asked!.get('client_secret') === 'shh');
  const me = async (c: string) => ((await (await app.request('/me', { headers: { cookie: c } })).json()) as { customer: { id: number; email: string; name: string } }).customer;
  const a = await me(session(r)!); assert.deepEqual([a.email, a.name], ['google.buyer@example.com', 'Google Buyer']);
  for (const [back, to] of [['contact', 'contact/quote'], ['https://evil.example', 'account']]) { const x = await start(`?back=${encodeURIComponent(back)}`); claims = good(x.nonce); assert.equal((await finish(x)).headers.get('location'), `https://primekw.net/#/${to}`); }   // only our own pages
  const t2 = await start(); claims = good(t2.nonce, { email: 'moved@example.com' });                      // the Google id decides, even if the address changed
  assert.equal((await me(session(await finish(t2))!)).id, a.id);

  await pool!.query("INSERT INTO customers (email, name) VALUES ('linked@example.com', 'Old Name') ON CONFLICT DO NOTHING");
  const t3 = await start(); claims = good(t3.nonce, { sub: 'g-2', email: 'linked@example.com' });
  assert.equal((await me(session(await finish(t3))!)).name, 'Old Name');
});

test('a forged, stale or unverified answer signs nobody in', { skip }, async () => {
  const refused = async (r: Response) => { assert.equal(r.headers.get('location'), 'https://primekw.net/#/account?google=failed'); assert.equal(session(r), undefined); };
  for (const bad of [{ aud: 'other' }, { iss: 'https://evil.example' }, { nonce: 'x' }, { exp: 1 }, { email_verified: false }]) { const t = await start(); claims = good(t.nonce, bad); await refused(await finish(t)); }
  const t = await start(); claims = good(t.nonce);
  await refused(await finish(t, 'other-state'));
  await refused(await finish({ ...t, cookie: '' }));
  await refused(await finish({ ...t, cookie: `${t.cookie.slice(0, -3)}abc` }));
});
