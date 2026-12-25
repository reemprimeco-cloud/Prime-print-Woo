import NumberInput from '../shared/NumberInput';
import { useEffect, useState } from 'react';
import { Check, FileUp } from 'lucide-react';
import { api, ApiError, connected } from '../shared/api';
import { useLang } from '../shared/i18n';
import type { Product } from '../shared/data';
import { Card, Field } from './ui';

type Digital = NonNullable<Product['digital']>;
const BASE: Digital = { downloadLimit: 5, expiryDays: 30 };

/** The file behind a digital product. It is uploaded as soon as it is chosen, straight to private storage; paid orders that were waiting for it are emailed at once. */
export default function DigitalFile({ id, digital, onChange, name }: { id: number | null; digital?: Digital; onChange: (d: Digital) => void; /** shown in the title where the page is not the product's own */ name?: string }) {
  const { t } = useLang();
  const d = { ...BASE, ...digital };
  const [pct, setPct] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saved, setSaved] = useState<{ file: string | null; size: number | null } | null>(null);
  useEffect(() => {
    if (!connected || id === null) return;
    api.get<{ products: { id: number; fileName: string | null; size: number | null; hasFile: boolean; downloadLimit: number; expiryDays: number }[] }>('/staff/digital-products').then(r => {
      const p = r.products.find(x => Number(x.id) === Number(id)); if (!p) return;
      setSaved({ file: p.hasFile ? p.fileName : null, size: p.size }); onChange({ ...d, downloadLimit: p.downloadLimit, expiryDays: p.expiryDays, ...(p.fileName ? { fileName: p.fileName } : {}) });
    }).catch(() => undefined);
  }, [id]);   // eslint-disable-line react-hooks/exhaustive-deps

  const upload = async (f: File) => {
    if (id === null) return;
    setMsg(null); setPct(0);
    try {
      const plan = await api.post<{ key: string; upload: { url: string; headers: Record<string, string> } }>(`/staff/products/${id}/digital-file/prepare`, { fileName: f.name, size: f.size, contentType: f.type || 'application/octet-stream' });
      await new Promise<void>((resolve, reject) => {
        const x = new XMLHttpRequest(); x.open('PUT', plan.upload.url);
        for (const [k, v] of Object.entries(plan.upload.headers)) x.setRequestHeader(k, v);
        x.upload.onprogress = e => { if (e.lengthComputable) setPct(Math.min(99, Math.floor((e.loaded / e.total) * 100))); };
        x.onload = () => (x.status >= 200 && x.status < 300 ? resolve() : reject(new Error(x.status === 413 ? t('The file is too large: 200 MB at most.', 'الملف كبير: الحد 200 ميغابايت.') : t('The upload was refused. Try again.', 'رُفض الرفع. حاول مرة أخرى.'))));
        x.onerror = () => reject(new Error(t('The upload stopped. Check the connection and try again.', 'توقف الرفع. تأكد من الاتصال وحاول مرة أخرى.')));
        x.send(f);
      });
      const r = await api.post<{ fileName: string; size: number; released: number }>(`/staff/products/${id}/digital-file/commit`, { key: plan.key, fileName: f.name });
      setSaved({ file: r.fileName, size: r.size }); onChange({ ...d, fileName: r.fileName });
      setMsg({ ok: true, text: r.released ? t(`File saved, and sent to ${r.released} customer(s) who were waiting for it.`, `حُفظ الملف وأُرسل إلى ${r.released} من العملاء الذين كانوا بانتظاره.`) : t('File saved. Customers get it right after payment.', 'حُفظ الملف، ويصل للعملاء فور الدفع.') });
    } catch (e) { setMsg({ ok: false, text: e instanceof ApiError || e instanceof Error ? e.message : t('Could not upload the file.', 'تعذّر رفع الملف.') }); }
    finally { setPct(null); }
  };
  const limits = (patch: Partial<Digital>) => {
    const n = { ...d, ...patch }; onChange(n);
    if (connected && id !== null) void api.post(`/staff/products/${id}/digital-settings`, { downloadLimit: Math.min(50, n.downloadLimit), expiryDays: Math.min(365, n.expiryDays) }).catch(e => setMsg({ ok: false, text: e instanceof ApiError ? e.message : t('Could not save.', 'تعذّر الحفظ.') }));
  };
  return (
    <Card title={name ? `${t('Digital file', 'الملف الرقمي')} · ${name}` : t('Digital file', 'الملف الرقمي')}>
      {id === null ? <p className="muted small">{t('Save the product first, then open it again to upload its file.', 'احفظ المنتج أولاً، ثم افتحه من جديد لرفع الملف.')}</p> : <>
        <div className="form">
          <Field label={t('File the customer downloads', 'الملف الذي يحمّله العميل')} wide>
            <label className={`btn ghost ${pct !== null ? 'disabled' : ''}`}>{saved?.file ? <Check size={16} /> : <FileUp size={16} />}<bdi>{pct !== null ? t(`Uploading… ${pct}%`, `جارٍ الرفع… ${pct}%`) : saved?.file ? `${saved.file}${saved.size ? ` · ${(saved.size / 1048576).toFixed(1)} MB` : ''}` : t('Upload the file', 'ارفع الملف')}</bdi>
              <input type="file" hidden disabled={pct !== null} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f); }} /></label>
          </Field>
          <Field label={t('Downloads allowed', 'عدد مرات التحميل')}><NumberInput className="inp num" min={1} max={50} value={d.downloadLimit} onChange={e => limits({ downloadLimit: Math.max(1, Math.round(+e.target.value) || 1) })} /></Field>
          <Field label={t('Link valid for (days)', 'صلاحية الرابط (أيام)')}><NumberInput className="inp num" min={1} max={365} value={d.expiryDays} onChange={e => limits({ expiryDays: Math.max(1, Math.round(+e.target.value) || 1) })} /></Field>
        </div>
        {msg && <p className={`small ${msg.ok ? 'ok-t' : 'bad-t'}`} role={msg.ok ? 'status' : 'alert'}>{msg.text}</p>}
        {connected && saved && !saved.file && !msg && <p className="small warn-t">{t('No file yet: a paid order waits in Received until you upload it, then the customer is emailed.', 'لا يوجد ملف بعد: يبقى الطلب المدفوع في «تم الاستلام» حتى ترفعه، ثم يُرسل للعميل.')}</p>}
        <p className="muted xs">{t('Right after payment the order is completed and the customer gets the link and a copy by email (copies up to 15 MB). Saved as soon as you choose the file.', 'فور الدفع يكتمل الطلب ويصل العميل الرابط ونسخة بالإيميل (النسخ حتى 15 ميغابايت). يُحفظ الملف فور اختياره.')}</p>
      </>}
    </Card>
  );
}

/** On an order: the file of every digital product in it, so it can be uploaded without leaving the order. */
export function OrderDigitalFiles({ productIds }: { productIds: number[] }) {
  const { tx } = useLang();
  const [list, setList] = useState<{ id: number; name: { en: string; ar: string } }[]>([]);
  const key = [...new Set(productIds)].join();
  useEffect(() => {
    if (!connected) return;
    let on = true;
    const ids = key.split(',').map(Number);
    api.get<{ products: { id: number; name: { en: string; ar: string } }[] }>('/staff/digital-products').then(r => { if (on) setList(r.products.filter(p => ids.includes(Number(p.id)))); }).catch(() => undefined);
    return () => { on = false; };
  }, [key]);
  return <>{list.map(p => <DigitalFile key={p.id} id={Number(p.id)} name={tx(p.name)} onChange={() => undefined} />)}</>;
}
