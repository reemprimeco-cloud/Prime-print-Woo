import { PricingError, kwd, type CatalogProduct, type LineInput, type PricedLine } from './types.ts';

/** price = tier base × Π(option mult) + Σ(option add). Same model as the storefront; stricter inputs: nothing is guessed. */
export function priceTiered(p: CatalogProduct, input: LineInput): PricedLine {
  const tier = p.tiers.find(t => t.qty === input.qty);
  if (!tier) throw new PricingError('BAD_QTY', `Quantity ${input.qty} is not offered for this product`, 'qty');

  const given = input.options ?? {};
  const known = new Set(p.groups.map(g => g.key));
  for (const k of Object.keys(given)) if (!known.has(k)) throw new PricingError('UNKNOWN_OPTION', `Unknown option "${k}"`, k);

  let mult = 1, add = 0;
  const lines: PricedLine['lines'] = [];
  for (const g of p.groups) {
    if (g.kind !== 'choice') continue;                       // text/file add-ons carry no price here
    if (!g.values.length) continue;
    const chosen = given[g.key];
    let v = g.values.find(x => x.key === chosen);
    if (chosen === undefined) {
      if (g.required && !g.values.some(x => x.isDefault) && g.values.length > 1) throw new PricingError('MISSING_OPTION', `Choose a value for "${g.key}"`, g.key);
      v = g.values.find(x => x.isDefault) ?? g.values[0];
    } else if (!v) throw new PricingError('UNKNOWN_VALUE', `"${chosen}" is not a value of "${g.key}"`, g.key);
    const before = tier.base * mult;
    mult *= v!.mult;
    add += v!.add;
    lines.push({ group: g.key, value: v!.key, delta: tier.base * mult - before + v!.add });
  }
  const total = kwd(tier.base * mult + add);
  return { productId: p.id, qty: input.qty, base: tier.base, total, unit: total / input.qty, lines };
}
