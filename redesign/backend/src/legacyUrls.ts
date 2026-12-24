import { LEGACY_PRODUCTS } from './legacyProducts.ts';

/** Where an old WordPress address now lives. Everything is a 301 to a hash route of the new storefront. */
const PAGES: Record<string, string> = {
  'privacy-policy': '#/privacy', 'terms-conditions': '#/terms', 'terms-conditions-2': '#/delivery', 'contact-us': '#/contact', 'about-us-2': '#/about', 'our-profile': '#/about',
  shop: '#/shop', cart: '#/cart', checkout: '#/cart', 'my-account': '#/account', 'my-account-2': '#/account',
  'logo-design': '#/designer', 'design-editor': '#/designer', 'image-lab': '#/designer',
  home: '#/', 'home-2': '#/', 'enquiry-cart': '#/', payment: '#/',
};

export type LegacyLookup = {
  productSlugByWooId(id: number): Promise<string | null>;   // slug of a published product, otherwise null
  categoryExists(slug: string): Promise<boolean>;
};

const safe = (s: string) => { try { return decodeURIComponent(s).toLowerCase(); } catch { return s.toLowerCase(); } };

/** Returns the new location (path + hash) for an old address, or null when it is not an old WordPress address. */
export async function legacyTarget(rawPath: string, db: LegacyLookup): Promise<string | null> {
  const parts = rawPath.split('/').filter(Boolean);
  if (parts[0] === 'ar') parts.shift();                      // the old Arabic site lived under /ar/
  if (!parts.length) return null;
  const [kind, name] = [parts[0]!, parts[1] ? safe(parts[1]) : ''];
  if (kind === 'product' && name) {
    const id = LEGACY_PRODUCTS[name];
    const slug = id ? await db.productSlugByWooId(id) : null;
    return slug ? `/#/product/${encodeURIComponent(slug)}` : '/#/shop';
  }
  if (kind === 'product-category' && name) {
    const leaf = safe(parts[parts.length - 1]!);              // nested categories: the last one is the one that matters
    return (await db.categoryExists(leaf)) ? `/#/shop/${encodeURIComponent(leaf)}` : '/#/shop';
  }
  if (parts.length === 1 && PAGES[safe(kind)]) return `/${PAGES[safe(kind)]}`;
  return null;
}
