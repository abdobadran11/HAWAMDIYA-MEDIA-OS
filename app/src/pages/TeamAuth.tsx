import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { KeyRound, MailCheck, UserPlus } from 'lucide-react';
import { useApp } from '@/app/context';
import { useHome } from '@/app/units';
import { UNITS } from '@/core/units';
import type { SignInResult } from '@/data/stable';
import type { Team } from '@/data/team';
import { Button, Card, Field, Input, Select } from '@/ui/kit';

type View = 'login' | 'signup' | 'reset' | 'mfa' | 'unit';
const WAITING = 'استلمنا طلبك. تراجعه الإدارة، ولن تستطيع الدخول قبل اعتماده.';
/** Sign-in portal of the shared version: real accounts, checked by the server. */
export function TeamLogin({ team, initial = 'login' }: { team: Team; initial?: View }) {
  const { me, runAsync } = useApp(); const home = useHome();
  const [view, setView] = useState<View>(initial); const [busy, setBusy] = useState(false); const [note, setNote] = useState('');
  const [f, setF] = useState({ name: '', login: '', password: '', unit: '' }); const [code, setCode] = useState('');
  const [mfa, setMfa] = useState<{ userId: string; factorId: string; qr?: string; secret?: string } | null>(null);
  const proceed = async (r: SignInResult) => {
    if (!r.ok && r.needsUnit) { setView('unit'); return; }
    if (!r.ok) throw new Error(r.error);
    if (!r.needsMfa) return;
    if (r.needsEnroll) { const e = await team.enroll(); setMfa({ userId: r.userId!, ...e }); } else setMfa({ userId: r.userId!, factorId: r.factorId! });
    setView('mfa');
  };
  useEffect(() => { const r = team.arrival; team.arrival = null; if (r) void proceed(r).catch((e: Error) => setNote(e.message)); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  if (team.recovering) return <Shell><NewPassword team={team} done={() => { setView('login'); setNote('تغيّرت كلمة المرور. سجّل الدخول بها.'); }} /></Shell>;
  if (me) return <Navigate to={home} replace />;
  const go = (fn: () => Promise<unknown>) => async (e: React.FormEvent) => { e.preventDefault(); if (busy) return; setBusy(true); setNote(''); await runAsync(fn); setBusy(false); };
  const show = (v: View) => () => { setView(v); setNote(''); };
  const login = (label: string, type: string) => <Field label={label}>{(id) => <Input id={id} type={type} autoComplete="username" dir="ltr" required value={f.login} onChange={(e) => setF({ ...f, login: e.target.value })} />}</Field>;
  const email = login('البريد الإلكتروني', 'email');
  const contact = team.methods.phone ? login('رقم الموبايل أو البريد الإلكتروني', 'text') : email;
  const unit = <Field label="الأمانة">{(id) => <Select id={id} required value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })}><option value="">اختر أمانتك</option>{UNITS.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>}</Field>;
  const google = team.methods.google && <><Button type="button" variant="ghost" className="w-full" disabled={busy} onClick={() => void runAsync(() => team.signInWithGoogle())}><GoogleMark /> المتابعة بحساب Google</Button><p className="text-center text-xs text-muted">أو</p></>;

  const signIn = go(async () => {
    await proceed(await team.signIn(f.login, f.password));
  });
  return (
    <Shell>
      {note && <p role="status" className="text-sm leading-7 text-gold-300 mb-3">{note}</p>}
      {view === 'login' && <form className="space-y-3" onSubmit={signIn}>
        <h1 className="text-2xl font-black gold-text">بوابة الفريق</h1>{google}{contact}
        <Field label="كلمة المرور">{(id) => <Input id={id} type="password" autoComplete="current-password" dir="ltr" required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />}</Field>
        <Button type="submit" className="w-full" disabled={busy}><KeyRound size={16} /> {busy ? 'جارٍ الدخول…' : 'دخول'}</Button>
        <div className="flex justify-between text-sm"><button type="button" className="link" onClick={show('reset')}>نسيت كلمة المرور؟</button><button type="button" className="link" onClick={show('signup')}>تسجيل عضو جديد</button></div>
      </form>}
      {view === 'signup' && <form className="space-y-3" onSubmit={go(async () => { await team.signUp(f); setF({ ...f, password: '' }); setView('login'); setNote(f.login.includes('@') ? 'استلمنا طلبك. إذا وصلتك رسالة تأكيد على بريدك فافتحها أولًا. بعدها تراجع الإدارة طلبك، ولن تستطيع الدخول قبل اعتماده.' : WAITING); })}>
        <h1 className="text-2xl font-black gold-text">تسجيل عضو جديد</h1>{google}
        <Field label="الاسم الكامل">{(id) => <Input id={id} autoComplete="name" required minLength={3} maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />}</Field>
        {unit}{contact}
        <Field label="كلمة المرور" hint="10 أحرف على الأقل">{(id) => <Input id={id} type="password" autoComplete="new-password" dir="ltr" required minLength={10} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />}</Field>
        <p className="text-xs text-muted">لا تختار دورك بنفسك: تحدده الإدارة عند اعتماد حسابك.</p>
        <Button type="submit" className="w-full" disabled={busy}><UserPlus size={16} /> {busy ? 'جارٍ الإرسال…' : 'إرسال الطلب'}</Button>
        <button type="button" className="link text-sm" onClick={show('login')}>لدي حساب</button>
      </form>}
      {view === 'reset' && <form className="space-y-3" onSubmit={go(async () => { await team.requestReset(f.login); setView('login'); setNote('إذا كان البريد مسجلًا فستصله رسالة بها رابط. افتح الرابط من هذا المتصفح نفسه.'); })}>
        <h1 className="text-2xl font-black gold-text">استعادة كلمة المرور</h1>{email}
        {team.methods.phone && <p className="text-xs text-muted">سجلت برقم موبايل؟ تواصل مع إدارة الموقع.</p>}
        <Button type="submit" className="w-full" disabled={busy}>إرسال رابط الاستعادة</Button>
        <button type="button" className="link text-sm" onClick={show('login')}>رجوع</button>
      </form>}
      {view === 'unit' && <form className="space-y-3" onSubmit={go(async () => { await team.chooseUnit(f.unit); setView('login'); setNote(WAITING); })}>
        <h1 className="text-2xl font-black gold-text">اختر أمانتك</h1><p className="text-sm leading-7">خطوة أخيرة قبل إرسال طلبك إلى الإدارة.</p>{unit}
        <Button type="submit" className="w-full" disabled={busy}>إرسال الطلب</Button>
      </form>}
      {view === 'mfa' && mfa && <form className="space-y-3" onSubmit={go(async () => { const r = await team.verify(mfa.userId, mfa.factorId, code); if (!r.ok) { setCode(''); throw new Error(r.error); } })}>
        <h1 className="text-2xl font-black gold-text">التحقق بخطوتين</h1>
        {mfa.qr ? <><p className="text-sm leading-7">حسابات القيادة تتطلب تطبيق مصادقة. امسح الرمز بتطبيق مثل Google Authenticator، ثم اكتب الرقم الظاهر.</p>
          <img src={mfa.qr} alt="رمز إضافة الحساب إلى تطبيق المصادقة" width={180} height={180} className="bg-white rounded-lg p-2 mx-auto" />
          <p className="text-xs text-muted">أو أدخل المفتاح يدويًا: <code dir="ltr" className="break-all">{mfa.secret}</code></p></> : <p className="text-sm">اكتب الرقم الظاهر في تطبيق المصادقة.</p>}
        <Field label="رمز التحقق">{(id) => <Input id={id} inputMode="numeric" autoComplete="one-time-code" maxLength={6} dir="ltr" required value={code} onChange={(e) => setCode(e.target.value)} />}</Field>
        <Button type="submit" className="w-full" disabled={busy}>تحقق</Button>
      </form>}
    </Shell>
  );
}
/** Where an invitation link lands. Signing in with the invited address opens the account; the link alone reveals and grants nothing. */
export function TeamInvite({ team }: { team: Team }) {
  const { me, runAsync } = useApp(); const home = useHome(); const { id = '' } = useParams(); const valid = /^[0-9a-f-]{36}$/.test(id);
  useEffect(() => { if (valid && !me) team.holdInvite(id); }, [id, me, team, valid]);
  if (me) return <Navigate to={home} replace />;
  return <Shell>{valid ? <div className="space-y-3">
    <h1 className="text-2xl font-black gold-text">دعوة للانضمام إلى الفريق</h1>
    <p className="text-sm leading-7">ادخل بنفس البريد الذي دُعيت به، وسيُفتح حسابك بدوره مباشرة.</p>
    {team.methods.google && <Button type="button" className="w-full" onClick={() => void runAsync(() => team.signInWithGoogle())}><GoogleMark /> المتابعة بحساب Google</Button>}
    <Link className="btn btn-ghost w-full" to="/login"><MailCheck size={16} /> الدخول بالبريد وكلمة المرور</Link>
  </div> : <><h1 className="text-xl font-black gold-text mb-2">الرابط غير صحيح</h1><p className="text-sm">اطلب رابطًا جديدًا ممن دعاك.</p></>}</Shell>;
}
const Shell = ({ children }: { children: React.ReactNode }) => <div className="max-w-md mx-auto px-4 py-10"><Card><img src="brand/emblem.jpg" alt="" width={72} height={72} className="rounded-full ring-2 ring-gold/60 mb-3" />{children}<p className="text-xs text-muted mt-4">للأعضاء المصرّح لهم فقط.</p></Card></div>;

