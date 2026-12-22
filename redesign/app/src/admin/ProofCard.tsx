import { useCallback, useEffect, useState } from 'react';
import { FileUp } from 'lucide-react';
import { api, ApiError } from '../shared/api';
import { useDate, useLang } from '../shared/i18n';
import { Card, Pill, useAdmin } from './ui';

type Proof = { version: number; status: 'sent' | 'approved' | 'changes'; comment: string | null; sentAt: string; decidedAt: string | null; name: string };

/** Send a proof to the customer's order page and see their answer. Printing is held while a proof waits for it. */
export default function ProofCard({ orderId, canSend, onChange }: { orderId: number; canSend: boolean; onChange: () => void }) {
  const { t } = useLang();
  const date = useDate();
  const { notify } = useAdmin();
  const [list, setList] = useState<Proof[] | null>(null);
  const [pct, setPct] = useState<number | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => api.get<{ proofs: Proof[] }>(`/staff/orders/${orderId}/proofs`).then(r => setList(r.proofs)).catch(() => setList([])), [orderId]);
  useEffect(() => { void load(); }, [load]);
  const last = list?.[0];
  const send = async (f: File) => {
    setErr(''); setPct(0);
    try {
      const plan = await api.post<{ key: string; upload: { url: string; headers: Record<string, string> } }>(`/staff/orders/${orderId}/proof/prepare`, { fileName: f.name, size: f.size, contentType: f.type || 'application/octet-stream' });
      await new Promise<void>((ok, no) => {
        const x = new XMLHttpRequest(); x.open('PUT', plan.upload.url);
        for (const [k, v] of Object.entries(plan.upload.headers)) x.setRequestHeader(k, v);
        x.upload.onprogress = e => { if (e.lengthComputable) setPct(Math.min(99, Math.floor((e.loaded / e.total) * 100))); };
        x.onload = () => (x.status >= 200 && x.status < 300 ? ok() : no(new Error(t('The upload was refused. Try again.', 'رُفض الرفع. حاول مرة أخرى.'))));
        x.onerror = () => no(new Error(t('The upload stopped. Check the connection and try again.', 'توقف الرفع. تأكد من الاتصال وحاول مرة أخرى.')));
        x.send(f);
      });
      await api.post(`/staff/orders/${orderId}/proof`, { storageKey: plan.key });
      await load(); onChange();
      notify(t('Proof sent. The customer got an email with the link.', 'أُرسلت البروفة، ووصل العميل إيميل بالرابط.'));
    } catch (e) { setErr(e instanceof ApiError || e instanceof Error ? e.message : t('Could not send the proof.', 'تعذّر إرسال البروفة.')); }
    finally { setPct(null); }
  };
  if (!list || (!last && !canSend)) return null;
  return (
    <Card title={t('Proof for the customer', 'بروفة للعميل')} action={last && <Pill tone={last.status === 'approved' ? 'ok' : last.status === 'changes' ? 'warn' : 'info'}>{last.status === 'approved' ? t('Approved', 'معتمدة') : last.status === 'changes' ? t('Change asked', 'طلب تعديلاً') : t('Waiting for the customer', 'بانتظار العميل')}</Pill>}>
      {last ? <div className="prf">
        <img src={`/staff/orders/${orderId}/proof/image?v=${last.version}`} alt={t('The proof sent', 'البروفة المرسلة')} />
        <div><b><bdi>{last.name}</bdi></b><p className="muted small">{t(`Version ${last.version}`, `النسخة ${last.version}`)} · {date(last.decidedAt ?? last.sentAt, true)}</p>
          {last.comment && <p className="banner warn"><bdi>{last.comment}</bdi></p>}
          {last.status === 'sent' && <p className="muted small">{t('Printing waits until the customer approves it.', 'تنتظر الطباعة موافقة العميل.')}</p>}</div>
      </div> : <p className="muted small">{t('The customer sees it on their order page and approves it or asks for a change. PDF or picture.', 'تظهر للعميل في صفحة الطلب فيعتمدها أو يطلب تعديلاً. ملف PDF أو صورة.')}</p>}
      {canSend && <label className={`btn ghost ${pct !== null ? 'disabled' : ''}`} style={{ marginTop: 12 }}><FileUp size={16} />{pct !== null ? t(`Uploading… ${pct}%`, `جارٍ الرفع… ${pct}%`) : last ? t('Send a new proof', 'أرسل بروفة جديدة') : t('Send a proof', 'أرسل بروفة')}
        <input type="file" hidden accept=".pdf,.png,.jpg,.jpeg,.webp" disabled={pct !== null} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void send(f); }} /></label>}
      {err && <p className="small bad-t" role="alert">{err}</p>}
    </Card>
  );
}
