import { createPublicKey, sign, verify as verifySig } from 'node:crypto';
import { APP_BUNDLE_ID, parseP8 } from '../apns.ts';
import type { Settings } from '../settings.ts';
import type { Trip } from './google.ts';

/**
 * Sign in with Apple. On the website: Apple's own page, then a form Apple posts back (code flow). In the iPhone app: the phone's native
 * sheet, whose identity token is checked here against Apple's public keys. One .p8 key serves both this and the app's notifications.
 */
const APPLE = 'https://appleid.apple.com';
export type AppleKeys = { servicesId: string | null; teamId: string; keyId: string; privateKey: string };
type Jwk = Record<string, unknown> & { kid?: string };
type FetchLike = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
type Claims = { iss?: string; aud?: string; exp?: number; iat?: number; nonce?: string; sub?: string; email?: string; email_verified?: boolean | string };
const part = (s: string) => JSON.parse(Buffer.from(s, 'base64url').toString()) as unknown;
const b64 = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url');

/** The key may be the one already saved for notifications; its own fields win when they are filled in. */
export async function appleKeys(settings: Settings | undefined): Promise<AppleKeys | null> {
  if (!settings) return null;
  const own = await settings.values('applelogin'), push = await settings.values('apns');
  const mine = !!own.private_key, keyId = ((mine ? own.key_id : push.key_id) ?? '').trim(), privateKey = (mine ? own.private_key : push.private_key) ?? '', teamId = (own.team_id || push.team_id || '').trim();
  if (!/^[A-Z0-9]{10}$/.test(keyId) || !/^[A-Z0-9]{10}$/.test(teamId) || !privateKey) return null;
  try { parseP8(privateKey); } catch { return null; }
  const servicesId = (own.services_id ?? '').trim();
  return { servicesId: /^[\w.-]{5,120}$/.test(servicesId) && servicesId !== APP_BUNDLE_ID ? servicesId : null, teamId, keyId, privateKey };
}

/** Apple wants a short-lived token signed with the .p8 key instead of a fixed secret. */
export function clientSecret(k: AppleKeys, clientId: string, now = Date.now()) {
  const iat = Math.floor(now / 1000), body = `${b64({ alg: 'ES256', kid: k.keyId })}.${b64({ iss: k.teamId, iat, exp: iat + 300, aud: APPLE, sub: clientId })}`;
  return `${body}.${sign('sha256', Buffer.from(body), { key: parseP8(k.privateKey), dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
}

export const appleConsentUrl = (servicesId: string, redirectUri: string, t: Trip) => `${APPLE}/auth/authorize?${new URLSearchParams({ client_id: servicesId, redirect_uri: redirectUri, response_type: 'code', response_mode: 'form_post', scope: 'name email', state: t.state, nonce: t.nonce })}`;

const form = (o: Record<string, string>) => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o).toString(), signal: AbortSignal.timeout(10_000) });
export async function appleToken(k: AppleKeys, clientId: string, code: string, redirectUri: string | null, f: FetchLike): Promise<{ id_token: string; refresh_token?: string }> {
  const r = await f(`${APPLE}/auth/token`, form({ client_id: clientId, client_secret: clientSecret(k, clientId), code, grant_type: 'authorization_code', ...(redirectUri ? { redirect_uri: redirectUri } : {}) }));
  const j = await r.json().catch(() => null) as { id_token?: string; refresh_token?: string; error?: string } | null;
  if (!r.ok || !j?.id_token) throw new Error(`Apple refused the sign-in (HTTP ${r.status}${j?.error ? `: ${String(j.error).slice(0, 60)}` : ''})`);
  return { id_token: j.id_token, refresh_token: j.refresh_token };
}
/** "Test connection": a made-up code. Apple answers invalid_grant when the key and the Services ID are right, invalid_client when they are not. */
export async function testApple(k: AppleKeys, redirectUri: string, f: FetchLike) {
  try { await appleToken(k, k.servicesId!, 'test', redirectUri, f); return { ok: true, message: '' }; }
  catch (e) { const m = e instanceof Error ? e.message : String(e), ok = m.includes('invalid_grant'); return { ok, message: ok ? 'Apple accepted the key and the Services ID' : m }; }
}
/** Tells Apple the account is gone (App Store rule when a customer deletes their account). Best effort. */
export const appleRevoke = async (k: AppleKeys, clientId: string, token: string, f: FetchLike) => { try { return (await f(`${APPLE}/auth/revoke`, form({ client_id: clientId, client_secret: clientSecret(k, clientId), token, token_type_hint: 'refresh_token' }))).ok; } catch { return false; } };

function checked(c: Claims, aud: string, nonce?: string) {
  if (c.iss !== APPLE) throw new Error('wrong issuer');
  if (c.aud !== aud) throw new Error('wrong audience');
  if (!c.exp || c.exp * 1000 < Date.now()) throw new Error('expired token');
  if (nonce !== undefined && c.nonce !== nonce) throw new Error('wrong nonce');
  if (!c.sub) throw new Error('no subject');
  return { sub: c.sub, email: c.email && String(c.email_verified) !== 'false' ? c.email.toLowerCase() : undefined };
}
/** For a token that came straight from Apple's server over TLS: its claims are checked. */
export const readAppleToken = (idToken: string, servicesId: string, nonce: string) => checked(part(idToken.split('.')[1] ?? '') as Claims, servicesId, nonce);

/** For a token handed over by the app: the signature is checked too. */
export function createAppleVerifier(f: FetchLike = fetch as never, aud = APP_BUNDLE_ID) {
  let keys: { at: number; list: Jwk[] } = { at: 0, list: [] };
  const load = async () => { const r = await f(`${APPLE}/auth/keys`, { signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Error('Apple keys not available'); keys = { at: Date.now(), list: ((await r.json()) as { keys: typeof keys.list }).keys }; };
  return { verify: async (token: string) => {
    const [h, p, s] = token.split('.'); if (!h || !p || !s) throw new Error('not a token');
    const head = part(h) as { alg?: string; kid?: string }; if (head.alg !== 'RS256') throw new Error('wrong algorithm');
    if (Date.now() - keys.at > 6 * 36e5) await load();
    let k = keys.list.find(x => x.kid === head.kid);
    if (!k && Date.now() - keys.at > 60_000) { await load(); k = keys.list.find(x => x.kid === head.kid); }   // Apple changes its keys now and then
    if (!k || !verifySig('RSA-SHA256', Buffer.from(`${h}.${p}`), createPublicKey({ key: k as never, format: 'jwk' }), Buffer.from(s, 'base64url'))) throw new Error('bad signature');
    const c = part(p) as Claims;
    if (!c.iat || Math.abs(Date.now() / 1000 - c.iat) > 600) throw new Error('old token');   // the app hands it over at once
    return checked(c, aud);
  } };
}
