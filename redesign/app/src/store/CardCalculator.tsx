import NumberInput from '../shared/NumberInput';
import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Info, Layers, Ruler } from 'lucide-react';
import { useLang, useMoney } from '../shared/i18n';
import { cardsPerSheet, maxCards, priceCard, type CardConfig } from '../../../backend/src/pricing/cardPrice.ts';
import type { StickerResult } from './StickerCalculator';
import { Segmented } from './ui';

type Input = { qty: number; sides: 'single' | 'double'; lamination: '' | 'matt' | 'gloss'; hole: boolean };
/** What an earlier order stored (order again). */
export function cardInitial(api: Record<string, unknown>, qty: number): Partial<Input> {
  const d = (api.diecut ?? {}) as Partial<Input>;
  return { qty, sides: d.sides === 'double' ? 'double' : 'single', lamination: d.lamination === 'matt' || d.lamination === 'gloss' ? d.lamination : '', hole: d.hole === true };
}

/** Tags and bookmarks: the size is fixed; one or both sides, lamination and the quantity set the price (the same function the server charges with). */
export default function CardCalculator({ card, onChange, initial }: { card: CardConfig; onChange: (r: StickerResult) => void; initial?: Partial<Input> }) {
  const { t, lang } = useLang();
  const money = useMoney();
  const [i, setI] = useState<Input>({ qty: Math.max(100, card.minQty), sides: 'single', lamination: '', hole: false, ...initial });
  const set = (p: Partial<Input>) => setI(x => ({ ...x, ...p }));
  const per = useMemo(() => cardsPerSheet(card), [card]), max = maxCards(card);
  const r = useMemo(() => priceCard(card, { qty: i.qty, sides: i.sides, lamination: !!i.lamination }), [card, i]);
  const how = !r.ok ? '' : card.byPiece ? t(`${money(r.total / i.qty)} per piece`, `${money(r.total / i.qty)} للحبة`) : t(`${r.sheets} sheet(s), ${per} per sheet`, `${r.sheets} شيت، ${per} حبة في الشيت`);
  const [last, setLast] = useState({ total: 0, unit: 0, qty: card.minQty });
  const error = r.ok ? '' : r.code === 'MIN_QTY' ? t(`Minimum order is ${card.minQty} pieces.`, `الحد الأدنى للطلب ${card.minQty} حبة.`)
    : r.code === 'TOO_MANY' ? t(`For more than ${max} pieces, request a quote from the Contact us page.`, `للكميات فوق ${max} حبة، اطلب عرض سعر من صفحة «تواصل معنا».`)
    : t('Enter how many pieces you need (a whole number).', 'أدخل عدد القطع المطلوبة (عدداً صحيحاً).');
  useEffect(() => {
    const now = r.ok ? { total: r.total, unit: r.total / i.qty, qty: i.qty } : last;
    if (r.ok) setLast(now);
    onChange({
      api: { diecut: { w: card.w / 10, h: card.h / 10, shape: card.shape, sides: i.sides, lamination: i.lamination, ...(card.shape === 'bookmark' && i.hole ? { hole: true } : {}) } }, valid: r.ok, error, ...now,
      spec: [`${card.w / 10} × ${card.h / 10} cm`, i.sides === 'double' ? 'Both sides' : 'One side', ...(i.lamination ? [`${i.lamination === 'matt' ? 'Matt' : 'Gloss'} lamination`] : []), ...(card.shape === 'bookmark' && i.hole ? ['With a hole'] : [])],
      rows: r.ok ? [{ l: how, v: money(r.total) }] : [],
    });
  }, [r, i.hole, lang]);   // eslint-disable-line react-hooks/exhaustive-deps
  const chips = [50, 100, 200, 300, 500].filter(q => q >= card.minQty && q <= max);
  return (
    <div className="stickercalc">
      <div className="opt">
        <div className="opt-h"><span><Ruler size={16} /> {t('Size', 'المقاس')}</span><b className="num" dir="ltr">{card.w / 10} × {card.h / 10} cm</b></div>
        <p className="cp-note"><Info size={15} aria-hidden />{t('The string is not included with the card.', 'الكرت لا يشمل الحبل.')}</p>
      </div>
      {card.shape === 'bookmark' && <div className="opt">
        <div className="opt-h"><span>{t('Hole at the top', 'ثقب من الأعلى')}</span><small className="muted">{t('optional, same price', 'اختياري، بنفس السعر')}</small></div>
        <Segmented label="card-hole" value={i.hole ? 'yes' : 'no'} onChange={v => set({ hole: v === 'yes' })} options={[{ id: 'no', label: t('No hole', 'بدون ثقب') }, { id: 'yes', label: t('With a hole', 'مع ثقب') }]} />
      </div>}
      <div className="opt">
        <div className="opt-h"><span>{t('Printing', 'الطباعة')}</span></div>
        <Segmented label="card-sides" value={i.sides} onChange={sides => set({ sides })} options={[{ id: 'single', label: t('One side', 'وجه واحد') }, { id: 'double', label: t('Both sides', 'وجهان') }]} />
        <div className="opt-h" style={{ marginTop: 14 }}><span>{t('Lamination', 'اللامنيشن')}</span><small className="muted">{i.sides === 'double' ? t('on both sides', 'على الوجهين') : t('on the printed side', 'على الوجه المطبوع')}</small></div>
        <Segmented label="card-lam" value={i.lamination} onChange={lamination => set({ lamination })} options={[{ id: '', label: t('None', 'بدون') }, { id: 'matt', label: t('Matt', 'مطفي') }, { id: 'gloss', label: t('Gloss', 'لامع') }]} />
      </div>
      <div className="opt">
        <div className="opt-h"><span><Layers size={16} /> {t('Quantity', 'الكمية')}</span><small className="muted">{t(`from ${card.minQty} pieces`, `من ${card.minQty} حبة`)}</small></div>
        <div className="bag-qty">
          <label className={`bag-num big ${r.ok ? '' : 'bad'}`} htmlFor="card-q"><span className="sr">{t('Number of pieces', 'عدد القطع')}</span>
            <span className="bag-num-in" dir="ltr"><button type="button" onClick={() => set({ qty: Math.max(card.minQty, (i.qty || 0) - 10) })} aria-label="−10">−</button>
              <NumberInput id="card-q" keep inputMode="numeric" min={card.minQty} max={max} value={Number.isFinite(i.qty) ? i.qty : ''} onChange={e => set({ qty: parseInt(e.target.value, 10) })} aria-invalid={!r.ok} />
              <button type="button" onClick={() => set({ qty: Math.max(card.minQty, (i.qty || 0) + 10) })} aria-label="+10">+</button></span></label>
          <div className="qchips">{chips.map(q => <button key={q} type="button" className={i.qty === q ? 'chip on' : 'chip'} onClick={() => set({ qty: q })}><span className="num">{q}</span></button>)}</div>
        </div>
      </div>
      {error && <p className="field-err" role="alert"><AlertCircle size={14} />{error}</p>}
      {r.ok && <dl className="bag-break"><div><dt>{how}</dt><dd className="num">{money(r.total)}</dd></div></dl>}
    </div>
  );
}
