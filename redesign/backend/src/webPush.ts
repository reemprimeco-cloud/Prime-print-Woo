/**
 * Web Push for the back office (RFC 8030 delivery, RFC 8291 aes128gcm payload encryption, RFC 8292 VAPID), with Node's crypto only.
 * Used to tell staff phones about new paid orders. iPhone needs iOS 16.4+ and the back office added to the Home Screen.
 */
import { createECDH, createHmac, createCipheriv, createPrivateKey, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import type { Pool } from 'pg';
import type { Settings } from './settings.ts';
import { can, type Role } from './auth/permissions.ts';

export type VapidKeys = { publicKey: string; privateKey: string };   // base64url: 65-byte uncompressed point, 32-byte scalar
export type PushSub = { endpoint: string; p256dh: string; auth: string };

const b64u = (b: Buffer) => b.toString('base64url');
const unb64u = (s: string) => Buffer.from(s, 'base64url');
const hmac = (key: Buffer, data: Buffer) => createHmac('sha256', key).update(data).digest();

/** Only the browser vendors' push services. Anything else is refused, so a subscription can never make the server call an arbitrary address. */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^(.+\.)?push\.apple\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^push\.services\.mozilla\.com$/, /^(.+\.)?notify\.windows\.com$/, /^(.+\.)?push\.microsoft\.com$/];
export function validPushEndpoint(endpoint: string): boolean {
  try { const u = new URL(endpoint); return u.protocol === 'https:' && !u.port && PUSH_HOSTS.some(r => r.test(u.hostname)); } catch { return false; }
}

export function generateVapidKeys(): VapidKeys {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = privateKey.export({ format: 'jwk' }) as { x: string; y: string; d: string };
  return { publicKey: b64u(Buffer.concat([Buffer.from([4]), unb64u(jwk.x), unb64u(jwk.y)])), privateKey: jwk.d };
}

