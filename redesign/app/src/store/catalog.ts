import { api } from '../shared/api';
import { GLOSSARY } from '../shared/glossary';
import { isCupSize } from '../../../backend/src/print/paperCup.ts';
import { categories, products, type ExtraField, type OptionGroup, type Product } from '../shared/data';

type ApiProduct = {
  id: number; slug: string; category: string | null; name: { en: string; ar: string }; short: { en: string; ar: string }; description?: { en: string; ar: string }; badge: { en: string; ar: string } | null;
  kind?: 'simple' | 'variable' | 'digital'; digital?: { downloadLimit: number; expiryDays: number } | null; pricingModel: string; turnaroundDays: number; requiresProof: boolean; card?: Product['card']; sheetList?: Product['sheetList']; cup?: Product['cup']; stand?: Product['stand']; photoCal?: boolean; nameArt?: Product['nameArt']; anyQty?: boolean; readyOn?: string; pack?: number; packUnit?: 'set' | 'cup'; packIn?: 'carton'; wrap?: Product['wrap']; box?: Product['box']; faces?: Product['faces']; designerEnabled: boolean; uploadEnabled?: boolean; laterEnabled?: boolean; readyMade?: boolean; allowArtwork?: boolean; printPrep?: string | null; extras?: ExtraField[]; inStock: boolean; stockQty?: number; fromPrice: number | null; sale?: Product['sale'];
  tiers: { qty: number; price: number }[]; images: string[];
  oldSlugs?: string[];
  options: { key: string; kind: string; label: { en: string; ar?: string }; values: { key: string; label: { en: string; ar?: string }; mult: number; add: number; image?: string; isDefault?: boolean; tiers?: { qty: number; price: number }[]; details?: { en: string; ar: string }; unit?: number }[] }[];
};
/** Option names typed in Arabic in the back office: the storefront shows them through the same glossary as the built-in terms. */
const learn = (l: { en: string; ar?: string }) => { if (l.ar && l.ar !== l.en && !GLOSSARY[l.en]) GLOSSARY[l.en] = l.ar; };
const CALC: Record<string, Product['calc']> = { paper_sticker: 'paper_sticker', pp_sticker: 'pp_sticker', uv_dtf: 'uv_dtf', diecut_cards: 'diecut_cards' };

/** Products priced by a calculator have no price list: the starting price the shop shows for them (KWD). */
const CALC_FROM: Record<string, number> = { paper_sticker: 5, pp_sticker: 5, uv_dtf: 5, diecut_cards: 5 };

/** The page's head asks for the catalogue before this code arrives (see store.html); a failed or missing answer is asked for again, twice, before giving up. */
async function first<T>(path: '/products' | '/categories'): Promise<T> {
  const early = (window as unknown as { __early?: Record<string, Promise<T> | undefined> }).__early?.[path];
  if (early) { try { return await early; } catch { /* asked again below */ } }
  for (let n = 0; ; n++) { try { return await api.get<T>(path); } catch (e) { if (n >= 2) throw e; await new Promise(r => setTimeout(r, 700 * (n + 1))); } }
}

/** Replaces the preview's sample catalogue with the real one from the server. Fields the server does not send keep the preview's values. */
export async function hydrateCatalog() {
  const [{ products: list }, { categories: cats }] = await Promise.all([first<{ products: ApiProduct[] }>('/products'), first<{ categories: { id: string; parent?: string; name: { en: string; ar: string }; img: string | null; count: number }[] }>('/categories')]);
  const old = new Map(products.map(p => [p.id, p]));
  products.splice(0, products.length, ...list.map((a): Product => {
    const o = old.get(a.id);
    const options: OptionGroup[] = a.options.filter(g => g.kind === 'choice').map(g => {
      learn(g.label);
      return { id: g.key, label: g.label.en, values: g.values.map(v => { learn(v.label); return { id: v.key, label: v.label.en, ...(Number(v.mult) !== 1 ? { mult: Number(v.mult) } : {}), ...(Number(v.add) ? { add: Number(v.add) } : {}), ...(v.image ? { image: v.image } : {}), ...(v.isDefault ? { isDefault: true } : {}), ...(Number(v.unit) ? { unit: Number(v.unit) } : {}), ...(v.tiers?.length ? { tiers: v.tiers.map(t => [t.qty, Number(t.price)] as [number, number]) } : {}), ...(v.details ? { details: v.details } : {}) }; }) };
    });
    return {
      id: a.id, slug: a.slug, oldSlugs: a.oldSlugs, pricingModel: a.pricingModel, cat: a.category ?? '', status: 'published', stock: a.inStock ? 'in' : 'out', stockQty: a.stockQty, sold: o?.sold ?? 0, arStatus: 'reviewed',
      name: a.name, short: a.short, desc: a.description && (a.description.en || a.description.ar) ? a.description : undefined, images: a.images.length ? a.images : o?.images ?? [], badge: a.badge ?? undefined,
      tiers: a.tiers.length ? a.tiers.map(t => [t.qty, t.price] as [number, number]) : o?.tiers ?? [[1, 0]],
      noPrice: a.pricingModel === 'tiered' && (!a.tiers.length || a.fromPrice == null),   // no price set yet (a variable product before its choices are priced): quote, never 0.000
      from: a.fromPrice ?? CALC_FROM[a.pricingModel], sale: a.sale ?? undefined,
      kind: a.kind, price: a.kind && a.kind !== 'variable' ? a.tiers[0]?.price : undefined, digital: a.digital ?? undefined,
      options, turnaround: a.turnaroundDays, proof: a.requiresProof, designer: a.designerEnabled && !!CALC[a.pricingModel],   /* the designer opens at the size entered in a calculator, so only those products can use it */
      upload: a.uploadEnabled !== false, later: a.laterEnabled !== false, readyMade: a.readyMade || undefined, allowArtwork: a.allowArtwork || undefined, printPrep: a.printPrep ?? null, extras: a.extras?.length ? a.extras : undefined, sheetList: a.sheetList, cup: a.cup, stand: a.stand, photoCal: a.photoCal, nameArt: a.nameArt, anyQty: a.anyQty, readyOn: a.readyOn, pack: a.pack, packUnit: a.packUnit, packIn: a.packIn, box: a.box, faces: a.faces, wrap: a.wrap && isCupSize(a.wrap.size) ? a.wrap : undefined, card: a.card, calc: CALC[a.pricingModel], bag: a.pricingModel === 'paper_bag' || undefined,
    };
  }));
  // a category shows only while something in it (or in one of its sub-categories) is published; it comes back by itself
  const used = new Set(products.map(p => p.cat)); for (const c of cats) if (used.has(c.id) && c.parent) used.add(c.parent);
  categories.splice(0, categories.length, ...cats.filter(c => used.has(c.id)).map(c => ({ id: c.id, parent: c.parent, name: c.name, img: c.img ?? '', count: c.count })));
}
