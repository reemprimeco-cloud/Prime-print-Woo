import { useState } from 'react';
import { AlertTriangle, ArrowRight, Clock, FileImage, Plus, ShoppingCart, TrendingDown, TrendingUp, Wallet } from 'lucide-react';
import { useDate, useLang, useMoney } from '../../shared/i18n';
import { img, STAGES, stageLabel } from '../../shared/data';
import { go } from '../../shared/router';
import { AreaChart, BarList } from '../charts';
import { bucketLabel, change, kuwaitToday, presetRange, useSales } from '../sales';
import { A, Card, PageHead, StagePill, hoursAgo, useAdmin } from '../ui';

export default function Overview() {
  const { t, tx, lang } = useLang();
  const money = useMoney();
  const date = useDate();
  const { orders, can, customerOf, live, staffName } = useAdmin();
  const today = orders.filter(o => hoursAgo(o.created) < 24 && o.stage !== 'failed' && !o.test);
  const revToday = today.reduce((s, o) => s + o.total, 0);
  const inProd = orders.filter(o => o.stage === 'production' && !o.test);
  const late = orders.filter(o => o.late && !['delivered', 'cancelled'].includes(o.stage));
  const toCheck = orders.filter(o => o.stage === 'new' || o.stage === 'artwork');
  const kpis = [
    { icon: <ShoppingCart size={18} />, l: t("Today's orders", 'طلبات اليوم'), v: String(today.length), d: t('Last 24 hours', 'آخر 24 ساعة') },
    { icon: <Wallet size={18} />, l: t('Revenue today', 'إيراد اليوم'), v: money(revToday), d: t('Last 24 hours', 'آخر 24 ساعة'), owner: true },
    { icon: <FileImage size={18} />, l: t('In production', 'قيد الإنتاج'), v: String(inProd.length), d: t('At Prime Flow now', 'في Prime Flow الآن'), to: 'orders' },
    { icon: <AlertTriangle size={18} />, l: t('Late orders', 'طلبات متأخرة'), v: String(late.length), d: t('Past promised date', 'تجاوزت الموعد'), tone: late.length ? 'bad' : '', to: 'orders' },
  ];
  const byStage = STAGES.filter(s => s !== 'delivered').map(s => ({ label: tx(stageLabel[s]), value: orders.filter(o => o.stage === s).length }));
  return (
    <>
      <PageHead title={live ? t(`Hello, ${staffName}`, `أهلاً ${staffName}`) : t('Good morning, Reem', 'صباح الخير يا ريم')} sub={live ? t('Here is what needs you today', 'هذا ما يحتاجك اليوم') : t('Tuesday 15 December · here is what needs you today', 'الثلاثاء 15 ديسمبر · هذا ما يحتاجك اليوم')}
        actions={<><button type="button" className="btn ghost" onClick={() => go('orders')}>{t('Open pipeline', 'لوحة الطلبات')}</button>{can('products.edit') && <button type="button" className="btn primary" onClick={() => go('products/new')}><Plus size={16} />{t('Add product', 'إضافة منتج')}</button>}</>} />

      <div className="kpis">
        {kpis.filter(k => can('revenue') || !k.owner).map(k => (
          <button type="button" key={k.l} className={`kpi ${k.tone ?? ''}`} onClick={() => k.to && go(k.to)} disabled={!k.to}>
            <span className="kpi-i">{k.icon}</span>
            <span className="kpi-l">{k.l}</span>
            <b className="kpi-v num">{k.v}</b>
            <span className="kpi-f"><small className="muted">{k.d}</small></span>
          </button>
        ))}
      </div>

      <div className={can('revenue') && live ? 'g-2-1' : 'g-2'}>
        {can('revenue') && live && <SalesCard />}
        <Card title={t('Orders by stage', 'الطلبات حسب المرحلة')} action={<A to="orders" className="link">{t('Pipeline', 'اللوحة')}<ArrowRight size={14} className="flip" /></A>}>
          <BarList rows={byStage} />
        </Card>
      </div>

      <div className="g-2">
        <Card title={<>{t('In production at Prime Flow', 'قيد الإنتاج في Prime Flow')} <span className="count num">{inProd.length}</span></>} pad={false}>
          <ul className="rows">
            {inProd.length === 0 && <li className="muted small">{t('Nothing in production right now.', 'لا يوجد شيء قيد الإنتاج حالياً.')}</li>}
            {inProd.slice(0, 8).map(o => { const c = customerOf(o); return (
              <li key={o.id}>
                <img src={img(o.items[0].img)} alt="" className="thumb" />
                <A to={`orders/${o.id}`} className="row-main"><b className="num">{o.number}</b><span className="muted small">{lang === 'ar' ? c.nameAr : c.name} · {tx(o.items[0].name)}</span></A>
                <span className="muted small hide-s"><Clock size={13} /> {hoursAgo(o.created)}{t('h', 'س')}</span>
              </li>); })}
          </ul>
        </Card>
        <Card title={<>{t('Needs attention', 'يحتاج انتباهك')} <span className="count bad num">{late.length + toCheck.length}</span></>} pad={false}>
          <ul className="rows">
            {[...late, ...toCheck].slice(0, 6).map(o => { const c = customerOf(o); return (
              <li key={o.id}>
                <img src={img(o.items[0].img)} alt="" className="thumb" />
                <A to={`orders/${o.id}`} className="row-main"><b className="num">{o.number}</b><span className="muted small">{lang === 'ar' ? c.nameAr : c.name} · {t('due', 'التسليم')} {date(o.due)}</span></A>
                {o.late ? <span className="pill danger"><i />{t('Late', 'متأخر')}</span> : <StagePill s={o.stage} />}
              </li>); })}
          </ul>
        </Card>
      </div>
    </>
  );
}

