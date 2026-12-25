import type { Product } from '../shared/data';
import { plural } from '../shared/plural';

type Lang = 'en' | 'ar';
const pcs = (lang: Lang, n: number) => plural(lang, n, ['piece', 'pieces'], { one: 'قطعة واحدة', two: 'قطعتان', few: 'قطع', many: 'قطعة' }).replace(/^\d+/, d => (+d).toLocaleString('en-US'));

/** Pieces in one pack of a ready-made product, or 0 when it is not a pack (or we were not told). */
export const packOf = (p?: Product): number => { const n = p?.kind === 'simple' ? p.pack ?? p.wrap?.pieces ?? p.cup?.pieces ?? 0 : 0; return n > 1 ? n : 0; };

/**
 * The quantity as customers read it. A ready-made product is sold by the unit, and that unit may be a pack,
 * so it is only called "pieces" when the pack size is known; otherwise it is just the quantity.
 */
export function qtyText(lang: Lang, p: Product | undefined, qty: number): string {
  const t = (en: string, ar: string) => (lang === 'ar' ? ar : en), n = qty.toLocaleString('en-US'), pack = packOf(p);
  if (pack) return qty === 1 ? t(`Pack of ${pcs(lang, pack)}`, `باكج من ${pack === 2 ? 'قطعتين' : pcs(lang, pack)}`) : t(`${n} packs, ${pcs(lang, pack)} each`, `الكمية ${n}، كل باكج من ${pack === 2 ? 'قطعتين' : pcs(lang, pack)}`);
  if (!p || (p.kind ?? 'variable') !== 'variable') return t(`Qty ${n}`, `الكمية ${n}`);
  return pcs(lang, qty);
}

/** The line under the total on the product page. Empty when it would only repeat the price. */
export function unitText(lang: Lang, p: Product, qty: number, unit: string): string {
  const t = (en: string, ar: string) => (lang === 'ar' ? ar : en), pack = packOf(p);
  if ((p.kind ?? 'variable') === 'variable') return `${unit} ${t('per piece', 'للقطعة')} · ${pcs(lang, qty)}`;
  if (qty === 1) return pack ? qtyText(lang, p, 1) : '';
  return `${unit} × ${qty.toLocaleString('en-US')}${pack ? ` · ${t(`${pcs(lang, pack)} in each pack`, `كل باكج من ${pack === 2 ? 'قطعتين' : pcs(lang, pack)}`)}` : ''}`;
}

/** "within 1 working day" with the right plural. */
export const workDays = (lang: Lang, n: number) => plural(lang, n, ['working day', 'working days'], { one: 'يوم عمل واحد', two: 'يومي عمل', few: 'أيام عمل', many: 'يوم عمل' });
