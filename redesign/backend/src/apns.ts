import { claimNotification } from './notifyClaim.ts';
import { connect } from 'node:http2';
import { createPrivateKey, sign, type KeyObject } from 'node:crypto';
import type { Pool } from 'pg';
import type { Settings } from './settings.ts';

/**
 * Push notifications to the Prime iPhone app, straight through Apple (APNs, HTTP/2, token auth with a .p8 key).
 * The key, its Key ID and the Team ID are entered by the owner in the admin Integrations page; nothing is in the code.
 */
export const APP_BUNDLE_ID = 'com.primeprintco.app';   // must match ios-app/capacitor.config.json `appId`
export const TOKEN_RE = /^[0-9a-f]{64,200}$/;

export type ApnsConfig = { keyId: string; teamId: string; key: KeyObject; production: boolean };
export type PushMessage = { title: string; body: string; url?: string };
export type PushResult = { token: string; ok: boolean; status: number; reason?: string };

/** The .p8 key as pasted in a one-line field: the newlines may be gone, so the PEM is rebuilt from its base64 body. */
export function parseP8(raw: string): KeyObject {
  const body = raw.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '').replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/=]{100,}$/.test(body)) throw new Error('The key does not look like an Apple .p8 key');
  const pem = `-----BEGIN PRIVATE KEY-----\n${body.match(/.{1,64}/g)!.join('\n')}\n-----END PRIVATE KEY-----\n`;
  return createPrivateKey(pem);
}

export async function apnsConfig(settings: Settings): Promise<ApnsConfig | null> {
  const v = await settings.values('apns');
  const keyId = (v.key_id ?? '').trim(), teamId = (v.team_id ?? '').trim();
  if (!/^[A-Z0-9]{10}$/.test(keyId) || !/^[A-Z0-9]{10}$/.test(teamId) || !v.private_key) return null;
  try { return { keyId, teamId, key: parseP8(v.private_key), production: (v.environment ?? 'production') !== 'sandbox' }; } catch { return null; }
}

const b64u = (b: Buffer | string) => Buffer.from(b).toString('base64url');
let cached: { kid: string; at: number; jwt: string } | null = null;
/** Apple's provider token: ES256, valid up to an hour; renewed every 40 minutes. */
export function providerToken(cfg: ApnsConfig, now = Date.now()): string {
  if (cached && cached.kid === cfg.keyId && now - cached.at < 40 * 60_000) return cached.jwt;
  const head = b64u(JSON.stringify({ alg: 'ES256', kid: cfg.keyId })), claims = b64u(JSON.stringify({ iss: cfg.teamId, iat: Math.floor(now / 1000) }));
  const sig = sign('sha256', Buffer.from(`${head}.${claims}`), { key: cfg.key, dsaEncoding: 'ieee-p1363' });
  cached = { kid: cfg.keyId, at: now, jwt: `${head}.${claims}.${b64u(sig)}` };
  return cached.jwt;
}

/** Sends one alert to each token over one HTTP/2 connection. Never throws: each token gets its own result. */
export async function sendPush(cfg: ApnsConfig, tokens: string[], m: PushMessage): Promise<PushResult[]> {
  if (!tokens.length) return [];
  const host = cfg.production ? 'https://api.push.apple.com' : 'https://api.sandbox.push.apple.com';
  const body = JSON.stringify({ aps: { alert: { title: m.title, body: m.body }, sound: 'default' }, ...(m.url ? { url: m.url } : {}) });
  let session;
  try { session = connect(host); } catch (e) { return tokens.map(token => ({ token, ok: false, status: 0, reason: e instanceof Error ? e.message : 'connect failed' })); }
  session.on('error', () => undefined);
  const auth = `bearer ${providerToken(cfg)}`;
  const one = (token: string) => new Promise<PushResult>(resolve => {
    const req = session!.request({ ':method': 'POST', ':path': `/3/device/${token}`, authorization: auth, 'apns-topic': APP_BUNDLE_ID, 'apns-push-type': 'alert', 'apns-priority': '10', 'content-type': 'application/json' });
    let status = 0, data = '';
    const timer = setTimeout(() => { req.close(); resolve({ token, ok: false, status: 0, reason: 'timeout' }); }, 10_000);
    req.on('response', h => { status = Number(h[':status']) || 0; });
    req.setEncoding('utf8');
    req.on('data', d => { data += d; });
    req.on('end', () => { clearTimeout(timer); let reason: string | undefined; try { reason = data ? JSON.parse(data).reason : undefined; } catch { /* empty */ } resolve({ token, ok: status === 200, status, reason }); });
    req.on('error', e => { clearTimeout(timer); resolve({ token, ok: false, status: 0, reason: e.message }); });
    req.end(body);
  });
  try { return await Promise.all(tokens.map(one)); } finally { session.close(); }
}

