import { useEffect, useMemo, useState } from 'react';
import { Download, TrendingDown, TrendingUp } from 'lucide-react';
import { useLang, useMoney } from '../../shared/i18n';
import { connected } from '../../shared/api';
import { AreaChart } from '../charts';
import { Card, PageHead, useAdmin } from '../ui';
import { api } from '../../shared/api';
import { bucketLabel, change, kuwaitToday, presetRange, useSales, useTraffic, type L, type Preset, type Range, type SalesReport, type TrafficReport, type Unit } from '../sales';

const PAY: Record<string, L> = {
  knet: { en: 'KNET', ar: 'كي نت' }, card: { en: 'Card / Apple Pay', ar: 'بطاقة / Apple Pay' }, deema: { en: 'Deema', ar: 'ديما' },
  cash: { en: 'Cash', ar: 'نقداً' }, bank_transfer: { en: 'Bank transfer', ar: 'تحويل بنكي' }, other: { en: 'Other', ar: 'أخرى' },
};

/** A readable date range: "1 – 19 Dec 2026". */
function useRangeText() {
  const { lang } = useLang();
  return (r: Range) => {
    const loc = lang === 'ar' ? 'ar-KW-u-nu-latn' : 'en-GB';
    const f = (s: string, o: Intl.DateTimeFormatOptions) => new Date(`${s}T00:00:00Z`).toLocaleDateString(loc, { ...o, timeZone: 'UTC' });
    if (r.from === r.to) return f(r.to, { day: 'numeric', month: 'short', year: 'numeric' });
    const sameYear = r.from.slice(0, 4) === r.to.slice(0, 4);
    return `${f(r.from, sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' })} – ${f(r.to, { day: 'numeric', month: 'short', year: 'numeric' })}`;
  };
}

function Delta({ now, before }: { now: number; before: number }) {
  const { t } = useLang();
  const c = change(now, before);
  if (c === null) return <small className="muted">{t('Nothing to compare with', 'لا توجد فترة سابقة للمقارنة')}</small>;
  const up = c >= 0;
  return <small className={`delta ${up ? 'up' : 'down'}`}>{up ? <TrendingUp size={14} /> : <TrendingDown size={14} />}<span className="num">{up ? '+' : ''}{c}%</span> {t('vs previous period', 'عن الفترة السابقة')}</small>;
}

