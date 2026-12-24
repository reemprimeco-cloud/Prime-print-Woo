import { api, connected } from './api';

/** Deema only finances orders from this amount (KWD), set by Deema for this merchant account. */
export const DEEMA_MIN = 50;
export type PublicConfig = { metaPixelId: string | null; googleLogin?: boolean; appleLogin?: boolean; googleMapsKey?: string | null; testMode: boolean; maxUploadMb?: number; payments: { upayments: boolean; deema: boolean } };
let cached: Promise<PublicConfig> | null = null;
/** What the server says is switched on. Never throws: a failed call means "nothing is on". */
export function publicConfig(): Promise<PublicConfig> {
  if (!connected) return Promise.resolve({ metaPixelId: null, testMode: false, payments: { upayments: false, deema: false } });
  const ask = () => api.get<PublicConfig>('/config/public');
  cached ??= ask().catch(() => new Promise(r => setTimeout(r, 1500)).then(ask)).catch(() => { cached = null; return { metaPixelId: null, testMode: false, payments: { upayments: false, deema: false } }; });   // a failed answer is asked for again next time
  return cached;
}
export const forgetPublicConfig = () => { cached = null; };

/** Starts the gateway checkout for an order and sends the browser there. Resolves only if the redirect could not start. */
export async function payOnline(number: string, token: string): Promise<void> {
  window.location.assign(await paymentLink(number, token));
}
export async function paymentLink(number: string, token: string): Promise<string> {
  return (await api.post<{ url: string }>(`/orders/${encodeURIComponent(number)}/pay?token=${encodeURIComponent(token)}`, {})).url;
}
