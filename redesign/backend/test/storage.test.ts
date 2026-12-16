import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { localStore, safeName, supabaseStore } from '../src/storage.ts';

test('file names are made safe', () => {
  assert.ok(!safeName('../../etc/passwd').includes('/') && !safeName('../../etc/passwd').startsWith('.'));
  assert.ok(!/[\/\\]/.test(safeName('a/b\\c.pdf')));
  assert.equal(safeName('دليل.pdf').endsWith('.pdf'), true);
});

test('the local store refuses keys that leave its folder, and round-trips a file', async () => {
  const s = localStore(mkdtempSync(join(tmpdir(), 'ls-')));
  await assert.rejects(() => s.info('../outside'));
  const body = new Response('hello').body;
  assert.equal(await s.save!('digital/1/x-a.pdf', body), 5);
  assert.deepEqual(await s.info('digital/1/x-a.pdf'), { size: 5 });
  const r = await s.serve('digital/1/x-a.pdf', 'guide.pdf');
  assert.equal(await r!.text(), 'hello');
  assert.match(r!.headers.get('content-disposition')!, /attachment; filename="guide.pdf"/);
  await s.remove('digital/1/x-a.pdf');
  assert.equal(await s.info('digital/1/x-a.pdf'), null);
  void readFileSync;
});

test('the Supabase store signs uploads and downloads with the service key, and never exposes it', async () => {
  const calls: { url: string; method: string; auth: string | null }[] = [];
  const fake = (async (url: string, init: RequestInit) => {
    const h = new Headers(init.headers); calls.push({ url, method: init.method ?? 'GET', auth: h.get('authorization') });
    if (url.includes('/object/upload/sign/')) return Response.json({ url: '/storage/v1/object/upload/sign/digital-files/digital/9/a.pdf?token=T1' });
    if (url.includes('/object/sign/')) return Response.json({ signedURL: '/storage/v1/object/sign/digital-files/digital/9/a.pdf?token=T2' });
    if (url.includes('/object/info/')) return Response.json({ size: 1234 });
    return new Response('{}');
  }) as never;
  const s = supabaseStore({ url: 'https://x.supabase.co', serviceKey: 'SERVICEKEY', fetchImpl: fake });
  const plan = await s.prepareUpload('digital/9/a.pdf', { contentType: 'application/pdf', size: 10, localUrl: '' });
  assert.equal(plan.url, 'https://x.supabase.co/storage/v1/object/upload/sign/digital-files/digital/9/a.pdf?token=T1');
  assert.ok(plan.direct && !JSON.stringify(plan).includes('SERVICEKEY'));          // the browser gets a one-time URL, never the key
  assert.deepEqual(await s.info('digital/9/a.pdf'), { size: 1234 });
  const dl = await s.serve('digital/9/a.pdf', 'print guide.pdf');
  assert.equal(dl!.status, 302);
  const loc = dl!.headers.get('location')!;
  assert.ok(loc.startsWith('https://x.supabase.co/storage/v1/object/sign/') && loc.includes('download=print_guide.pdf') && !loc.includes('SERVICEKEY'));
  assert.ok(calls.every(c => c.auth === 'Bearer SERVICEKEY'));
});

test('a new-style secret key is sent only in the apikey header', async () => {
  const seen: Headers[] = [];
  const fake = (async (_u: string, init: RequestInit) => { seen.push(new Headers(init.headers)); return Response.json({ size: 1 }); }) as never;
  const s = supabaseStore({ url: 'https://x.supabase.co', serviceKey: 'sb_secret_abc', fetchImpl: fake });
  await s.info('digital/1/a.pdf');
  assert.equal(seen[0].get('apikey'), 'sb_secret_abc');
  assert.equal(seen[0].get('authorization'), null);
});
