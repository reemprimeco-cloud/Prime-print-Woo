/**
 * Arabic-Indic (٠-٩) and Persian (۰-۹) digits typed or pasted into any field are turned into 0-9 as they go in, so a number is never
 * refused because of the keyboard language. Covers every <input> except passwords; long free text (<textarea>) is left as written.
 * Also maps the Arabic decimal mark (٫) to "." and drops the Arabic thousands mark (٬).
 */
const MAP: Record<string, string> = { '٫': '.', '٬': '' };
'٠١٢٣٤٥٦٧٨٩'.split('').forEach((c, i) => { MAP[c] = String(i); });
'۰۱۲۳۴۵۶۷۸۹'.split('').forEach((c, i) => { MAP[c] = String(i); });
const RX = /[٠-٩۰-۹٫٬]/g;
export const toLatinDigits = (s: string) => s.replace(RX, c => MAP[c] ?? c);
const hasArabicDigits = (s: string | null | undefined): s is string => !!s && /[٠-٩۰-۹٫٬]/.test(s);

const SKIP = new Set(['password', 'file', 'checkbox', 'radio', 'range', 'color', 'date', 'time', 'datetime-local', 'month', 'week', 'hidden', 'submit', 'button', 'image', 'reset']);
const wanted = (t: EventTarget | null): t is HTMLInputElement => t instanceof HTMLInputElement && !SKIP.has(t.type) && !t.readOnly && !t.disabled;

/** Sets a value the way React notices (its own setter, then an input event). */
function setValue(el: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  if (set) set.call(el, value); else el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
function insert(el: HTMLInputElement, text: string) {
  try { if (document.execCommand('insertText', false, text)) return; } catch { /* fall through */ }
  let s: number | null = null, e: number | null = null;
  try { s = el.selectionStart; e = el.selectionEnd; } catch { /* number inputs have no selection */ }
  const v = el.value;
  setValue(el, s != null && e != null ? v.slice(0, s) + text + v.slice(e) : v + text);
  if (s != null) { try { el.setSelectionRange(s + text.length, s + text.length); } catch { /* not supported on this input type */ } }
}

let on = false;
export function initDigits() {
  if (on || typeof document === 'undefined') return; on = true;
  // typing and most pastes: swap the characters before the browser can reject them (a type=number field would otherwise drop them)
  document.addEventListener('beforeinput', ev => {
    const e = ev as InputEvent;
    if (!wanted(e.target) || !e.cancelable || e.isComposing) return;
    const data = e.data ?? (e.inputType === 'insertFromPaste' || e.inputType === 'insertFromDrop' ? e.dataTransfer?.getData('text/plain') : null);
    if (!hasArabicDigits(data)) return;
    e.preventDefault();
    insert(e.target, toLatinDigits(data));
  }, true);
  // anything that still got through (some Android keyboards compose text and cannot be intercepted): fix the value afterwards
  let fixing = false;
  document.addEventListener('input', ev => {
    const el = ev.target;
    if (fixing || !wanted(el) || !hasArabicDigits(el.value)) return;
    fixing = true;
    try { setValue(el, toLatinDigits(el.value)); } finally { fixing = false; }
  }, true);
}
