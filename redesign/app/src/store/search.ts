import type { L10n } from '../shared/i18n';

/** Product search: Arabic and English at once, forgiving about spelling (hamza, taa marbuta, "ال", Arabic digits, one wrong letter) and about the words people use. Pure, so it is tested on its own. */
type Item = { id: number; cat: string; name: L10n; short: L10n; tags?: string[]; sold: number };
type Cat = { id: string; parent?: string; name: L10n };

export const fold = (s: string) => s.toLowerCase().normalize('NFKD')
  .replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640\p{Cf}]/gu, '')          // accents, Arabic vowel marks, the long dash, invisible characters
  .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/چ/g, 'ج').replace(/گ/g, 'ك')
  .replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 0x6f0));
const words = (s: string) => fold(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(w => (/^ال..../.test(w) ? w.slice(2) : w));

/** Words for the same thing: whichever is typed finds the others. */
const SAME = [
  ['ستيكر', 'ستكر', 'ستيكرات', 'ملصق', 'ملصقات', 'ليبل', 'sticker', 'stickers', 'label', 'labels'], ['كرت', 'كروت', 'كارت', 'بطاقه', 'بطاقات', 'card', 'cards'],
  ['بوكس', 'بوكسات', 'علبه', 'علب', 'صندوق', 'box', 'boxes'], ['كيس', 'اكياس', 'شنطه', 'bag', 'bags'], ['كوب', 'اكواب', 'مج', 'فنجان', 'cup', 'cups', 'mug'],
  ['رزنامه', 'تقويم', 'روزنامه', 'كلندر', 'كالندر', 'calendar', 'calendars'], ['دفتر', 'نوت', 'نوتبوك', 'مفكره', 'notebook', 'notepad'], ['اجنده', 'مخطط', 'بلانر', 'agenda', 'planner'],
  ['تاق', 'تاغ', 'تاج', 'tag', 'tags'], ['ظرف', 'ظروف', 'envelope', 'envelopes'], ['قرقيعان', 'قريقعان', 'gergean', 'gergaan', 'girgian'], ['تلوين', 'coloring', 'colouring', 'color', 'colour'],
  ['بوك مارك', 'بوكمارك', 'فاصل', 'bookmark', 'bookmarks'], ['بوستر', 'ملصق حائط', 'poster', 'posters'], ['عيديه', 'عيدي', 'eidiya'], ['ستاند', 'حامل', 'stand'], ['خلفيه', 'باكدروب', 'backdrop'], ['ختم', 'stamp'], ['شهاده', 'شهادات', 'certificate', 'certificates'],
].map(g => g.map(fold));

/** At most one letter wrong, missing, extra or swapped. */
function close(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  const x = a.slice(i), y = b.slice(i);
  return x.slice(1) === y.slice(1) || x === y.slice(1) || x.slice(1) === y || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}

export function searchProducts<T extends Item>(items: T[], cats: Cat[], query: string): T[] {
  const typed = words(query); if (!typed.length) return [];
  const byId = new Map(cats.map(c => [c.id, c]));
  const rows = items.map(p => {
    const c = byId.get(p.cat), up = c?.parent ? byId.get(c.parent) : undefined, both = (n?: L10n) => (n ? [...words(n.en), ...words(n.ar)] : []);
    return { p, name: both(p.name), cat: [...both(c?.name), ...both(up?.name), ...(p.tags ?? []).flatMap(words)], text: both(p.short) };
  });
  const whole = fold(query).trim();
  const run = (loose: boolean) => rows.map(r => {
    let score = 0;
    for (const w of typed) {
      const near = SAME.find(g => g.includes(w))?.filter(x => x !== w) ?? [];
      const s = r.name.some(x => x === w) ? 10 : r.name.some(x => x.startsWith(w)) ? 8 : near.some(n => r.name.includes(n)) ? 7 : w.length > 2 && r.name.some(x => x.includes(w)) ? 5
        : r.cat.some(x => x.startsWith(w)) || near.some(n => r.cat.includes(n)) ? 3 : w.length > 2 && r.text.some(x => x.startsWith(w)) ? 1
          : loose && w.length > 3 && r.name.some(x => close(w, x)) ? 1 : 0;
      if (!s) return { p: r.p, score: 0 };       // every word typed has to be found
      score += s;
    }
    // what the product is comes first in its name: a sticker before a tool for stickers
const en = words(r.p.name.en), ar = words(r.p.name.ar), same = SAME.find(g => g.includes(typed[0])) ?? typed;
    score += (same.includes(ar[0]) ? 4 : 0) + (same.includes(en[en.length - 1]) ? 2 : 0);
    if (fold(r.p.name.en).startsWith(whole) || fold(r.p.name.ar).startsWith(whole)) score += 6;
    return { p: r.p, score };
  }).filter(x => x.score > 0).sort((a, b) => b.score - a.score || b.p.sold - a.p.sold).map(x => x.p);
  const exact = run(false);
  return exact.length ? exact : run(true);
}
