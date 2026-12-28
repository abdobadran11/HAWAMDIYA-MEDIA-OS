import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { KeyRound, UserPlus } from 'lucide-react';
import { useApp } from '@/app/context';
import { UNITS } from '@/core/units';
import type { Team } from '@/data/team';
import { Button, Card, Field, Input, Select } from '@/ui/kit';

type View = 'login' | 'signup' | 'reset' | 'mfa';
/** Sign-in portal of the shared version: real accounts, checked by the server. */
export function TeamLogin({ team, initial = 'login' }: { team: Team; initial?: View }) {
  const { me, runAsync } = useApp(); const nav = useNavigate();
  const [view, setView] = useState<View>(initial); const [busy, setBusy] = useState(false); const [note, setNote] = useState('');
  const [f, setF] = useState({ name: '', email: '', password: '', unit: '' }); const [code, setCode] = useState('');
  const [mfa, setMfa] = useState<{ userId: string; factorId: string; qr?: string; secret?: string } | null>(null);
  if (team.recovering) return <Shell><NewPassword team={team} done={() => { setView('login'); setNote('تغيّرت كلمة المرور. سجّل الدخول بها.'); }} /></Shell>;
  if (me) return <Navigate to="/app" replace />;
  const go = (fn: () => Promise<unknown>) => async (e: React.FormEvent) => { e.preventDefault(); if (busy) return; setBusy(true); setNote(''); await runAsync(fn); setBusy(false); };
  const show = (v: View) => () => { setView(v); setNote(''); };
  const email = <Field label="البريد الإلكتروني">{(id) => <Input id={id} type="email" autoComplete="username" dir="ltr" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />}</Field>;

  const signIn = go(async () => {
    const r = await team.signIn(f.email, f.password);
    if (!r.ok) throw new Error(r.error);
    if (!r.needsMfa) { nav('/app'); return; }
    if (r.needsEnroll) { const e = await team.enroll(); setMfa({ userId: r.userId!, ...e }); } else setMfa({ userId: r.userId!, factorId: r.factorId! });
    setView('mfa');
  });
  return (
    <Shell>
      {note && <p role="status" className="text-sm leading-7 text-gold-300 mb-3">{note}</p>}
      {view === 'login' && <form className="space-y-3" onSubmit={signIn}>
        <h1 className="text-2xl font-black gold-text">بوابة الفريق</h1>{email}
        <Field label="كلمة المرور">{(id) => <Input id={id} type="password" autoComplete="current-password" dir="ltr" required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />}</Field>
        <Button type="submit" className="w-full" disabled={busy}><KeyRound size={16} /> {busy ? 'جارٍ الدخول…' : 'دخول'}</Button>
        <div className="flex justify-between text-sm"><button type="button" className="link" onClick={show('reset')}>نسيت كلمة المرور؟</button><button type="button" className="link" onClick={show('signup')}>تسجيل عضو جديد</button></div>
      </form>}
      {view === 'signup' && <form className="space-y-3" onSubmit={go(async () => { await team.signUp(f); setF({ ...f, password: '' }); setView('login'); setNote('استلمنا طلبك. إذا وصلتك رسالة تأكيد على بريدك فافتحها أولًا. بعدها تراجع الإدارة طلبك، ولن تستطيع الدخول قبل اعتماده.'); })}>
        <h1 className="text-2xl font-black gold-text">تسجيل عضو جديد</h1>
        <Field label="الاسم الكامل">{(id) => <Input id={id} autoComplete="name" required minLength={3} maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />}</Field>
        <Field label="الأمانة">{(id) => <Select id={id} required value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })}><option value="">اختر أمانتك</option>{UNITS.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>}</Field>{email}
        <Field label="كلمة المرور" hint="10 أحرف على الأقل">{(id) => <Input id={id} type="password" autoComplete="new-password" dir="ltr" required minLength={10} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />}</Field>
        <p className="text-xs text-muted">لا تختار دورك بنفسك: تحدده الإدارة عند اعتماد حسابك.</p>
        <Button type="submit" className="w-full" disabled={busy}><UserPlus size={16} /> {busy ? 'جارٍ الإرسال…' : 'إرسال الطلب'}</Button>
        <button type="button" className="link text-sm" onClick={show('login')}>لدي حساب</button>
      </form>}
      {view === 'reset' && <form className="space-y-3" onSubmit={go(async () => { await team.requestReset(f.email); setView('login'); setNote('إذا كان البريد مسجلًا فستصله رسالة بها رابط. افتح الرابط من هذا المتصفح نفسه.'); })}>
        <h1 className="text-2xl font-black gold-text">استعادة كلمة المرور</h1>{email}
        <Button type="submit" className="w-full" disabled={busy}>إرسال رابط الاستعادة</Button>
        <button type="button" className="link text-sm" onClick={show('login')}>رجوع</button>
      </form>}
      {view === 'mfa' && mfa && <form className="space-y-3" onSubmit={go(async () => { const r = await team.verify(mfa.userId, mfa.factorId, code); if (!r.ok) { setCode(''); throw new Error(r.error); } nav('/app'); })}>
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
const Shell = ({ children }: { children: React.ReactNode }) => <div className="max-w-md mx-auto px-4 py-10"><Card><img src="brand/emblem.jpg" alt="" width={72} height={72} className="rounded-full ring-2 ring-gold/60 mb-3" />{children}<p className="text-xs text-muted mt-4">للأعضاء المصرّح لهم فقط.</p></Card></div>;

function NewPassword({ team, done }: { team: Team; done: () => void }) {
  const { runAsync } = useApp(); const [pw, setPw] = useState('');
  return <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (await runAsync(() => team.setPassword(pw))) done(); }}>
    <h1 className="text-2xl font-black gold-text">كلمة مرور جديدة</h1>
    <Field label="كلمة المرور الجديدة" hint="10 أحرف على الأقل. ستُنهى كل جلساتك المفتوحة.">{(id) => <Input id={id} type="password" autoComplete="new-password" dir="ltr" required minLength={10} value={pw} onChange={(e) => setPw(e.target.value)} />}</Field>
    <Button type="submit" className="w-full">حفظ</Button>
  </form>;
}
/** A recovery link opens the site root; take the person to the password form. */
export function RecoveryRedirect() {
  const { team } = useApp(); const nav = useNavigate(); const on = !!team?.recovering;
  useEffect(() => { if (on) nav('/login'); }, [on, nav]);
  return null;
}
