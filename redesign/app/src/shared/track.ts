/**
 * Meta pixel for the connected storefront. Nothing loads, and nothing is stored, until the visitor accepts the cookie banner.
 * The pixel id comes from the server (public by design). Purchase carries the same event id the server sends to Meta,
 * so an order is counted once even though two channels report it.
 */
import { api, connected } from './api';

type Fbq = ((...a: unknown[]) => void) & { callMethod?: (...a: unknown[]) => void; queue?: unknown[]; loaded?: boolean; version?: string; push?: unknown };
declare global { interface Window { fbq?: Fbq; _fbq?: Fbq } }

const KEY = 'prime-consent';
let pixelId: string | null = null;
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(f => f());

export type Consent = 'granted' | 'denied' | null;
export const getConsent = (): Consent => { try { const v = localStorage.getItem(KEY); return v === 'granted' || v === 'denied' ? v : null; } catch { return null; } };
export const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
/** True only on the connected site, when a pixel is configured and the visitor has not chosen yet. */
export const needsConsent = () => connected && !!pixelId && getConsent() === null;

export function setConsent(v: 'granted' | 'denied') {
  try { localStorage.setItem(KEY, v); } catch { /* the choice just will not be remembered */ }
  if (v === 'granted') load();
  emit();
}

const cookie = (n: string) => document.cookie.split('; ').find(c => c.startsWith(n + '='))?.slice(n.length + 1);
const UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
function captured(): Record<string, string> {
  try { return JSON.parse(sessionStorage.getItem('prime-utm') ?? '{}'); } catch { return {}; }
}
function captureUtm() {
  const q = new URLSearchParams(location.search); const out = captured();
  UTM.forEach(k => { const v = q.get(k); if (v) out[k] = v.slice(0, 120); });
  const fbclid = q.get('fbclid'); if (fbclid) out.fbclid = fbclid.slice(0, 200);
  try { sessionStorage.setItem('prime-utm', JSON.stringify(out)); } catch { /* optional */ }
}

function load() {
  if (loaded || !pixelId || typeof window === 'undefined') return;
  loaded = true;
  const f = (window.fbq = function (...a: unknown[]) { (f.callMethod ? f.callMethod(...a) : (f.queue ??= []).push(a)); } as Fbq);
  if (!window._fbq) window._fbq = f;
  f.push = f; f.loaded = true; f.version = '2.0'; f.queue = [];
  const s = document.createElement('script'); s.async = true; s.src = 'https://connect.facebook.net/en_US/fbevents.js';
  document.head.appendChild(s);
  f('init', pixelId); f('track', 'PageView'); lastPage = here();
}

export async function initTracking() {
  if (!connected) return;
  captureUtm();
  try { pixelId = (await api.get<{ metaPixelId: string | null }>('/config/public')).metaPixelId; } catch { pixelId = null; }
  if (pixelId && getConsent() === 'granted') load();
  emit();
}

export function track(event: string, data: Record<string, unknown> = {}, eventID?: string) {
  if (!loaded || !window.fbq) return;
  window.fbq('track', event, data, eventID ? { eventID } : undefined);
}
/** SPA page changes. The first PageView is sent by the pixel itself when it loads. */
let lastPage = '';
const here = () => location.pathname + location.hash.split('?')[0];
export const trackPage = () => { if (!loaded || !window.fbq || here() === lastPage) return; lastPage = here(); window.fbq('track', 'PageView'); };

/** Sent with the order so the server can report the purchase to Meta. Only exists when the visitor consented. */
export function trackingForOrder() {
  if (!loaded) return undefined;
  const utm = captured(); const fbclid = utm.fbclid; delete utm.fbclid;
  const fbc = cookie('_fbc') ?? (fbclid ? `fb.1.${Date.now()}.${fbclid}` : undefined);
  return { consent: true as const, fbp: cookie('_fbp'), fbc, url: location.href.split('#')[0] + location.hash, utm: Object.keys(utm).length ? utm : undefined };
}
