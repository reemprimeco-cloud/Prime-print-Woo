/**
 * Meta pixel for the connected storefront. It starts by itself, with a short notice and a switch on the privacy page. Visitors from
 * Europe and the UK, and everyone inside the iPhone app (Apple's rule), are asked first: there nothing loads until they accept.
 * The pixel id comes from the server (public by design). Purchase carries the same event id the server sends to Meta,
 * so an order is counted once even though two channels report it.
 */
import { api, connected } from './api';

type Fbq = ((...a: unknown[]) => void) & { callMethod?: (...a: unknown[]) => void; queue?: unknown[]; loaded?: boolean; version?: string; push?: unknown };
declare global { interface Window { fbq?: Fbq; _fbq?: Fbq } }

const KEY = 'prime-consent';
let pixelId: string | null = null;
let loaded = false;
/** What happened before the pixel was ready: a visitor from an ad sees the product before they answer the cookie banner, and before the pixel id arrives.
 *  Kept in memory only, sent once they accept, dropped if they refuse. */
let waiting: { event: string; data: Record<string, unknown>; id: string }[] = [];
let askFirst = true;   // until the server says otherwise
const inAppShell = () => /PrimePrintingApp/.test(navigator.userAgent) || !!(window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();
let settled = false;   // the server said whether there is a pixel at all
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(f => f());

export type Consent = 'granted' | 'denied' | null;
export const getConsent = (): Consent => { try { const v = localStorage.getItem(KEY); return v === 'granted' || v === 'denied' ? v : null; } catch { return null; } };
export const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
/** True only on the connected site, when a pixel is configured, this visitor has to be asked, and has not chosen yet. */
export const needsConsent = () => connected && !!pixelId && askFirst && getConsent() === null;
/** Measuring is on for this visitor: they said yes, or it starts by itself and they have not switched it off. */
export const measuring = () => { const c = getConsent(); return c === 'granted' || (c === null && !askFirst); };
const NOTICE = 'prime-notice';
/** The one-line notice, once per visitor, where measuring starts by itself. */
export const needsNotice = () => { try { return loaded && !askFirst && getConsent() === null && !localStorage.getItem(NOTICE); } catch { return false; } };
export const noticeSeen = () => { try { localStorage.setItem(NOTICE, '1'); } catch { /* shown again next time */ } emit(); };
export const hasPixel = () => connected && !!pixelId;
/** Switched off: nothing more is sent, and Meta's cookies on this site are removed. */
function stop() {
  waiting = [];
  if (loaded) { window.fbq?.('consent', 'revoke'); loaded = false; }
  for (const n of ['_fbp', '_fbc']) for (const d of ['', `; domain=.${location.hostname.replace(/^www\./, '')}`]) document.cookie = `${n}=; path=/; max-age=0${d}`;
}

export function setConsent(v: 'granted' | 'denied') {
  try { localStorage.setItem(KEY, v); } catch { /* the choice just will not be remembered */ }
  if (v === 'granted') load(); else stop();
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
  const fbclid = q.get('fbclid'); if (fbclid) out.fbclid = fbclid.slice(0, 900);
  try { sessionStorage.setItem('prime-utm', JSON.stringify(out)); } catch { /* optional */ }
}

function load() {
  if (loaded || !pixelId || typeof window === 'undefined') return;
  loaded = true;
  if (window.fbq) { window.fbq('consent', 'grant'); return; }   // switched on again in the same visit
  const f = (window.fbq = function (...a: unknown[]) { (f.callMethod ? f.callMethod(...a) : (f.queue ??= []).push(a)); } as Fbq);
  if (!window._fbq) window._fbq = f;
  f.push = f; f.loaded = true; f.version = '2.0'; f.queue = [];
  (f as Fbq & { disablePushState?: boolean }).disablePushState = true;   // Meta's script also counts a page view whenever the address changes; trackPage already does, with an id the server copy shares
  const s = document.createElement('script'); s.async = true; s.src = 'https://connect.facebook.net/en_US/fbevents.js';
  document.head.appendChild(s);
  f('init', pixelId); lastPage = here(); if (!secret()) track('PageView');
  const first = waiting; waiting = [];
  for (const w of first) track(w.event, w.data, w.id);
}

export async function initTracking() {
  if (!connected) return;
  captureUtm();
  try { const c = await api.get<{ metaPixelId: string | null; askConsent?: boolean }>('/config/public'); pixelId = c.metaPixelId; askFirst = c.askConsent !== false || inAppShell(); } catch { pixelId = null; }
  settled = true;
  if (pixelId && measuring()) load();
  if (!pixelId || getConsent() === 'denied') waiting = [];
  emit();
}

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
const SERVER_EVENTS = ['PageView', 'ViewContent', 'AddToCart', 'InitiateCheckout', 'Contact'];
/** The same event, sent to our server for Meta's Conversions API with the same id (Meta counts the pair once). Best effort: never blocks or breaks the page. */
function mirror(name: string, id: string, data: Record<string, unknown>) {
  if (!SERVER_EVENTS.includes(name)) return;
  const d: Record<string, unknown> = {};
  if (Array.isArray(data.content_ids)) d.content_ids = data.content_ids.map(String).slice(0, 50);
  if (typeof data.content_name === 'string') d.content_name = data.content_name.slice(0, 200);
  if (typeof data.value === 'number') d.value = data.value;
  if (typeof data.num_items === 'number') d.num_items = data.num_items;
  const fbp = cookie('_fbp'), fbc = cookie('_fbc');
  void api.post('/marketing/event', { name, id, url: (location.href.split('#')[0] + location.hash).slice(0, 600), ...(fbp ? { fbp } : {}), ...(fbc ? { fbc } : {}), ...(Object.keys(d).length ? { data: d } : {}) }).catch(() => { /* optional */ });
}

export function track(event: string, data: Record<string, unknown> = {}, eventID?: string) {
  const id = eventID ?? newId();
  if (!loaded || !window.fbq) {
    if (connected && getConsent() !== 'denied' && (!settled || pixelId) && event !== 'PageView' && waiting.length < 20) waiting.push({ event, data, id });
    return;
  }
  window.fbq('track', event, data, { eventID: id });
  mirror(event, id, data);
}
/** SPA page changes. The first PageView is sent by the pixel itself when it loads. */
let lastPage = '';
/** The page behind a review link: its address is the customer's one-time key, so it is never reported to Meta. */
const secret = () => location.hash.startsWith('#/review/');
const here = () => location.pathname + location.hash.split('?')[0];
export const trackPage = () => { if (!loaded || !window.fbq || here() === lastPage || secret()) return; lastPage = here(); track('PageView'); };

/** Sent with the order so the server can report the purchase to Meta. Only exists while measuring is on for this visitor. */
export function trackingForOrder() {
  if (!loaded) return undefined;
  const utm = captured(); const fbclid = utm.fbclid; delete utm.fbclid;
  const fbc = cookie('_fbc') ?? (fbclid ? `fb.1.${Date.now()}.${fbclid}` : undefined);
  return { consent: true as const, fbp: cookie('_fbp'), fbc, url: (location.href.split('#')[0] + location.hash).slice(0, 1000), utm: Object.keys(utm).length ? utm : undefined };
}