/** Week, month and year-to-date sales from real paid orders. The selected tile drives the chart. */
function SalesCard() {
  const { t, lang } = useLang();
  const money = useMoney();
  const today = kuwaitToday();
  const week = useSales(presetRange('week', today)), month = useSales(presetRange('month', today)), year = useSales(presetRange('ytd', today));
  const [pick, setPick] = useState<'week' | 'month' | 'year'>('month');
  const tiles = [
    { id: 'week' as const, l: t('This week', 'هذا الأسبوع'), r: week },
    { id: 'month' as const, l: t('This month', 'هذا الشهر'), r: month },
    { id: 'year' as const, l: t('Year to date', 'منذ بداية السنة'), r: year },
  ];
  const cur = tiles.find(x => x.id === pick)!.r.data;
  return (
    <Card title={t('Sales', 'المبيعات')} action={<A to="reports" className="link">{t('Full report', 'التقرير الكامل')}<ArrowRight size={14} className="flip" /></A>}>
      <div className="sales-tiles" role="group" aria-label={t('Sales period', 'فترة المبيعات')}>
        {tiles.map(x => {
          const d = x.r.data, c = d ? change(d.summary.gross, d.previous.summary.gross) : null;
          return (
            <button key={x.id} type="button" className="sales-tile" aria-pressed={pick === x.id} onClick={() => setPick(x.id)}><span className="sales-tile-in">
              <span className="kpi-l">{x.l}</span>
              <b className="kpi-v num">{d ? money(d.summary.gross) : x.r.error ? '—' : '…'}</b>
              <small className="muted xs">{d ? t(`${d.summary.orders} paid ${d.summary.orders === 1 ? 'order' : 'orders'}`, `${d.summary.orders} ${d.summary.orders === 1 ? 'طلب مدفوع' : d.summary.orders === 2 ? 'طلبان مدفوعان' : d.summary.orders <= 10 ? 'طلبات مدفوعة' : 'طلب مدفوع'}`) : x.r.error ? t('Could not load', 'تعذّر التحميل') : t('Loading…', 'جارٍ التحميل…')}</small>
              {c !== null && <small className={`delta ${c >= 0 ? 'up' : 'down'}`}>{c >= 0 ? <TrendingUp size={14} /> : <TrendingDown size={14} />}<span className="num">{c >= 0 ? '+' : ''}{c}%</span> {t('vs previous', 'عن السابقة')}</small>}
            </span></button>
          );
        })}
      </div>
      {cur && (cur.summary.orders > 0
        ? <AreaChart values={cur.series.map(x => x.revenue)} labels={cur.series.map(x => bucketLabel(x.date, cur.unit, lang))} label={t('Sales in KWD', 'المبيعات بالدينار')} />
        : <p className="muted small">{t('No paid orders in this period yet.', 'لا توجد طلبات مدفوعة في هذه الفترة بعد.')}</p>)}
    </Card>
  );
}
