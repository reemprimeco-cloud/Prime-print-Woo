/**
 * Pure mapping from the live WooCommerce catalogue (as the public Store API shows it) to this store's rows.
 * No network, no database: the import scripts feed it and the tests pin the rules.
 */
export type StoreApiPrice = { price: string; regular_price: string; sale_price: string; currency_minor_unit: number; price_range: { min_amount: string; max_amount: string } | null };
export type SrcImage = { id: number; src: string; alt?: string; name?: string };
export type SrcVariation = { id: number; attributes: { name: string; value: string }[]; price?: number | null };
export type SrcProduct = {
  id: number; type: 'simple' | 'variable' | 'grouped' | 'external' | string; slug: string; sku?: string;
  en: { name: string; short: string; description: string }; ar: { name: string; short: string; description: string };
  prices: StoreApiPrice; images: SrcImage[]; categories: { id: number; slug: string }[]; inStock: boolean; purchasable: boolean;
  attributes: { name: string; terms: { name: string; slug: string }[]; hasVariations: boolean }[];
  variations: SrcVariation[];
};

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”' };
export const decode = (s: string) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
/** HTML from the old editor to plain text: paragraphs and list items kept, everything else dropped. */
export function htmlToText(html: string): string {
  return decode(html.replace(/<\s*br\s*\/?>/gi, '\n').replace(/<\/(p|div|h[1-6]|ul|ol|table|tr)>/gi, '\n\n').replace(/<li[^>]*>/gi, '• ').replace(/<\/li>/gi, '\n').replace(/<[^>]+>/g, ''))
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
export const hasArabic = (s: string) => /[؀-ۿ]/.test(s);
export const kwdFromMinor = (v: string | number | null | undefined, minor = 3) => (v === '' || v == null ? null : Math.round(Number(v)) / 10 ** minor);
const clean = (s: string) => decode(s).replace(/\s+/g, ' ').trim();
export const slugOf = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };
const asciiSlug = (p: SrcProduct) => { const s = slugOf(p.slug); return /^[a-z0-9-]+$/.test(s) ? s : `p-${p.id}`; };

export type PlannedProduct = {
  wooId: number; slug: string; slugAr: string | null; kind: 'simple' | 'variable'; status: 'published' | 'draft';
  nameEn: string; nameAr: string | null; arStatus: 'reviewed' | 'auto'; shortEn: string; shortAr: string | null; descEn: string; descAr: string | null;
  inStock: boolean; categoryWooId: number | null;
  tiers: { qty: number; price: number }[];
  groups: { key: string; labelEn: string; values: { key: string; labelEn: string; add: number }[] }[];
  images: SrcImage[];
  /** Why this product is a draft or needs a person's eyes. Empty: imported as it is. */
  review: string[];
};

const keyOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9؀-ۿ]+/g, '-').replace(/^-|-$/g, '') || 'x';
const isQty = (name: string) => /quantity|qty|الكمية|عدد/i.test(name);

/** Variation prices come as minor-unit numbers; an option set is "additive" when every combination equals the cheapest plus the sum of its values' extras. */
function additiveGroups(p: SrcProduct, minor: number): { base: number; groups: PlannedProduct['groups'] } | null {
  const vs = p.variations.filter(v => v.price != null);
  const attrs = p.attributes.filter(a => a.hasVariations);
  if (!vs.length || vs.length !== p.variations.length) return null;
  const names = attrs.map(a => a.name);
  const val = (v: SrcVariation, n: string) => v.attributes.find(x => x.name === n)?.value;
  if (vs.some(v => names.some(n => val(v, n) == null))) return null;      // "any" attribute values are not supported
  const cheapest = vs.reduce((m, v) => (v.price! < m.price! ? v : m), vs[0]);
  const base = cheapest.price!;
  const groups = attrs.map(a => {
    const values = a.terms.map(t => t.name);
    const first = new Set(vs.map(v => val(v, a.name)!));
    return {
      key: keyOf(a.name), labelEn: clean(a.name),
      values: values.filter(n => first.has(n) || a.terms.some(t => t.slug === n)).map(n => {
        const ref = vs.find(v => names.every(o => o === a.name ? val(v, o) === n : val(v, o) === val(cheapest, o)));
        return { key: keyOf(n), labelEn: clean(n), add: ref ? Math.round((ref.price! - base) * 10 ** minor) / 10 ** minor : NaN };
      }),
    };
  });
  if (groups.some(g => g.values.some(v => Number.isNaN(v.add)))) return null;
  for (const v of vs) {   // every combination must be explained
    const sum = base + attrs.reduce((s, a) => s + (groups.find(g => g.labelEn === clean(a.name))!.values.find(x => x.labelEn === clean(val(v, a.name)!))?.add ?? NaN), 0);
    if (Math.abs(sum - v.price!) > 0.0005) return null;
  }
  return { base, groups };
}

