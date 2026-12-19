import { useCallback, useEffect, useState } from 'react';
import { Bell, BellOff, BellRing, Check, Share, SquarePlus } from 'lucide-react';
import { api, ApiError, connected } from '../shared/api';
import { useLang } from '../shared/i18n';
import { Modal, useAdmin } from './ui';

/**
 * Order alerts on this device (Web Push). iPhone and iPad need iOS 16.4+ and the back office opened from the Home Screen;
 * Android, Mac and Windows browsers work in the browser too. The server only keeps the browser's push address and keys.
 */
export type PushState = 'loading' | 'unsupported' | 'install' | 'denied' | 'off' | 'on';

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const keyBytes = (b64u: string) => { const s = atob(b64u.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64u.length % 4)) % 4)); return Uint8Array.from(s, ch => ch.charCodeAt(0)); };

let registration: Promise<ServiceWorkerRegistration | null> | null = null;
/** Registers the back-office service worker once per page load (live site only). */
export function registerAdminWorker() {
  if (!connected || !('serviceWorker' in navigator)) return Promise.resolve(null);
  registration ??= navigator.serviceWorker.register('./admin-sw.js', { scope: './' }).catch(() => null);
  return registration;
}

/** Signing out stops alerts on this device: the next person on it must not get the previous person's alerts. */
export async function dropPushOnThisDevice() {
  try {
    const reg = await registerAdminWorker();
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return;
    await api.post('/staff/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => undefined);
    await sub.unsubscribe();
  } catch { /* nothing to undo */ }
}

export function usePush() {
  const [state, setState] = useState<PushState>('loading');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const refresh = useCallback(async () => {
    if (!connected) return setState('unsupported');
    if (!supported()) return setState(isIos() && !standalone() ? 'install' : 'unsupported');
    if (Notification.permission === 'denied') return setState('denied');
    const reg = await registerAdminWorker();
    const sub = await reg?.pushManager.getSubscription();
    if (sub && Notification.permission === 'granted') {
      setState('on');
      api.post('/staff/push/subscribe', sub.toJSON()).catch(() => undefined);   // keeps the server in step (e.g. another staff member signed in here)
    } else setState('off');
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  const enable = async () => {
    setBusy(true); setErr('');
    try {
      const perm = await Notification.requestPermission();    // must run from the tap itself on iPhone
      if (perm !== 'granted') { setState(perm === 'denied' ? 'denied' : 'off'); return; }
      const { publicKey } = await api.get<{ publicKey: string | null }>('/staff/push/key');
      if (!publicKey) throw new Error('Alerts are not set up on the server');
      const reg = await registerAdminWorker();
      if (!reg) throw new Error('This browser blocked the alert service');
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
      await api.post('/staff/push/subscribe', sub.toJSON());
      setState('on');
      await api.post('/staff/push/test', {}).catch(() => undefined);
    } catch (e) { setErr(e instanceof ApiError || e instanceof Error ? e.message : 'Could not turn alerts on'); }
    finally { setBusy(false); }
  };
  const disable = async () => { setBusy(true); await dropPushOnThisDevice(); setBusy(false); setState('off'); };
  const test = async () => { setBusy(true); setErr(''); try { const r = await api.post<{ sent: number }>('/staff/push/test', {}); if (!r.sent) setErr('No device received it. Turn alerts off and on again.'); } catch (e) { setErr(e instanceof ApiError ? e.message : 'Could not send'); } setBusy(false); };
  return { state, busy, err, enable, disable, test };
}

/** The panel behind the bell: turn alerts on for this device, test them, or see how to add the back office to the Home Screen. */
export function AlertsPanel({ open, onClose, push }: { open: boolean; onClose: () => void; push: ReturnType<typeof usePush> }) {
  const { t } = useLang();
  const { can } = useAdmin();
  const { state, busy, err, enable, disable, test } = push;
  return (
    <Modal open={open} onClose={onClose} title={t('Order alerts on this device', 'تنبيهات الطلبات على هذا الجهاز')}>
      <div className="alerts">
        <p className="muted">{can('revenue')
          ? t('A notification for every new paid order, with the products, amount and customer name.', 'إشعار لكل طلب جديد مدفوع، فيه المنتجات والمبلغ واسم العميل.')
          : t('A notification for every new paid order, with the products and customer name.', 'إشعار لكل طلب جديد مدفوع، فيه المنتجات واسم العميل.')}</p>
        {state === 'on' && <>
          <p className="ok-line"><Check size={16} />{t('Alerts are on for this device.', 'التنبيهات مفعّلة على هذا الجهاز.')}</p>
          <div className="btns"><button type="button" className="btn primary" disabled={busy} onClick={() => { void test(); }}><BellRing size={16} />{t('Send a test alert', 'إرسال تنبيه تجريبي')}</button>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => { void disable(); }}><BellOff size={16} />{t('Turn off', 'إيقاف')}</button></div>
        </>}
        {state === 'off' && <button type="button" className="btn primary block" disabled={busy} onClick={() => { void enable(); }}><Bell size={16} />{busy ? t('Turning on…', 'جارٍ التفعيل…') : t('Turn on order alerts', 'فعّل تنبيهات الطلبات')}</button>}
        {state === 'install' && (
          <ol className="install-steps">
            <li><Share size={18} /><span>{t('In Safari, tap Share at the bottom of the screen.', 'في Safari اضغطي زر المشاركة أسفل الشاشة.')}</span></li>
            <li><SquarePlus size={18} /><span>{t('Choose “Add to Home Screen”, then Add.', 'اختاري «إضافة إلى الشاشة الرئيسية» ثم «إضافة».')}</span></li>
            <li><Bell size={18} /><span>{t('Open Prime Admin from the Home Screen, sign in, and tap the bell again.', 'افتحي Prime Admin من الشاشة الرئيسية، سجّلي الدخول، واضغطي الجرس مرة أخرى.')}</span></li>
          </ol>
        )}
        {state === 'denied' && <p className="warn-t small">{t('Notifications are blocked for this site. Allow them in the phone or browser settings (Notifications › Prime Admin), then come back.', 'الإشعارات محظورة لهذا الموقع. اسمحي بها من إعدادات الجهاز أو المتصفح (الإشعارات › Prime Admin) ثم ارجعي هنا.')}</p>}
        {state === 'unsupported' && <p className="muted small">{t('This browser cannot receive alerts. On iPhone use Safari with iOS 16.4 or later; on Android use Chrome.', 'هذا المتصفح لا يستقبل التنبيهات. على الآيفون استخدمي Safari بإصدار iOS 16.4 أو أحدث، وعلى أندرويد استخدمي Chrome.')}</p>}
        {err && <p className="field-err small" role="alert">{err}</p>}
        <p className="xs muted">{t('Each person turns alerts on for their own phone. Signing out turns them off on that phone.', 'كل شخص يفعّل التنبيهات على جواله. تسجيل الخروج يوقفها على ذلك الجهاز.')}</p>
      </div>
    </Modal>
  );
}