function NewPassword({ team, done }: { team: Team; done: () => void }) {
  const { runAsync } = useApp(); const [pw, setPw] = useState('');
  return <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (await runAsync(() => team.setPassword(pw))) done(); }}>
    <h1 className="text-2xl font-black gold-text">كلمة مرور جديدة</h1>
    <Field label="كلمة المرور الجديدة" hint="10 أحرف على الأقل. ستُنهى كل جلساتك المفتوحة.">{(id) => <Input id={id} type="password" autoComplete="new-password" dir="ltr" required minLength={10} value={pw} onChange={(e) => setPw(e.target.value)} />}</Field>
    <Button type="submit" className="w-full">حفظ</Button>
  </form>;
}
const GoogleMark = () => <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true"><path fill="#4285F4" d="M46 24.5c0-1.6-.1-3.1-.4-4.5H24v8.6h12.4a10.6 10.6 0 0 1-4.6 7v5.8h7.4c4.3-4 6.8-9.9 6.8-16.900z" /><path fill="#34A853" d="M24 47c6.2 0 11.4-2 15.2-5.600l-7.4-5.800c-2 1.4-4.7 2.2-7.8 2.2-6 0-11-4-12.9-9.500H3.500v6A23 23 0 0 0 24 47z" /><path fill="#FBBC05" d="M11.1 28.300a13.8 13.8 0 0 1 0-8.600v-6H3.500a23 23 0 0 0 0 20.600z" /><path fill="#EA4335" d="M24 10.200c3.4 0 6.4 1.2 8.8 3.400l6.5-6.500A23 23 0 0 0 3.5 13.700l7.6 6C13 14.2 18 10.2 24 10.200z" /></svg>;

/** A recovery link and Google both open the site root; take the person to the form they were on. */
export function RecoveryRedirect() {
  const { team } = useApp(); const nav = useNavigate(); const on = !!team?.recovering || !!team?.arrival;
  useEffect(() => { if (on) nav('/login'); }, [on, nav]);
  return null;
}
