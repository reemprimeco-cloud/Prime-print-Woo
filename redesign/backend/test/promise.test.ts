import test from 'node:test';
import assert from 'node:assert/strict';
import { afterWorkingHours, promisedAt } from '../src/promise.ts';

const kw = (s: string) => new Date(`${s}+03:00`), iso = (d: Date | null) => d && new Date(d.getTime() + 3 * 3600e3).toISOString().slice(0, 16);
test('48 hours, Fridays not counted, in Kuwait time', () => {
  for (const [from, to] of [
    ['2026-12-20T10:00', '2026-12-22T10:00'],   // Sunday
    ['2026-12-23T14:00', '2026-12-26T14:00'],   // Wednesday: over the Friday
    ['2026-12-24T18:00', '2026-12-27T18:00'],   // Thursday
    ['2026-12-25T09:00', '2026-12-28T00:00'],   // Friday: starts on Saturday
    ['2026-12-23T01:00', '2026-12-26T01:00'],   // still Tuesday evening in UTC
  ]) assert.equal(iso(afterWorkingHours(kw(from))), to, from);
});
test('the clock starts at the later of the payment and the file; no file, no payment or a download: no promise', () => {
  const o = { digital: false, paidAt: kw('2026-12-20T10:00'), waitingForFile: false, lastFileAt: null as Date | null };
  assert.equal(iso(promisedAt(o)), '2026-12-22T10:00');
  assert.equal(iso(promisedAt({ ...o, lastFileAt: kw('2026-12-19T10:00') })), '2026-12-22T10:00');
  assert.equal(iso(promisedAt({ ...o, lastFileAt: kw('2026-12-21T12:00') })), '2026-12-23T12:00');
  assert.equal(iso(promisedAt({ ...o, readyOn: '2027-01-03' })), '2027-01-03T18:00');                          // a pre-order
  assert.equal(iso(promisedAt({ ...o, readyOn: '2027-01-03', paidAt: kw('2027-01-02T20:00') })), '2027-01-04T20:00');   // ordered at the end of it
  assert.equal(promisedAt({ ...o, waitingForFile: true }), null); assert.equal(promisedAt({ ...o, paidAt: null }), null); assert.equal(promisedAt({ ...o, digital: true }), null);
});
