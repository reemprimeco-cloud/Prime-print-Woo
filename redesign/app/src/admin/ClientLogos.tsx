import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ImagePlus, Trash2 } from 'lucide-react';
import { useLang } from '../shared/i18n';
import { api } from '../shared/api';
import { Card, useAdmin } from './ui';

type Logo = { id: number; name: string; image: string };

/** Shrinks a picture to at most 600 px wide (keeps transparency) and returns it as base64 PNG. */
async function prepare(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error('Not a picture')); i.src = url; });
    const scale = Math.min(1, 600 / img.naturalWidth, 300 / img.naturalHeight);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * scale)); c.height = Math.max(1, Math.round(img.naturalHeight * scale));
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/png').split(',')[1];
  } finally { URL.revokeObjectURL(url); }
}

/** The "Trusted by" logos on the store's home page: add, rename, reorder, remove. The row is hidden on the store while there are none. */
export function ClientLogosCard() {
  const { t } = useLang();
  const { notify } = useAdmin();
  const [logos, setLogos] = useState<Logo[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const load = useCallback(() => { api.get<{ logos: Logo[] }>('/staff/client-logos').then(r => setLogos(r.logos)).catch(() => setLogos([])); }, []);
  useEffect(load, [load]);

  const save = async (next: Logo[]) => {
    setBusy(true);
    try { setLogos((await api.post<{ logos: Logo[] }>('/staff/client-logos/set', { logos: next.map(l => ({ id: l.id, name: l.name.trim() || 'Client' })) })).logos); }
    catch (e) { notify(e instanceof Error ? e.message : 'Could not save'); load(); }
    setBusy(false);
  };
  const add = async (f: File) => {
    const n = name.trim() || f.name.replace(/\.[^.]+$/, '').slice(0, 80);
    setBusy(true);
    try {
      const data = await prepare(f);
      setLogos((await api.post<{ logos: Logo[] }>('/staff/client-logos', { name: n, data })).logos);
      setName(''); notify(t('Logo added', 'تمت إضافة الشعار'));
    } catch (e) { notify(e instanceof Error ? e.message : 'Could not upload'); }
    setBusy(false);
    if (file.current) file.current.value = '';
  };
  const move = (i: number, d: -1 | 1) => { if (!logos) return; const next = [...logos]; const j = i + d; if (j < 0 || j >= next.length) return; [next[i], next[j]] = [next[j], next[i]]; void save(next); };

  return (
    <Card title={t('Client logos on the home page', 'شعارات العملاء في الصفحة الرئيسية')}>
      <p className="muted small">{t('Shown before the footer as a row of cards customers can swipe. PNG with a transparent background looks best.', 'تظهر قبل أسفل الصفحة كصف بطاقات يمكن تمريره. الأفضل PNG بخلفية شفافة.')}</p>
      <div className="cl-add">
        <input className="inp" value={name} onChange={e => setName(e.target.value)} placeholder={t('Client name (optional)', 'اسم العميل (اختياري)')} maxLength={80} aria-label={t('Client name', 'اسم العميل')} />
        <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={e => { const f = e.target.files?.[0]; if (f) void add(f); }} />
        <button type="button" className="btn primary" disabled={busy} onClick={() => file.current?.click()}><ImagePlus size={16} />{busy ? t('Working…', 'جارٍ التنفيذ…') : t('Add a logo', 'إضافة شعار')}</button>
      </div>
      {logos && logos.length > 0 && (
        <ul className="cl-list">
          {logos.map((l, i) => (
            <li key={l.id}>
              <span className="cl-img"><img src={l.image} alt="" /></span>
              <input className="inp" value={l.name} maxLength={80} aria-label={t('Client name', 'اسم العميل')} onChange={e => setLogos(ls => ls!.map(x => (x.id === l.id ? { ...x, name: e.target.value } : x)))} onBlur={() => void save(logos)} />
              <span className="cl-acts">
                <button type="button" className="ibtn" disabled={busy || i === 0} onClick={() => move(i, -1)} aria-label={t('Move up', 'تحريك للأعلى')}><ArrowUp size={16} /></button>
                <button type="button" className="ibtn" disabled={busy || i === logos.length - 1} onClick={() => move(i, 1)} aria-label={t('Move down', 'تحريك للأسفل')}><ArrowDown size={16} /></button>
                <button type="button" className="ibtn danger" disabled={busy} onClick={() => void save(logos.filter(x => x.id !== l.id))} aria-label={t('Remove', 'حذف')}><Trash2 size={16} /></button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {logos && !logos.length && <p className="muted small">{t('No logos yet. The section stays hidden on the store until you add one.', 'لا توجد شعارات بعد. يبقى القسم مخفياً في المتجر حتى تضيف شعاراً.')}</p>}
    </Card>
  );
}
