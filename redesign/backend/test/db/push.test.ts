// Order alerts: staff devices get one push per paid order; employees do not see amounts; dead devices are removed (npm run test:db).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, createHmac, randomBytes } from 'node:crypto';
import { createPool, withTx } from '../../src/db/pool.ts';
import { createOrder } from '../../src/orders.ts';
import { createSettings } from '../../src/settings.ts';
import { createSealer } from '../../src/secrets.ts';
import { alertNewOrder, vapidKeys } from '../../src/webPush.ts';
import { ensureSeed } from './seed.ts';

const url = process.env.DATABASE_URL;
const pool = url ? createPool(url) : null;
const skip = !url && 'DATABASE_URL not set (run npm run test:db)';
const hmac = (k: Buffer, d: Buffer) => createHmac('sha256', k).update(d).digest();
const contact = { email: 'push@example.com', name: 'Push Buyer', phone: '+96555501234' };

type Device = { ua: ReturnType<typeof createECDH>; auth: Buffer; endpoint: string };
const devices = new Map<string, Device>();
const open = (endpoint: string, body: Buffer) => {
  const d = devices.get(endpoint)!;
  const salt = body.subarray(0, 16), asPublic = body.subarray(21, 86), ct = body.subarray(86);
  const ikm = hmac(hmac(d.auth, d.ua.computeSecret(asPublic)), Buffer.concat([Buffer.from('WebPush: info\0'), d.ua.getPublicKey(), asPublic, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const dec = createDecipheriv('aes-128-gcm', hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01', 'binary')).subarray(0, 16), hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01', 'binary')).subarray(0, 12));
  dec.setAuthTag(ct.subarray(ct.length - 16));
  return JSON.parse(Buffer.concat([dec.update(ct.subarray(0, -16)), dec.final()]).subarray(0, -1).toString());
};
const got: { endpoint: string; msg: { title: string; body: string; url: string } }[] = [];
const fetchImpl = (async (u: string, init: RequestInit) => {
  if (u.includes('gone')) return new Response(null, { status: 410 });
  got.push({ endpoint: u, msg: open(u, Buffer.from(init.body as Uint8Array)) });
  return new Response(null, { status: 201 });
}) as never;

const addDevice = async (staffId: number, name: string) => {
  const ua = createECDH('prime256v1'); ua.generateKeys(); const auth = randomBytes(16);
  const endpoint = `https://fcm.googleapis.com/fcm/send/${name}`;
  devices.set(endpoint, { ua, auth, endpoint });
  await pool!.query('INSERT INTO staff_push_subscriptions (staff_id, endpoint, p256dh, auth) VALUES ($1,$2,$3,$4)', [staffId, endpoint, ua.getPublicKey().toString('base64url'), auth.toString('base64url')]);
};

before(async () => { if (pool) { await ensureSeed(pool); await pool.query('DELETE FROM staff_push_subscriptions'); } });
after(async () => { if (pool) { await pool.query('DELETE FROM staff_push_subscriptions'); await pool.end(); } });

test('a paid order alerts every active staff device once; the owner sees the amount, an employee does not; a gone device is removed', { skip }, async () => {
  const settings = createSettings(pool!, createSealer('push-test-secret-1234'));
  const roles = (await pool!.query<{ id: number; role: string }>("SELECT id, role::text FROM staff WHERE id IN (1, 2) ORDER BY id")).rows;
  const owner = roles.find(r => r.role === 'owner')!.id, employee = roles.find(r => r.role === 'employee')!.id;
  await addDevice(owner, 'owner-phone'); await addDevice(employee, 'employee-phone'); await addDevice(owner, 'gone-phone');
  const o = await withTx(pool!, db => createOrder(db, { contact, paymentMethod: 'knet', lines: [{ productId: 1, qty: 100, options: { sides: 's1', finish: 'none' } }], delivery: { method: 'pickup' } } as never));
  const d = { pool: pool!, settings, subject: 'https://primekw.net', fetchImpl };
  await alertNewOrder(d, o.orderId);
  await alertNewOrder(d, o.orderId);                                         // the gateway's return and webhook both arrive: still one alert
  assert.equal(got.length, 2);
  const mine = got.find(g => g.endpoint.endsWith('owner-phone'))!.msg, theirs = got.find(g => g.endpoint.endsWith('employee-phone'))!.msg;
  assert.equal(mine.title, `New order ${o.number}`);
  assert.match(mine.body, /KWD/); assert.doesNotMatch(theirs.body, /KWD/);
  assert.match(mine.body, /Pickup/); assert.equal(mine.url, `./#/orders/${o.orderId}`);
  assert.equal((await pool!.query("SELECT count(*)::int AS n FROM staff_push_subscriptions WHERE endpoint LIKE '%gone%'")).rows[0].n, 0);
  const k1 = await vapidKeys(settings), k2 = await vapidKeys(settings);      // made once, then reused
  assert.deepEqual(k1, k2);
});
