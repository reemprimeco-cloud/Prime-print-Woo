/** Count + noun with correct plural forms. Arabic: 1, 2, 3–10 (plural), 11+ (singular accusative). */
export function plural(lang: 'en' | 'ar', n: number, en: [string, string], ar: { one: string; two: string; few: string; many: string }) {
  if (lang === 'en') return `${n} ${n === 1 ? en[0] : en[1]}`;
  if (n === 1) return ar.one;
  if (n === 2) return ar.two;
  return `${n} ${n >= 3 && n <= 10 ? ar.few : ar.many}`;
}
