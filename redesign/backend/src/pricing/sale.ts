/**
 * A product's sale: a percentage off, or a fixed sale price, until a date. PUBLIC maths, shared by the server (what is charged) and the storefront
 * (what is shown), so the two cannot disagree. After the last day (Kuwait time) the normal price is back by itself.
 * A fixed sale price is for products with one price (simple and digital); products with choices or a size calculator take a percentage.
 */
export type Sale = { kind: 'percent' | 'fixed'; value: number; /** last day of the sale, YYYY-MM-DD; null = until it is removed */ endsOn: string | null };
const r3 = (n: number) => Math.round(n * 1000) / 1000;
export const kuwaitToday = (now = Date.now()) => new Date(now + 3 * 3600_000).toISOString().slice(0, 10);
export const saleRunning = (s: Sale | null | undefined, now = Date.now()): s is Sale => !!s && s.value > 0 && (!s.endsOn || kuwaitToday(now) <= s.endsOn);

/** The sale price of one amount. `single`: the product has one price, so a fixed sale price can apply. Returns the amount unchanged when there is no saving. */
export function salePrice(s: Sale | null | undefined, amount: number, single: boolean, now = Date.now()): number {
  if (!saleRunning(s, now) || !(amount > 0)) return amount;
  if (s.kind === 'percent') return r3(amount * (1 - Math.min(95, s.value) / 100));
  return single && s.value < amount ? r3(s.value) : amount;
}
/** The number in the bubble: 20 for 20% off. 0 = nothing to show. */
export function salePercent(s: Sale | null | undefined, price: number, single: boolean, now = Date.now()): number {
  const p = salePrice(s, price, single, now);
  return p < price ? Math.max(1, Math.round((1 - p / price) * 100)) : 0;
}
