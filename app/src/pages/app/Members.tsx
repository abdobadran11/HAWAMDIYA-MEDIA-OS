import { useCallback, useEffect, useState } from 'react';
import { Copy, Send, UserPlus } from 'lucide-react';
import { useApp } from '@/app/context';
import { INVITE_MAX_ROLES } from '@/core/invitations';
import type { Account } from '@/core/types';
import { isLeadershipRole, ROLE_KEYS, ROLE_LABELS, type RoleKey } from '@/core/roles';
import { UNITS, unitName } from '@/core/units';
import type { Team, TeamInvite } from '@/data/team';
import { fmtDate } from '@/ui/format';
import { Badge, Button, Card, Empty, Field, Input, Modal, PageHeader, Select, STATUS_TONE } from '@/ui/kit';

const ST = { pending: 'بانتظار الاعتماد', active: 'نشط', suspended: 'موقوف', banned: 'محظور', rejected: 'مرفوض' } as const;

/** People of the shared version. Every button asks the server, which applies its own rules. */
export function Members({ team }: { team: Team }) {
  const { db, me, can } = useApp();
  const waiting = db.accounts.filter((a) => a.status === 'pending'); const rest = db.accounts.filter((a) => a.status !== 'pending');
  return <>
    <PageHeader title="الأعضاء والصلاحيات" subtitle="اعتماد طلبات التسجيل، وتحديد الأمانة والدور، وإيقاف الحسابات." />
    {can('accounts.manage') && <Invites team={team} />}
    <section aria-label="طلبات التسجيل"><h2 className="font-black mb-2">طلبات التسجيل ({waiting.length})</h2>
      {waiting.length ? <div className="grid md:grid-cols-2 gap-3">{waiting.map((a) => <Applicant key={a.id} a={a} team={team} />)}</div> : <Card><Empty title="لا توجد طلبات" /></Card>}</section>
    <section aria-label="الأعضاء" className="mt-6"><h2 className="font-black mb-2">الأعضاء ({rest.length})</h2>
      <div className="grid md:grid-cols-2 gap-3">{rest.map((a) => <Member key={a.id} a={a} team={team} editable={a.id !== me?.id && !a.isOwner && can('accounts.manage')} canHandOver={!!me?.isOwner && a.id !== me.id} />)}</div></section>
  </>;
}

