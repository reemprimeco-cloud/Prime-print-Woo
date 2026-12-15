import { useEffect, useState } from 'react';

/** Tiny hash router: "#/product/business-cards" → ['product', 'business-cards'].
 *  Hash routing keeps the prototype a single static file; a Next.js or theme
 *  implementation maps each route to a real URL. */
export function useRoute(): string[] {
  const read = () => location.hash.replace(/^#\/?/, '').split('?')[0].split('/').filter(Boolean);
  const [r, setR] = useState(read);
  useEffect(() => {
    const on = () => { setR(read()); };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return r;
}

export function go(path: string) {
  const next = '#/' + path.replace(/^\//, '');
  if (location.hash !== next) location.hash = next;
  window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
}
