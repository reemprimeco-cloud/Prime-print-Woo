import NumberInput from '../shared/NumberInput';
import { useLang, useMoney } from '../shared/i18n';
import type { Product } from '../shared/data';
import { kuwaitToday, salePercent, salePrice, saleRunning, type Sale } from '../../../backend/src/pricing/sale.ts';
import { Card, Field, Toggle } from './ui';

/** The product's sale: a percentage or a fixed price, and its last day. Saved with the product. */
export default function SaleCard({ product, normal, single, onChange }: { product: Product; normal: number; single: boolean; onChange: (s: Sale | null) => void }) {
  const { t, lang } = useLang();
  const money = useMoney();
  const s = product.sale ?? null, set = (patch: Partial<Sale>) => onChange({ ...(s as Sale), ...patch });
  const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(lang === 'ar' ? 'ar-KW-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  /** Quick ends: the last day of this month, of a month in three, and of June. */
  const endOf = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10);
  const today = kuwaitToday(), [y, m] = [Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1];
  const quick = [...new Set([endOf(y, m), endOf(y, m + 3), endOf(m > 5 ? y + 1 : y, 5)])].sort();
  const running: boolean = saleRunning(s), ended = !!s && s.value > 0 && !running;
  const pct = s ? (s.kind === 'percent' ? Math.round(s.value) : salePercent({ ...s, endsOn: null }, normal, single)) : 0;
  const tooHigh = !!s && s.kind === 'fixed' && s.value >= normal;
  return (
    <Card title={t('Sale', 'العرض')}>
      <Toggle checked={!!s} onChange={v => onChange(v ? { kind: 'percent', value: 20, endsOn: null } : null)} label={t('Put this product on sale', 'اعرض هذا المنتج بخصم')} />
      {s && <div className="form" style={{ marginTop: 14 }}>
        {single && <Field label={t('Discount type', 'نوع الخصم')} wide>
          <div className="seg-sm">{([['percent', t('Percentage', 'نسبة مئوية')], ['fixed', t('Sale price', 'سعر العرض')]] as const).map(([k, l]) => <button key={k} type="button" className={s.kind === k ? 'on' : ''} aria-pressed={s.kind === k} onClick={() => set({ kind: k, value: k === 'percent' ? Math.min(95, pct || 20) : salePrice({ ...s, endsOn: null }, normal, true) })}>{l}</button>)}</div></Field>}
        <Field label={s.kind === 'percent' ? t('Percent off', 'نسبة الخصم %') : t('Sale price (KWD)', 'سعر العرض (د.ك)')}><NumberInput className="inp num" min={0} max={s.kind === 'percent' ? 95 : undefined} step={s.kind === 'percent' ? 1 : 0.001} value={s.value || ''} onChange={e => { const n = Math.max(0, +e.target.value || 0); set({ value: s.kind === 'percent' ? Math.min(95, n) : n }); }} /></Field>
        <Field label={t('Last day of the sale', 'آخر يوم للعرض')} wide hint={s.endsOn ? undefined : t('Leave empty to keep it on until you turn it off.', 'اتركه فارغاً ليستمر حتى توقفه.')}><input className="inp num" type="date" min={today} value={s.endsOn ?? ''} onChange={e => set({ endsOn: e.target.value || null })} /></Field>
        <div className="presets" style={{ gridColumn: '1 / -1' }}>{quick.map(d => <button key={d} type="button" className="chip-btn" onClick={() => set({ endsOn: d })}>{t('Until', 'حتى')} {day(d)}</button>)}</div>
      </div>}
      {s && (ended ? <p className="small warn-t" role="status">{t(`This sale ended on ${day(s.endsOn!)}. Customers pay the normal price.`, `انتهى هذا العرض في ${day(s.endsOn!)}، والعملاء يدفعون السعر العادي.`)}</p>
        : tooHigh ? <p className="small bad-t" role="alert">{t(`The sale price must be lower than ${money(normal)}.`, `يجب أن يكون سعر العرض أقل من ${money(normal)}.`)}</p>
        : pct > 0 && <p className="small ok-t" role="status">{t(`Bubble on the product: ${pct}% off.`, `الدائرة على المنتج: خصم ${pct}%.`)} {single && normal > 0 ? t(`${money(salePrice(s, normal, true))} instead of ${money(normal)}. `, `${money(salePrice(s, normal, true))} بدلاً من ${money(normal)}. `) : ''}{s.endsOn ? t(`From ${day(new Date(Date.parse(s.endsOn) + 864e5).toISOString().slice(0, 10))} the normal price is back by itself.`, `ابتداءً من ${day(new Date(Date.parse(s.endsOn) + 864e5).toISOString().slice(0, 10))} يعود السعر العادي تلقائياً.`) : ''}</p>)}
      <p className="muted xs">{t('Saved with the Save button. Discount codes still work on top of the sale price.', 'يُحفظ بزر الحفظ. أكواد الخصم تعمل أيضاً فوق سعر العرض.')}{!single && ` ${t('This product has several prices, so the sale is a percentage off all of them.', 'لهذا المنتج عدة أسعار، لذلك يكون العرض نسبة من جميعها.')}`}</p>
    </Card>
  );
}
