import { useCallback, useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, UserPlus } from 'lucide-react';
import { useLang } from '../../shared/i18n';
import { api, ApiError } from '../../shared/api';
import { Card, Field, Modal, PageHead, Pill, useAdmin } from '../ui';
import { ClientLogosCard } from '../ClientLogos';

type Member = { self?: boolean; id: number; email: string; name: string; role: 'owner' | 'employee'; active: boolean };
const MIN = 12;

/** Real account settings: change your own password; the owner adds staff and switches them off. */
export function LiveSettingsPage() {
  const { t } = useLang();
  const { notify, role, staffName, can } = useAdmin();
  const [team, setTeam] = useState<Member[]>([]);
  const [cur, setCur] = useState(''), [next, setNext] = useState(''), [show, setShow] = useState(false), [busy, setBusy] = useState(false);
  const [add, setAdd] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', role: 'employee' as Member['role'], password: '' });
  const [reset, setReset] = useState<Member | null>(null), [resetPw, setResetPw] = useState('');
  const msg = (e: unknown, fallback: string) => notify(e instanceof ApiError ? e.message : fallback);

  const load = useCallback(async () => { if (role !== 'owner') return; try { setTeam((await api.get<{ team: Member[] }>('/staff/team')).team); } catch { /* shown empty */ } }, [role]);
  useEffect(() => { void load(); }, [load]);

  const changePassword = async () => {
    setBusy(true);
    try { await api.post('/staff/password', { current: cur, next }); setCur(''); setNext(''); notify(t('Password changed. Other devices were signed out.', 'تم تغيير كلمة المرور وتسجيل الخروج من الأجهزة الأخرى.')); }
    catch (e) { msg(e, t('Could not change the password', 'تعذّر تغيير كلمة المرور')); }
    setBusy(false);
  };
  const [toDelete, setToDelete] = useState<Member | null>(null);
  const remove = async (m: Member) => { setToDelete(null); try { await api.del(`/staff/team/${m.id}`); notify(t('Account deleted.', 'تم حذف الحساب.')); await load(); } catch (e) { msg(e, t('Could not delete', 'تعذّر الحذف')); } };
  const update = async (id: number, body: object, ok: string) => { try { await api.post(`/staff/team/${id}`, body); notify(ok); await load(); } catch (e) { msg(e, t('Could not save', 'تعذّر الحفظ')); } };
  const create = async () => {
    try { await api.post('/staff/team', form); setAdd(false); setForm({ name: '', email: '', role: 'employee', password: '' }); notify(t('Account created. Give them the password in person.', 'تم إنشاء الحساب. أعطه كلمة المرور مباشرة.')); await load(); }
    catch (e) { msg(e, t('Could not create the account', 'تعذّر إنشاء الحساب')); }
  };
  const gen = () => { const a = new Uint8Array(12); crypto.getRandomValues(a); return Array.from(a, x => 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'[x % 55]).join(''); };

  return (
    <>
      <PageHead title={t('Settings', 'الإعدادات')} sub={t(`Signed in as ${staffName}.`, `مسجّلة الدخول باسم ${staffName}.`)} />
      {can('products.edit') && <ClientLogosCard />}
      <Card title={t('Change my password', 'تغيير كلمة المرور')}>
        <div className="form one" style={{ maxWidth: 420 }}>
          <Field label={t('Current password', 'كلمة المرور الحالية')}><input className="inp" type="password" autoComplete="current-password" value={cur} onChange={e => setCur(e.target.value)} /></Field>
          <Field label={t(`New password (at least ${MIN} characters)`, `كلمة المرور الجديدة (${MIN} حرفاً على الأقل)`)}>
            <div className="inp-wrap"><input className="inp" dir="ltr" type={show ? 'text' : 'password'} autoComplete="new-password" value={next} onChange={e => setNext(e.target.value)} />
              <button type="button" className="ibtn" onClick={() => setShow(s => !s)} aria-label={t('Show or hide', 'إظهار أو إخفاء')}>{show ? <EyeOff size={15} /> : <Eye size={15} />}</button></div>
          </Field>
          <div className="btns"><button type="button" className="btn primary" disabled={busy || !cur || next.length < MIN} onClick={changePassword}><KeyRound size={15} />{t('Change password', 'تغيير')}</button></div>
        </div>
      </Card>

      {role === 'owner' && (
        <Card title={t('Team', 'الفريق')} action={<button type="button" className="btn primary sm" onClick={() => { setForm(f => ({ ...f, password: gen() })); setAdd(true); }}><UserPlus size={15} />{t('Add person', 'إضافة موظف')}</button>}>
          <ul className="team-list">
            {team.map(m => (
              <li key={m.id} className={m.active ? '' : 'off'}>
                <div className="team-who"><b>{m.name}</b>{m.self && <Pill tone="muted">{t('You', 'أنت')}</Pill>}{!m.active && <Pill tone="muted">{t('Off', 'موقوف')}</Pill>}
                  <span className="muted small" dir="ltr">{m.email}</span><span className="xs muted">{m.role === 'owner' ? t('Owner', 'مالكة') : t('Employee', 'موظف')}</span></div>
                <div className="btns">
                  <button type="button" className="btn ghost sm" onClick={() => { setReset(m); setResetPw(gen()); }}>{t('New password', 'كلمة مرور جديدة')}</button>
                  {!m.self && <button type="button" className="btn ghost sm" onClick={() => update(m.id, { active: !m.active }, m.active ? t('Account switched off and signed out.', 'تم إيقاف الحساب.') : t('Account switched on.', 'تم تفعيل الحساب.'))}>{m.active ? t('Switch off', 'إيقاف') : t('Switch on', 'تفعيل')}</button>}
                  {!m.self && <button type="button" className="btn danger-ghost sm" onClick={() => setToDelete(m)}>{t('Delete', 'حذف')}</button>}
                </div>
              </li>))}
          </ul>
          <p className="xs muted">{t('Employees can see orders and move them one step forward. Only owners manage products, payments, integrations and the team. Before launch, replace the @test.local accounts with real ones and switch those off.', 'الموظف يرى الطلبات وينقلها خطوة للأمام. المالك فقط يدير المنتجات والمدفوعات والربط والفريق. قبل الإطلاق أنشئ حسابات حقيقية وأوقف حسابات @test.local.')}</p>
        </Card>
      )}

      <Modal open={!!toDelete} onClose={() => setToDelete(null)} title={t('Delete this account?', 'حذف هذا الحساب؟')} footer={<><button type="button" className="btn ghost" onClick={() => setToDelete(null)}>{t('Keep', 'إبقاء')}</button><button type="button" className="btn danger" onClick={() => toDelete && remove(toDelete)}>{t('Delete', 'حذف')}</button></>}>
        {toDelete && <p>{toDelete.name} <span dir="ltr">({toDelete.email})</span>. {t('This cannot be undone. Their past actions stay in the order history without their name.', 'لا يمكن التراجع. تبقى أفعاله السابقة في سجل الطلبات دون اسمه.')}</p>}
      </Modal>
      <Modal open={add} onClose={() => setAdd(false)} title={t('Add person', 'إضافة موظف')} footer={<button type="button" className="btn primary" disabled={!form.name.trim() || !form.email.includes('@') || form.password.length < MIN} onClick={create}>{t('Create account', 'إنشاء الحساب')}</button>}>
        <div className="form one">
          <Field label={t('Name', 'الاسم')}><input className="inp" autoComplete="off" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} /></Field>
          <Field label={t('Email', 'البريد')}><input className="inp" dir="ltr" type="email" autoComplete="off" autoCapitalize="none" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value.toLowerCase() }))} /></Field>
          <Field label={t('Role', 'الصلاحية')}><div className="seg-sm">{(['employee', 'owner'] as const).map(r => <button key={r} type="button" className={form.role === r ? 'on' : ''} onClick={() => setForm(f => ({ ...f, role: r }))}>{r === 'owner' ? t('Owner', 'مالك') : t('Employee', 'موظف')}</button>)}</div></Field>
          <Field label={t(`Starting password (at least ${MIN} characters)`, `كلمة مرور مبدئية (${MIN} حرفاً على الأقل)`)}><div className="inp-wrap"><input className="inp" dir="ltr" value={form.password} onChange={e => setForm(f => ({ ...f, password: e.target.value }))} /><button type="button" className="btn ghost sm" onClick={() => setForm(f => ({ ...f, password: gen() }))}>{t('Generate', 'توليد')}</button></div></Field>
          {form.password.length < MIN && <p className="field-err" role="status">{t(`The password needs at least ${MIN} characters. Tap Generate.`, `كلمة المرور تحتاج ${MIN} حرفاً على الأقل. اضغط «توليد».`)}</p>}
          <p className="xs muted">{t('Give the password in person, never by chat. They can change it after signing in.', 'سلّم كلمة المرور مباشرة وليس عبر المحادثة. يمكنه تغييرها بعد الدخول.')}</p>
        </div>
      </Modal>
      <Modal open={!!reset} onClose={() => setReset(null)} title={reset ? `${t('New password for', 'كلمة مرور جديدة لـ')} ${reset.name}` : ''} footer={<button type="button" className="btn primary" disabled={resetPw.length < MIN} onClick={async () => { if (reset) { await update(reset.id, { password: resetPw }, t('Password reset. They were signed out.', 'تمت إعادة التعيين وتسجيل خروجه.')); setReset(null); } }}>{t('Set password', 'تعيين')}</button>}>
        <div className="form one"><Field label={t('Password', 'كلمة المرور')}><input className="inp" dir="ltr" value={resetPw} onChange={e => setResetPw(e.target.value)} /></Field>
          <p className="xs muted">{t('Shown once here. Give it in person.', 'تظهر هنا مرة واحدة. سلّمها مباشرة.')}</p></div>
      </Modal>
    </>
  );
}