/** A token Apple will never accept again (app removed, token rotated): forget the device. */
export const deadToken = (r: PushResult) => r.status === 410 || r.reason === 'BadDeviceToken' || r.reason === 'Unregistered' || r.reason === 'DeviceTokenNotForTopic';

const TEXT: Record<string, { ar: (n: string) => PushMessage; en: (n: string) => PushMessage }> = {
  payment_received: { ar: n => ({ title: `تم استلام طلبك ${n}`, body: 'شكراً لك! بدأنا تجهيز طلبك.' }), en: n => ({ title: `We received your order ${n}`, body: 'Thank you! We have started on your order.' }) },
  download_ready: { ar: n => ({ title: `ملفك جاهز للتحميل`, body: `الطلب ${n}: افتحه لتحميل الملف.` }), en: n => ({ title: 'Your file is ready to download', body: `Order ${n}: open it to download your file.` }) },
  order_ready_pickup: { ar: n => ({ title: `طلبك ${n} جاهز للاستلام`, body: 'بانتظارك في برايم للطباعة.' }), en: n => ({ title: `Your order ${n} is ready for pickup`, body: 'It is waiting for you at Prime Printing.' }) },
  order_ready_delivery: { ar: n => ({ title: `طلبك ${n} جاهز للتوصيل`, body: 'سيصلك قريباً. يرجى إبقاء هاتفك قريباً.' }), en: n => ({ title: `Your order ${n} is ready for delivery`, body: 'It will be on its way to you. Please keep your phone close.' }) },
  order_completed: { ar: n => ({ title: `طلبك ${n} اكتمل`, body: 'شكراً لاختيارك برايم. يسعدنا سماع رأيك.' }), en: n => ({ title: `Your order ${n} is complete`, body: 'Thank you for choosing Prime. We would love your feedback.' }) },
};

/**
 * Sends the queued push notifications (written next to the order emails) to the phones linked to each order or its customer.
 * Safe to call often; does nothing until the Apple key is entered.
 */
export async function flushPush(pool: Pool, settings: Settings, limit = 25) {
  const cfg = await apnsConfig(settings);
  if (!cfg) return { sent: 0, failed: 0, skipped: 'Apple push key not set' };
  const rows = (await pool.query<{ id: number; template: string; number: string; token: string; order_id: number; customer_id: number | null }>(
    `SELECT n.id, n.template, o.number, o.access_token AS token, o.id AS order_id, o.customer_id
       FROM notifications n JOIN orders o ON o.id = n.order_id WHERE n.status = 'queued' AND n.channel = 'push' ORDER BY n.id LIMIT $1`, [limit])).rows;
  let sent = 0, failed = 0;
  for (const r of rows) {
    if (!(await claimNotification(pool, r.id))) continue;
    const devices = (await pool.query<{ id: number; apns_token: string; language: 'ar' | 'en' }>(
      `SELECT DISTINCT d.id, d.apns_token, d.language FROM push_devices d
        WHERE d.id IN (SELECT device_id FROM order_push_devices WHERE order_id = $1) OR ($2::bigint IS NOT NULL AND d.customer_id = $2)`, [r.order_id, r.customer_id])).rows;
    const text = TEXT[r.template];
    if (!devices.length || !text) { await pool.query("UPDATE notifications SET status = 'failed', error = $2 WHERE id = $1", [r.id, devices.length ? 'unknown template' : 'no phone']); failed++; continue; }
    const url = `/#/track/${encodeURIComponent(r.number)}/${encodeURIComponent(r.token)}`;
    const results: PushResult[] = [];
    for (const lang of ['ar', 'en'] as const) {
      const mine = devices.filter(d => d.language === lang);
      if (mine.length) results.push(...await sendPush(cfg, mine.map(d => d.apns_token), { ...text[lang](r.number), url }));
    }
    const dead = results.filter(deadToken).map(x => x.token);
    if (dead.length) await pool.query('DELETE FROM push_devices WHERE apns_token = ANY($1)', [dead]);
    const ok = results.some(x => x.ok);
    await pool.query(`UPDATE notifications SET status = $2, error = $3 WHERE id = $1`, [r.id, ok ? 'sent' : 'failed', ok ? null : (results.map(x => x.reason ?? x.status).join(', ') || 'failed').slice(0, 300)]);
    if (ok) sent++; else failed++;
  }
  return { sent, failed };
}
