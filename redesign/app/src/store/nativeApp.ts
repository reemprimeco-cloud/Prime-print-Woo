/**
 * The store inside the Prime iPhone app (ios-app/: a Capacitor shell that opens primekw.net). Everything here does nothing in a
 * normal browser. Native features are used only when the installed app has them (window.Capacitor.Plugins), so an older app
 * build keeps working and a newer one simply gets more.
 */
import { api, connected } from '../shared/api';

/* eslint-disable @typescript-eslint/no-explicit-any */
const cap = (): any => (window as any).Capacitor;
export const inApp = (): boolean => !!cap()?.isNativePlatform?.() || /PrimePrintingApp/.test(navigator.userAgent);
const plugin = (name: string): any => (inApp() ? cap()?.Plugins?.[name] : undefined);

/** A light tap on supporting app builds. */
export function haptic(kind: 'light' | 'medium' | 'success' = 'light') {
  try {
    const h = plugin('Haptics'); if (!h) return;
    if (kind === 'success') void h.notification({ type: 'SUCCESS' }); else void h.impact({ style: kind === 'medium' ? 'MEDIUM' : 'LIGHT' });
  } catch { /* no haptics on this build */ }
}

/* ───────────── Sign in with Apple (the phone's own sheet) ───────────── */
export const hasAppleSheet = (): boolean => { const c = cap(); return !!plugin('SignInWithApple') && c?.isPluginAvailable?.('SignInWithApple') !== false; };
/** Opens Apple's sheet and signs in on our server. Resolves to false when the customer closes the sheet. */
export async function appleSheet(): Promise<boolean> {
  let r: any;
  try { r = (await plugin('SignInWithApple').authorize({ clientId: 'com.primeprintco.app', redirectURI: 'https://primekw.net/auth/apple/callback', scopes: 'name email' }))?.response; }
  catch (e) { if (/1001/.test(String((e as Error)?.message ?? e))) return false; throw e; }   // 1001: closed by the customer
  await api.post('/auth/apple', { identityToken: r.identityToken, authorizationCode: r.authorizationCode ?? undefined, firstName: r.givenName ?? undefined, lastName: r.familyName ?? undefined });
  return true;
}

/* ───────────── push notifications ───────────── */
const TOKEN_KEY = 'prime-push-token';
let token: string | null = (() => { try { return localStorage.getItem(TOKEN_KEY); } catch { return null; } })();
let waiting: ((t: string | null) => void)[] = [];
const lang = () => (document.documentElement.lang === 'en' ? 'en' : 'ar');
async function sendToken(t: string) { try { await api.post('/app/push-token', { token: t, language: lang() }); } catch { /* retried next launch */ } }

function listen(push: any) {
  push.addListener('registration', (r: { value?: string }) => {
    const t = (r?.value ?? '').toLowerCase();
    if (!/^[0-9a-f]{64,200}$/.test(t)) return;
    token = t; try { localStorage.setItem(TOKEN_KEY, t); } catch { /* fine */ }
    void sendToken(t);
    waiting.forEach(f => f(t)); waiting = [];
  });
  push.addListener('registrationError', () => { waiting.forEach(f => f(null)); waiting = []; });
  // a tapped notification opens its order inside the app
  push.addListener('pushNotificationActionPerformed', (a: any) => {
    const url = a?.notification?.data?.url;
    if (typeof url === 'string' && url.startsWith('/#/')) location.hash = url.slice(2);
  });
}

/** 'granted' | 'denied' | 'prompt' | 'unavailable' (not in the app, or this build cannot do push). */
export async function pushState(): Promise<string> {
  const push = plugin('PushNotifications'); if (!push || !connected) return 'unavailable';
  try { return (await push.checkPermissions()).receive ?? 'prompt'; } catch { return 'unavailable'; }
}

/** Asks for permission when needed, registers, and resolves to the device token (null when refused or unavailable). */
export async function enablePush(): Promise<string | null> {
  const push = plugin('PushNotifications'); if (!push || !connected) return null;
  try {
    let st = (await push.checkPermissions()).receive;
    if (st === 'prompt' || st === 'prompt-with-rationale') st = (await push.requestPermissions()).receive;
    if (st !== 'granted') return null;
    const got = new Promise<string | null>(res => { waiting.push(res); window.setTimeout(() => res(token), 8000); });
    await push.register();
    return await got;
  } catch { return token; }
}

