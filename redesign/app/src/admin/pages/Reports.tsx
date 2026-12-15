import { useState } from 'react';
import { Download } from 'lucide-react';
import { useLang, useMoney } from '../../shared/i18n';
import { governorates, orders14, products, revenue14 } from '../../shared/data';
import { AreaChart, BarList, SplitBar } from '../charts';
import { Card, PageHead, useAdmin } from '../ui';

export default function Reports() {
  const { t, tx, lang } = useLang();
  const money = useMoney();
  const { notify } = useAdmin();
  const [range, setRange] = useState<'14d' | '30d' | 'q'>('14d');
  const days = revenue14.map((_, i) => new Date(Date.UTC(2026, 11, 2 + i)).toLocaleDateString(lang === 'ar' ? 'ar-KW-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short' }));
  const rev = revenue14.reduce((a, b) => a + b, 0);
  const ord = orders14.reduce((a, b) => a + b, 0);
  const top = [...products].filter(p => p.status === 'published').sort((a, b) => b.sold * b.tiers[1]?.[1] - a.sold * a.tiers[1]?.[1]).slice(0, 6)
    .map((p, i) => ({ label: tx(p.name), value: Math.round([1840.5, 1312.25, 986, 742.75, 615.4, 402][i] * 1000) / 1000, sub: `${[96, 41, 38, 52, 22, 19][i]} ${t('orders', 'طلب')}` }));
  const govs = governorates.map((g, i) => ({ label: tx(g.name), value: [1210.4, 2245.9, 640.25, 588.1, 1102.75, 402.4][i] }));
  return (
    <>
      <PageHead title={t('Reports', 'التقارير')} sub={t('Sample data · December 2026', 'بيانات تجريبية · ديسمبر 2026')}
        actions={<><div className="seg-sm" role="radiogroup" aria-label={t('Range', 'الفترة')}>{([['14d', t('14 days', '14 يوماً')], ['30d', t('30 days', '30 يوماً')], ['q', t('Quarter', 'ربع سنة')]] as const).map(([id, l]) => <button key={id} type="button" role="radio" aria-checked={range === id} className={range === id ? 'on' : ''} onClick={() => setRange(id)}>{l}</button>)}</div>
          <button type="button" className="btn ghost" onClick={() => notify(t('CSV exported', 'تم تصدير CSV'))}><Download size={16} />CSV</button></>} />
      <div className="kpis">
        <div className="kpi static"><span className="kpi-l">{t('Sales', 'المبيعات')}</span><b className="kpi-v num">{money(rev)}</b><small className="muted">{t('+9% vs previous period', '+9% عن الفترة السابقة')}</small></div>
        <div className="kpi static"><span className="kpi-l">{t('Orders', 'الطلبات')}</span><b className="kpi-v num">{ord}</b><small className="muted">{t('+6%', '+6%')}</small></div>
        <div className="kpi static"><span className="kpi-l">{t('Average order', 'متوسط الطلب')}</span><b className="kpi-v num">{money(rev / ord)}</b></div>
        <div className="kpi static"><span className="kpi-l">{t('Proof approval time', 'زمن الموافقة على البروفة')}</span><b className="kpi-v num">{t('6.4 h', '6.4 س')}</b><small className="muted">{t('median', 'الوسيط')}</small></div>
      </div>
      <Card title={t('Sales per day', 'المبيعات اليومية')}><AreaChart values={revenue14} labels={days} height={260} label={t('Sales per day in KWD', 'المبيعات اليومية بالدينار')} /></Card>
      <div className="g-2">
        <Card title={t('Top products by revenue', 'أعلى المنتجات إيراداً')}><BarList rows={top} money /></Card>
        <Card title={t('Payment methods', 'طرق الدفع')}><SplitBar parts={[{ label: 'KNET', value: 3480.6 }, { label: t('Cards & Apple Pay', 'البطاقات و Apple Pay'), value: 1622.15 }, { label: 'Deema', value: 1087.05 }]} /></Card>
      </div>
      <Card title={t('Sales by governorate', 'المبيعات حسب المحافظة')}><BarList rows={[...govs].sort((a, b) => b.value - a.value)} money /></Card>
    </>
  );
}