/** A ranked table with a share bar: products, categories or payment methods. */
function RankTable({ rows, total, nameHead, empty, limit, onPick, picked }: { rows: { key: string; name: string; qty?: number; orders: number; revenue: number; id?: number | null }[]; total: number; nameHead: string; empty: string; limit?: number; onPick?: (id: number) => void; picked?: number | null }) {
  const { t } = useLang();
  const money = useMoney();
  const [all, setAll] = useState(false);
  if (!rows.length) return <p className="muted small rep-empty">{empty}</p>;
  const shown = limit && !all ? rows.slice(0, limit) : rows;
  const hasQty = rows.some(r => r.qty !== undefined);
  return (
    <>
      <div className="rep-scroll">
        <table className="tbl rep">
          <thead><tr><th>{nameHead}</th>{hasQty && <th className="end">{t('Qty', 'الكمية')}</th>}<th className="end rep-orders">{t('Orders', 'الطلبات')}</th><th className="end">{t('Sales', 'المبيعات')}</th><th className="end share-h">{t('Share', 'الحصة')}</th></tr></thead>
          <tbody>
            {shown.map(r => {
              const share = total > 0 ? r.revenue / total : 0;
              return (
                <tr key={r.key} className={`${onPick && r.id != null ? 'rep-pick' : ''} ${picked != null && r.id === picked ? 'on' : ''}`} onClick={onPick && r.id != null ? () => onPick(r.id as number) : undefined}>
                  <td className="rep-name">{onPick && r.id != null ? <button type="button" className="linkbtn" onClick={e => { e.stopPropagation(); onPick(r.id as number); }}>{r.name}</button> : r.name}</td>
                  {hasQty && <td className="end num">{r.qty?.toLocaleString('en-US')}</td>}
                  <td className="end num rep-orders">{r.orders.toLocaleString('en-US')}</td>
                  <td className="end num"><b>{money(r.revenue)}</b></td>
                  <td className="end share"><span className="share-bar" aria-hidden><i style={{ inlineSize: `${Math.max(2, share * 100)}%` }} /></span><span className="num">{Math.round(share * 100)}%</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {limit && rows.length > limit && <button type="button" className="btn ghost sm rep-more" onClick={() => setAll(v => !v)}>{all ? t('Show fewer', 'عرض أقل') : t(`Show all ${rows.length}`, `عرض الكل (${rows.length})`)}</button>}
    </>
  );
}

/** Saves rows as a CSV file Excel opens correctly (Arabic included). */
function saveCsv(file: string, lines: (string | number)[][]) {
  const q = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const url = URL.createObjectURL(new Blob(['\uFEFF' + lines.map(l => l.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: file });
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const periodName = (date: string, unit: Unit) => (unit === 'year' ? date.slice(0, 4) : unit === 'month' ? date.slice(0, 7) : date);

function toCsv(r: SalesReport, lang: 'en' | 'ar') {
  const q = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const name = (n: L | null) => (n ? (lang === 'ar' ? n.ar : n.en) : lang === 'ar' ? 'بدون فئة' : 'No category');
  const lines: (string | number)[][] = [
    ['Prime Printing sales report', `${r.range.from} to ${r.range.to}`],
    [],
    ['Total sales (KWD)', r.summary.gross.toFixed(3)], ['Net sales (KWD)', r.summary.net.toFixed(3)], ['Orders', r.summary.orders], ['Items sold', r.summary.items],
    ['Average order (KWD)', r.summary.average.toFixed(3)], ['Discounts (KWD)', r.summary.discount.toFixed(3)], ['Delivery charges (KWD)', r.summary.delivery.toFixed(3)],
    [],
    ['Product', 'Qty', 'Orders', 'Sales (KWD)'], ...r.products.map(p => [name(p.name), p.qty, p.orders, p.revenue.toFixed(3)]),
    [],
    ['Category', 'Qty', 'Orders', 'Sales (KWD)'], ...r.categories.map(c => [name(c.name), c.qty, c.orders, c.revenue.toFixed(3)]),
    [],
    ['Payment method', 'Orders', 'Sales (KWD)'], ...r.payments.map(p => [PAY[p.method]?.en ?? p.method, p.orders, p.revenue.toFixed(3)]),
    [],
    [r.unit === 'day' ? 'Day' : r.unit === 'year' ? 'Year' : 'Month', 'Orders', 'Items', 'Sales (KWD)', 'Net (KWD)', 'Discounts (KWD)', 'Delivery (KWD)'], ...r.series.map(s => [periodName(s.date, r.unit), s.orders, s.items ?? '', s.revenue.toFixed(3), (s.net ?? 0).toFixed(3), (s.discount ?? 0).toFixed(3), (s.delivery ?? 0).toFixed(3)]),
  ];
  return '\uFEFF' + lines.map(l => l.map(q).join(',')).join('\r\n');   // the BOM makes Excel read Arabic names correctly
}

export default function Reports() {
  const { t, tx, lang } = useLang();
  const money = useMoney();
  const rangeText = useRangeText();
  const today = kuwaitToday();
  const [preset, setPreset] = useState<Preset>('month');
  const [custom, setCustom] = useState<Range>(() => presetRange('month', today));
  const range = preset === 'custom' ? (custom.from && custom.to && custom.from <= custom.to ? custom : null) : presetRange(preset, today);
  const [unit, setUnit] = useState<Unit | 'auto'>('auto');
  const { data, loading, error } = useSales(range, unit === 'auto' ? undefined : unit);
  const [busyFull, setBusyFull] = useState(false);
  const [pickedProduct, setPickedProduct] = useState<number | null>(null);
  const traffic = useTraffic(range);
  const s = data?.summary, p = data?.previous.summary;

  const presets: [Preset, string][] = [
    ['today', t('Today', 'اليوم')], ['week', t('This week', 'هذا الأسبوع')], ['month', t('This month', 'هذا الشهر')], ['lastMonth', t('Last month', 'الشهر الماضي')],
    ['ytd', t('Year to date', 'منذ بداية السنة')], ['lastYear', t('Last year', 'السنة الماضية')], ['custom', t('Custom', 'مخصص')],
  ];
  const chart = useMemo(() => data ? { values: data.series.map(x => x.revenue), labels: data.series.map(x => bucketLabel(x.date, data.unit, lang)) } : null, [data, lang]);
  const nameOf = (n: L | null) => (n ? (lang === 'ar' ? n.ar : n.en) : lang === 'ar' ? 'بدون فئة' : 'No category');
  const tag = data ? `${data.range.from}-to-${data.range.to}` : '';
  const pct = (v: number, total: number) => (total > 0 ? `${Math.round((v / total) * 1000) / 10}%` : '0%');
  const download = () => {
    if (!data) return;
    const url = URL.createObjectURL(new Blob([toCsv(data, lang)], { type: 'text/csv;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `prime-sales-${tag}.csv` });
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const csvProducts = () => { if (!data) return; const tot = data.products.reduce((a, r) => a + r.revenue, 0);
    saveCsv(`prime-sales-by-product-${tag}.csv`, [['Sales by product', `${data.range.from} to ${data.range.to}`], [], ['Product', 'Qty', 'Orders', 'Sales (KWD)', 'Share'], ...data.products.map(p => [nameOf(p.name), p.qty, p.orders, p.revenue.toFixed(3), pct(p.revenue, tot)]), [], ['Total', data.products.reduce((a, r) => a + r.qty, 0), '', tot.toFixed(3), '100%']]); };
  const csvCategories = () => { if (!data) return; const tot = data.categories.reduce((a, r) => a + r.revenue, 0);
    saveCsv(`prime-sales-by-category-${tag}.csv`, [['Sales by category', `${data.range.from} to ${data.range.to}`], [], ['Category', 'Qty', 'Orders', 'Sales (KWD)', 'Share'], ...data.categories.map(c => [nameOf(c.name), c.qty, c.orders, c.revenue.toFixed(3), pct(c.revenue, tot)]), [], ['Total', data.categories.reduce((a, r) => a + r.qty, 0), '', tot.toFixed(3), '100%']]); };
  const csvPayments = () => { if (!data) return; const tot = data.payments.reduce((a, r) => a + r.revenue, 0);
    saveCsv(`prime-sales-by-payment-${tag}.csv`, [['Payment methods', `${data.range.from} to ${data.range.to}`], [], ['Method', 'Orders', 'Sales (KWD)', 'Share'], ...data.payments.map(p => [PAY[p.method]?.en ?? p.method, p.orders, p.revenue.toFixed(3), pct(p.revenue, tot)])]); };
  /** The full report: the summary, a row per day / month / year, and every paid order of the period. */
  const csvFull = async () => {
    if (!data || busyFull) return;
    setBusyFull(true);
    try {
      const { orders } = await api.get<{ orders: { number: string; date: string; time: string; customer: string; delivery: string; stage: string; items: number; products: string; subtotal: number; discount: number; deliveryFee: number; total: number; method: string }[] }>(`/staff/reports/orders?from=${data.range.from}&to=${data.range.to}`);
      const s = data.summary, u = data.unit;
      saveCsv(`prime-full-sales-report-${tag}.csv`, [
        ['Prime Printing full sales report', `${data.range.from} to ${data.range.to}`, `by ${u}`], [],
        ['Total sales (KWD)', s.gross.toFixed(3)], ['Net sales (KWD)', s.net.toFixed(3)], ['Orders', s.orders], ['Items sold', s.items], ['Average order (KWD)', s.average.toFixed(3)], ['Discounts (KWD)', s.discount.toFixed(3)], ['Delivery charges (KWD)', s.delivery.toFixed(3)],
        [],
        [u === 'day' ? 'Day' : u === 'year' ? 'Year' : 'Month', 'Orders', 'Items', 'Sales (KWD)', 'Net (KWD)', 'Discounts (KWD)', 'Delivery (KWD)', 'Average order (KWD)'],
        ...data.series.map(x => [periodName(x.date, u), x.orders, x.items ?? '', x.revenue.toFixed(3), (x.net ?? 0).toFixed(3), (x.discount ?? 0).toFixed(3), (x.delivery ?? 0).toFixed(3), x.orders ? (x.revenue / x.orders).toFixed(3) : '0.000']),
        [],
        ['Orders'],
        ['Order', 'Date', 'Time', 'Customer', 'Products', 'Items', 'Subtotal (KWD)', 'Discount (KWD)', 'Delivery (KWD)', 'Total (KWD)', 'Payment', 'Delivery method', 'Stage'],
        ...orders.map(o => [o.number, o.date, o.time, o.customer, o.products, o.items, o.subtotal.toFixed(3), o.discount.toFixed(3), o.deliveryFee.toFixed(3), o.total.toFixed(3), PAY[o.method]?.en ?? o.method, o.delivery, o.stage]),
      ]);
    } catch (e) { alert(e instanceof Error ? e.message : 'Could not make the report'); }
    setBusyFull(false);
  };

  const kpis = s && p ? [
    { l: t('Total sales', 'إجمالي المبيعات'), hint: t('What customers paid, delivery included', 'ما دفعه العملاء شاملاً التوصيل'), v: money(s.gross), now: s.gross, before: p.gross },
    { l: t('Net sales', 'صافي المبيعات'), hint: t('Products after discounts, without delivery', 'المنتجات بعد الخصم، بدون التوصيل'), v: money(s.net), now: s.net, before: p.net },
    { l: t('Orders', 'الطلبات'), v: s.orders.toLocaleString('en-US'), now: s.orders, before: p.orders },
    { l: t('Average order', 'متوسط الطلب'), v: money(s.average), now: s.average, before: p.average },
    { l: t('Items sold', 'القطع المباعة'), v: s.items.toLocaleString('en-US'), now: s.items, before: p.items },
    { l: t('Delivery charges', 'رسوم التوصيل'), v: money(s.delivery), now: s.delivery, before: p.delivery },
    { l: t('Discounts', 'الخصومات'), v: money(s.discount), now: s.discount, before: p.discount },
  ] : [];
  const empty = t('No paid orders in this period.', 'لا توجد طلبات مدفوعة في هذه الفترة.');

  return (
    <>
      <PageHead title={t('Reports', 'التقارير')} sub={t('Real sales from paid orders. Test and cancelled orders are left out. Kuwait time.', 'مبيعات حقيقية من الطلبات المدفوعة، بدون الطلبات التجريبية والملغاة. بتوقيت الكويت.')}
        actions={<><button type="button" className="btn ghost" disabled={!data} onClick={download}><Download size={16} />{t('Summary CSV', 'ملخص CSV')}</button><button type="button" className="btn primary" disabled={!data || busyFull} onClick={() => { void csvFull(); }}><Download size={16} />{busyFull ? t('Preparing…', 'جارٍ التجهيز…') : t('Full sales report', 'تقرير المبيعات الكامل')}</button></>} />

      <div className="rep-bar">
        <div className="seg-sm rep-presets" role="radiogroup" aria-label={t('Period', 'الفترة')}>
          {presets.map(([id, l]) => <button key={id} type="button" role="radio" aria-checked={preset === id} className={preset === id ? 'on' : ''} onClick={() => { if (id === 'custom' && range) setCustom(range); setPreset(id); }}>{l}</button>)}
        </div>
        {preset === 'custom' && (
          <div className="rep-custom">
            <label><span>{t('From', 'من')}</span><input type="date" className="inp" value={custom.from} max={today} onChange={e => setCustom(c => ({ ...c, from: e.target.value }))} /></label>
            <label><span>{t('To', 'إلى')}</span><input type="date" className="inp" value={custom.to} max={today} onChange={e => setCustom(c => ({ ...c, to: e.target.value }))} /></label>
          </div>
        )}
        <div className="seg-sm rep-unit" role="radiogroup" aria-label={t('Group by', 'التجميع حسب')}>
          <span className="muted small">{t('Group by', 'التجميع')}</span>
          {([['auto', t('Auto', 'تلقائي')], ['day', t('Day', 'يوم')], ['month', t('Month', 'شهر')], ['year', t('Year', 'سنة')]] as [Unit | 'auto', string][]).map(([id, l]) => <button key={id} type="button" role="radio" aria-checked={unit === id} className={unit === id ? 'on' : ''} onClick={() => setUnit(id)}>{l}</button>)}
        </div>
        {range && <p className="muted small rep-range" aria-live="polite">{rangeText(range)}{data && <> · {t('compared with', 'مقارنة بـ')} {rangeText(data.previous.range)}</>}{loading && <> · {t('Loading…', 'جارٍ التحميل…')}</>}</p>}
        {preset === 'custom' && !range && <p className="field-err small">{t('Choose a start date on or before the end date.', 'اختر تاريخ بداية قبل تاريخ النهاية أو مساوياً له.')}</p>}
      </div>

      {!connected && <Card><p className="muted">{t('Reports show real sales from the live store. There is nothing to show here.', 'تعرض التقارير المبيعات الحقيقية من المتجر. لا يوجد ما يُعرض هنا.')}</p></Card>}
      {error && <Card><p className="field-err" role="alert">{error}</p></Card>}

      {data && s && (
        <div className={loading ? 'rep-body loading' : 'rep-body'}>
          <div className="kpis rep-kpis">
            {kpis.map(k => (
              <div key={k.l} className="kpi static">
                <span className="kpi-l">{k.l}</span>
                <b className="kpi-v num">{k.v}</b>
                {k.hint && <small className="muted xs">{k.hint}</small>}
                <Delta now={k.now} before={k.before} />
              </div>
            ))}
          </div>

          <Card title={data.unit === 'day' ? t('Sales per day', 'المبيعات اليومية') : data.unit === 'year' ? t('Sales per year', 'المبيعات السنوية') : t('Sales per month', 'المبيعات الشهرية')} action={<span className="muted small num">{money(s.gross)}</span>}>
            {s.orders > 0 && chart ? <AreaChart values={chart.values} labels={chart.labels} height={260} label={t('Sales in KWD', 'المبيعات بالدينار')} /> : <p className="muted small rep-empty">{empty}</p>}
          </Card>

          {traffic.data && <Visitors tr={traffic.data} orders={s.orders} />}

          <ProductReport range={data.range} unit={unit === 'auto' ? undefined : unit} id={pickedProduct} onPick={setPickedProduct} />

          <Card title={t('Sales by product', 'المبيعات حسب المنتج')} pad={false} action={<button type="button" className="btn ghost sm" disabled={!data.products.length} onClick={csvProducts}><Download size={14} />CSV</button>}>
            <RankTable nameHead={t('Product', 'المنتج')} empty={empty} limit={15} total={data.products.reduce((a, r) => a + r.revenue, 0)}
              rows={data.products.map((r, i) => ({ key: `${r.id ?? 'x'}-${i}`, id: r.id, name: tx(r.name), qty: r.qty, orders: r.orders, revenue: r.revenue }))}
              onPick={id => { setPickedProduct(id); document.getElementById('product-report')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} picked={pickedProduct} />
          </Card>

          <div className="g-2">
            <Card title={t('Sales by category', 'المبيعات حسب الفئة')} pad={false} action={<button type="button" className="btn ghost sm" disabled={!data.categories.length} onClick={csvCategories}><Download size={14} />CSV</button>}>
              <RankTable nameHead={t('Category', 'الفئة')} empty={empty} total={data.categories.reduce((a, r) => a + r.revenue, 0)}
                rows={data.categories.map(r => ({ key: String(r.id ?? 'none'), name: r.name ? tx(r.name) : t('No category', 'بدون فئة'), qty: r.qty, orders: r.orders, revenue: r.revenue }))} />
            </Card>
            <Card title={t('Payment methods', 'طرق الدفع')} pad={false} action={<button type="button" className="btn ghost sm" disabled={!data.payments.length} onClick={csvPayments}><Download size={14} />CSV</button>}>
              <RankTable nameHead={t('Method', 'الطريقة')} empty={empty} total={data.payments.reduce((a, r) => a + r.revenue, 0)}
                rows={data.payments.map(r => ({ key: r.method, name: PAY[r.method] ? tx(PAY[r.method]) : r.method, orders: r.orders, revenue: r.revenue }))} />
            </Card>
          </div>
        </div>
      )}
    </>
  );
}

type ProductSales = {
  range: Range; unit: Unit; product: { id: number; name: L };
  summary: { qty: number; orders: number; revenue: number; perPiece: number; share: number };
  series: { date: string; qty: number; orders: number; revenue: number }[];
  lines: { number: string; date: string; customer: string; qty: number; unitPrice: number; total: number; spec: string }[];
};

/** One product's sales for the period: pick it from the list (or click it in Sales by product). */
function ProductReport({ range, unit, id, onPick }: { range: Range; unit?: Unit; id: number | null; onPick: (id: number | null) => void }) {
  const { t, tx, lang } = useLang();
  const money = useMoney();
  const { products } = useAdmin();
  const [q, setQ] = useState('');
  const [data, setData] = useState<ProductSales | null>(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);
  const [showAll, setShowAll] = useState(false);
  useEffect(() => {
    if (id == null) { setData(null); return; }
    let live = true; setLoading(true); setErr('');
    api.get<ProductSales>(`/staff/reports/product/${id}?from=${range.from}&to=${range.to}${unit ? `&unit=${unit}` : ''}`)
      .then(d => { if (live) setData(d); }).catch(e => { if (live) { setData(null); setErr(e instanceof Error ? e.message : 'Could not load'); } }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [id, range.from, range.to, unit]);
  const list = useMemo(() => [...products].sort((a, b) => a.name.en.localeCompare(b.name.en)).filter(p => !q || p.name.en.toLowerCase().includes(q.toLowerCase()) || p.name.ar.includes(q)), [products, q]);
  const csv = () => {
    if (!data) return;
    const s = data.summary, u = data.unit;
    saveCsv(`prime-product-${data.product.id}-${data.range.from}-to-${data.range.to}.csv`, [
      [`Sales of ${data.product.name.en}`, `${data.range.from} to ${data.range.to}`], [],
      ['Qty sold', s.qty], ['Orders', s.orders], ['Sales (KWD)', s.revenue.toFixed(3)], ['Average per piece (KWD)', s.perPiece.toFixed(3)], ['Share of all sales', `${s.share}%`], [],
      [u === 'day' ? 'Day' : u === 'year' ? 'Year' : 'Month', 'Qty', 'Orders', 'Sales (KWD)'], ...data.series.map(x => [periodName(x.date, u), x.qty, x.orders, x.revenue.toFixed(3)]), [],
      ['Order', 'Date', 'Customer', 'Choices', 'Qty', 'Price per piece (KWD)', 'Total (KWD)'], ...data.lines.map(l => [l.number, l.date, l.customer, l.spec, l.qty, l.unitPrice.toFixed(3), l.total.toFixed(3)]),
    ]);
  };
  const s = data?.summary;
  const lines = data ? (showAll ? data.lines : data.lines.slice(0, 15)) : [];
  return (
    <Card title={<span id="product-report">{t('Product sales report', 'تقرير مبيعات منتج')}</span>} action={data ? <button type="button" className="btn ghost sm" onClick={csv}><Download size={14} />CSV</button> : undefined}>
      <div className="prod-pick">
        <input className="inp" value={q} onChange={e => setQ(e.target.value)} placeholder={t('Search products', 'ابحثي عن منتج')} aria-label={t('Search products', 'ابحثي عن منتج')} />
        <select className="inp" value={id ?? ''} onChange={e => { onPick(e.target.value ? Number(e.target.value) : null); setShowAll(false); }} aria-label={t('Product', 'المنتج')}>
          <option value="">{t(`Choose a product (${list.length})`, `اختاري منتجاً (${list.length})`)}</option>
          {list.map(p => <option key={p.id} value={p.id}>{tx(p.name)}</option>)}
        </select>
        {id != null && <button type="button" className="btn ghost sm" onClick={() => onPick(null)}>{t('Clear', 'إلغاء')}</button>}
      </div>
      {id == null && <p className="muted small">{t('Pick a product, or click one in Sales by product below, to see its sales for this period.', 'اختاري منتجاً، أو اضغطي عليه في «المبيعات حسب المنتج» بالأسفل، لعرض مبيعاته في هذه الفترة.')}</p>}
      {err && <p className="field-err small" role="alert">{err}</p>}
      {data && s && (
        <div className={loading ? 'rep-body loading' : ''}>
          <h3 className="prod-rep-h">{tx(data.product.name)}</h3>
          <div className="kpis rep-kpis">
            <div className="kpi static"><span className="kpi-l">{t('Sales', 'المبيعات')}</span><b className="kpi-v num">{money(s.revenue)}</b><small className="muted xs">{t(`${s.share}% of all sales`, `${s.share}% من كل المبيعات`)}</small></div>
            <div className="kpi static"><span className="kpi-l">{t('Qty sold', 'الكمية المباعة')}</span><b className="kpi-v num">{s.qty.toLocaleString('en-US')}</b></div>
            <div className="kpi static"><span className="kpi-l">{t('Orders', 'الطلبات')}</span><b className="kpi-v num">{s.orders.toLocaleString('en-US')}</b></div>
            <div className="kpi static"><span className="kpi-l">{t('Average per piece', 'متوسط سعر الحبة')}</span><b className="kpi-v num">{money(s.perPiece)}</b></div>
          </div>
          {s.orders > 0 ? <AreaChart values={data.series.map(x => x.revenue)} labels={data.series.map(x => bucketLabel(x.date, data.unit, lang))} height={200} label={t('Sales in KWD', 'المبيعات بالدينار')} />
            : <p className="muted small rep-empty">{t('No paid orders of this product in this period.', 'لا توجد طلبات مدفوعة لهذا المنتج في هذه الفترة.')}</p>}
          {data.lines.length > 0 && (
            <div className="rep-scroll"><table className="tbl rep">
              <thead><tr><th>{t('Order', 'الطلب')}</th><th>{t('Date', 'التاريخ')}</th><th>{t('Customer', 'العميل')}</th><th className="rep-orders">{t('Choices', 'الاختيارات')}</th><th className="end">{t('Qty', 'الكمية')}</th><th className="end">{t('Total', 'الإجمالي')}</th></tr></thead>
              <tbody>{lines.map((l, i) => <tr key={`${l.number}-${i}`}><td className="num">{l.number}</td><td className="num">{l.date}</td><td className="rep-name">{l.customer}</td><td className="muted small rep-orders">{l.spec}</td><td className="end num">{l.qty.toLocaleString('en-US')}</td><td className="end num"><b>{money(l.total)}</b></td></tr>)}</tbody>
            </table></div>
          )}
          {data.lines.length > 15 && <button type="button" className="btn ghost sm rep-more" onClick={() => setShowAll(v => !v)}>{showAll ? t('Show fewer', 'عرض أقل') : t(`Show all ${data.lines.length}`, `عرض الكل (${data.lines.length})`)}</button>}
        </div>
      )}
    </Card>
  );
}

const PAGE_L: Record<string, L> = {
  home: { en: 'Home', ar: 'الرئيسية' }, shop: { en: 'Shop', ar: 'المتجر' }, product: { en: 'Product', ar: 'منتج' }, cart: { en: 'Cart', ar: 'السلة' },
  checkout: { en: 'Checkout', ar: 'الدفع' }, 'order-received': { en: 'Order placed', ar: 'تم الطلب' }, payment: { en: 'Payment result', ar: 'نتيجة الدفع' },
  track: { en: 'Order tracking', ar: 'تتبّع الطلب' }, downloads: { en: 'Downloads', ar: 'التحميلات' }, account: { en: 'Account', ar: 'الحساب' },
  about: { en: 'About', ar: 'من نحن' }, designer: { en: 'Designer', ar: 'المصمّم' }, other: { en: 'Other', ar: 'أخرى' },
};
const DEVICE_L: Record<string, L> = { phone: { en: 'Phone', ar: 'جوال' }, tablet: { en: 'Tablet', ar: 'تابلت' }, desktop: { en: 'Computer', ar: 'كمبيوتر' } };

/** Visits to the storefront for the same period, with how many visitors became paid orders. */
function Visitors({ tr, orders }: { tr: TrafficReport; orders: number }) {
  const { t, tx, lang } = useLang();
  const since = tr.countingSince ? new Date(`${tr.countingSince}T00:00:00Z`).toLocaleDateString(lang === 'ar' ? 'ar-KW-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : null;
  const n = (v: number) => v.toLocaleString('en-US');
  const conv = tr.visitors > 0 ? Math.round((orders / tr.visitors) * 1000) / 10 : null;
  const empty = t('No visits counted in this period yet.', 'لا توجد زيارات محسوبة في هذه الفترة بعد.');
  return (
    <section className="rep-visits">
      <div className="rep-sec-h">
        <h2>{t('Visitors', 'الزوار')}</h2>
        <p className="muted small">{since ? t(`Counted on the website since ${since}, without cookies. A visitor is counted once per day.`, `تُحسب الزيارات في الموقع منذ ${since} بدون ملفات تعريف. يُحسب الزائر مرة واحدة في اليوم.`) : t('Counting starts with the next visit to the website.', 'يبدأ العدّ مع أول زيارة قادمة للموقع.')}</p>
      </div>
      <div className="kpis rep-kpis">
        <div className="kpi static"><span className="kpi-l">{t('Visitors', 'الزوار')}</span><b className="kpi-v num">{n(tr.visitors)}</b><small className="muted xs">{t('Unique per day', 'فريدون يومياً')}</small></div>
        <div className="kpi static"><span className="kpi-l">{t('Page views', 'مشاهدات الصفحات')}</span><b className="kpi-v num">{n(tr.views)}</b></div>
        <div className="kpi static"><span className="kpi-l">{t('Pages per visitor', 'صفحات لكل زائر')}</span><b className="kpi-v num">{tr.visitors ? (tr.views / tr.visitors).toFixed(1) : '0'}</b></div>
        <div className="kpi static"><span className="kpi-l">{t('Visitors who ordered', 'زوار طلبوا')}</span><b className="kpi-v num">{conv === null ? '—' : `${conv}%`}</b><small className="muted xs">{t('Paid orders ÷ visitors', 'الطلبات المدفوعة ÷ الزوار')}</small></div>
      </div>
      <Card title={tr.unit === 'day' ? t('Visitors per day', 'الزوار يومياً') : t('Visitors per month', 'الزوار شهرياً')} action={<span className="muted small num">{n(tr.visitors)}</span>}>
        {tr.views > 0 ? <AreaChart values={tr.series.map(x => x.visitors)} labels={tr.series.map(x => bucketLabel(x.date, tr.unit, lang))} money={false} height={220} label={t('Visitors', 'الزوار')} /> : <p className="muted small rep-empty">{empty}</p>}
      </Card>
      <div className="g-2">
        <Card title={t('Most-viewed products', 'المنتجات الأكثر مشاهدة')} pad={false}>
          {tr.products.length ? <div className="rep-scroll"><table className="tbl rep"><thead><tr><th>{t('Product', 'المنتج')}</th><th className="end">{t('Views', 'المشاهدات')}</th><th className="end">{t('Visitors', 'الزوار')}</th></tr></thead>
            <tbody>{tr.products.slice(0, 15).map(p => <tr key={p.id}><td className="rep-name">{tx(p.name)}</td><td className="end num">{n(p.views)}</td><td className="end num">{n(p.visitors)}</td></tr>)}</tbody></table></div> : <p className="muted small rep-empty">{empty}</p>}
        </Card>
        <Card title={t('Top pages', 'أكثر الصفحات زيارة')} pad={false}>
          {tr.pages.length ? <div className="rep-scroll"><table className="tbl rep"><thead><tr><th>{t('Page', 'الصفحة')}</th><th className="end">{t('Views', 'المشاهدات')}</th><th className="end">{t('Visitors', 'الزوار')}</th></tr></thead>
            <tbody>{tr.pages.slice(0, 15).map(p => <tr key={`${p.page}-${p.slug ?? ''}`}><td className="rep-name">{tx(PAGE_L[p.page] ?? PAGE_L.other)}{p.name ? <span className="muted"> · {tx(p.name)}</span> : p.slug ? <span className="muted"> · {p.slug}</span> : null}</td><td className="end num">{n(p.views)}</td><td className="end num">{n(p.visitors)}</td></tr>)}</tbody></table></div> : <p className="muted small rep-empty">{empty}</p>}
        </Card>
      </div>
      <div className="g-2">
        <Card title={t('Where visitors came from', 'من أين جاء الزوار')} pad={false}>
          {tr.referrers.length ? <div className="rep-scroll"><table className="tbl rep"><thead><tr><th>{t('Source', 'المصدر')}</th><th className="end">{t('Visitors', 'الزوار')}</th></tr></thead>
            <tbody>{tr.referrers.map(r => <tr key={r.host ?? 'direct'}><td className="rep-name">{r.host ?? t('Direct, app or typed address', 'مباشر أو التطبيق أو كتابة العنوان')}</td><td className="end num">{n(r.visitors)}</td></tr>)}</tbody></table></div> : <p className="muted small rep-empty">{empty}</p>}
        </Card>
        <Card title={t('Devices', 'الأجهزة')} pad={false}>
          {tr.devices.length ? <div className="rep-scroll"><table className="tbl rep"><thead><tr><th>{t('Device', 'الجهاز')}</th><th className="end">{t('Visitors', 'الزوار')}</th></tr></thead>
            <tbody>{tr.devices.map(d => <tr key={d.device}><td className="rep-name">{tx(DEVICE_L[d.device] ?? { en: d.device, ar: d.device })}</td><td className="end num">{n(d.visitors)}</td></tr>)}</tbody></table></div> : <p className="muted small rep-empty">{empty}</p>}
        </Card>
      </div>
    </section>
  );
}
