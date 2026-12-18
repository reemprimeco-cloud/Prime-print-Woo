import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { hashEmail, hashPhone, purchaseEvent, sendMetaEvents, eventId } from '../src/marketing/meta.ts';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const base = { number: 'PP-10500', total: 6.5, email: ' Buyer@Example.com ', phone: '5550 1234', name: 'Buyer One', items: [{ id: 101, qty: 100, price: 4.5 }], tracking: { consent: true as const, fbp: 'fb.1.1.2', fbc: 'fb.1.1.abc', ip: '1.2.3.4', ua: 'UA' } };

test('identifiers are normalised and hashed, never sent in clear', () => {
  assert.equal(hashEmail(' Buyer@Example.com '), sha('buyer@example.com'));
  assert.equal(hashPhone('+965 5550 1234'), sha('96555501234'));
  assert.equal(hashPhone('5550 1234'), sha('96555501234'));      // bare Kuwait number gets 965
  const ev = purchaseEvent(base);
  const text = JSON.stringify(ev);
  assert.ok(!text.includes('buyer@example.com') && !text.includes('5550') && !/Buyer/i.test(text));
  assert.equal(ev.event_id, eventId('PP-10500'));
  assert.deepEqual([ev.custom_data.currency, ev.custom_data.value, ev.custom_data.content_ids], ['KWD', 6.5, ['101']]);
});

test('the access token goes in the body, and a failure never throws', async () => {
  const calls: { url: string; body: string }[] = [];
  const ok = await sendMetaEvents({ metaPixelId: '123', metaCapiToken: 'SECRET', siteUrl: '' }, [{ a: 1 }], (async (url: string, init: RequestInit) => { calls.push({ url, body: String(init.body) }); return new Response('{}', { status: 200 }); }) as never);
  assert.equal(ok, true);
  assert.ok(!calls[0].url.includes('SECRET') && calls[0].body.includes('SECRET'));
  assert.equal(await sendMetaEvents({ metaPixelId: '123', metaCapiToken: 'x', siteUrl: '' }, [{}], (async () => { throw new Error('offline'); }) as never), false);
  assert.equal(await sendMetaEvents({ siteUrl: '' }, [{}]), false);   // not configured: quiet no-op
});

test('a browser event is mirrored with the same id and only what the pixel itself sends', async () => {
  const { browserEvent } = await import('../src/marketing/meta.ts');
  const e = browserEvent({ name: 'AddToCart', id: 'abc12345-xyz', url: 'https://primekw.net/#/product/p-1', fbp: 'fb.1.1.2', ip: '1.2.3.4', ua: 'UA', data: { value: 37.5, content_ids: ['116'], content_name: 'Box' }, at: 100 }) as Record<string, any>;
  assert.equal(e.event_name, 'AddToCart'); assert.equal(e.event_id, 'abc12345-xyz'); assert.equal(e.action_source, 'website');
  assert.deepEqual(e.custom_data, { content_ids: ['116'], content_type: 'product', content_name: 'Box', value: 37.5, currency: 'KWD' });
  assert.equal(e.user_data.fbp, 'fb.1.1.2'); assert.equal(e.user_data.em, undefined);   // no personal details
  assert.equal((browserEvent({ name: 'PageView', id: 'abc12345' }) as Record<string, any>).custom_data, undefined);
});
