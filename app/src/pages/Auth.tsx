import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { KeyRound, UserPlus } from 'lucide-react';
import { useApp } from '@/app/context';
import { Badge, Button, Card, Field, Input, Select, Textarea } from '@/ui/kit';
import { ROLE_LABELS } from '@/core/roles';
import { effectiveStatus } from '@/core/invitations';
import { TeamLogin } from './TeamAuth';
import { DEMO_2FA_CODE, DEMO_PASSWORD } from '@/data/seed';

export function Login() {
  const { team } = useApp();
  return team ? <TeamLogin team={team} /> : <LocalLogin />;
}
function LocalLogin() {
  const { act, run, db, mode, store, identity } = useApp();
  const nav = useNavigate();
  const [email, setEmail] = useState(''); const [pw, setPw] = useState(''); const [code, setCode] = useState('');
  const [view, setView] = useState<'login' | 'reset' | 'signup'>('login');
  const needs2fa = !!store.session.pending2fa;

  if (mode === 'stable') {
    return <div className="max-w-md mx-auto px-4 py-16"><Card><h1 className="text-xl font-black gold-text mb-2">بوابة الفريق</h1><p className="text-sm text-muted leading-7">النسخة المستقرة غير مفعّلة بعد: لن يُربط تسجيل الدخول بقاعدة الإنتاج قبل اعتماد المالك للـ migrations واختبارات الأمان.</p></Card></div>;
  }

  const go = () => run(() => {
    if (needs2fa) { act.auth.verify2fa(code); nav('/app'); return; }
    const r = act.auth.login(email, pw);
    if (!r.needs2fa) nav('/app');
  });

  return (
    <div className="max-w-5xl mx-auto px-4 py-10 grid md:grid-cols-2 gap-6 items-start">
      <Card>
        <img src="brand/emblem.jpg" alt="" width={72} height={72} className="rounded-full ring-2 ring-gold/60 mb-3" />
        {view === 'login' && (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); go(); }} noValidate>
            <h1 className="text-2xl font-black gold-text">{identity.loginHeadline}</h1>
            {identity.loginSubtitle && <p className="text-sm text-muted">{identity.loginSubtitle}</p>}
            {!needs2fa ? (<>
              <Field label="البريد الإلكتروني">{(id) => <Input id={id} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} dir="ltr" />}</Field>
              <Field label="كلمة المرور">{(id) => <Input id={id} type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} dir="ltr" />}</Field>
            </>) : (
              <Field label="رمز التحقق بخطوتين (للقيادات)" hint="في Preview: الرمز التجريبي معروض يمينًا. في النسخة المستقرة يُستخدم تطبيق مصادقة حقيقي.">{(id) => <Input id={id} inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} dir="ltr" autoFocus />}</Field>
            )}
            <Button type="submit" className="w-full"><KeyRound size={16} /> {needs2fa ? 'تحقق' : 'دخول'}</Button>
            <div className="flex justify-between text-sm"><button type="button" className="link" onClick={() => setView('reset')}>نسيت كلمة المرور؟</button><button type="button" className="link" onClick={() => setView('signup')}>طلب انضمام</button></div>
          </form>
        )}
        {view === 'reset' && <Reset back={() => setView('login')} />}
        {view === 'signup' && <Signup back={() => setView('login')} />}
        <p className="text-xs text-muted mt-4">بوابة الفريق للمصرّح لهم فقط. لا يوجد قسم للشكاوى في هذه المنظومة.</p>
      </Card>
      <Card>
        <div className="flex items-center gap-2 mb-2"><Badge tone="red">Preview</Badge><h2 className="font-black">حسابات تجريبية</h2></div>
        <p className="text-sm text-muted leading-7">حسابات صناعية فقط. كلمة المرور لكل الحسابات: <code dir="ltr" className="text-gold-300">{DEMO_PASSWORD}</code> — ورمز التحقق للقيادات: <code dir="ltr" className="text-gold-300">{DEMO_2FA_CODE}</code>. لا تستخدمها في أي مكان آخر.</p>
        <div className="mt-3 grid gap-1.5 max-h-80 overflow-auto pe-1">
          {db.accounts.filter((a) => a.status === 'active').map((a) => (
            <button key={a.id} className="btn btn-ghost justify-between !text-start" onClick={() => { setEmail(a.email); setPw(DEMO_PASSWORD); setCode(''); }}>
              <span>{a.roles.map((r) => ROLE_LABELS[r]).join('، ')}</span><span className="text-[11px] text-muted" dir="ltr">{a.email}</span>
            </button>))}
        </div>
      </Card>
    </div>
  );
}

function Reset({ back }: { back: () => void }) {
  const { act } = useApp();
  const [email, setEmail] = useState(''); const [done, setDone] = useState(false);
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); act.auth.resetPasswordDemo(email); setDone(true); }}>
      <h1 className="text-2xl font-black gold-text">استعادة كلمة المرور</h1>
      {done ? <p className="text-sm leading-7 text-gold-300">إذا كان البريد مسجلًا فستصله رسالة استعادة في النسخة المستقرة. (في Preview لا تُرسل رسائل بريد فعلية.)</p> : <>
        <Field label="البريد الإلكتروني">{(id) => <Input id={id} type="email" value={email} onChange={(e) => setEmail(e.target.value)} dir="ltr" required />}</Field>
        <Button type="submit" className="w-full">إرسال رابط الاستعادة</Button></>}
      <button type="button" className="link text-sm" onClick={back}>رجوع</button>
    </form>
  );
}

