import NumberInput from '../shared/NumberInput';
import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Ruler } from 'lucide-react';
import { useLang, useMoney } from '../shared/i18n';
import { BAG_CONSTANTS, BAG_HANDLES, BAG_LIMITS, BAG_PAPERS, BAG_PRESETS, bagErrors, bagPrice, type BagInput } from '../shared/paperBag';
import { Segmented } from './ui';

export type BagResult = ReturnType<typeof bagPrice> & { input: BagInput; valid: boolean };

/** Provisional flat sheet of the bag (glue flap, front, side, back, side; top fold and base). To be replaced by the correct dieline file from Prime. Plain rects on purpose: motion's `x` would add a second offset on SVG elements. */
function Dieline({ w, h, d }: { w: number; h: number; d: number }) {
  const { t } = useLang();
  const glue = 1.5, top = 3, base = d / 2 + 1.5;
  const W = glue + 2 * w + 2 * d, H = top + h + base;
  const panels = [[0, glue, 'glue'], [glue, w, 'front'], [glue + w, d, 'side'], [glue + w + d, w, 'back'], [glue + 2 * w + d, d, 'side']] as const;
  return (
    <svg className="dieline" viewBox={`-2 -2 ${W + 4} ${H + 8.5}`} role="img" aria-label={t(`Flat sheet ${W.toFixed(1)} by ${H.toFixed(1)} cm`, `الورقة المفرودة ${W.toFixed(1)} × ${H.toFixed(1)} سم`)}>
      <rect x={0} y={0} width={W} height={H} rx={.4} className="dl-sheet" />
      {panels.map(([x, pw, kind], i) => (
        <rect key={i} x={x} y={top} width={pw} height={h} className={`dl-p ${kind}`} />
      ))}
      <line x1={0} x2={W} y1={top} y2={top} className="dl-fold" />
      <line x1={0} x2={W} y1={top + h} y2={top + h} className="dl-fold" />
      {[glue, glue + w, glue + w + d, glue + 2 * w + d].map((x, i) => <line key={i} x1={x} x2={x} y1={0} y2={H} className="dl-fold" />)}
      <text x={glue + w / 2} y={top + h / 2} className="dl-t">{t('Front', 'الأمام')}</text>
      <text x={glue + w + d + w / 2} y={top + h / 2} className="dl-t">{t('Back', 'الخلف')}</text>
      <text x={W / 2} y={H + 4.5} className="dl-dim">{W.toFixed(1)} × {H.toFixed(1)} {t('cm', 'سم')}</text>
    </svg>
  );
}

export function Num({ id, label, value, onChange, lim, err, step = 1, hint }: { id: string; label: string; value: number; onChange: (n: number) => void; lim: readonly [number, number]; err: boolean; step?: number; hint?: string }) {
  const { t } = useLang();
  return (
    <label className={`bag-num ${err ? 'bad' : ''}`} htmlFor={id}>
      <span>{label}</span>
      <span className="bag-num-in" dir="ltr">
        <button type="button" onClick={() => onChange(Math.max(lim[0], Math.round(((value || 0) - step) * 100) / 100))} aria-label={t(`Decrease ${label}`, `إنقاص ${label}`)}>−</button>
        <NumberInput id={id} keep inputMode="decimal" step={0.5} min={lim[0]} max={lim[1]} value={Number.isFinite(value) ? value : ''} onChange={e => onChange(parseFloat(e.target.value))} aria-invalid={err} />
        <button type="button" onClick={() => onChange(Math.min(lim[1], Math.round(((value || 0) + step) * 100) / 100))} aria-label={t(`Increase ${label}`, `زيادة ${label}`)}>+</button>
      </span>
      <small className="muted num">{hint ?? `${lim[0]}–${lim[1]} ${t('cm', 'سم')}`}</small>
    </label>
  );
}

