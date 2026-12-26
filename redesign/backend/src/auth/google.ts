import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Continue with Google (OpenID Connect, authorization code + PKCE). Everything secret stays on the server: the browser only
 * follows two redirects. The ID token comes straight from Google over TLS, so its claims are checked, not its signature.
 */
export type GoogleKeys = { clientId: string; clientSecret: string };
export type GoogleUser = { sub: string; email: string; name: string | null };
export type Trip = { state: string; nonce: string; verifier: string; back: 'account' | 'checkout' | 'contact/quote'; at: number };
type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
const rnd = () => randomBytes(24).toString('base64url');
const MINUTES = 10;

/** Where the sign-in button was: only these pages can be returned to. */
export const tripBack = (v: string | undefined): Trip['back'] => (v === 'checkout' ? 'checkout' : v === 'contact' ? 'contact/quote' : 'account');
export const newTrip = (back: Trip['back']): Trip => ({ state: rnd(), nonce: rnd(), verifier: rnd() + rnd(), back, at: Date.now() });
const mac = (body: string, secret: string) => createHmac('sha256', secret).update(`google-login:${body}`).digest('base64url');
/** The trip is kept in a signed, short-lived cookie, so the answer can only be used by the browser that asked. */
export const sealTrip = (t: Trip, secret: string) => { const b = Buffer.from(JSON.stringify(t)).toString('base64url'); return `${b}.${mac(b, secret)}`; };
export function openTrip(v: string | undefined, secret: string): Trip | null {
  const [b, s] = (v ?? '').split('.'); if (!b || !s) return null;
  const want = Buffer.from(mac(b, secret)), got = Buffer.from(s);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try { const t = JSON.parse(Buffer.from(b, 'base64url').toString()) as Trip; return Date.now() - t.at < MINUTES * 60e3 ? t : null; } catch { return null; }
}

export function consentUrl(k: GoogleKeys, redirectUri: string, t: Trip, lang: 'ar' | 'en') {
  const q = new URLSearchParams({ client_id: k.clientId, redirect_uri: redirectUri, response_type: 'code', scope: 'openid email profile', state: t.state, nonce: t.nonce, prompt: 'select_account', hl: lang,
    code_challenge: createHash('sha256').update(t.verifier).digest('base64url'), code_challenge_method: 'S256' });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

export async function redeemCode(k: GoogleKeys, redirectUri: string, code: string, t: Trip, fetchImpl: FetchLike = fetch as never): Promise<GoogleUser> {
  const r = await fetchImpl('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(10_000),
    body: new URLSearchParams({ code, client_id: k.clientId, client_secret: k.clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code', code_verifier: t.verifier }).toString() });
  const j = await r.json().catch(() => null) as { id_token?: string; error?: string } | null;
  if (!r.ok || !j?.id_token) throw new Error(`Google refused the sign-in (HTTP ${r.status}${j?.error ? `: ${String(j.error).slice(0, 60)}` : ''})`);
  const c = JSON.parse(Buffer.from(j.id_token.split('.')[1] ?? '', 'base64url').toString()) as { iss?: string; aud?: string; exp?: number; nonce?: string; sub?: string; email?: string; email_verified?: boolean | string; name?: string };
  if (c.iss !== 'https://accounts.google.com' && c.iss !== 'accounts.google.com') throw new Error('wrong issuer');
  if (c.aud !== k.clientId) throw new Error('wrong audience');
  if (!c.exp || c.exp * 1000 < Date.now()) throw new Error('expired token');
  if (c.nonce !== t.nonce) throw new Error('wrong nonce');
  if (!c.sub || !c.email || (c.email_verified !== true && c.email_verified !== 'true')) throw new Error('the Google account has no verified email');
  return { sub: c.sub, email: c.email.toLowerCase(), name: c.name?.trim().slice(0, 100) || null };
}
