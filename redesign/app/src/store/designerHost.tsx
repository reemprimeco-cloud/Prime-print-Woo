import { useEffect, useRef, useState } from 'react';
import { useLang } from '../shared/i18n';

/**
 * Prime Designer on the product page: the editor (redesign/designer/binder-editor, served at /designer/) opens full screen in a
 * frame, the customer designs and approves, and the product page hears `design-ready`. Same messages as the WordPress plugin.
 */
const KEY = 'binder_session';   // the editor reads the same key, so both sides agree on who owns a design
export function designerSession(): string {
  const fresh = () => (crypto.randomUUID ? crypto.randomUUID() : Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join(''));
  try {
    const s = localStorage.getItem(KEY);
    if (s && /^[A-Za-z0-9-]{16,64}$/.test(s)) return s;
    const t = fresh(); localStorage.setItem(KEY, t); return t;
  } catch { return fresh(); }
}

export type DesignSize = { template: 'sticker' | 'uvdtf'; wMm: number; hMm: number; shape: string };
export type DesignDone = { id: number; proofUrl: string; size: string };
export const sizeKey = (s: DesignSize) => `${s.template}:${s.wMm}x${s.hMm}:${s.shape}`;

export function DesignerModal({ productId, size, designId, order, onReady, onDraft, onClose }: {
  productId: number; size: DesignSize; designId?: number; order: { title: string; chips: string[]; total: string; note: string };
  onReady: (d: DesignDone) => void; /** saved but not approved yet */ onDraft: (d: DesignDone) => void; onClose: () => void;
}) {
  const { t, lang } = useLang();
  const frame = useRef<HTMLIFrameElement>(null);
  const q = new URLSearchParams({ rest: '/designer-api', product: String(productId), template: size.template, mode: 'live', lang, w: String(size.wMm), h: String(size.hMm), shape: size.shape, order: JSON.stringify(order) });
  if (designId) q.set('design', String(designId));
  useEffect(() => {
    designerSession();   // make sure the token exists before the editor starts
    const on = (e: MessageEvent) => {
      if (e.origin !== location.origin || e.source !== frame.current?.contentWindow) return;
      const m = e.data as { source?: string; type?: string; designId?: number; proofUrl?: string };
      if (m?.source !== 'binder-editor') return;
      if (m.type === 'design-ready' && Number.isInteger(m.designId)) onReady({ id: m.designId!, proofUrl: String(m.proofUrl ?? ''), size: sizeKey(size) });
      if (m.type === 'draft' && Number.isInteger(m.designId)) onDraft({ id: m.designId!, proofUrl: '', size: sizeKey(size) });
      if (m.type === 'close') onClose();
    };
    addEventListener('message', on);
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    addEventListener('keydown', esc);
    document.documentElement.classList.add('designer-open');
    return () => { removeEventListener('message', on); removeEventListener('keydown', esc); document.documentElement.classList.remove('designer-open'); };
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="designer-modal" role="dialog" aria-modal="true" aria-label={t('Prime Designer', 'مصمم برايم')}>
      <iframe ref={frame} src={`/designer/index.html?${q.toString()}`} title={t('Prime Designer', 'مصمم برايم')} allow="clipboard-write" />
    </div>
  );
}

/** The design as it will print, drawn by the print service. `turn` changes each time the customer comes back from the editor. Nothing shows if it cannot be drawn. */
export function DesignPicture({ id, turn }: { id: number; turn: number }) {
  const { t } = useLang();
  const [url, setUrl] = useState<string | null | undefined>(undefined);   // undefined while it is drawn, null when there is none
  useEffect(() => {
    let off = false; setUrl(undefined);
    fetch(`/designer-api/design/${id}/preview`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-binder-session': designerSession() }, body: '{}' })
      .then(r => (r.ok ? r.json() : null)).then((j: { preview_url?: string } | null) => { if (!off) setUrl(j?.preview_url ?? null); }).catch(() => { if (!off) setUrl(null); });
    return () => { off = true; };
  }, [id, turn]);
  if (url === null) return null;
  return url ? <img className="ds-pic" src={url} alt={t('Your design', 'تصميمك')} onError={() => setUrl(null)} /> : <p className="muted small" role="status">{t('Drawing your design…', 'نجهّز صورة تصميمك…')}</p>;
}
