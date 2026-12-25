import { test } from 'node:test';
import assert from 'node:assert/strict';
import { translateProduct, TranslateError } from '../src/translate.ts';

const texts = { name: 'Popcorn Box', short: '', description: 'Upload your design\n\n- 24 pcs', labels: ['Black', 'Family Night'] };
test('a product is translated whole: name, texts and the names of its choices', async () => {
  let sent = '', rules = '';
  const out = await translateProduct(texts, async (system, content) => { rules = system; sent = content; return { name: ' علبة فشار ', short: 'شيء لم يُطلب', description: 'ارفع تصميمك\r\n\r\n- 24 قطعة', labels: ['أسود', 'ليلة عائلية'] }; });
  assert.deepEqual(JSON.parse(sent), texts); assert.match(rules, /كحلي/);   // the shop's own terms go along
  assert.deepEqual(out, { name: 'علبة فشار', short: '', description: 'ارفع تصميمك\n\n- 24 قطعة', labels: ['أسود', 'ليلة عائلية'] });   // an empty text stays empty
});
test('a broken or half reply is an error, never saved as Arabic; choice names that do not line up are left out', async () => {
  for (const bad of [null, {}, { name: '', short: '', description: 'x', labels: [] }]) await assert.rejects(translateProduct(texts, async () => bad), (e: TranslateError) => e.code === 'FAILED');
  assert.deepEqual((await translateProduct(texts, async () => ({ name: 'أ', short: '', description: 'ب', labels: ['أسود'] }))).labels, []);
});
