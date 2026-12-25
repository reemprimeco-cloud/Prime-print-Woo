import { useEffect, useRef, useState } from 'react';
import { useLang, useMoney } from '../shared/i18n';

/** Series colours. Single-series charts use --series-1 only. The 3-slot set is
 *  the validated default categorical palette (light on #fff, dark on #131B2C);
 *  light-mode contrast is below 3:1 for slots 2-3, so every use ships direct
 *  value labels and a table view. */
export const SERIES = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)'];

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);                 // 0 until measured: a guessed width would stretch a narrow phone layout and then be measured back
  useEffect(() => {
    if (!ref.current) return;
    setW(Math.max(240, ref.current.clientWidth));
    const ro = new ResizeObserver(e => setW(Math.max(240, Math.floor(e[0].contentRect.width))));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

/** The next round number at or above v (1, 2, 5 × 10ⁿ), so the axis reads 0 / 25 / 50 rather than 0 / 50 / 100 for small totals. */
export function niceCeil(v: number) {
  if (!(v > 0)) return 0;
  const p = 10 ** Math.floor(Math.log10(v)), m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}

/** Single-series area/line with crosshair + tooltip. No legend (one series). */
export function AreaChart({ values, labels, money = true, height = 220, label }: { values: number[]; labels: string[]; money?: boolean; height?: number; label: string }) {
  const { lang } = useLang();
  const fmt = useMoney();
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const pad = { t: 16, r: 12, b: 26, l: 44 };
  const iw = w - pad.l - pad.r, ih = height - pad.t - pad.b;
  const max = niceCeil(Math.max(0, ...values)) || 1;
  const rtl = lang === 'ar';
  const x = (i: number) => { const v = values.length < 2 ? iw / 2 : (i / (values.length - 1)) * iw; return pad.l + (rtl ? iw - v : v); };
  const y = (v: number) => pad.t + ih - (v / max) * ih;
  const line = values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const area = `${line} L${x(values.length - 1)},${pad.t + ih} L${x(0)},${pad.t + ih} Z`;
  const ticks = [0, max / 2, max];
  const step = Math.max(1, Math.ceil(labels.length / Math.max(2, Math.floor(iw / 64))));   // as many date labels as fit, about 64 px apart
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    let px = ((e.clientX - r.left) * (w / (r.width || w)) - pad.l) / iw;   // the page may be drawn smaller (see the end of admin.css)
    if (rtl) px = 1 - px;
    setHover(Math.max(0, Math.min(values.length - 1, Math.round(px * (values.length - 1)))));
  };
  const fmtV = (v: number) => (money ? fmt(v) : String(v));
  return (
    <div ref={ref} className="chart" role="img" aria-label={label}>
      <svg width={w} height={height} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        <defs><linearGradient id="ag" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--series-1)" stopOpacity=".22" /><stop offset="1" stopColor="var(--series-1)" stopOpacity="0" /></linearGradient></defs>
        {ticks.map(t => <g key={t}><line x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} stroke="var(--grid)" /><text x={rtl ? w - pad.r + 4 : pad.l - 8} y={y(t) + 4} textAnchor={rtl ? 'start' : 'end'} className="axis">{max < 10 ? Number(t.toFixed(1)) : Math.round(t)}</text></g>)}
        <path d={area} fill="url(#ag)" />
        <path d={line} fill="none" stroke="var(--series-1)" strokeWidth={2} strokeLinejoin="round" />
        {labels.map((l, i) => ((i % step === 0 && labels.length - 1 - i >= Math.max(2, step)) || i === labels.length - 1) && <text key={i} x={x(i)} y={height - 6} textAnchor={i === labels.length - 1 ? (rtl ? 'start' : 'end') : 'middle'} className="axis">{l}</text>)}
        <circle cx={x(values.length - 1)} cy={y(values[values.length - 1])} r={4.5} fill="var(--series-1)" stroke="var(--surface)" strokeWidth={2} />
        {hover !== null && <g><line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} stroke="var(--ink-3)" strokeDasharray="3 3" /><circle cx={x(hover)} cy={y(values[hover])} r={5} fill="var(--series-1)" stroke="var(--surface)" strokeWidth={2} /></g>}
      </svg>
      {hover !== null && (
        <div className="tip" style={{ left: Math.min(w - 150, Math.max(0, x(hover) - 70)), top: Math.max(0, y(values[hover]) - 58) }}>
          <small>{labels[hover]}</small><b className="num">{fmtV(values[hover])}</b>
        </div>
      )}
    </div>
  );
}

/** Ranked horizontal bars, one hue, value labels at the end. */
export function BarList({ rows, money = false }: { rows: { label: string; value: number; sub?: string }[]; money?: boolean }) {
  const fmt = useMoney();
  const max = Math.max(...rows.map(r => r.value), 1);
  return (
    <ul className="barlist">
      {rows.map(r => (
        <li key={r.label} title={`${r.label}: ${money ? fmt(r.value) : r.value}`}>
          <div className="bl-l"><span>{r.label}</span>{r.sub && <small className="muted">{r.sub}</small>}</div>
          <div className="bl-track"><i style={{ width: `${(r.value / max) * 100}%` }} /></div>
          <b className="num">{money ? fmt(r.value) : r.value}</b>
        </li>
      ))}
    </ul>
  );
}

/** Part-to-whole: one stacked bar, 2px gaps, legend + direct values + table. */
export function SplitBar({ parts }: { parts: { label: string; value: number }[] }) {
  const fmt = useMoney();
  const { t } = useLang();
  const total = parts.reduce((s, p) => s + p.value, 0);
  const [hi, setHi] = useState<number | null>(null);
  return (
    <div className="split">
      <div className="split-bar" role="img" aria-label={parts.map(p => `${p.label} ${Math.round((p.value / total) * 100)}%`).join(', ')}>
        {parts.map((p, i) => (
          <i key={p.label} style={{ flexGrow: p.value, background: SERIES[i], opacity: hi === null || hi === i ? 1 : .35 }} onPointerEnter={() => setHi(i)} onPointerLeave={() => setHi(null)} title={`${p.label}: ${fmt(p.value)}`} />
        ))}
      </div>
      <table className="split-t">
        <thead><tr><th>{t('Method', 'الطريقة')}</th><th>{t('Revenue', 'الإيراد')}</th><th>{t('Share', 'النسبة')}</th></tr></thead>
        <tbody>{parts.map((p, i) => (
          <tr key={p.label} onPointerEnter={() => setHi(i)} onPointerLeave={() => setHi(null)}>
            <td><span className="key" style={{ background: SERIES[i] }} />{p.label}</td><td className="num">{fmt(p.value)}</td><td className="num">{Math.round((p.value / total) * 100)}%</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

export function Spark({ values }: { values: number[] }) {
  const { lang } = useLang();
  const w = 88, h = 28, max = Math.max(...values), min = Math.min(...values);
  const pts = values.map((v, i) => { const xx = (i / (values.length - 1)) * w; return `${lang === 'ar' ? w - xx : xx},${h - 2 - ((v - min) / (max - min || 1)) * (h - 4)}`; }).join(' ');
  return <svg width={w} height={h} aria-hidden className="spark"><polyline points={pts} fill="none" stroke="var(--series-1)" strokeWidth={2} strokeLinejoin="round" /></svg>;
}
