import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { connected } from '../shared/api';
import { useLang } from '../shared/i18n';

/** The page's fingerprint on the server; it changes with every release. */
const stamp = async () => {
  try {
    const r = await fetch(location.pathname, { method: 'HEAD', cache: 'no-store' });
    return r.ok ? (r.headers.get('etag') ?? '').replace(/^W\//, '') || null : null;
  } catch { return null; }
};
const EVERY = 5 * 60e3, GAP = 30e3;

/** A back office left open for days keeps running its old code. Says so when a newer one is out; never reloads by itself, so nothing being typed is lost. */
export default function NewVersion() {
  const { t } = useLang();
  const [stale, setStale] = useState(false);
  useEffect(() => {
    if (!connected || stale) return;
    let on = true, mine: string | null = null, last = 0;
    const check = async () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < GAP) return;
      last = Date.now();
      const now = await stamp();
      if (!on || !now) return;
      if (mine === null) mine = now; else if (now !== mine) setStale(true);
    };
    void check();
    const timer = window.setInterval(() => void check(), EVERY), wake = () => void check();
    document.addEventListener('visibilitychange', wake); window.addEventListener('focus', wake);
    return () => { on = false; window.clearInterval(timer); document.removeEventListener('visibilitychange', wake); window.removeEventListener('focus', wake); };
  }, [stale]);
  if (!stale) return null;
  return (
    <div className="new-ver" role="status">
      <span>{t('A new version of the back office is ready. Save your changes, then refresh.', 'توجد نسخة جديدة من لوحة التحكم. احفظ تعديلاتك ثم حدّث الصفحة.')}</span>
      <button type="button" className="btn primary sm" onClick={() => location.reload()}><RefreshCw size={15} />{t('Refresh', 'تحديث')}</button>
    </div>
  );
}