/** The VAPID header value for one push service origin. */
export function vapidAuth(audience: string, subject: string, k: VapidKeys, now = Date.now()): string {
  const pub = unb64u(k.publicKey);
  const key = createPrivateKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)), d: k.privateKey }, format: 'jwk' });
  const enc = (o: object) => b64u(Buffer.from(JSON.stringify(o)));
  const data = `${enc({ typ: 'JWT', alg: 'ES256' })}.${enc({ aud: audience, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })}`;
  const sig = sign('sha256', Buffer.from(data), { key, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${data}.${b64u(sig)}, k=${k.publicKey}`;
}

/** Encrypts one message for one subscription (a single aes128gcm record). */
export function encryptPayload(payload: Buffer, sub: Pick<PushSub, 'p256dh' | 'auth'>, salt = randomBytes(16), ecdh = createECDH('prime256v1')): Buffer {
  const uaPublic = unb64u(sub.p256dh), authSecret = unb64u(sub.auth);
  if (uaPublic.length !== 65 || authSecret.length !== 16) throw new Error('Bad subscription keys');
  let asPublic: Buffer;
  try { asPublic = ecdh.getPublicKey(); } catch { asPublic = ecdh.generateKeys(); }     // a fresh key pair per message unless a test passes one
  const shared = ecdh.computeSecret(uaPublic);
  const ikm = hmac(hmac(authSecret, shared), Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01', 'binary')).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01', 'binary')).subarray(0, 12);
  const cipher = createCipheriv('aes-128-gcm', cek, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([payload, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([65]), asPublic, body]);
}

/** Sends one message. `gone` means the browser dropped the subscription and it should be deleted. */
export async function sendPush(sub: PushSub, message: object, k: VapidKeys, subject: string, fetchImpl: typeof fetch = fetch): Promise<'ok' | 'gone' | 'failed'> {
  if (!validPushEndpoint(sub.endpoint)) return 'gone';
  const body = encryptPayload(Buffer.from(JSON.stringify(message)), sub);
  try {
    const r = await fetchImpl(sub.endpoint, {
      method: 'POST', body: new Uint8Array(body), redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { authorization: vapidAuth(new URL(sub.endpoint).origin, subject, k), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '86400', urgency: 'high' },
    });
    if (r.status === 404 || r.status === 410) return 'gone';
    if (!r.ok) console.error('push failed', r.status, new URL(sub.endpoint).hostname);
    return r.ok ? 'ok' : 'failed';
  } catch (e) { console.error('push failed', e instanceof Error ? e.message : e); return 'failed'; }
}

/** The server's VAPID keys: made once on first use and kept sealed with the other integration settings. */
export async function vapidKeys(settings: Settings): Promise<VapidKeys> {
  const v = await settings.values('webpush');
  if (v.public_key && v.private_key) return { publicKey: v.public_key, privateKey: v.private_key };
  const k = generateVapidKeys();
  await settings.putInternalOnce('webpush', { public_key: k.publicKey, private_key: k.privateKey });
  const again = await settings.values('webpush');                       // another request may have made them first: theirs win
  return { publicKey: again.public_key, privateKey: again.private_key };
}

export type PushDeps = { pool: Pool; settings: Settings; subject: string; fetchImpl?: typeof fetch };

/** Sends to every active staff device (or only one person's). Dead subscriptions are removed. */
export async function pushToStaff(d: PushDeps, build: (role: Role) => object | null, onlyStaffId?: number): Promise<{ sent: number; removed: number }> {
  const subs = (await d.pool.query<PushSub & { id: number; role: Role }>(
    `SELECT p.id, p.endpoint, p.p256dh, p.auth, s.role::text AS role FROM staff_push_subscriptions p JOIN staff s ON s.id = p.staff_id
      WHERE s.active AND ($1::bigint IS NULL OR s.id = $1)`, [onlyStaffId ?? null])).rows;
  if (!subs.length) return { sent: 0, removed: 0 };
  const k = await vapidKeys(d.settings);
  let sent = 0, removed = 0;
  await Promise.all(subs.map(async s => {
    const msg = build(s.role); if (!msg) return;
    const r = await sendPush(s, msg, k, d.subject, d.fetchImpl);
    if (r === 'ok') { sent++; await d.pool.query('UPDATE staff_push_subscriptions SET last_ok_at = now() WHERE id = $1', [s.id]); }
    if (r === 'gone') { removed++; await d.pool.query('DELETE FROM staff_push_subscriptions WHERE id = $1', [s.id]); }
  }));
  return { sent, removed };
}

/** "New order" alert, once per order. Employees do not see amounts (the owner's revenue permission). */
export async function alertNewOrder(d: PushDeps, orderId: number): Promise<void> {
  const o = (await d.pool.query<{ id: number; number: string; total: string; is_test: boolean; delivery_method: string; contact_name: string }>(
    'UPDATE orders SET staff_alerted_at = now() WHERE id = $1 AND staff_alerted_at IS NULL RETURNING id, number, total, is_test, delivery_method::text, contact_name', [orderId])).rows[0];
  if (!o) return;
  const items = (await d.pool.query<{ name: string; qty: number }>('SELECT product_name_en AS name, qty FROM order_items WHERE order_id = $1 ORDER BY id', [orderId])).rows;
  const what = items.slice(0, 2).map(i => `${i.name} × ${i.qty}`).join(', ') + (items.length > 2 ? ` +${items.length - 2}` : '');
  const how = o.delivery_method === 'pickup' ? 'Pickup' : o.delivery_method === 'digital' ? 'Download' : 'Delivery';
  await pushToStaff(d, role => ({
    title: `${o.is_test ? 'TEST · ' : ''}New order ${o.number}`,
    body: [what, can(role, 'revenue') ? `${Number(o.total).toFixed(3)} KWD` : null, how, o.contact_name || null].filter(Boolean).join(' · '),
    url: `./#/orders/${o.id}`, tag: o.number,
  }));
}
