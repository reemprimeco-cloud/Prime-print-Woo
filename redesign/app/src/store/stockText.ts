import type { Product } from '../shared/data';
import { productById } from './state';
import type { CartError } from './serverPricing';

type T = (en: string, ar: string) => string;
export const LOW_STOCK = 5;   // from here down the page says how many are left

/** Sold out, or the owner turned it off. */
export const isOut = (p: Product) => p.stock === 'out' || p.stockQty === 0;

/** "Only 3 left" on the product page; empty while there is plenty or the stock is not counted. */
export function leftText(p: Product, t: T): string {
  const n = p.stockQty;
  if (n == null || n < 1 || n > LOW_STOCK) return '';
  return n === 1 ? t('Only 1 left', 'بقيت قطعة واحدة فقط') : n === 2 ? t('Only 2 left', 'بقيت قطعتان فقط') : t(`Only ${n} left`, `بقيت ${n} قطع فقط`);
}

/** What the server said about something that cannot be bought now, in the customer's language and with the product's name. Null for any other error. */
export function stockError(e: CartError | null | undefined, t: T, tx: (v: { en: string; ar: string }) => string): string | null {
  if (!e || (e.code !== 'OUT_OF_STOCK' && e.code !== 'PRODUCT_UNAVAILABLE')) return null;
  const p = e.field ? productById(Number(e.field)) : undefined, name = p ? tx(p.name) : '', left = /Only (\d+) left/.exec(e.message)?.[1];
  if (left) return t(`${name ? `${name}: ` : ''}only ${left} left. Reduce the quantity to continue.`, `${name ? `${name}: ` : ''}المتوفر ${left} فقط. قلّل الكمية للمتابعة.`);
  return name ? t(`${name} is sold out. Remove it from the cart to continue.`, `${name} غير متوفر حالياً. احذفه من السلة للمتابعة.`) : t('A product in your cart is no longer available. Remove it to continue.', 'أحد المنتجات في سلتك لم يعد متوفراً. احذفه للمتابعة.');
}
