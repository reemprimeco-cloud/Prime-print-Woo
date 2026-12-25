import { useRef, useState, type ChangeEvent, type InputHTMLAttributes, type KeyboardEvent } from 'react';
import { toLatinDigits } from './digits';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'defaultValue'> & { value?: number | string; defaultValue?: number | string; /** left empty: the last number comes back when the field is left */ keep?: boolean };
const num = (s: unknown) => (s === '' || s == null ? NaN : Number(s));

/**
 * A field for a number that takes Arabic and English digits alike and always shows English ones. It is a text field on purpose: a type="number" field
 * throws Arabic digits away before the page can see them. The change event carries a plain number, or nothing while there is none.
 */
export default function NumberInput({ value, defaultValue, keep, onChange, onBlur, onKeyDown, min, max, step, inputMode = 'decimal', ...rest }: Props) {
  const [text, setText] = useState<string | null>(defaultValue == null ? null : String(defaultValue)), good = useRef<string | null>(null), el = useRef<HTMLInputElement>(null);
  if (value !== undefined && Number.isFinite(num(value))) good.current = String(value);
  // what is being typed stays as typed ("4.", "0.50") while it means the same number as the one the page holds
  const same = text !== null && (value === undefined || num(text) === num(value) || (Number.isNaN(num(text)) && Number.isNaN(num(value))) || (value === '' && num(text) === 0) || (text === '-' && num(value) === 0));
  const change = (e: ChangeEvent<HTMLInputElement>) => {
    let s = toLatinDigits(e.target.value).replace(/[،,]/g, '.').replace(inputMode === 'numeric' ? /[^\d]/g : /[^\d.-]/g, '');
    s = s.replace(/(?!^)-/g, ''); if (min !== undefined && Number(min) >= 0) s = s.replace('-', '');
    const dot = s.indexOf('.'); if (dot >= 0) s = s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, '');
    setText(s); e.target.value = Number.isNaN(num(s)) ? '' : s; onChange?.(e);
  };
  /** Goes through React's own change event, like typing. */
  const put = (v: string) => { const i = el.current; if (!i) return; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true })); };
  const keys = (e: KeyboardEvent<HTMLInputElement>) => {
    onKeyDown?.(e); if (e.defaultPrevented || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return; e.preventDefault();
    const by = Number(step) || 1, n = (num(e.currentTarget.value) || 0) + (e.key === 'ArrowUp' ? by : -by);
    put(String(Math.round(Math.min(max === undefined ? Infinity : Number(max), Math.max(min === undefined ? -Infinity : Number(min), n)) * 1000) / 1000));
  };
  return <input {...rest} ref={el} type="text" inputMode={inputMode} autoComplete="off" value={same ? text! : value ?? ''} onChange={change} onKeyDown={keys}
    onBlur={e => { if (keep && !e.target.value.trim() && good.current !== null) put(good.current); setText(t => (value === undefined ? t : null)); onBlur?.(e); }} />;
}
