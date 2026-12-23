import { AlertTriangle, Check } from 'lucide-react';
import { useLang } from '../shared/i18n';
import type { Product } from '../shared/data';
import type { CartLine } from './state';

/** UV DTF prints without the design's background unless the customer asks for it. They have to choose before ordering: nothing is chosen for them. */
export default function UvBackground({ id, value, onChange, missing }: { id: string; value?: boolean; onChange: (withBackground: boolean) => void; missing?: boolean }) {
  const { t } = useLang();
  const pick = (v: boolean, title: string, note: string) => (
    <button type="button" role="radio" aria-checked={value === v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>
      <span className="uvbg-tick" aria-hidden>{value === v && <Check size={16} strokeWidth={3} />}</span><span><b>{title}</b><small>{note}</small></span></button>);
  return (
    <div className={`uvbg ${missing ? 'missing' : ''}`} id={id}>
      <p className="uvbg-note"><AlertTriangle size={20} aria-hidden />{t('Files are printed without a background', 'الملفات تنطبع بدون خلفية')}</p>
      <div className="uvbg-opts" role="radiogroup" aria-required aria-label={t('Confirm the background', 'أكّد الخلفية')}>
        {pick(false, t('Print without the background', 'طباعة التصميم بدون الخلفية'), t('Only the design itself is printed', 'يُطبع التصميم نفسه فقط'))}
        {pick(true, t('Print with the background', 'طباعة التصميم مع الخلفية'), t('The whole picture is printed as it is', 'تُطبع الصورة كاملة كما هي'))}
      </div>
      {missing && <p className="field-err" role="alert">{t('Confirm how to print it to continue.', 'أكّد طريقة الطباعة لإكمال الطلب.')}</p>}
    </div>
  );
}

type Uv = { sticker?: { background?: boolean }; quote?: string };
/** A UV DTF line whose file the customer sends, with the background not confirmed yet (a cart saved earlier, or an old order repeated). */
export const needsBackground = (l: CartLine, p: Product) => { const a = l.custom?.api as Uv | undefined; return p.calc === 'uv_dtf' && !a?.quote && l.artwork.kind !== 'designer' && typeof a?.sticker?.background !== 'boolean'; };
export const backgroundSpec = (b: boolean) => (b ? 'With background' : 'Without background');
