import { useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { Move, Hand } from 'lucide-react';
import { useLang } from '../shared/i18n';

export type Edit = { zoom?: number; rot?: number };
const near90 = (r: number) => { const q = Math.round(r / 90) * 90; return Math.abs(r - q) <= 4 ? q : Math.round(r); };
const wrap = (r: number) => ((r + 180) % 360 + 360) % 360 - 180;

/**
 * The preview of a design. It stays in view while the settings under it are used. Two fingers on it resize and turn the design; one finger or the mouse
 * is left to the picture inside. Turning starts after 8 degrees, so a plain pinch keeps the design straight.
 */
export function Stage({ design, min, max, onEdit, children }: { design: { zoom: number; rot: number } | null; min: number; max: number; onEdit: (e: Edit) => void; children: ReactNode }) {
  const points = useRef(new Map<number, { x: number; y: number }>()), start = useRef<{ far: number; angle: number; zoom: number; rot: number; turning: number | null } | null>(null), busy = useRef(false);
  const pair = () => { const [a, b] = [...points.current.values()]; return { far: Math.hypot(b.x - a.x, b.y - a.y), angle: Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI }; };
  const down = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') return; if (e.isPrimary) { points.current.clear(); busy.current = false; }
    points.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (points.current.size === 2 && design) { busy.current = true; start.current = { ...pair(), zoom: design.zoom, rot: design.rot, turning: null }; }
    if (busy.current) e.stopPropagation();
  };
  const move = (e: PointerEvent) => {
    if (points.current.has(e.pointerId)) points.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!busy.current) return; e.stopPropagation(); const s = start.current; if (!s || points.current.size !== 2 || s.far < 10) return;
    const n = pair(), by = wrap(n.angle - s.angle); if (s.turning == null && Math.abs(by) > 8) s.turning = Math.sign(by) * 8;
    onEdit({ zoom: Math.round(Math.min(max, Math.max(min, s.zoom * n.far / s.far)) * 1e4) / 1e4, ...(s.turning == null ? {} : { rot: wrap(near90(s.rot + by - s.turning)) }) });
  };
  const up = (e: PointerEvent) => { points.current.delete(e.pointerId); if (points.current.size < 2) start.current = null; };   // the last finger does nothing until it is lifted too
  return <div className={`cp-live ${design ? 'edit' : ''}`} onPointerDownCapture={down} onPointerMoveCapture={move} onPointerUpCapture={up} onPointerCancelCapture={up}>{children}</div>;
}

/** How to move the design with the hand, under the preview. */
export function HandHint({ box = false }: { box?: boolean | 'bag' }) {
  const { t } = useLang();
  return <p className="cp-hint"><span className="touch"><Hand size={15} aria-hidden />{t('Drag the design to move it. Use two fingers to resize and turn it.', 'اسحب التصميم لتحريكه، وبإصبعين تكبّره وتدوّره.')}</span><span className="mouse"><Move size={15} aria-hidden />{box === 'bag' ? t('Drag the design to move it, or drag the bag to turn it.', 'اسحب التصميم لتحريكه، أو اسحب الكيس لتدويره.') : box ? t('Drag the design to move it, or drag the box to turn it.', 'اسحب التصميم لتحريكه، أو اسحب العلبة لتدويرها.') : t('Drag the design to move it.', 'اسحب التصميم لتحريكه.')}</span></p>;
}

export type Tool = { id: string; label: string; icon: ReactNode; body: ReactNode };
/** The settings, right under the preview: one at a time on a phone, side by side on a wide screen. */
export function Tools({ tools }: { tools: (Tool | false | null | undefined)[] }) {
  const { t } = useLang(), list = tools.filter((x): x is Tool => !!x), [on, setOn] = useState(''), now = list.some(x => x.id === on) ? on : list[0]?.id;
  return (
    <div className="st-tools">
      <div className="st-tabs" role="group" aria-label={t('Settings', 'الإعدادات')}>{list.map(x => <button key={x.id} type="button" className={now === x.id ? 'on' : ''} aria-pressed={now === x.id} onClick={() => setOn(x.id)}>{x.icon}<span>{x.label}</span></button>)}</div>
      {list.map(x => <section key={x.id} className={`st-panel p-${x.id} ${now === x.id ? 'on' : ''}`} aria-label={x.label}>{x.body}</section>)}
    </div>);
}
