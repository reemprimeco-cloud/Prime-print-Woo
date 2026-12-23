import { RotateCw } from 'lucide-react';
import { useLang } from '../shared/i18n';

/** Turns a design clockwise round its own middle: a quarter turn at a time, or freely. Settles on straight when it is dragged back close to it. */
export function Turn({ rot, onTurn }: { rot: number; onTurn: (rot: number) => void }) {
  const { t } = useLang(), label = t('Rotate the design', 'تدوير التصميم');
  return (
    <div className="cp-range">
      <div className="cp-range-h"><span>{label}</span><span className="cp-turn"><b className="num" dir="ltr">{rot}°</b>
        <button type="button" className="chip" onClick={() => onTurn((rot + 270) % 360 - 180 || 0)}><RotateCw size={16} aria-hidden />{t('Turn 90°', 'لفّ \u200e90°\u200e')}</button>
        <button type="button" className={`chip ${rot ? '' : 'on'}`} aria-pressed={!rot} onClick={() => onTurn(0)}>{t('Straight', 'مستقيم')}</button></span></div>
      <input type="range" dir="ltr" aria-label={label} aria-valuetext={`${rot}°`} min={-180} max={180} step={1} value={rot} onChange={e => { const v = Number(e.target.value); onTurn(Math.abs(v) < 3 && Math.abs(v) < Math.abs(rot) ? 0 : v); }} />
    </div>);
}