export function planProduct(p: SrcProduct): PlannedProduct {
  const minor = p.prices.currency_minor_unit ?? 3;
  const nameEn = clean(p.en.name), nameAr = clean(p.ar.name);
  const arName = hasArabic(nameAr) ? nameAr : hasArabic(nameEn) ? nameEn : null;
  const out: PlannedProduct = {
    wooId: p.id, slug: asciiSlug(p), slugAr: /^[a-z0-9-]+$/.test(slugOf(p.slug)) ? null : slugOf(p.slug), kind: 'simple', status: 'published',
    nameEn: nameEn || nameAr, nameAr: arName, arStatus: arName ? 'reviewed' : 'auto',
    shortEn: htmlToText(p.en.short), shortAr: hasArabic(p.ar.short) ? htmlToText(p.ar.short) : null,
    descEn: htmlToText(p.en.description), descAr: hasArabic(p.ar.description) ? htmlToText(p.ar.description) : null,
    inStock: p.inStock, categoryWooId: p.categories[0]?.id ?? null, tiers: [], groups: [], images: p.images, review: [],
  };
  const draft = (why: string) => { out.status = 'draft'; out.review.push(why); };
  if (!p.purchasable && p.type === 'simple') draft('not purchasable on the old site');
  if (!p.images.length) out.review.push('no photo');

  if (p.type === 'simple') {
    const price = kwdFromMinor(p.prices.price, minor);
    if (price == null || price <= 0) draft('no price');
    else out.tiers = [{ qty: 1, price }];
    return out;
  }
  if (p.type === 'variable') {
    out.kind = 'variable';
    const varAttrs = p.attributes.filter(a => a.hasVariations);
    const priced = p.variations.filter(v => v.price != null && v.price > 0);
    if (!p.variations.length || priced.length !== p.variations.length) { draft('variations have no price'); return out; }
    // one attribute that is a quantity: each variation is a quantity tier
    if (varAttrs.length === 1 && isQty(varAttrs[0].name) && p.variations.every(v => /^\d+$/.test(v.attributes[0]?.value ?? ''))) {
      out.tiers = p.variations.map(v => ({ qty: Number(v.attributes[0].value), price: v.price! })).sort((a, b) => a.qty - b.qty);
      return out;
    }
    const add = additiveGroups(p, minor);
    if (add) { out.tiers = [{ qty: 1, price: add.base }]; out.groups = add.groups; return out; }
    draft('options are priced per combination; needs a pricing decision');
    return out;
  }
  draft(`product type "${p.type}" is not imported`);
  return out;
}

export type PlannedCategory = { wooId: number; slug: string; nameEn: string; nameAr: string; parentWooId: number; position: number };
export const planCategories = (cats: { id: number; slug: string; parent: number; en: string; ar: string }[]): PlannedCategory[] =>
  cats.map((c, i) => ({ wooId: c.id, slug: slugOf(c.slug), nameEn: clean(c.en), nameAr: hasArabic(c.ar) ? clean(c.ar) : clean(c.en), parentWooId: c.parent, position: i }));
