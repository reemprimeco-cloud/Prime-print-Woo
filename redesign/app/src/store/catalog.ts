import { api } from '../shared/api';
import { categories, products, type ExtraField, type OptionGroup, type Product } from '../shared/data';

type ApiProduct = {
  id: number; slug: string; category: string | null; name: { en: string; ar: string }; short: { en: string; ar: string }; description?: { en: string; ar: string }; badge: { en: string; ar: string } | null;
  kind?: 'simple' | 'variable' | 'digital'; digital?: { downloadLimit: number; expiryDays: number } | null; pricingModel: string; turnaroundDays: number; requiresProof: boolean; designerEnabled: boolean; readyMade?: boolean; allowArtwork?: boolean; printPrep?: string | null; extras?: ExtraField[]; inStock: boolean; fromPrice: number | null;
  tiers: { qty: number; price: number }[]; images: string[];
  options: { key: string; kind: string; label: { en: string }; values: { key: string; label: { en: string }; mult: number; add: number; image?: string }[] }[];
};
const CALC: Record<string, Product['calc']> = { paper_sticker: 'paper_sticker', pp_sticker: 'pp_sticker', uv_dtf: 'uv_dtf', diecut_cards: 'diecut_cards' };

/** Replaces the preview's sample catalogue with the real one from the server. Fields the server does not send keep the preview's values. */
export async function hydrateCatalog() {
  const [{ products: list }, { categories: cats }] = await Promise.all([api.get<{ products: ApiProduct[] }>('/products'), api.get<{ categories: { id: string; parent?: string; name: { en: string; ar: string }; img: string | null; count: number }[] }>('/categories')]);
  const old = new Map(products.map(p => [p.id, p]));
  products.splice(0, products.length, ...list.map((a): Product => {
    const o = old.get(a.id);
    const options: OptionGroup[] = a.options.filter(g => g.kind === 'choice').map(g => ({ id: g.key, label: g.label.en, values: g.values.map(v => ({ id: v.key, label: v.label.en, ...(v.mult !== 1 ? { mult: v.mult } : {}), ...(v.add ? { add: v.add } : {}), ...(v.image ? { image: v.image } : {}) })) }));
    return {
      id: a.id, slug: a.slug, cat: a.category ?? '', status: 'published', stock: a.inStock ? 'in' : 'out', sold: o?.sold ?? 0, arStatus: 'reviewed',
      name: a.name, short: a.short, desc: a.description && (a.description.en || a.description.ar) ? a.description : undefined, images: a.images.length ? a.images : o?.images ?? [], badge: a.badge ?? undefined,
      tiers: a.tiers.length ? a.tiers.map(t => [t.qty, t.price] as [number, number]) : o?.tiers ?? [[1, 0]],
      noPrice: a.pricingModel === 'tiered' && !a.tiers.length,
      kind: a.kind, price: a.kind && a.kind !== 'variable' ? a.tiers[0]?.price : undefined, digital: a.digital ?? undefined,
      options, turnaround: a.turnaroundDays, proof: a.requiresProof, designer: a.designerEnabled, readyMade: a.readyMade || undefined, allowArtwork: a.allowArtwork || undefined, printPrep: a.printPrep ?? null, extras: a.extras?.length ? a.extras : undefined, calc: CALC[a.pricingModel], bag: a.pricingModel === 'paper_bag' || undefined,
    };
  }));
  categories.splice(0, categories.length, ...cats.map(c => ({ id: c.id, parent: c.parent, name: c.name, img: c.img ?? '', count: c.count })));
}
