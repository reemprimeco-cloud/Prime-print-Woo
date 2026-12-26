import { PricingError, kwd, type CatalogProduct, type ExtraField, type LineInput, type PricedLine } from './types.ts';
import { salePrice } from './sale.ts';
import { byPiece, priceTiered } from './tiered.ts';
import { NAME_MAX, cleanName, nameKind, type NameArt } from '../print/nameArt.ts';
import { priceBag } from './paperBag.ts';
import { priceDiecut } from './diecut.ts';
import { pricePaperSticker, pricePpSticker, priceUvDtf } from './stickers.ts';

export function priceLine(p: CatalogProduct | undefined, input: LineInput): PricedLine {
  const priced = onSale(p!, priceBase(p, input));
  return applyExtras(p!, input, priced);
}

/** The sale comes off the product's own price; the fixed fees of extra fields (a gift box, a printed name) are added after it. */
function onSale(p: CatalogProduct, l: PricedLine): PricedLine {
  const single = p.kind === 'simple' || p.kind === 'digital';
  const total = single || (p.pricingModel === 'tiered' && byPiece(p)) ? kwd(salePrice(p.sale, l.unit, single) * l.qty) : salePrice(p.sale, l.total, false);
  return total < l.total ? { ...l, was: l.total, total, unit: total / l.qty } : l;
}

const TODAY = (plusDays = 0) => new Date(Date.now() + 3 * 3600_000 + plusDays * 86400_000).toISOString().slice(0, 10);   // today in Kuwait (UTC+3)

/** Checks what the customer filled in for the product's extra fields and adds the fixed fees of the options they picked. Prices come from the product, never from the browser. */
function applyExtras(p: CatalogProduct, input: LineInput, priced: PricedLine): PricedLine {
  const fields = (p.extras ?? []).filter((f: ExtraField) => f.type !== 'note');
  const given = input.extras ?? {};
  for (const k of Object.keys(given)) if (!fields.some(f => f.key === k)) throw new PricingError('UNKNOWN_OPTION', 'This product does not have that field', k);
  if (!fields.length) return priced;
  let fee = 0; const lines = [...priced.lines];
  for (const f of fields) {
    const v = given[f.key]; const label = f.label.en || f.label.ar;
    const empty = v == null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length);
    if (empty) { if (f.required) throw new PricingError('MISSING_OPTION', `${label} is required`, f.key); continue; }
    if (f.type === 'text' || f.type === 'textarea') {
      if (typeof v !== 'string' || v.length > (f.type === 'text' ? 120 : 600)) throw new PricingError('UNKNOWN_VALUE', `${label} is too long`, f.key);
      const art = p.pricingConfig.nameArt as NameArt | undefined, named = art?.field === f.key;   // printed in our own design: only letters it can print
      if (named && !['ar', 'en'].includes(nameKind(v))) throw new PricingError('UNKNOWN_VALUE', `${label}: Arabic or English letters only, up to ${NAME_MAX}`, f.key);
      lines.push({ group: label, value: named ? cleanName(v) : v.trim(), delta: 0 });
    } else if (f.type === 'date') {
      if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) throw new PricingError('UNKNOWN_VALUE', `${label}: choose a valid date`, f.key);
      if (v < TODAY(f.minDays ?? 0)) throw new PricingError('UNKNOWN_VALUE', f.minDays ? `${label}: the earliest date is ${TODAY(f.minDays)} (${f.minDays} days to make it)` : `${label}: the date has passed`, f.key);
      lines.push({ group: label, value: v, delta: 0 });
    } else {
      const keys = f.type === 'multi' ? (Array.isArray(v) ? v : [v]) : [Array.isArray(v) ? v[0] : v];
      if (f.type === 'choice' && Array.isArray(v) && v.length > 1) throw new PricingError('UNKNOWN_VALUE', `${label}: choose one`, f.key);
      for (const ok of new Set(keys)) {
        const o = f.options?.find(x => x.key === ok); if (!o) throw new PricingError('UNKNOWN_VALUE', `${label}: that choice is not offered`, f.key);
        fee += o.price; lines.push({ group: label, value: o.label.en || o.label.ar, delta: o.price });
      }
    }
  }
  if (!fee && lines.length === priced.lines.length) return priced;
  const total = kwd(priced.total + fee);
  return { ...priced, total, unit: kwd(total / priced.qty), ...(priced.was != null ? { was: kwd(priced.was + fee) } : {}), lines };
}

