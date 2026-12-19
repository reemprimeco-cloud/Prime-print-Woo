import test from 'node:test';
import assert from 'node:assert/strict';
import { renderLanding, ROBOTS } from '../src/seo.ts';

const shell = '<!doctype html><html><head><meta charset="utf-8"><title>Prime Printing Co. | Kuwait</title><meta name="description" content="home"><link rel="canonical" href="https://primekw.net/"><meta property="og:title" content="home"></head><body><div id="root"></div></body></html>';

test('a product page keeps the store shell but carries its own title, description, canonical and structured data', () => {
  const h = renderLanding(shell, { title: 'Business cards | Prime', description: 'From 5.000 KWD <script>', path: '/product/business-cards/', hash: '#/product/business-cards', image: 'https://x.test/a.png', jsonLd: { '@type': 'Product', name: 'Cards</script>' } });
  assert.equal((h.match(/<title>/g) ?? []).length, 1);
  assert.ok(h.includes('<title>Business cards | Prime</title>') && !h.includes('Prime Printing Co. | Kuwait'));
  assert.ok(h.includes('<link rel="canonical" href="https://primekw.net/product/business-cards/">'));
  assert.ok(h.includes('From 5.000 KWD &lt;script&gt;'));                 // text is escaped
  assert.ok(!h.includes('Cards</script>') && h.includes('Cards\\u003c/script>'));   // structured data cannot close its script tag
  assert.ok(h.includes('<base href="/">') && h.includes("history.replaceState(null,'','/#/product/business-cards')"));
  assert.ok(h.includes('<div id="root">'));
});

test('robots.txt allows the store, keeps private areas out and points to the sitemap', () => {
  assert.match(ROBOTS, /Allow: \//);
  for (const p of ['/admin', '/staff', '/orders', '/internal']) assert.ok(ROBOTS.includes(`Disallow: ${p}`), p);
  assert.match(ROBOTS, /Sitemap: https:\/\/primekw\.net\/sitemap\.xml/);
});