/** After an order is placed in the app: notifications for that order go to this phone (asks once if never asked). */
export async function linkOrderToPhone(number: string, accessToken?: string) {
  if (!inApp() || !accessToken) return;
  const t = await enablePush();
  if (t) { try { await api.post(`/orders/${encodeURIComponent(number)}/push?token=${encodeURIComponent(accessToken)}`, { token: t }); } catch { /* the account link still covers signed-in customers */ } }
}
/** Signed in: the phone also gets the account's order notifications. Signed out: it stops. */
export function pushSignedIn() { if (token && inApp()) void sendToken(token); }
export function pushSignedOut() { if (token && inApp()) void api.post('/app/push-token/forget', { token }).catch(() => undefined); }

/* ───────────── the app shell: pull to refresh, no-internet screen ───────────── */
function pullToRefresh() {
  const bar = Object.assign(document.createElement('div'), { className: 'ptr', innerHTML: '<i></i>' });
  document.body.appendChild(bar);
  let y0 = -1, dy = 0;
  addEventListener('touchstart', e => { y0 = scrollY <= 0 && !document.querySelector('.dialog, .bsheet, .scrim') ? e.touches[0].clientY : -1; dy = 0; }, { passive: true });
  addEventListener('touchmove', e => {
    if (y0 < 0) return;
    dy = Math.max(0, e.touches[0].clientY - y0);
    if (dy > 4) { bar.style.transform = `translateY(${Math.min(dy, 110) * 0.6}px)`; bar.classList.toggle('ready', dy > 80); bar.style.opacity = String(Math.min(1, dy / 60)); }
  }, { passive: true });
  addEventListener('touchend', () => {
    if (y0 < 0) return;
    if (dy > 80) { bar.classList.add('spin'); haptic('medium'); window.setTimeout(() => location.reload(), 150); }
    else { bar.style.transform = ''; bar.style.opacity = '0'; bar.classList.remove('ready'); }
    y0 = -1;
  }, { passive: true });
}

function offlineScreen() {
  const ar = () => document.documentElement.lang !== 'en';
  const el = document.createElement('div');
  el.className = 'offline'; el.setAttribute('role', 'alert'); el.hidden = true;
  const paint = () => {
    el.innerHTML = `<div class="off-in"><span class="off-ring"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M2 8.8a15 15 0 0 1 4.2-2.6M10.7 5.1A15 15 0 0 1 22 8.8M5 12.6a10 10 0 0 1 5.2-2.4M14.8 10.6A10 10 0 0 1 19 12.6M8.5 16.4a5 5 0 0 1 7 0M12 20h.01M3 3l18 18"/></svg></span>
      <b>${ar() ? 'لا يوجد اتصال بالإنترنت' : 'No internet connection'}</b><p>${ar() ? 'سلتك محفوظة. تحقق من الاتصال ثم أعد المحاولة.' : 'Your cart is saved. Check your connection and try again.'}</p>
      <button type="button" class="btn primary">${ar() ? 'إعادة المحاولة' : 'Try again'}</button></div>`;
    el.querySelector('button')!.addEventListener('click', () => { if (navigator.onLine) { el.hidden = true; location.reload(); } });
  };
  document.body.appendChild(el);
  const show = () => { paint(); el.hidden = false; };
  addEventListener('offline', show);
  addEventListener('online', () => { el.hidden = true; });
  if (!navigator.onLine) show();
}

/** Called once at start-up. */
export function initApp() {
  if (!inApp()) return;
  document.documentElement.classList.add('in-app');
  const start = () => { pullToRefresh(); offlineScreen(); };
  if (document.body) start(); else addEventListener('DOMContentLoaded', start);
  const push = plugin('PushNotifications');
  if (push && connected) {
    listen(push);
    // already allowed earlier: register again so the token stays current (Apple can change it)
    void pushState().then(st => { if (st === 'granted') void push.register().catch(() => undefined); });
  }
}
