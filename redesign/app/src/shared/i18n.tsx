import { CURRENCIES, convert, getCurrency, type CurrencyCode } from './currency';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { glossaryAr } from './glossary';

export type Lang = 'en' | 'ar';
/** Bilingual text. Catalogue content is authored in English only; `ar` is the
 *  auto-translation (see glossary.ts and the admin product editor). */
export type L10n = { en: string; ar: string };

type Ctx = { lang: Lang; setLang: (l: Lang) => void; t: (en: string, ar: string) => string; tx: (v: L10n | string) => string };
const LangCtx = createContext<Ctx | null>(null);

const KEY = 'prime-proto-lang';
function initialLang(): Lang {
  if (location.hash.includes('lang=ar')) return 'ar';
  try { const v = localStorage.getItem(KEY); if (v === 'ar' || v === 'en') return v; } catch { /* storage blocked */ }
  // a first visit follows the phone's own language
  return /^ar\b/i.test(navigator.language ?? '') ? 'ar' : 'en';
}

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang);
  useEffect(() => {
    const el = document.documentElement;
    el.lang = lang;
    el.dir = lang === 'ar' ? 'rtl' : 'ltr';
    try { localStorage.setItem(KEY, lang); } catch { /* ignore */ }
  }, [lang]);
  const setLang = useCallback((l: Lang) => setLangState(l), []);
  const t = useCallback((en: string, ar: string) => (lang === 'ar' ? ar : en), [lang]);
  const tx = useCallback((v: L10n | string) => {
    if (typeof v === 'string') return lang === 'ar' ? glossaryAr(v) : v;
    return lang === 'ar' ? v.ar || v.en : v.en;
  }, [lang]);
  const value = useMemo(() => ({ lang, setLang, t, tx }), [lang, setLang, t, tx]);
  return <LangCtx.Provider value={value}>{children}</LangCtx.Provider>;
}

export function useLang() {
  const c = useContext(LangCtx);
  if (!c) throw new Error('useLang outside LangProvider');
  return c;
}

/** Prices are stored in KWD (3 decimals). Each currency formats with its own decimals; KWD is the only one on today
 *  (see shared/currency.ts). Latin digits in both languages (the norm on Kuwaiti receipts and in the current store),
 *  currency label localised. */
export function useMoney() {
  const { lang } = useLang();
  return useCallback((n: number, opts: { bare?: boolean; currency?: CurrencyCode } = {}) => {
    const code = opts.currency ?? getCurrency();
    const c = CURRENCIES[code];
    const v = convert(n, code).toLocaleString('en-US', { minimumFractionDigits: c.decimals, maximumFractionDigits: c.decimals });
    if (opts.bare) return v;
    return lang === 'ar' ? `${v} ${c.ar}` : `${v} ${c.en}`;
  }, [lang]);
}

export function useDate() {
  const { lang } = useLang();
  return useCallback((iso: string, withTime = false) => {
    const d = new Date(iso);
    return d.toLocaleDateString(lang === 'ar' ? 'ar-KW-u-nu-latn' : 'en-GB', {
      day: 'numeric', month: 'short', ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
    });
  }, [lang]);
}
