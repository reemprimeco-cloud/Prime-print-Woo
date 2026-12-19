import { useMemo, useState } from 'react';
import { Download, TrendingDown, TrendingUp } from 'lucide-react';
import { useLang, useMoney } from '../../shared/i18n';
import { connected } from '../../shared/api';
import { AreaChart } from '../charts';
import { Card, PageHead } from '../ui';
import { bucketLabel, change, kuwaitToday, presetRange, useSales, type L, type Preset, type Range, type SalesReport } from '../sales';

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
function RankTable({ rows, total, nameHead, empty, limit }: { rows: { key: string; name: string; qty?: number; orders: number; revenue: number }[]; total: number; nameHead: string; empty: string; limit?: number }) {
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
                <tr key={r.key}>
                  <td className="rep-name">{r.name}</td>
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
    [r.unit === 'day' ? 'Day' : 'Month', 'Orders', 'Sales (KWD)'], ...r.series.map(s => [s.date, s.orders, s.revenue.toFixed(3)]),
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
  const { data, loading, error } = useSales(range);
  const s = data?.summary, p = data?.previous.summary;

  const presets: [Preset, string][] = [
    ['today', t('Today', 'اليوم')], ['week', t('This week', 'هذا الأسبوع')], ['month', t('This month', 'هذا الشهر')], ['lastMonth', t('Last month', 'الشهر الماضي')],
    ['ytd', t('Year to date', 'منذ بداية السنة')], ['lastYear', t('Last year', 'السنة الماضية')], ['custom', t('Custom', 'مخصص')],
  ];
  const chart = useMemo(() => data ? { values: data.series.map(x => x.revenue), labels: data.series.map(x => bucketLabel(x.date, data.unit, lang)) } : null, [data, lang]);
  const download = () => {
    if (!data) return;
    const url = URL.createObjectURL(new Blob([toCsv(data, lang)], { type: 'text/csv;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `prime-sales-${data.range.from}-to-${data.range.to}.csv` });
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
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
        actions={<button type="button" className="btn ghost" disabled={!data} onClick={download}><Download size={16} />{t('Download CSV', 'تنزيل CSV')}</button>} />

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

          <Card title={data.unit === 'day' ? t('Sales per day', 'المبيعات اليومية') : t('Sales per month', 'المبيعات الشهرية')} action={<span className="muted small num">{money(s.gross)}</span>}>
            {s.orders > 0 && chart ? <AreaChart values={chart.values} labels={chart.labels} height={260} label={t('Sales in KWD', 'المبيعات بالدينار')} /> : <p className="muted small rep-empty">{empty}</p>}
          </Card>

          <Card title={t('Sales by product', 'المبيعات حسب المنتج')} pad={false}>
            <RankTable nameHead={t('Product', 'المنتج')} empty={empty} limit={15} total={data.products.reduce((a, r) => a + r.revenue, 0)}
              rows={data.products.map((r, i) => ({ key: `${r.id ?? 'x'}-${i}`, name: tx(r.name), qty: r.qty, orders: r.orders, revenue: r.revenue }))} />
          </Card>

          <div className="g-2">
            <Card title={t('Sales by category', 'المبيعات حسب الفئة')} pad={false}>
              <RankTable nameHead={t('Category', 'الفئة')} empty={empty} total={data.categories.reduce((a, r) => a + r.revenue, 0)}
                rows={data.categories.map(r => ({ key: String(r.id ?? 'none'), name: r.name ? tx(r.name) : t('No category', 'بدون فئة'), qty: r.qty, orders: r.orders, revenue: r.revenue }))} />
            </Card>
            <Card title={t('Payment methods', 'طرق الدفع')} pad={false}>
              <RankTable nameHead={t('Method', 'الطريقة')} empty={empty} total={data.payments.reduce((a, r) => a + r.revenue, 0)}
                rows={data.payments.map(r => ({ key: r.method, name: PAY[r.method] ? tx(PAY[r.method]) : r.method, orders: r.orders, revenue: r.revenue }))} />
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