function Signup({ back }: { back: () => void }) {
  const { act, run } = useApp();
  const [f, setF] = useState({ name: '', email: '', wantedRole: 'عضو فريق', note: '' }); const [done, setDone] = useState(false);
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => { act.auth.signup(f); setDone(true); }); }}>
      <h1 className="text-2xl font-black gold-text">طلب انضمام</h1>
      {done ? <p className="text-sm leading-7 text-gold-300">تم استلام طلبك. يراجعه أمين الإعلام، ولن يحصل حسابك على أي صلاحية قبل تفعيله. (في Preview لا يُرسل بريد تأكيد فعلي.)</p> : <>
        <Field label="الاسم الكامل">{(id) => <Input id={id} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />}</Field>
        <Field label="البريد الإلكتروني">{(id) => <Input id={id} type="email" dir="ltr" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required />}</Field>
        <Field label="الصفة المطلوبة">{(id) => <Select id={id} value={f.wantedRole} onChange={(e) => setF({ ...f, wantedRole: e.target.value })}>{['عضو فريق', 'متدرب', 'مصور', 'مونتير', 'مصمم', 'معد محتوى'].map((r) => <option key={r}>{r}</option>)}</Select>}</Field>
        <Field label="ملاحظات">{(id) => <Textarea id={id} rows={3} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />}</Field>
        <p className="text-xs text-muted">لا يمكنك تحديد دورك أو حالة حسابك؛ يحدده المسؤول بعد المراجعة.</p>
        <Button type="submit" className="w-full"><UserPlus size={16} /> إرسال الطلب</Button></>}
      <button type="button" className="link text-sm" onClick={back}>رجوع</button>
    </form>
  );
}

export const NotFound = () => <div className="max-w-md mx-auto px-4 py-20 text-center"><Card><h1 className="text-2xl font-black gold-text">الصفحة غير موجودة</h1><Link to="/" className="link">العودة للرئيسية</Link></Card></div>;

/** Public landing page of an invitation (Preview). The e-mail and the roles come from the invitation; the form only asks for name and password. */
export function AcceptInvite() {
  const { id = '' } = useParams();
  const { act, run, db, mode } = useApp();
  const [name, setName] = useState(''); const [pw, setPw] = useState('');
  const [done, setDone] = useState<'active' | 'awaiting_review' | 'declined' | null>(null);
  const inv = db.invitations.find((i) => i.id === id);
  const open = !!inv && effectiveStatus(inv, new Date()) === 'pending';
  const wrap = (children: React.ReactNode) => <div className="max-w-md mx-auto px-4 py-12"><Card>{children}</Card></div>;
  if (mode === 'stable') return wrap(<><h1 className="text-xl font-black gold-text mb-2">الدعوات</h1><p className="text-sm text-muted leading-7">تُفعَّل الدعوات في النسخة المستقرة بعد اعتماد المالك وربط قاعدة البيانات.</p></>);
  if (done === 'active') return wrap(<><h1 className="text-xl font-black gold-text mb-2">تم تفعيل حسابك</h1><p className="text-sm leading-7 mb-3">يمكنك الآن تسجيل الدخول بالبريد المدعو وكلمة المرور التي اخترتها.</p><Link className="btn btn-gold" to="/login">تسجيل الدخول</Link></>);
  if (done === 'awaiting_review') return wrap(<><h1 className="text-xl font-black gold-text mb-2">تم قبول الدعوة</h1><p className="text-sm leading-7">الأدوار المعروضة عليك تتجاوز الأساسية، لذلك سيُفعَّل حسابك بعد تأكيد من القيادة. لن تحصل على أي صلاحية قبل ذلك.</p></>);
  if (done === 'declined') return wrap(<><h1 className="text-xl font-black gold-text mb-2">تم رفض الدعوة</h1><p className="text-sm text-muted">لم يُنشأ أي حساب.</p></>);
  if (!inv || !open) return wrap(<><h1 className="text-xl font-black gold-text mb-2">الدعوة غير متاحة</h1><p className="text-sm text-muted leading-7">الرابط غير صحيح أو انتهت صلاحيته أو استُخدم من قبل. تواصل مع من دعاك.</p></>);
  return wrap(
    <form className="space-y-3" noValidate onSubmit={(e) => { e.preventDefault(); run(() => { setDone(act.invitations.accept(inv.id, { name, password: pw }).status); }); }}>
      <h1 className="text-xl font-black gold-text">دعوة للانضمام إلى منظومة أمانة الإعلام</h1>
      <p className="text-sm leading-7">البريد: <b dir="ltr">{inv.email}</b><br />الأدوار المعروضة: {inv.roles.map((r) => ROLE_LABELS[r]).join('، ') || 'بلا أدوار'}</p>
      <Field label="الاسم الكامل">{(i) => <Input id={i} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />}</Field>
      <Field label="كلمة المرور (8 أحرف على الأقل)">{(i) => <Input id={i} type="password" autoComplete="new-password" dir="ltr" value={pw} onChange={(e) => setPw(e.target.value)} />}</Field>
      <div className="flex gap-2"><Button type="submit">قبول الدعوة</Button><Button type="button" variant="ghost" onClick={() => run(() => { act.invitations.decline(inv.id); setDone('declined'); })}>رفض</Button></div>
      <p className="text-xs text-muted leading-6">القبول لا يمنحك صلاحيات تتجاوز الدعوة. في النسخة التجريبية لا يُرسل بريد ولا يُطلب تأكيده؛ في الرسمية يلزم تأكيد البريد أولًا.</p>
    </form>,
  );
}
