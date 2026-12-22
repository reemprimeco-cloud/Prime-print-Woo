/**
 * Links that arrive whole. The part after "#" never reaches WhatsApp, Instagram or Google, so an address like primekw.net/#/product/x is
 * the home page to them. While a product or a category is open:
 *  - the page's official address (canonical), which Safari's share sheet sends, is the product's own page: /product/<slug>/
 *  - the address bar carries the product before the "#" too (/?p=<slug>#/product/<slug>), so a copied address shows its name and picture.
 */
const ORIGIN = 'https://primekw.net';
export function syncShareUrl(route: string[]) {
  const slug = route[1] ?? '';
  const kind = slug && route[0] === 'product' ? 'p' : slug && route[0] === 'shop' ? 'c' : null;
  const own = kind === 'p' ? `/product/${encodeURIComponent(slug)}/` : kind === 'c' ? `/product-category/${encodeURIComponent(slug)}/` : '/';
  document.querySelector('link[rel="canonical"]')?.setAttribute('href', ORIGIN + own);
  document.querySelector('meta[property="og:url"]')?.setAttribute('content', ORIGIN + own);
  const u = new URL(location.href);
  u.searchParams.delete('p'); u.searchParams.delete('c');
  if (kind) u.searchParams.set(kind, slug);
  if (u.href !== location.href) history.replaceState(history.state, '', u.pathname + u.search + u.hash);
}
/** A product page opened from its own address starts with <base href="/">. The app is at the root by now, and a leftover base would detach drawings that refer to parts of the same page. */
export function dropBase() { if (location.pathname === '/') document.querySelector('base')?.remove(); }
