import test from 'node:test';
import assert from 'node:assert/strict';
import { createSealer } from '../src/secrets.ts';

test('sealed values round-trip, differ every time, and fail with another secret or if altered', () => {
  const a = createSealer('server-secret-number-one'), b = createSealer('server-secret-number-two');
  const s1 = a.seal('sk_live_abc'), s2 = a.seal('sk_live_abc');
  assert.notEqual(s1, s2);
  assert.ok(!s1.includes('sk_live_abc'));
  assert.equal(a.open(s1), 'sk_live_abc');
  assert.throws(() => b.open(s1));
  const parts = s1.split('.'); parts[3] = Buffer.from('tampered').toString('base64');
  assert.throws(() => a.open(parts.join('.')));
  assert.throws(() => createSealer('short'));
});
