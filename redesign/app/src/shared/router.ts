import { useEffect, useState } from 'react';

/** Tiny hash router: "#/product/business-cards" → ['product', 'business-cards'].
 *  Hash routing keeps the prototype a single static file; a Next.js or theme
 *  implementation maps each route to a real URL. */
export function useRoute(): string[] {
  const read = () => location.hash.replace(/^#\/?/, '').split('?')[0].split('/').filter(Boolean);
  const [r, setR] = useState(read);
  useEffect(() => {
    const on = () => { setR(read()); };
    addEventListener('hashchange', on); addEventListener('popstate', on);   // going back between addresses that also differ before the "#" (see shareUrl.ts) fires popstate only
    return () => { removeEventListener('hashchange', on); removeEventListener('popstate', on); };
  }, []);
  return r;
}

/** True when the current page was reached with the browser's back / forward (a page can then put the visitor back where they were).
 *  Each history entry is tagged the first time it is shown; coming to an entry that already has a tag means coming back to it. */
let viaHistory = false;
if (typeof window !== 'undefined') {
  let seq = 0, shown = -1;   // `shown`: the entry on screen, so two events for one move count once
  const tag = () => {
    const st = history.state as { navIdx?: number } | null;
    if (st && typeof st.navIdx === 'number') { if (st.navIdx !== shown) { viaHistory = true; shown = st.navIdx; } return; }
    viaHistory = false;
    history.replaceState({ ...(st ?? {}), navIdx: (shown = ++seq + Date.now()) }, '');
  };
  tag(); viaHistory = false;
  addEventListener('hashchange', tag); addEventListener('popstate', tag);
}
export const cameBack = () => viaHistory;

export function go(path: string) {
  const next = '#/' + path.replace(/^\//, '');
  if (location.hash !== next) location.hash = next;
  window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
}
