/**
 * Roving tabindex + arrow keys for every role="radiogroup" on the page.
 * One tab stop per group (the checked radio, or the first if none), arrows move and select.
 */
export function initRadioKeys() {
  const sync = () => {
    document.querySelectorAll<HTMLElement>('[role=radiogroup]').forEach(g => {
      const rs = [...g.querySelectorAll<HTMLElement>('[role=radio]:not([disabled])')];
      const on = rs.find(r => r.getAttribute('aria-checked') === 'true') ?? rs[0];
      rs.forEach(r => { const v = r === on ? '0' : '-1'; if (r.getAttribute('tabindex') !== v) r.setAttribute('tabindex', v); });
    });
  };
  let raf = 0;
  new MutationObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(sync); })
    .observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-checked'] });
  sync();
  document.addEventListener('keydown', e => {
    const k = e.key; const t = e.target as HTMLElement;
    if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(k) || t.getAttribute?.('role') !== 'radio') return;
    const g = t.closest('[role=radiogroup]'); if (!g) return;
    const rs = [...g.querySelectorAll<HTMLElement>('[role=radio]:not([disabled])')];
    const rtl = getComputedStyle(g).direction === 'rtl';
    const i = rs.indexOf(t); let n = i;
    if (k === 'Home') n = 0; else if (k === 'End') n = rs.length - 1;
    else { const fwd = k === 'ArrowDown' || (k === 'ArrowRight' && !rtl) || (k === 'ArrowLeft' && rtl); n = (i + (fwd ? 1 : -1) + rs.length) % rs.length; }
    e.preventDefault(); rs[n].focus(); rs[n].click();
  });
}
