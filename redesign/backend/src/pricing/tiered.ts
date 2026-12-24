import { PricingError, kwd, type CatalogProduct, type LineInput, type PricedLine } from './types.ts';

/** A product priced for one piece only (its one quantity is 1): any number can be ordered, each at that price. */
export const byPiece = (p: Pick<CatalogProduct, 'tiers'>) => p.tiers.length === 1 && p.tiers[0].qty === 1;
export const MAX_PIECES = 1000;

/** price = (tier base + qty × Σ(choice price per piece)) × Π(option mult) + Σ(option add). Same model as the storefront; stricter inputs: nothing is guessed. */
export function priceTiered(p: CatalogProduct, input: LineInput): PricedLine {
  if (byPiece(p) && input.qty !== 1) {
    const n = input.qty;
    if (!Number.isInteger(n) || n < 1 || n > MAX_PIECES) throw new PricingError('BAD_QTY', `Choose a quantity from 1 to ${MAX_PIECES}`, 'qty');
    const one = priceTiered(p, { ...input, qty: 1 });
    return { ...one, qty: n, base: kwd((one.base ?? 0) * n), total: kwd(one.total * n), lines: one.lines.map(l => ({ ...l, delta: kwd(l.delta * n) })) };
  }
  // `anyQty`: the numbers between the set quantities can be ordered too, each piece at the price of the set quantity below
  if (p.pricingConfig.anyQty === true && !p.tiers.some(t => t.qty === input.qty)) {
    const n = input.qty, from = Math.max(0, ...p.tiers.filter(t => t.qty <= n).map(t => t.qty));
    if (!Number.isInteger(n) || !from || n > MAX_PIECES) throw new PricingError('BAD_QTY', `Choose a quantity up to ${MAX_PIECES}`, 'qty');
    const set = priceTiered(p, { ...input, qty: from }), x = (v: number) => kwd(v / from * n), total = x(set.total);
    return { ...set, qty: n, base: x(set.base ?? 0), total, unit: total / n, lines: set.lines.map(l => ({ ...l, delta: x(l.delta) })) };
  }
  const tier = p.tiers.find(t => t.qty === input.qty);
  if (!tier) throw new PricingError('BAD_QTY', `Quantity ${input.qty} is not offered for this product`, 'qty');

  const given = input.options ?? {};
  const known = new Set(p.groups.map(g => g.key));
  for (const k of Object.keys(given)) if (!known.has(k)) throw new PricingError('UNKNOWN_OPTION', `Unknown option "${k}"`, k);

  let mult = 1, add = 0, unit = 0, base = tier.base;
  const lines: PricedLine['lines'] = [];
  // A choice with its own price per quantity (each agenda size its own price) sets the base; the first such choice wins.
  for (const g of p.groups) {
    if (g.kind !== 'choice') continue;
    const chosen = given[g.key];
    const v = chosen === undefined ? g.values.find(x => x.isDefault) ?? g.values[0] : g.values.find(x => x.key === chosen);
    const own = v?.tiers?.find(x => x.qty === input.qty);
    if (own) { base = own.base; break; }
  }
  for (const g of p.groups) {
    if (g.kind !== 'choice') continue;                       // text/file add-ons carry no price here
    if (!g.values.length) continue;
    const chosen = given[g.key];
    let v = g.values.find(x => x.key === chosen);
    if (chosen === undefined) {
      if (g.required && !g.values.some(x => x.isDefault) && g.values.length > 1) throw new PricingError('MISSING_OPTION', `Choose a value for "${g.key}"`, g.key);
      v = g.values.find(x => x.isDefault) ?? g.values[0];
    } else if (!v) throw new PricingError('UNKNOWN_VALUE', `"${chosen}" is not a value of "${g.key}"`, g.key);
    const before = (base + input.qty * unit) * mult + add;
    unit += Number(v!.unit ?? 0);
    mult *= v!.mult;
    add += v!.add;
    lines.push({ group: g.key, value: v!.key, delta: (base + input.qty * unit) * mult + add - before });
  }
  const total = kwd((base + input.qty * unit) * mult + add);
  // a variable product whose choices carry no price yet is not sold at 0
  if (p.kind === 'variable' && total <= 0) throw new PricingError('NO_PRICE', 'This product has no price for these choices yet. Ask us for a quote.');
  return { productId: p.id, qty: input.qty, base, total, unit: total / input.qty, lines };
}
