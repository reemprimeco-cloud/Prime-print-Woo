import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { deadToken, parseP8, providerToken } from '../src/apns.ts';

test('Apple push: a .p8 key pasted on one line still works, and the provider token is a valid ES256 JWT', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const oneLine = pem.replace(/\n/g, ' ');                       // what a single-line field does to it
  const key = parseP8(oneLine);
  const jwt = providerToken({ keyId: 'ABC123DEFG', teamId: 'TEAM123456', key, production: true }, 1_800_000_000_000);
  const [h, c, s] = jwt.split('.');
  assert.deepEqual(JSON.parse(Buffer.from(h, 'base64url').toString()), { alg: 'ES256', kid: 'ABC123DEFG' });
  assert.deepEqual(JSON.parse(Buffer.from(c, 'base64url').toString()), { iss: 'TEAM123456', iat: 1_800_000_000 });
  assert.ok(verify('sha256', Buffer.from(`${h}.${c}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')));
  assert.throws(() => parseP8('not a key'));
  assert.equal(deadToken({ token: 'x', ok: false, status: 410 }), true);
  assert.equal(deadToken({ token: 'x', ok: false, status: 403, reason: 'InvalidProviderToken' }), false);
});
