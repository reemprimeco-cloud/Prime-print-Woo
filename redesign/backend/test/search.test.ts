import test from 'node:test';
import assert from 'node:assert/strict';
import { searchProducts } from '../../app/src/store/search.ts';

const cats = [{ id: 'stickers', name: { en: 'Stickers', ar: 'الملصقات' } }, { id: 'packaging', name: { en: 'Packaging', ar: 'التغليف' } }];
const make = (id: number, en: string, ar: string, cat = 'x', sold = 0) => ({ id, cat, name: { en, ar }, short: { en: '', ar: '' }, sold });
const items = [make(1, 'Paper stickers', 'ملصق ورقي', 'stickers', 50), make(2, 'Tag Card', 'كرت تاق'), make(3, 'Gift box with lid', 'علبة هدايا بغطاء', 'packaging'), make(4, 'Bookmark', 'بوك مارك'),
  make(5, 'General Administration of Experts 2027 Agenda', 'أجندة الإدارة العامة للخبراء ٢٠٢٧'), make(6, 'Customized UV DTF', 'ملصق UV DTF مخصص', 'stickers', 9), make(7, 'Certificates', 'شهادات')];
const ids = (q: string) => searchProducts(items, cats, q).map(p => p.id);

test('finds products in Arabic and English whatever the spelling', () => {
  assert.deepEqual([ids('tag'), ids('تاق'), ids('BOOK'), ids('بوك مارك'), ids('اجنده'), ids('الاجندة'), ids('الإدارة'), ids('2027'), ids('٢٠٢٧'), ids('شهاده')], [[2], [2], [4], [4], [5], [5], [5], [5], [5], [7]]);
});
test('finds the word people use, not only the one in the name', () => {
  assert.deepEqual([ids('ستيكر'), ids('ستيكرات'), ids('بوكس'), ids('sticker').length], [[1, 6], [1, 6], [3], 2]);
});
test('every word counts, one wrong letter is forgiven, and nonsense finds nothing', () => {
  assert.deepEqual([ids('uv ملصق'), ids('gift bag'), ids('bokmark'), ids('certificatse'), ids('zzzz'), ids('  '), ids('(['), ids('التغليف')], [[6], [], [4], [7], [], [], [], [3]]);
});
