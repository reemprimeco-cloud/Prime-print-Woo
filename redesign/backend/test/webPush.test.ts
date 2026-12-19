// Web Push: the payload decrypts the way a browser does it (RFC 8291), the VAPID token verifies (RFC 8292), and only push services are called.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, createHmac, createPublicKey, randomBytes, verify } from 'node:crypto';
import { encryptPayload, generateVapidKeys, sendPush, validPushEndpoint, vapidAuth } from '../src/webPush.ts';

const hmac = (k: Buffer, d: Buffer) => createHmac('sha256', k).update(d).digest();

/** What the browser does with a message: the receiving side of RFC 8291. */
function browserDecrypt(body: Buffer, ua: ReturnType<typeof createECDH>, auth: Buffer): string {
  const salt = body.subarray(0, 16), idlen = body[20], asPublic = body.subarray(21, 21 + idlen), ct = body.subarray(21 + idlen);
  assert.equal(body.readUInt32BE(16), 4096);
  const shared = ua.computeSecret(asPublic);
  const ikm = hmac(hmac(auth, shared), Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), asPublic, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01', 'binary')).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01', 'binary')).subarray(0, 12);
  const d = createDecipheriv('aes-128-gcm', cek, nonce);
  d.setAuthTag(ct.subarray(ct.length - 16));
  const plain = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  assert.equal(plain[plain.length - 1], 2);                      // last-record delimiter
  return plain.subarray(0, -1).toString();
}

const device = () => { const ua = createECDH('prime256v1'); ua.generateKeys(); const auth = randomBytes(16); return { ua, auth, sub: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh: ua.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } }; };

test('a message decrypts on the device, and each message uses a new key and salt', () => {
  const { ua, auth, sub } = device();
  const a = encryptPayload(Buffer.from('{"title":"New order PP-10510"}'), sub), b = encryptPayload(Buffer.from('x'), sub);
  assert.equal(browserDecrypt(a, ua, auth), '{"title":"New order PP-10510"}');
  assert.notDeepEqual(a.subarray(0, 86), b.subarray(0, 86));
  assert.throws(() => encryptPayload(Buffer.from('x'), { p256dh: 'AAAA', auth: sub.auth }), /Bad subscription/);
});

test('matches the RFC 8291 appendix A test vector byte for byte', () => {
  const as = createECDH('prime256v1'); as.setPrivateKey(Buffer.from('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', 'base64url'));
  const out = encryptPayload(Buffer.from('When I grow up, I want to be a watermelon'),
    { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' }, Buffer.from('DGv6ra1nlYgDCS1FRnbzlw', 'base64url'), as);
  assert.equal(out.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

test('the VAPID token is ES256-signed by the server key, for the push service origin, and expires within a day', () => {
  const k = generateVapidKeys();
  const h = vapidAuth('https://web.push.apple.com', 'https://primekw.net', k, 1_800_000_000_000);
  const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(h)!;
  assert.equal(m[4], k.publicKey);
  const claims = JSON.parse(Buffer.from(m[2], 'base64url').toString());
  assert.deepEqual(claims, { aud: 'https://web.push.apple.com', exp: 1_800_000_000 + 43200, sub: 'https://primekw.net' });
  const pub = Buffer.from(k.publicKey, 'base64url');
  const key = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') }, format: 'jwk' });
  assert.ok(verify('sha256', Buffer.from(`${m[1]}.${m[2]}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(m[3], 'base64url')));
});

test('only the browser push services are accepted; a gone subscription is reported', async () => {
  for (const ok of ['https://fcm.googleapis.com/fcm/send/x', 'https://web.push.apple.com/QJ', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-par02p.notify.windows.com/w/?token=x'])
    assert.ok(validPushEndpoint(ok), ok);
  for (const bad of ['http://fcm.googleapis.com/x', 'https://evil.com/push.apple.com', 'https://fcm.googleapis.com:8443/x', 'https://169.254.169.254/latest', 'https://push.apple.com.evil.com/x', 'not a url'])
    assert.equal(validPushEndpoint(bad), false, bad);
  const { sub } = device();
  const k = generateVapidKeys();
  let seen: RequestInit | undefined;
  const ok = await sendPush(sub, { title: 't' }, k, 'https://primekw.net', (async (_u: string, init: RequestInit) => { seen = init; return new Response(null, { status: 201 }); }) as never);
  assert.equal(ok, 'ok');
  const hd = seen!.headers as Record<string, string>;
  assert.equal(hd['content-encoding'], 'aes128gcm'); assert.match(hd.authorization, /^vapid t=/);
  assert.equal(await sendPush(sub, { title: 't' }, k, 'https://primekw.net', (async () => new Response(null, { status: 410 })) as never), 'gone');
  assert.equal(await sendPush({ ...sub, endpoint: 'https://evil.example/x' }, {}, k, 'x', (async () => { throw new Error('must not be called'); }) as never), 'gone');
});