export default function BagCalculator({ onChange, initial }: { onChange: (r: BagResult) => void; initial?: Partial<BagInput> }) {
  const { t, tx } = useLang();
  const money = useMoney();
  const [i, setI] = useState<BagInput>({ w: 25, h: 32, d: 10, qty: 250, paper: 'p230', handle: 'twisted', ...initial });
  const set = (patch: Partial<BagInput>) => setI(x => ({ ...x, ...patch }));
  const errs = bagErrors(i);
  const valid = Object.keys(errs).length === 0;
  const r = useMemo(() => bagPrice(valid ? i : { ...i, w: 25, h: 32, d: 10, qty: Math.max(1, i.qty || 1) }), [i, valid]);
  useEffect(() => { onChange({ ...r, input: i, valid }); }, [r, i, valid]); // eslint-disable-line
  const preset = BAG_PRESETS.find(p => p.w === i.w && p.h === i.h && p.d === i.d)?.id ?? 'custom';
  const qtyChips = [100, 250, 500, 1000];

  return (
    <div className="bagcalc">
      <div className="opt">
        <div className="opt-h"><span><Ruler size={16} /> {t('Bag size', 'مقاس الكيس')}</span><small className="muted">{t('Width × height × depth', 'العرض × الارتفاع × العمق')}</small></div>
        <Segmented label="bag-size" value={preset} onChange={v => { const p = BAG_PRESETS.find(x => x.id === v); if (p) set({ w: p.w, h: p.h, d: p.d }); }}
          options={[...BAG_PRESETS.map(p => ({ id: p.id, label: tx(p.label), hint: `${p.w}×${p.h}×${p.d}` })), { id: 'custom', label: t('Custom', 'مخصص'), hint: t('your size', 'مقاسك') }]} />
        <div className="bag-dims">
          <Num id="bag-w" label={t('Width', 'العرض')} value={i.w} onChange={w => set({ w })} lim={BAG_LIMITS.w} err={!!errs.w} />
          <Num id="bag-h" label={t('Height', 'الارتفاع')} value={i.h} onChange={h => set({ h })} lim={BAG_LIMITS.h} err={!!errs.h} />
          <Num id="bag-d" label={t('Depth', 'العمق')} value={i.d} onChange={d => set({ d })} lim={BAG_LIMITS.d} err={!!errs.d} />
        </div>
        {!valid && (errs.w || errs.h || errs.d) && <p className="field-err" role="alert"><AlertCircle size={14} />{t('Size must be within the limits shown under each box. For other sizes, request a quote from the Contact us page.', 'المقاس يجب أن يكون ضمن الحدود تحت كل خانة. لأي مقاس آخر اطلب عرض سعر من صفحة «تواصل معنا».')}</p>}
        <div className="bag-preview">
          <Dieline w={valid ? i.w : 25} h={valid ? i.h : 32} d={valid ? i.d : 10} />
          <p className="muted xsmall">{t(`Flat sheet ${r.sheet.w} × ${r.sheet.h} cm, with 3 mm bleed (extra image past the cut line). We check the flat-sheet layout with your file.`, `الورقة المفرودة ${r.sheet.w} × ${r.sheet.h} سم مع هامش قص 3 مم. نراجع خط القص مع ملفك.`)}</p>
        </div>
      </div>

      <div className="opt">
        <div className="opt-h"><span>{t('Paper', 'الورق')}</span></div>
        <Segmented label="bag-paper" value={i.paper} onChange={paper => set({ paper })} options={BAG_PAPERS.map(p => ({ id: p.id, label: tx(p.label), hint: p.mult > 1 ? `+${Math.round((p.mult - 1) * 100)}%` : undefined }))} />
        <p className="hint">{t('gsm is paper weight: a higher number means thicker, sturdier paper.', 'gsm هو وزن الورق: كلما زاد الرقم زاد سمك الورق وصلابته.')}</p>
      </div>
      <div className="opt">
        <div className="opt-h"><span>{t('Handle', 'المقبض')}</span></div>
        <Segmented label="bag-handle" value={i.handle} onChange={handle => set({ handle })} options={BAG_HANDLES.map(h => ({ id: h.id, label: tx(h.label), hint: h.each ? `+${money(h.each, { bare: true })}/${t('bag', 'كيس')}` : undefined }))} />
      </div>

      <div className="opt">
        <div className="opt-h"><span>{t('Quantity', 'الكمية')}</span></div>
        <div className="bag-qty">
          <label className={`bag-num big ${errs.qty ? 'bad' : ''}`} htmlFor="bag-q"><span className="sr">{t('Number of bags', 'عدد الأكياس')}</span>
            <span className="bag-num-in" dir="ltr"><button type="button" onClick={() => set({ qty: Math.max(1, (i.qty || 1) - 10) })} aria-label="−10">−</button>
              <NumberInput id="bag-q" keep inputMode="numeric" min={1} value={Number.isFinite(i.qty) ? i.qty : ''} onChange={e => set({ qty: parseInt(e.target.value, 10) })} />
              <button type="button" onClick={() => set({ qty: (i.qty || 0) + 10 })} aria-label="+10">+</button></span></label>
          <div className="qchips">{qtyChips.map(q => <button key={q} type="button" className={i.qty === q ? 'chip on' : 'chip'} onClick={() => set({ qty: q })}><span className="num">{q}</span></button>)}</div>
        </div>
        <small className="muted">{t('Any number. The price per bag drops as you order more.', 'أي عدد، وسعر الكيس ينخفض كلما زادت الكمية.')}</small>
        <div className="tiers-row" aria-label={t('Quantity discounts', 'خصومات الكمية')}>
          {[...BAG_CONSTANTS.tiers.map(([a, b, f]) => ({ l: `${a}–${b}`, f, on: r.qty >= a && r.qty <= b })), { l: `500+`, f: BAG_CONSTANTS.tierAbove, on: r.qty >= 500 }].map(x => (
            <span key={x.l} className={x.on ? 'on' : ''}><b className="num">{x.l}</b><small className="num">{x.f < 1 ? `−${Math.round((1 - x.f) * 100)}%` : t('base', 'أساسي')}</small></span>
          ))}
        </div>
        {r.quote && <p className="info-note">{t(`Runs over ${BAG_CONSTANTS.maxOnlineQty.toLocaleString('en-US')} bags are priced by hand. Request a quote on this page and we email you the price.`, `الكميات فوق ${BAG_CONSTANTS.maxOnlineQty.toLocaleString('en-US')} كيس تُسعَّر يدوياً. اطلب عرض سعر من هذه الصفحة ونرسل لك السعر على الإيميل.`)}</p>}
      </div>

      <dl className="bag-break">
        <div><dt>{t('Paper and print', 'الورق والطباعة')}</dt><dd className="num">{money(r.sheetEach)} × {r.qty}</dd></div>
        <div><dt>{t('Folding, gluing, handles', 'الطي واللصق والمقابض')}</dt><dd className="num">{money(r.makingEach + r.handleEach)} × {r.qty}</dd></div>
        {r.discount > .0005 && <div className="disc"><dt>{t('Quantity discount', 'خصم الكمية')}</dt><dd className="num">−{money(r.discount)}</dd></div>}
        <div><dt>{t('Setup (once per order)', 'التجهيز (مرة لكل طلب)')}</dt><dd className="num">{money(r.setup)}</dd></div>
        {r.minApplied && <div><dt>{t('Minimum order applies', 'يُطبَّق الحد الأدنى للطلب')}</dt><dd className="num">{money(BAG_CONSTANTS.minOrder)}</dd></div>}
      </dl>
      <p className="sample">{t('Prices use placeholder rates until the final bag pricing is confirmed.', 'الأسعار بمعدلات مبدئية إلى أن يُعتمد التسعير النهائي للأكياس.')}</p>
    </div>
  );
}
