import type { Product } from '../shared/data';
import { plural } from '../shared/plural';

type Lang = 'en' | 'ar';
const pcs = (lang: Lang, n: number) => plural(lang, n, ['piece', 'pieces'], { one: 'قطعة واحدة', two: 'قطعتان', few: 'قطع', many: 'قطعة' }).replace(/^\d+/, d => (+d).toLocaleString('en-US'));

/** What is in one pack, in words: "4 pieces", "12 sets", "25 cups". `from` is the form after the Arabic word من. */
const inPack = (lang: Lang, p: Product, from = false) => { const n = packOf(p);
  if (p.packUnit === 'set') return plural(lang, n, ['set', 'sets'], { one: 'طقم واحد', two: from ? 'طقمين' : 'طقمان', few: 'أطقم', many: 'طقم' });
  if (p.packUnit === 'cup') return plural(lang, n, ['cup', 'cups'], { one: 'كوب واحد', two: from ? 'كوبين' : 'كوبان', few: 'أكواب', many: 'كوب' });
  return from && lang === 'ar' && n === 2 ? 'قطعتين' : pcs(lang, n);
};
const box = (lang: Lang, p: Product) => (p.packIn === 'carton' ? (lang === 'ar' ? 'كرتون' : 'carton') : lang === 'ar' ? 'باكج' : 'pack');
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** How many are in one pack, or 0 when the product is not sold in packs (or we were not told). */
export const packOf = (p?: Product): number => { const n = !p || p.kind === 'digital' ? 0 : p.pack ?? (p.kind === 'simple' ? p.wrap?.pieces ?? p.cup?.pieces : 0) ?? 0; return n > 1 ? n : 0; };

/**
 * The quantity as customers read it. A ready-made product is sold by the unit, and that unit may be a pack,
 * so it is only called "pieces" when the pack size is known; otherwise it is just the quantity.
 */
export function qtyText(lang: Lang, p: Product | undefined, qty: number): string {
  const t = (en: string, ar: string) => (lang === 'ar' ? ar : en), n = qty.toLocaleString('en-US');
  if (p && packOf(p)) return qty === 1 ? t(`${cap(box(lang, p))} of ${inPack(lang, p)}`, `${box(lang, p)} من ${inPack(lang, p, true)}`) : t(`${n} ${box(lang, p)}s, ${inPack(lang, p)} each`, `الكمية ${n}، كل ${box(lang, p)} من ${inPack(lang, p, true)}`);
  if (!p || (p.kind ?? 'variable') !== 'variable') return t(`Qty ${n}`, `الكمية ${n}`);
  return pcs(lang, qty);
}

/** The line under the total on the product page. Empty when it would only repeat the price. */
export function unitText(lang: Lang, p: Product, qty: number, unit: string): string {
  const t = (en: string, ar: string) => (lang === 'ar' ? ar : en), pack = packOf(p);
  if (!pack && (p.kind ?? 'variable') === 'variable') return `${unit} ${t('per piece', 'للقطعة')} · ${pcs(lang, qty)}`;
  if (qty === 1) return pack ? qtyText(lang, p, 1) : '';
  return `${unit} × ${qty.toLocaleString('en-US')}${pack ? ` · ${t(`${inPack(lang, p)} in each ${box(lang, p)}`, `كل ${box(lang, p)} من ${inPack(lang, p, true)}`)}` : ''}`;
}

/** Under the quantity: what one unit is and its price, e.g. "الكرتون 25 كوب — 5.000 د.ك". Empty when it is not a pack. */
export const packLine = (lang: Lang, p: Product, unit: string) => (packOf(p) ? (lang === 'ar' ? `ال${box(lang, p)} ${inPack(lang, p)} — ${unit}` : `${cap(box(lang, p))} of ${inPack(lang, p)} — ${unit}`) : '');

/** "within 1 working day" with the right plural. */
export const workDays = (lang: Lang, n: number) => plural(lang, n, ['working day', 'working days'], { one: 'يوم عمل واحد', two: 'يومي عمل', few: 'أيام عمل', many: 'يوم عمل' });
