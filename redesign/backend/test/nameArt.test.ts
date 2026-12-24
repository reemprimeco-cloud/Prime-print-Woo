import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { cleanName, nameKind, nameSize, CASSETTE } from '../src/print/nameArt.ts';
import { makeNameSheet, nameOutline } from '../src/print/nameSheet.ts';
import { CASSETTE_PRINT_B64 } from '../src/data/cassetteDie.ts';
import { PricingError, priceLine, type CatalogProduct } from '../src/pricing/index.ts';

const page = (pdf: Buffer) => { const at = pdf.indexOf('stream\n', pdf.indexOf('FlateDecode')) + 7; return inflateSync(pdf.subarray(at, pdf.indexOf('\nendstream', at))).toString('latin1'); };
test('which names can be printed', () => {
  assert.deepEqual(['يوسف المضيان', 'Yousef Al-Mudhayan', "Sara & Noor's", 'لُطيفة', '', '  ', 'يوسف Yousef', 'يوسف 😀', 'ـــ', '123', '<b>x</b>', 'عبدالرحمن عبدالله الخالدي المضيان'].map(nameKind), ['ar', 'en', 'en', 'ar', 'empty', 'empty', 'letters', 'letters', 'letters', 'letters', 'letters', 'long']);
  assert.equal(cleanName('  يوسف \u202E  المضيان '), 'يوسف المضيان');
  assert.equal(nameSize('ar', 5), CASSETTE.ar); assert.equal(nameSize('ar', 21), 10);   // a long name gets smaller, never wider than its place
});
test('the name takes the English word\'s place on both sides and nothing else in the shop\'s file changes', async () => {
  const none = await makeNameSheet('', 't'); assert.equal(none.toString('base64'), CASSETTE_PRINT_B64);   // no name: the file as it was sent
  const { ops, width } = await nameOutline('يوسف المضيان'), a = page(await makeNameSheet('يوسف المضيان', 't')), b = page(await makeNameSheet('سارة', 't')); assert.ok(width > 90 && width < 125);
  assert.equal(a.split(ops).length - 1, 2); assert.ok(!a.includes('.009384')); assert.ok(a.includes('.050583'));   // the Arabic word above it stays
  const head = (s: string) => s.slice(0, s.indexOf('\nq\n1 0 0 1 332.1')); assert.equal(head(a), head(b)); assert.ok(!/ Tj|\bTJ\b/.test(a.slice(head(a).length)));   // outlines, no fonts needed at the press
  await assert.rejects(makeNameSheet('يوسف Yousef', 't'));
});
test('the server refuses a name that cannot be printed', () => {
  const p = { id: 1, kind: 'simple', status: 'published', inStock: true, pricingModel: 'tiered', pricingConfig: { nameArt: { design: 'cassette', field: 'name', pieces: 50 } }, tiers: [{ qty: 1, base: 37.5 }], groups: [], extras: [{ key: 'name', type: 'text', label: { en: 'Name on the box', ar: 'الاسم على العلبة' } }] } as unknown as CatalogProduct;
  const line = (name?: string) => priceLine(p, { productId: 1, qty: 2, ...(name == null ? {} : { extras: { name } }) });
  assert.deepEqual([line().total, line(' يوسف   المضيان ').total, line(' يوسف   المضيان ').lines[0].value], [75, 75, 'يوسف المضيان']);
  assert.throws(() => line('يوسف 😀'), PricingError);
});
