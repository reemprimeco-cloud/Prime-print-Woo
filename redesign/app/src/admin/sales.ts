import { useEffect, useState } from 'react';
import { api, connected } from '../shared/api';

/** What GET /staff/reports/sales returns: real paid orders only (no test orders, no cancelled ones). */
export type SalesSummary = { orders: number; gross: number; net: number; discount: number; delivery: number; items: number; average: number };
export type L = { en: string; ar: string };
export type SalesReport = {
  range: Range; unit: Unit;
  summary: SalesSummary; previous: { range: Range; summary: SalesSummary };
  series: { date: string; orders: number; revenue: number; net?: number; discount?: number; delivery?: number; items?: number }[];
  products: { id: number | null; name: L; qty: number; orders: number; revenue: number }[];
  categories: { id: number | null; name: L | null; qty: number; orders: number; revenue: number }[];
  payments: { method: string; orders: number; revenue: number }[];
};
export type Range = { from: string; to: string };
export type Unit = 'day' | 'month' | 'year';
export type Preset = 'today' | 'week' | 'month' | 'lastMonth' | 'ytd' | 'lastYear' | 'custom';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const utc = (s: string) => new Date(`${s}T00:00:00Z`);

/** Today's date in Kuwait (the shop's calendar), as YYYY-MM-DD. */
export function kuwaitToday(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuwait', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** The date range of a preset. Weeks start on Sunday, as the working week does in Kuwait. */
export function presetRange(p: Exclude<Preset, 'custom'>, today = kuwaitToday()): Range {
  const d = utc(today), y = d.getUTCFullYear(), m = d.getUTCMonth();
  switch (p) {
    case 'today': return { from: today, to: today };
    case 'week': return { from: iso(new Date(d.getTime() - d.getUTCDay() * 86400_000)), to: today };
    case 'month': return { from: iso(new Date(Date.UTC(y, m, 1))), to: today };
    case 'lastMonth': return { from: iso(new Date(Date.UTC(y, m - 1, 1))), to: iso(new Date(Date.UTC(y, m, 0))) };
    case 'ytd': return { from: `${y}-01-01`, to: today };
    case 'lastYear': return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
  }
}

/** Change against the previous period as a whole percentage, or null when there is nothing to compare with. */
export function change(now: number, before: number): number | null {
  if (!(before > 0)) return null;
  return Math.round(((now - before) / before) * 100);
}

/** Loads the sales report for a range. Outside the live store there is no data, and nothing is made up. */
export function useSales(range: Range | null, unit?: Unit) {
  const [state, setState] = useState<{ data: SalesReport | null; loading: boolean; error: string | null }>({ data: null, loading: !!range && connected, error: null });
  const key = range ? `${range.from}|${range.to}|${unit ?? ''}` : '';
  useEffect(() => {
    if (!range || !connected) { setState({ data: null, loading: false, error: null }); return; }
    let live = true;
    setState(s => ({ ...s, loading: true, error: null }));
    api.get<SalesReport>(`/staff/reports/sales?from=${range.from}&to=${range.to}${unit ? `&unit=${unit}` : ''}`)
      .then(data => { if (live) setState({ data, loading: false, error: null }); })
      .catch(e => { if (live) setState({ data: null, loading: false, error: e instanceof Error ? e.message : 'Could not load the report' }); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}

/** Short axis label for a bucket: "19 Dec" for days, "Dec 26" for months. */
export function bucketLabel(date: string, unit: Unit, lang: 'en' | 'ar') {
  if (unit === 'year') return date.slice(0, 4);
  return utc(date).toLocaleDateString(lang === 'ar' ? 'ar-KW-u-nu-latn' : 'en-GB', unit === 'day' ? { day: 'numeric', month: 'short', timeZone: 'UTC' } : { month: 'short', year: '2-digit', timeZone: 'UTC' });
}

/** What GET /staff/reports/traffic returns. Visitors are unique per day (no cookies are used). */
export type TrafficReport = {
  range: Range; unit: 'day' | 'month'; views: number; visitors: number; countingSince: string | null;
  series: { date: string; views: number; visitors: number }[];
  pages: { page: string; slug: string | null; views: number; visitors: number; name: L | null }[];
  products: { id: number; slug: string; name: L; views: number; visitors: number }[];
  referrers: { host: string | null; visitors: number }[];
  devices: { device: string; visitors: number }[];
};
export function useTraffic(range: Range | null) {
  const [state, setState] = useState<{ data: TrafficReport | null; error: string | null }>({ data: null, error: null });
  const key = range ? `${range.from}|${range.to}` : '';
  useEffect(() => {
    if (!range || !connected) { setState({ data: null, error: null }); return; }
    let live = true;
    api.get<TrafficReport>(`/staff/reports/traffic?from=${range.from}&to=${range.to}`)
      .then(data => { if (live) setState({ data, error: null }); })
      .catch(e => { if (live) setState({ data: null, error: e instanceof Error ? e.message : 'Could not load visits' }); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}
