/**
 * Currency seam. Prices are stored in KWD. Showing and charging other currencies is switched on
 * later (db: currencies.enabled + settings.currency.mode = 'by_country'); every price on the site
 * already goes through useMoney(), so turning it on changes this file and the data, not the pages.
 * Rates here are placeholders for the preview; real ones come from the `currencies` table.
 */
export type CurrencyCode = 'KWD' | 'SAR' | 'AED' | 'QAR' | 'BHD' | 'OMR' | 'USD' | 'EUR' | 'GBP';
export const CURRENCIES: Record<CurrencyCode, { decimals: number; en: string; ar: string; ratePerKwd: number; enabled: boolean }> = {
  KWD: { decimals: 3, en: 'KWD', ar: 'د.ك', ratePerKwd: 1, enabled: true },
  SAR: { decimals: 2, en: 'SAR', ar: 'ر.س', ratePerKwd: 12.2, enabled: false },
  AED: { decimals: 2, en: 'AED', ar: 'د.إ', ratePerKwd: 11.9, enabled: false },
  QAR: { decimals: 2, en: 'QAR', ar: 'ر.ق', ratePerKwd: 11.8, enabled: false },
  BHD: { decimals: 3, en: 'BHD', ar: 'د.ب', ratePerKwd: 1.22, enabled: false },
  OMR: { decimals: 3, en: 'OMR', ar: 'ر.ع', ratePerKwd: 1.25, enabled: false },
  USD: { decimals: 2, en: 'USD', ar: '$', ratePerKwd: 3.25, enabled: false },
  EUR: { decimals: 2, en: 'EUR', ar: '€', ratePerKwd: 3.0, enabled: false },
  GBP: { decimals: 2, en: 'GBP', ar: '£', ratePerKwd: 2.55, enabled: false },
};
/** The currency the visitor is shown. KWD until currencies are enabled. */
let active: CurrencyCode = 'KWD';
export const getCurrency = () => active;
export const setCurrency = (c: CurrencyCode) => { if (CURRENCIES[c].enabled) active = c; };
/** KWD → active currency (not rounded; formatting rounds to the currency's decimals). */
export const convert = (kwd: number, c: CurrencyCode = active) => kwd * CURRENCIES[c].ratePerKwd;
