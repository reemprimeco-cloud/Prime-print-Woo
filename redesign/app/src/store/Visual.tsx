import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** The picture side of the product page on a wide screen: photos, how the pieces sit on the sheet, or the customer's design. */
export type VisualKind = 'design' | 'sheet';
type Side = { slots: Record<VisualKind, HTMLElement | null>; count: (k: VisualKind, by: 1 | -1) => void };
const Ctx = createContext<Side | null>(null);

const query = typeof matchMedia === 'undefined' ? null : matchMedia('(min-width: 901px)');
export const useWide = () => useSyncExternalStore(f => { query?.addEventListener('change', f); return () => query?.removeEventListener('change', f); }, () => !!query?.matches, () => false);

/** `there`: which pictures the page has now. `slot`: the ref of the place each of them goes to. */
export function useVisualSide() {
  const [slots, setSlots] = useState<Side['slots']>({ design: null, sheet: null }), [there, setThere] = useState<Record<VisualKind, number>>({ design: 0, sheet: 0 });
  const side = useMemo<Side>(() => ({ slots, count: (k, by) => setThere(x => ({ ...x, [k]: x[k] + by })) }), [slots]);
  const slot = useMemo(() => ({ design: (el: HTMLElement | null) => setSlots(s => (s.design === el ? s : { ...s, design: el })), sheet: (el: HTMLElement | null) => setSlots(s => (s.sheet === el ? s : { ...s, sheet: el })) }), []);
  return { side, slot, there };
}
export const VisualProvider = Ctx.Provider;

/**
 * A picture that sits in place on a phone and beside the options on a wide screen. It is drawn once into a node of its own and that node is moved, so
 * turning a tablet never starts the picture (or a canvas in it) again.
 */
export default function Visual({ kind, children }: { kind: VisualKind; children: ReactNode }) {
  const side = useContext(Ctx), wide = useWide(), host = useRef<HTMLDivElement>(null), [node] = useState(() => { const d = document.createElement('div'); d.className = 'vis-node'; return d; });
  const slot = wide ? side?.slots[kind] ?? null : null, count = side?.count;
  useLayoutEffect(() => { (slot ?? host.current)?.appendChild(node); }, [slot, node]);
  useLayoutEffect(() => () => node.remove(), [node]);
  useEffect(() => { count?.(kind, 1); return () => count?.(kind, -1); }, [kind, count]);
  return <div className="vis-host" ref={host}>{createPortal(children, node)}</div>;
}
