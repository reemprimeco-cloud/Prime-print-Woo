import { PricingError, kwd, type CatalogProduct, type LineInput, type PricedLine } from './types.ts';
import { priceTiered } from './tiered.ts';
import { priceBag } from './paperBag.ts';
import { priceDiecut } from './diecut.ts';
import { pricePaperSticker, pricePpSticker, priceUvDtf } from './stickers.ts';

export function priceLine(p: CatalogProduct | undefined, input: LineInput): PricedLine {
  if (!p || p.status !== 'published' || !p.inStock) throw new PricingError('PRODUCT_UNAVAILABLE', 'This product is not available');
  if (p.kind === 'simple' || p.kind === 'digital') return priceSingle(p, input);
  switch (p.pricingModel) {
    case 'tiered': return priceTiered(p, input);
    case 'paper_bag': return priceBag(p, input);
    case 'paper_sticker': return pricePaperSticker(p, input);
    case 'pp_sticker': return pricePpSticker(p, input);
    case 'uv_dtf': return priceUvDtf(p, input);
    case 'diecut_cards': return priceDiecut(p, input);
    default: throw new PricingError('MODEL_NOT_SUPPORTED', `Pricing model "${p.pricingModel}" is not built yet`);
  }
}

/** One price, any quantity (digital: exactly one). The price is the product's first tier. */
function priceSingle(p: CatalogProduct, input: LineInput): PricedLine {
  const unit = p.tiers[0]?.base;
  if (unit == null) throw new PricingError('PRODUCT_UNAVAILABLE', 'This product has no price yet');
  if (!Number.isInteger(input.qty) || input.qty < 1 || input.qty > (p.kind === 'digital' ? 1 : 1000)) throw new PricingError('BAD_QTY', p.kind === 'digital' ? 'A digital product is bought once per order' : 'Choose a quantity between 1 and 1000', 'qty');
  if (input.options && Object.keys(input.options).length) throw new PricingError('UNKNOWN_OPTION', 'This product has no options', Object.keys(input.options)[0]);
  return { productId: input.productId, qty: input.qty, unit: kwd(unit), total: kwd(unit * input.qty), base: kwd(unit), lines: [] };
}

export type CouponRow = {
  code: string; kind: 'percent' | 'fixed'; amount: number; minSubtotal?: number | null;
  startsAt?: Date | null; endsAt?: Date | null; active: boolean;
  maxUses?: number | null; used?: number; perCustomer?: number | null; usedByCustomer?: number;
};
export type DeliveryRate = { flat: number; freeOver?: number | null };

/** amount is a fraction for 'percent' (0.10 = 10%) and KWD for 'fixed'. */
export function couponDiscount(c: CouponRow | undefined, subtotal: number, now = new Date()): number {
  if (!c) return 0;
  const bad = (m: string) => { throw new PricingError('COUPON_INVALID', m); };
  if (!c.active) bad('This code is not active');
  if (c.startsAt && now < c.startsAt) bad('This code is not valid yet');
  if (c.endsAt && now > c.endsAt) bad('This code has expired');
  if (c.minSubtotal != null && subtotal < c.minSubtotal) bad(`Spend at least ${c.minSubtotal.toFixed(3)} KWD to use this code`);
  if (c.maxUses != null && (c.used ?? 0) >= c.maxUses) bad('This code has been fully used');
  if (c.perCustomer != null && (c.usedByCustomer ?? 0) >= c.perCustomer) bad('You have already used this code');
  const d = c.kind === 'percent' ? subtotal * c.amount : c.amount;
  return kwd(Math.min(d, subtotal));
}

export function priceCart(
  catalog: Map<number, CatalogProduct>, inputs: LineInput[],
  opts: { coupon?: CouponRow; delivery?: DeliveryRate | 'pickup'; now?: Date } = {},
) {
  if (!inputs.length) throw new PricingError('EMPTY_CART', 'The cart is empty');
  const lines = inputs.map(i => priceLine(catalog.get(i.productId), i));
  const quoteLine = lines.find(l => l.quote);
  if (quoteLine) throw new PricingError('QUOTE_ONLY', 'This run is priced by hand. Ask for a quote.', 'qty');
  const subtotal = kwd(lines.reduce((s, l) => s + l.total, 0));
  const discount = couponDiscount(opts.coupon, subtotal, opts.now);
  const d = opts.delivery;
  const delivery = d === 'pickup' || !d ? 0 : (d.freeOver != null && subtotal - discount >= d.freeOver ? 0 : d.flat);
  const total = kwd(subtotal - discount + delivery);
  return { lines, subtotal, discount, delivery, total };
}
