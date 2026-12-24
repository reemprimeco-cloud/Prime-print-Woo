import { useSyncExternalStore } from 'react';
import { AlertCircle, Check, RotateCcw } from 'lucide-react';
import { api, ApiError } from '../shared/api';
import { useLang } from '../shared/i18n';
import { sizeLabel } from './uploadArtwork';

/**
 * Uploads that start as soon as a file is chosen, while the customer keeps shopping. They live outside React so they carry on
 * across pages; the order attaches each finished upload. Checkout waits until every upload is at 100%.
 */
export type Upload = { id: string; name: string; size: number; progress: number; status: 'uploading' | 'done' | 'failed' | 'toobig'; key?: string; token?: string; error?: string; file: File };
const ups = new Map<string, Upload>();
const subs = new Set<() => void>();
let version = 0;
const emit = () => { version++; subs.forEach(f => f()); };
const set = (id: string, patch: Partial<Upload>) => { const u = ups.get(id); if (u) { ups.set(id, { ...u, ...patch }); emit(); } };

/** A dropped connection is tried again by itself, twice, before the customer is asked. */
function send(id: string, left = 2) {
  const u = ups.get(id); if (!u) return;
  set(id, { status: 'uploading', progress: 0, error: undefined });
  void (async () => {
    try {
      const plan = await api.post<{ key: string; token: string; upload: { url: string; headers: Record<string, string> } }>('/uploads/prepare', { fileName: u.file.name, size: u.file.size, contentType: u.file.type || 'application/octet-stream' });
      await new Promise<void>((resolve, reject) => {
        const x = new XMLHttpRequest();
        x.open('PUT', plan.upload.url);
        for (const [k, v] of Object.entries(plan.upload.headers)) x.setRequestHeader(k, v);
        let last = 0;
        x.upload.onprogress = e => { if (!e.lengthComputable) return; const p = Math.min(99, Math.floor((e.loaded / e.total) * 100)); if (p !== last) { last = p; set(id, { progress: p }); } };
        x.onload = () => (x.status >= 200 && x.status < 300 ? resolve() : reject(Object.assign(new Error(x.responseText || `HTTP ${x.status}`), { status: x.status })));
        x.onerror = () => reject(new Error('network'));
        x.onabort = () => reject(new Error('aborted'));
        x.send(u.file);
      });
      set(id, { status: 'done', progress: 100, key: plan.key, token: plan.token });
    } catch (e) {
      const big = (e as { status?: number }).status === 413 || /EntityTooLarge|too ?large/i.test(e instanceof Error ? e.message : '');
      const code = (e as { status?: number }).status;
      if (!big && left > 0 && (code == null || code === 403 || code === 408 || code === 429 || code >= 500)) { await new Promise(r => window.setTimeout(r, (3 - left) * 1500)); if (ups.get(id)) send(id, left - 1); return; }
      set(id, big ? { status: 'toobig' } : { status: 'failed', error: e instanceof ApiError ? e.message : undefined });
    }
  })();
}
/** Starts uploading `file` and returns its id. */
export function beginUpload(file: File): string {
  const id = `u${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  ups.set(id, { id, name: file.name, size: file.size, progress: 0, status: 'uploading', file });
  emit(); send(id);
  return id;
}
export const retryUpload = (id: string) => send(id);
export const getUpload = (id?: string) => (id ? ups.get(id) : undefined);
/** Finished uploads, as saved with the cart on this device (the file itself is already on the server). */
export type SavedUpload = { id: string; name: string; size: number; key: string; token: string; at: number };
export function savedUploads(ids: (string | undefined)[], prev: SavedUpload[] = []): SavedUpload[] {
  return ids.flatMap(id => {
    const u = getUpload(id);
    if (u?.status === 'done' && u.key && u.token) return [{ id: u.id, name: u.name, size: u.size, key: u.key, token: u.token, at: prev.find(x => x.id === u.id)?.at ?? Date.now() }];
    return [];
  });
}
/** Puts finished uploads back after a refresh, so the order can still attach them. */
export function restoreUploads(list: SavedUpload[]) {
  for (const s of list) if (!ups.has(s.id)) ups.set(s.id, { id: s.id, name: s.name, size: s.size, progress: 100, status: 'done', key: s.key, token: s.token, file: new File([], s.name) });
  if (list.length) emit();
}
/** A number that changes whenever any upload changes. */
export function useUploadsVersion() { return useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f); }, () => version); }
/** Re-renders when any upload changes. */
export function useUploads() { useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f); }, () => version); return getUpload; }

/** A file's upload: a bar with the percentage while it goes up, then a tick; a retry button if it failed. */
export function UploadBar({ id, compact = false }: { id?: string; compact?: boolean }) {
  const { t } = useLang();
  const get = useUploads(); const u = get(id);
  if (!u) return null;
  return (
    <div className={`upbar ${u.status} ${compact ? 'compact' : ''}`} role="status" aria-live="polite">
      <div className="upbar-t">
        {u.status === 'done' ? <Check size={14} /> : u.status === 'failed' ? <AlertCircle size={14} /> : null}
        <span>{u.status === 'uploading' ? t(`Uploading… ${u.progress}%`, `جارٍ الرفع… ${u.progress}%`)
          : u.status === 'done' ? t('Uploaded 100%', 'تم الرفع 100%')
            : u.status === 'toobig' ? t('Too large to upload: you will send it by email or WhatsApp after ordering', 'أكبر من حد الرفع: سترسله بالإيميل أو واتساب بعد الطلب')
              : u.error || t('The upload stopped. Check the connection and try again.', 'توقف الرفع. تأكد من الاتصال وحاول مرة أخرى.')}</span>
        {!compact && <small className="muted num">{sizeLabel(u.size)}</small>}
        {u.status === 'failed' && <button type="button" className="linkbtn" onClick={() => retryUpload(u.id)}><RotateCcw size={13} />{t('Try again', 'أعد المحاولة')}</button>}
      </div>
      {(u.status === 'uploading' || u.status === 'done') && <span className="bar"><i style={{ width: `${u.progress}%` }} /></span>}
    </div>
  );
}