function Invites({ team }: { team: Team }) {
  const { me, runAsync, toast } = useApp(); const mine = UNITS.filter((u) => me?.units?.includes(u.id));
  const [list, setList] = useState<TeamInvite[]>([]); const [open, setOpen] = useState(false);
  const [email, setEmail] = useState(''); const [unit, setUnit] = useState<string>(mine[0]?.id ?? ''); const [roles, setRoles] = useState<RoleKey[]>(['content_writer']);
  const reload = useCallback(() => team.invites().then(setList, () => undefined), [team]);
  useEffect(() => { void reload(); }, [reload]);
  const copy = (id: string) => void navigator.clipboard.writeText(team.inviteLink(id)).then(() => toast('نُسخ الرابط'), () => toast('انسخ الرابط من المربع', 'err'));
  return <section aria-label="دعوة عضو" className="mb-6"><Card>
    <div className="flex items-center justify-between gap-2"><h2 className="font-black">دعوة برابط</h2>{!open && <Button onClick={() => setOpen(true)}><UserPlus size={16} /> دعوة عضو</Button>}</div>
    {open && <form className="mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); void runAsync(async () => { await team.invite(email, unit, roles); setEmail(''); setOpen(false); await reload(); }, 'الدعوة جاهزة. أرسل الرابط لصاحبها.'); }}>
      <div className="grid gap-3 sm:grid-cols-2"><Field label="بريد العضو" hint="البريد الذي سيدخل به، مثل حساب Gmail.">{(id) => <Input id={id} type="email" dir="ltr" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
        <Field label="أمانة العضو">{(id) => <Select id={id} value={unit} onChange={(e) => setUnit(e.target.value)}>{mine.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>}</Field></div>
      <RolePicker value={roles} onChange={setRoles} max={INVITE_MAX_ROLES} />
      {roles.includes('media_head') && <p className="text-sm text-gold-300">هذا الدور يدير الحسابات، لذلك ستعتمد صاحبه مرة أخيرة من «طلبات التسجيل» بعد دخوله.</p>}
      <div className="flex gap-2"><Button type="submit">إنشاء الرابط</Button><Button type="button" variant="ghost" onClick={() => setOpen(false)}>إلغاء</Button></div></form>}
    {list.length > 0 && <ul aria-label="دعوات لم تُستخدم" className="mt-3 space-y-3">{list.map((i) => <li key={i.id} className="rounded-xl border border-gold/20 p-3">
      <p className="text-sm"><b dir="ltr">{i.email}</b> — {i.roles.map((r) => ROLE_LABELS[r]).join('، ')}، {unitName(i.unit)}. صالحة حتى {fmtDate(i.expiresAt)}.</p>
      <input readOnly dir="ltr" aria-label={`رابط دعوة ${i.email}`} className="input mt-2 text-xs" value={team.inviteLink(i.id)} onFocus={(e) => e.target.select()} />
      <div className="mt-2 flex flex-wrap gap-2"><Button variant="ghost" onClick={() => copy(i.id)}><Copy size={15} /> نسخ</Button>
        <a className="btn btn-ghost" target="_blank" rel="noopener noreferrer" href={`https://wa.me/?text=${encodeURIComponent(`دعوة للانضمام إلى فريق الإعلام. ادخل ببريدك ${i.email} من الرابط: ${team.inviteLink(i.id)}`)}`}><Send size={15} /> واتساب</a>
        <Button variant="ghost" onClick={() => void runAsync(async () => { await team.cancelInvite(i.id); await reload(); }, 'أُلغيت الدعوة')}>إلغاء الدعوة</Button></div></li>)}</ul>}
  </Card></section>;
}

const RolePicker = ({ value, onChange, max }: { value: RoleKey[]; onChange: (r: RoleKey[]) => void; max?: number }) => { const { can } = useApp(); const full = max !== undefined && value.length >= max; return <fieldset><legend className="label">الأدوار</legend>{max && <p className="text-xs text-muted mb-1">دور واحد يكفي غالبًا، والحد الأقصى {max}.</p>}<div className="grid grid-cols-2 gap-1 max-h-40 overflow-auto" tabIndex={0} role="region" aria-label="قائمة الأدوار">
  {ROLE_KEYS.filter((r) => can('roles.grant_leadership') || !isLeadershipRole(r)).map((r) => <label key={r} className="text-sm flex gap-2"><input type="checkbox" checked={value.includes(r)} disabled={full && !value.includes(r)} onChange={(e) => onChange(e.target.checked ? [...value, r] : value.filter((x) => x !== r))} />{ROLE_LABELS[r]}</label>)}</div></fieldset>; };

function Applicant({ a, team }: { a: Account; team: Team }) {
  const { me, runAsync, can } = useApp(); const mine = UNITS.filter((u) => me?.units?.includes(u.id));
  const [contact, setContact] = useState(''); const [unit, setUnit] = useState<string>(mine.some((u) => u.id === a.requestedUnit) ? a.requestedUnit! : mine[0]?.id ?? ''); const [roles, setRoles] = useState<RoleKey[]>(['member']); const [reason, setReason] = useState('');
  useEffect(() => { let live = true; void team.contactOf(a.id).then((c) => { if (live) setContact(c); }); return () => { live = false; }; }, [a.id, team]);
  return <Card><h3 className="font-bold">{a.name}</h3><p className="text-xs text-muted" dir="ltr">{contact}</p>{contact && !contact.includes('@') && <p className="text-xs">الرقم غير مؤكد: اتصل بصاحبه قبل الاعتماد.</p>}<p className="text-sm mt-1">الأمانة المطلوبة: {unitName(a.requestedUnit)}</p>
    {can('accounts.manage') && <div className="space-y-2 mt-3">
      <Field label="الأمانة">{(id) => <Select id={id} value={unit} onChange={(e) => setUnit(e.target.value)}>{mine.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>}</Field>
      <RolePicker value={roles} onChange={setRoles} />
      <Button onClick={() => void runAsync(() => team.approve(a.id, unit, roles), 'اعتُمد الحساب')}>اعتماد {a.name}</Button></div>}
    {can('accounts.review') && <form className="flex gap-2 mt-3 items-end" onSubmit={(e) => { e.preventDefault(); void runAsync(() => team.reject(a.id, reason), 'رُفض الطلب'); }}>
      <Field label="سبب الرفض">{(id) => <Input id={id} required minLength={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field><Button type="submit" variant="ghost">رفض</Button></form>}
  </Card>;
}

function Member({ a, team, editable, canHandOver }: { a: Account; team: Team; editable: boolean; canHandOver: boolean }) {
  const { runAsync } = useApp(); const [edit, setEdit] = useState(false); const [roles, setRoles] = useState(a.roles); const [units, setUnits] = useState(a.units ?? []); const [handOver, setHandOver] = useState(false);
  const ready = a.status === 'active' && a.roles.includes('media_head') && a.units?.length === UNITS.length;
  const save = async () => { if (await runAsync(async () => { if (units.join() !== (a.units ?? []).join()) await team.setUnits(a.id, units); if (roles.join() !== a.roles.join()) await team.setRoles(a.id, roles); }, 'حُفظت الصلاحيات')) setEdit(false); };
  return <Card><div className="flex justify-between gap-2"><h3 className="font-bold">{a.name}</h3><span className="flex gap-1">{a.isOwner && <Badge tone="gold">مالك الموقع</Badge>}<Badge tone={STATUS_TONE[a.status]}>{ST[a.status]}</Badge></span></div>
    <p className="text-sm text-muted">{a.roles.map((r) => ROLE_LABELS[r]).join('، ') || 'بلا دور'} — {a.units?.length === UNITS.length ? 'إدارة مركزية (الأمانتان)' : a.units?.map(unitName).join('، ') || 'بلا أمانة'}</p>
    {editable && !edit && <div className="flex gap-2 mt-2 flex-wrap">
      {a.status === 'active' && <><Button variant="ghost" onClick={() => { setRoles(a.roles); setUnits(a.units ?? []); setEdit(true); }}>تعديل الصلاحيات</Button><Button variant="ghost" onClick={() => void runAsync(() => team.setStatus(a.id, 'suspended'), 'أُوقف الحساب')}>إيقاف</Button></>}
      {a.status === 'suspended' && <Button variant="ghost" onClick={() => void runAsync(() => team.setStatus(a.id, 'active'), 'أُعيد تفعيل الحساب')}>إعادة التفعيل</Button>}
      {a.status === 'rejected' && <Button variant="ghost" onClick={() => void runAsync(() => team.reopen(a.id), 'أُعيد فتح الطلب')}>إعادة فتح الطلب</Button>}
      {canHandOver && ready && <Button variant="ghost" onClick={() => setHandOver(true)}>نقل ملكية الموقع إليه</Button>}</div>}
    <Modal open={handOver} onClose={() => setHandOver(false)} title={`نقل ملكية الموقع إلى ${a.name}`}>
      <p>يصبح هذا الحساب مالك الموقع، ولا يستطيع أحد إيقافه. يبقى حسابك مديرًا دون حماية، ولا يمكنك التراجع: المالك الجديد وحده يستطيع نقلها.</p>
      <div className="flex gap-2 mt-4"><Button onClick={() => void runAsync(async () => { await team.transferOwnership(a.id); setHandOver(false); }, 'انتقلت ملكية الموقع')}>تأكيد النقل</Button><Button variant="ghost" onClick={() => setHandOver(false)}>إلغاء</Button></div>
    </Modal>
    {edit && <div className="space-y-2 mt-2"><RolePicker value={roles} onChange={setRoles} />
      <fieldset><legend className="label">الأمانات (الاثنتان = إدارة مركزية)</legend>{UNITS.map((u) => <label key={u.id} className="text-sm flex gap-2"><input type="checkbox" checked={units.includes(u.id)} onChange={(e) => setUnits(e.target.checked ? [...units, u.id] : units.filter((x) => x !== u.id))} />{u.name}</label>)}</fieldset>
      <div className="flex gap-2"><Button onClick={() => void save()}>حفظ</Button><Button variant="ghost" onClick={() => setEdit(false)}>إلغاء</Button></div></div>}
  </Card>;
}

export function TeamProfile({ team }: { team: Team }) {
  const { me, runAsync } = useApp(); const [pw, setPw] = useState('');
  if (!me) return null;
  return <><PageHeader title="حسابي" /><Card><p className="font-bold">{me.name}</p><p className="text-sm text-muted" dir="ltr">{me.email}</p><p className="text-sm mt-1">{me.roles.map((r) => ROLE_LABELS[r]).join('، ')} — {me.units?.map(unitName).join('، ')}</p>
    <form className="mt-4 space-y-2 max-w-sm" onSubmit={(e) => { e.preventDefault(); void runAsync(() => team.setPassword(pw), 'تغيّرت كلمة المرور. سجّل الدخول من جديد.'); }}>
      <Field label="كلمة مرور جديدة" hint="10 أحرف على الأقل. ستُنهى كل جلساتك.">{(id) => <Input id={id} type="password" autoComplete="new-password" dir="ltr" required minLength={10} value={pw} onChange={(e) => setPw(e.target.value)} />}</Field><Button type="submit">تغيير كلمة المرور</Button></form>
    <Button variant="ghost" className="mt-4" onClick={() => void runAsync(() => team.signOut(true))}>تسجيل الخروج من كل الأجهزة</Button></Card></>;
}