function priceBase(p: CatalogProduct | undefined, input: LineInput): PricedLine {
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
  /** all products (default), only these products / categories, or everything except them */
  scope?: 'all' | 'include' | 'exclude'; productIds?: number[]; categoryIds?: number[];
};
/** Whether a coupon's product rule covers this product. */
export function couponCovers(c: Pick<CouponRow, 'scope' | 'productIds' | 'categoryIds'>, productId: number, categoryId: number | null | undefined): boolean {
  if (!c.scope || c.scope === 'all') return true;
  const listed = (c.productIds ?? []).includes(productId) || (categoryId != null && (c.categoryIds ?? []).includes(categoryId));
  return c.scope === 'include' ? listed : !listed;
}
export type DeliveryRate = { flat: number; freeOver?: number | null };

/** amount is a fraction for 'percent' (0.10 = 10%) and KWD for 'fixed'. */
/** `eligible` is the part of the subtotal the code's product rule covers (the whole subtotal for a code on all products). */
export function couponDiscount(c: CouponRow | undefined, subtotal: number, now = new Date(), eligible = subtotal): number {
  if (!c) return 0;
  const bad = (m: string) => { throw new PricingError('COUPON_INVALID', m); };
  if (!c.active) bad('This code is not active');
  if (c.startsAt && now < c.startsAt) bad('This code is not valid yet');
  if (c.endsAt && now > c.endsAt) bad('This code has expired');
  if (c.minSubtotal != null && subtotal < c.minSubtotal) bad(`Spend at least ${c.minSubtotal.toFixed(3)} KWD to use this code`);
  if (c.maxUses != null && (c.used ?? 0) >= c.maxUses) bad('This code has been fully used');
  if (c.perCustomer != null && (c.usedByCustomer ?? 0) >= c.perCustomer) bad('You have already used this code');
  if (eligible <= 0) bad('This code does not apply to the items in your cart');
  const d = c.kind === 'percent' ? eligible * c.amount : c.amount;
  return kwd(Math.min(d, eligible));
}

export function priceCart(
  catalog: Map<number, CatalogProduct>, inputs: LineInput[],
  opts: { coupon?: CouponRow; delivery?: DeliveryRate | 'pickup'; now?: Date; /** lines priced by hand (a quote), by position: used as they are, and discount codes do not touch them */ fixed?: (PricedLine | undefined)[] } = {},
) {
  if (!inputs.length) throw new PricingError('EMPTY_CART', 'The cart is empty');
  const lines = inputs.map((i, k) => opts.fixed?.[k] ?? priceLine(catalog.get(i.productId), i));
  // counted stock: all lines of a product together (two designs of the same planner share one shelf). A quote was agreed by hand.
  const wanted = new Map<number, number>();
  lines.forEach((l, k) => { if (!opts.fixed?.[k]) wanted.set(inputs[k].productId, (wanted.get(inputs[k].productId) ?? 0) + l.qty); });
  for (const [id, qty] of wanted) { const left = catalog.get(id)?.stockQty; if (left != null && qty > left) throw new PricingError('OUT_OF_STOCK', left > 0 ? `Only ${left} left` : 'Sold out', String(id)); }
  const quoteLine = lines.find(l => l.quote);
  if (quoteLine) throw new PricingError('QUOTE_ONLY', 'This run is priced by hand. Ask for a quote.', 'qty');
  const subtotal = kwd(lines.reduce((s, l) => s + l.total, 0));
  const c = opts.coupon;
  const eligible = c ? kwd(lines.reduce((s, l, i) => s + (!opts.fixed?.[i] && couponCovers(c, inputs[i].productId, catalog.get(inputs[i].productId)?.categoryId) ? l.total : 0), 0)) : subtotal;
  const discount = couponDiscount(c, subtotal, opts.now, eligible);
  const d = opts.delivery;
  const delivery = d === 'pickup' || !d ? 0 : (d.freeOver != null && subtotal - discount >= d.freeOver ? 0 : d.flat);
  const total = kwd(subtotal - discount + delivery);
  return { lines, subtotal, discount, delivery, total };
}
