import { AlertTriangle, ArrowRight, Clock, FileImage, MessageCircle, Plus, ShoppingCart, Wallet } from 'lucide-react';
import { useDate, useLang, useMoney } from '../../shared/i18n';
import { img, orders14, revenue14, STAGES, stageLabel } from '../../shared/data';
import { go } from '../../shared/router';
import { AreaChart, BarList, Spark } from '../charts';
import { A, Card, PageHead, StagePill, hoursAgo, useAdmin, waLink } from '../ui';

export default function Overview() {
  const { t, tx, lang } = useLang();
  const money = useMoney();
  const date = useDate();
  const { orders, can, customerOf, live, staffName } = useAdmin();
  const today = orders.filter(o => hoursAgo(o.created) < 24 && o.stage !== 'failed' && !o.test);
  const revToday = today.reduce((s, o) => s + o.total, 0);
  const awaiting = orders.filter(o => o.stage === 'proof');
  const late = orders.filter(o => o.late && !['delivered', 'cancelled'].includes(o.stage));
  const toCheck = orders.filter(o => o.stage === 'new' || o.stage === 'artwork');
  const days = revenue14.map((_, i) => new Date(Date.UTC(2026, 11, 2 + i)).toLocaleDateString(lang === 'ar' ? 'ar-KW-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short' }));
  const kpis = [
    { icon: <ShoppingCart size={18} />, l: t("Today's orders", 'طلبات اليوم'), v: String(today.length), d: live ? '' : t('+3 vs yesterday', '+3 عن أمس'), spark: live ? undefined : orders14 },
    { icon: <Wallet size={18} />, l: t('Revenue today', 'إيراد اليوم'), v: money(revToday), d: live ? '' : t('+12% vs last Tuesday', '+12% عن الثلاثاء الماضي'), spark: live ? undefined : revenue14 },
    { icon: <FileImage size={18} />, l: t('Awaiting proof approval', 'بانتظار موافقة البروفة'), v: String(awaiting.length), d: live ? '' : t('Oldest 30 h', 'الأقدم منذ 30 ساعة'), to: 'orders' },
    { icon: <AlertTriangle size={18} />, l: t('Late orders', 'طلبات متأخرة'), v: String(late.length), d: t('Past promised date', 'تجاوزت الموعد'), tone: late.length ? 'bad' : '', to: 'orders' },
  ];
  const byStage = STAGES.filter(s => s !== 'delivered').map(s => ({ label: tx(stageLabel[s]), value: orders.filter(o => o.stage === s).length }));
  return (
    <>
      <PageHead title={live ? t(`Hello, ${staffName}`, `أهلاً ${staffName}`) : t('Good morning, Reem', 'صباح الخير يا ريم')} sub={live ? t('Here is what needs you today', 'هذا ما يحتاجك اليوم') : t('Tuesday 15 December · here is what needs you today', 'الثلاثاء 15 ديسمبر · هذا ما يحتاجك اليوم')}
        actions={<><button type="button" className="btn ghost" onClick={() => go('orders')}>{t('Open pipeline', 'لوحة الطلبات')}</button>{can('products.edit') && <button type="button" className="btn primary" onClick={() => go('products/new')}><Plus size={16} />{t('Add product', 'إضافة منتج')}</button>}</>} />

      <div className="kpis">
        {kpis.filter(k => can('revenue') || !k.spark || k.spark === orders14).map(k => (
          <button type="button" key={k.l} className={`kpi ${k.tone ?? ''}`} onClick={() => k.to && go(k.to)} disabled={!k.to}>
            <span className="kpi-i">{k.icon}</span>
            <span className="kpi-l">{k.l}</span>
            <b className="kpi-v num">{k.v}</b>
            <span className="kpi-f"><small className="muted">{k.d}</small>{k.spark && <Spark values={k.spark} />}</span>
          </button>
        ))}
      </div>

      <div className={can('revenue') && !live ? 'g-2-1' : 'g-2'}>
        {can('revenue') && !live && <Card title={t('Revenue, last 14 days', 'الإيراد، آخر 14 يوماً')} action={<span className="muted small num">{money(revenue14.reduce((a, b) => a + b, 0))}</span>}>
          <AreaChart values={revenue14} labels={days} label={t('Daily revenue in KWD', 'الإيراد اليومي بالدينار')} />
        </Card>}
        <Card title={t('Orders by stage', 'الطلبات حسب المرحلة')} action={<A to="orders" className="link">{t('Pipeline', 'اللوحة')}<ArrowRight size={14} className="flip" /></A>}>
          <BarList rows={byStage} />
        </Card>
      </div>

      <div className="g-2">
        <Card title={<>{t('Waiting for customer approval', 'بانتظار موافقة العميل')} <span className="count num">{awaiting.length}</span></>} pad={false}>
          <ul className="rows">
            {awaiting.map(o => { const c = customerOf(o); return (
              <li key={o.id}>
                <img src={img(o.items[0].img)} alt="" className="thumb" />
                <A to={`orders/${o.id}`} className="row-main"><b className="num">{o.number}</b><span className="muted small">{lang === 'ar' ? c.nameAr : c.name} · {tx(o.items[0].name)}</span></A>
                <span className="muted small hide-s"><Clock size={13} /> {hoursAgo(o.created)}{t('h', 'س')}</span>
                {o.proof === 'changes' ? <span className="pill warn"><i />{t('Changes asked', 'طلب تعديل')}</span> :
                  <a className="btn ghost sm" href={waLink(c.phone, `${o.number}: your proof is ready`)} target="_blank" rel="noreferrer"><MessageCircle size={15} />{t('Nudge', 'تذكير')}</a>}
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
