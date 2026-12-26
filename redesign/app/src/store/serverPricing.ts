import { useEffect, useMemo, useState } from 'react';
import { ApiError, api, connected } from '../shared/api';
import { lineView, type CartLine } from './state';

/** A cart line as the server wants it: choices only, never a price. */
export function toOrderLine(l: CartLine) {
  const art = l.artwork.kind === 'upload' ? 'uploaded' : l.artwork.kind;
  if (l.custom?.api) return { productId: l.productId, qty: l.custom.qty, artwork: art, ...l.custom.api };
  const { qty, ...options } = l.sel as Record<string, string>;
  return { productId: l.productId, qty: Number(qty), options, artwork: art };
}

/** Why the server could not price the cart; for stock, `field` is the product's id. */
export type CartError = { code: string; message: string; field?: string };
export type Totals = { subtotal: number; discount: number; delivery: number; total: number };

/**
 * The numbers the customer will be charged, from the server (the preview computes them locally). While the server answers,
 * or when it cannot, the local figures are shown, so the page never goes blank. The order itself is always priced on the server.
 */
/** Delivery in Kuwait: one fee, and the governorates (by number) that cost something else. The server's figures replace these as soon as they arrive. */
export type Fees = { base: number; by: Record<string, number>; freeOver?: number | null };
const FEES: Fees = { base: 2, by: { 5: 3, 6: 3 } };
export function useDisplayTotals(cart: CartLine[], coupon: string | null, method: 'delivery' | 'pickup' | 'digital', local: { subtotal: number; discount: number; delivery?: number }, governorateId?: number) {
  const [srv, setSrv] = useState<Totals | null>(null);
  const [fees, setFees] = useState<Fees>(FEES);
  const [error, setError] = useState<CartError | null>(null);
  const body = useMemo(() => JSON.stringify({ lines: cart.map(toOrderLine), couponCode: coupon ?? undefined, delivery: method, governorateId }), [cart, coupon, method, governorateId]);
  useEffect(() => {
    if (!connected || !cart.length) { setSrv(null); return; }
    let live = true;
    const timer = window.setTimeout(() => {
      api.post('/price', JSON.parse(body)).then(r => { if (live) { setSrv(r.totals); if (r.fees) setFees(r.fees); if (r.totals) setError(null); else { const k = r.lines.findIndex((l: { error?: CartError }) => l.error), er = r.lines[k]?.error as CartError | undefined; setError(er ? { ...er, field: String(cart[k]?.productId ?? '') } : null); } } })
        .catch(e => { if (live) { setSrv(null); setError(e instanceof ApiError ? { code: e.code, message: e.message, field: e.field } : null); } });
    }, 250);
    return () => { live = false; window.clearTimeout(timer); };
  }, [body, cart.length]);
  const localFee = local.delivery ?? (method === 'delivery' ? fees.by[String(governorateId ?? '')] ?? fees.base : 0);
  const localTotal = Math.round((local.subtotal - local.discount + localFee) * 1000) / 1000;
  const t: Totals = srv ?? { subtotal: local.subtotal, discount: local.discount, delivery: localFee, total: localTotal };
  return { ...t, fromServer: !!srv, error, fees };
}

/** Checks a coupon code with the server (connected site) or the sample list (preview). Resolves to an error message, or null when the code is fine. */
/** Checks a code typed in the cart. `test` means it is the owner's test-order code, not a discount. */
export async function checkCoupon(code: string, cart: CartLine[]): Promise<{ err: string | null; test: boolean }> {
  try { const r = await api.post<{ testOrder?: boolean }>('/price', { lines: cart.map(toOrderLine), couponCode: code }); return { err: null, test: !!r.testOrder }; }
  catch (e) { return { err: e instanceof ApiError ? e.message : 'Could not check the code', test: false }; }
}
void lineView;
