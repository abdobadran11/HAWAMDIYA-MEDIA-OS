import { useState } from 'react';
import { useApp } from '@/app/context';
import { useNames } from '@/app/hooks';
import { Badge, Button, Card, Empty, Field, Input, PageHeader, Select, STATUS_TONE, Tabs } from '@/ui/kit';
import { fmtDateTime } from '@/ui/format';
import { ROLE_KEYS, ROLE_LABELS, isLeadershipRole, type AccountStatus, type RoleKey } from '@/core/roles';
import { INVITE_DEFAULT_DAYS, INVITE_MAX_DAYS, INVITE_STATUS_LABELS, effectiveStatus, needsLeadershipSignoff, type InviteStatus } from '@/core/invitations';

const ST: Record<AccountStatus, string> = { pending: 'قيد التفعيل', active: 'نشط', suspended: 'موقوف', banned: 'محظور', rejected: 'مرفوض' };

export default function Admin() {
  const { db, can } = useApp();
  const [tab, setTab] = useState<'join' | 'invites' | 'accounts' | 'roles' | 'audit'>('join');
  return (
    <>
      <PageHeader title="الأعضاء والصلاحيات" subtitle="مراجعة طلبات الانضمام، إدارة الحسابات والأدوار، وسجل التدقيق غير القابل للتعديل." />
      <Tabs value={tab} onChange={setTab} tabs={[...(can('accounts.review') ? [{ id: 'join' as const, label: 'طلبات الانضمام', count: db.joinRequests.filter((j) => j.status === 'pending').length }] : []), ...(can('accounts.review') || can('accounts.manage') ? [{ id: 'invites' as const, label: 'الدعوات', count: db.invitations.filter((i) => ['pending', 'awaiting_review'].includes(effectiveStatus(i, new Date()))).length }] : []), ...(can('accounts.manage') ? [{ id: 'accounts' as const, label: 'الحسابات والأدوار' }, { id: 'roles' as const, label: 'سجل تغييرات الصلاحيات' }] : []), ...(can('audit.view') ? [{ id: 'audit' as const, label: 'سجل التدقيق' }] : [])]} />
      {tab === 'join' && <Join />}{tab === 'invites' && <Invites />}{tab === 'accounts' && <Accounts />}{tab === 'roles' && <RoleLog />}{tab === 'audit' && <Audit />}
    </>
  );
}

function Join() {
  const { db, act, run } = useApp(); const [role, setRole] = useState<Record<string, RoleKey>>({});
  const list = [...db.joinRequests].sort((a, b) => b.at.localeCompare(a.at));
  if (!list.length) return <Card><Empty title="لا توجد طلبات انضمام" /></Card>;
  return <Card><div className="overflow-x-auto"><table className="tbl"><thead><tr><th>الاسم</th><th>الدور المطلوب</th><th>ملاحظة</th><th>التاريخ</th><th>الحالة</th><th /></tr></thead><tbody>{list.map((j) => <tr key={j.id}><td>{j.name}<div className="text-[11px] text-muted" dir="ltr">{j.email}</div></td><td>{j.wantedRole}</td><td className="max-w-xs">{j.note}</td><td>{fmtDateTime(j.at)}</td><td><Badge tone={STATUS_TONE[j.status === 'pending' ? 'pending' : j.status === 'accepted' ? 'approved' : 'rejected']}>{{ pending: 'قيد المراجعة', accepted: 'مقبول', rejected: 'مرفوض' }[j.status]}</Badge></td>
    <td>{j.status === 'pending' && <div className="flex gap-1 flex-wrap"><Select aria-label="الدور الممنوح" className="!w-40 !min-h-0 !py-1" value={role[j.id] ?? 'member'} onChange={(e) => setRole({ ...role, [j.id]: e.target.value as RoleKey })}>{ROLE_KEYS.filter((r) => !['secretary_general', 'secretary_branch', 'media_head'].includes(r)).map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</Select><Button className="!min-h-0 !py-1 text-xs" onClick={() => run(() => act.auth.reviewJoin(j.id, true, [role[j.id] ?? 'member']), 'قُبل الطلب وفُعّل الحساب')}>قبول</Button><Button variant="ghost" className="!min-h-0 !py-1 text-xs" onClick={() => { const r = window.prompt('سبب الرفض (يظهر لصاحب الطلب)؟'); if (r !== null) run(() => act.auth.reviewJoin(j.id, false, ['member'], r), 'رُفض الطلب'); }}>رفض</Button></div>}</td></tr>)}</tbody></table></div></Card>;
}

function Accounts() {
  const { me, db, act, run } = useApp(); const [edit, setEdit] = useState<string | null>(null); const [sel, setSel] = useState<RoleKey[]>([]);
  return <Card><div className="overflow-x-auto"><table className="tbl"><thead><tr><th>الحساب</th><th>المسمى التنظيمي</th><th>الأدوار التقنية</th><th>الحالة</th><th>2FA</th><th /></tr></thead><tbody>{db.accounts.map((a) => <tr key={a.id}><td>{a.name}<div className="text-[11px] text-muted" dir="ltr">{a.email}</div></td><td>{a.orgTitle}</td>
    <td>{edit === a.id ? <div className="space-y-1"><div className="grid grid-cols-1 gap-0.5 max-h-40 overflow-auto">{ROLE_KEYS.map((r) => <label key={r} className="text-xs flex gap-1"><input type="checkbox" checked={sel.includes(r)} onChange={(e) => setSel(e.target.checked ? [...sel, r] : sel.filter((x) => x !== r))} />{ROLE_LABELS[r]}</label>)}</div><Button className="!min-h-0 !py-1 text-xs" onClick={() => run(() => { act.auth.setRoles(a.id, sel); setEdit(null); }, 'حُدّثت الأدوار')}>حفظ</Button> <Button variant="ghost" className="!min-h-0 !py-1 text-xs" onClick={() => setEdit(null)}>إلغاء</Button></div> : <div className="flex flex-wrap gap-1">{a.roles.map((r) => <Badge key={r}>{ROLE_LABELS[r]}</Badge>)}</div>}</td>
    <td><Badge tone={STATUS_TONE[a.status]}>{ST[a.status]}</Badge>{a.statusReason && <div className="text-[11px] text-muted max-w-[14rem]">{a.statusReason}</div>}</td><td>{a.twoFactor ? 'مفعّلة' : '—'}</td>
    <td>{a.id !== me?.id && <div className="flex gap-1 flex-wrap"><Select aria-label={`حالة ${a.name}`} className="!w-28 !min-h-0 !py-1" value={a.status} onChange={(e) => run(() => act.auth.setStatus(a.id, e.target.value as AccountStatus), 'حُدّثت الحالة')}>{(Object.keys(ST) as AccountStatus[]).filter((s) => s !== 'rejected' || a.status === 'rejected').map((s) => <option key={s} value={s} disabled={s === 'rejected'}>{ST[s]}</option>)}</Select>{a.status === 'pending' && <Button variant="ghost" className="!min-h-0 !py-1 text-xs" onClick={() => { const r = window.prompt('سبب الرفض (يظهر لصاحب الحساب عند الدخول)؟'); if (r !== null) run(() => act.auth.rejectAccount(a.id, r), 'رُفض الحساب'); }}>رفض</Button>}{a.status === 'rejected' && <Button variant="ghost" className="!min-h-0 !py-1 text-xs" onClick={() => run(() => act.auth.reopenAccount(a.id), 'أُعيد الحساب إلى قيد التفعيل')}>إعادة فتح</Button>}<Button variant="ghost" className="!min-h-0 !py-1 text-xs" onClick={() => { setEdit(a.id); setSel(a.roles); }}>الأدوار</Button></div>}</td></tr>)}</tbody></table></div>
    <p className="text-xs text-muted mt-3">لا يستطيع أمين الإعلام منح دور قيادي ولا تغيير حالة حساب قيادي ولا تعديل صلاحيات حسابه بنفسه. الحساب الجديد بلا صلاحيات إدارية.</p></Card>;
}

function RoleLog() {
  const { db } = useApp(); const name = useNames();
  const l = [...db.roleChanges].reverse();
  if (!l.length) return <Card><Empty title="لا تغييرات مسجلة" /></Card>;
  return <Card><table className="tbl"><thead><tr><th>الوقت</th><th>بواسطة</th><th>الحساب</th><th>الأدوار</th><th>الحالة</th></tr></thead><tbody>{l.map((c) => <tr key={c.id}><td>{fmtDateTime(c.at)}</td><td>{name(c.by)}</td><td>{name(c.target)}</td><td>{c.before.map((r) => ROLE_LABELS[r]).join('، ') || '—'} ← {c.after.map((r) => ROLE_LABELS[r]).join('، ') || '—'}</td><td>{ST[c.statusBefore]} ← {ST[c.statusAfter]}</td></tr>)}</tbody></table></Card>;
}

function Audit() {
  const { db } = useApp(); const name = useNames(); const [q, setQ] = useState('');
  const l = [...db.audit].reverse().filter((a) => !q || `${a.action} ${a.entity} ${a.detail}`.includes(q)).slice(0, 300);
  return <Card><div className="flex justify-between items-center mb-2"><p className="text-xs text-muted">سجل للإلحاق فقط — لا يوجد تعديل أو حذف من الواجهة. آخر {l.length} سجل.</p><div className="w-48"><label className="sr-only" htmlFor="aq2">تصفية</label><input id="aq2" className="input" placeholder="تصفية" value={q} onChange={(e) => setQ(e.target.value)} /></div></div>
    <div className="overflow-x-auto"><table className="tbl"><thead><tr><th>الوقت</th><th>المنفذ</th><th>الإجراء</th><th>الكيان</th><th>تفاصيل</th></tr></thead><tbody>{l.map((a) => <tr key={a.id}><td className="whitespace-nowrap">{fmtDateTime(a.at)}</td><td>{a.actor === 'system' ? 'النظام' : name(a.actor)}</td><td dir="ltr" className="text-end">{a.action}</td><td>{a.entity}</td><td>{a.detail}</td></tr>)}</tbody></table></div></Card>;
}

const INVITE_TONE: Record<InviteStatus, 'gray' | 'gold' | 'green' | 'red'> = { pending: 'gold', awaiting_review: 'gold', accepted: 'green', declined: 'gray', revoked: 'gray', expired: 'red' };
const OFFERABLE = ROLE_KEYS.filter((r) => !isLeadershipRole(r));

function Invites() {
  const { me, db, act, run, can, mode } = useApp(); const name = useNames();
  const [f, setF] = useState({ email: '', orgTitle: '', days: INVITE_DEFAULT_DAYS, roles: ['trainee'] as RoleKey[] });
  const now = new Date();
  const list = [...db.invitations].sort((a, b) => b.at.localeCompare(a.at));
  return (
    <div className="space-y-4">
      {can('accounts.manage') && (
        <Card>
          <h2 className="font-bold mb-2">دعوة جديدة</h2>
          <div className="grid md:grid-cols-3 gap-3">
            <Field label="البريد الإلكتروني">{(i) => <Input id={i} type="email" dir="ltr" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />}</Field>
            <Field label="المسمى الإداري (للعرض فقط)">{(i) => <Input id={i} value={f.orgTitle} maxLength={80} onChange={(e) => setF({ ...f, orgTitle: e.target.value })} />}</Field>
            <Field label={`مدة الصلاحية (أيام، حتى ${INVITE_MAX_DAYS})`}>{(i) => <Input id={i} type="number" min={1} max={INVITE_MAX_DAYS} value={f.days} onChange={(e) => setF({ ...f, days: Number(e.target.value) })} />}</Field>
          </div>
          <fieldset className="mt-3"><legend className="label">الأدوار المعروضة (القيادية غير متاحة بالدعوة)</legend>
            <div className="grid sm:grid-cols-3 gap-1 max-h-40 overflow-auto">{OFFERABLE.map((r) => <label key={r} className="text-sm flex gap-2"><input type="checkbox" checked={f.roles.includes(r)} onChange={(e) => setF({ ...f, roles: e.target.checked ? [...f.roles, r] : f.roles.filter((x) => x !== r) })} />{ROLE_LABELS[r]}</label>)}</div>
          </fieldset>
          {needsLeadershipSignoff(f.roles) && <p className="text-xs text-gold-300 mt-2">هذه الأدوار تتجاوز الأساسية (متدرب/عضو): لن يُفعَّل الحساب إلا بعد تأكيد من القيادة.</p>}
          <div className="mt-3"><Button onClick={() => run(() => { act.invitations.create(f); setF({ ...f, email: '', orgTitle: '' }); }, 'أُنشئت الدعوة')}>إنشاء الدعوة</Button></div>
          {mode === 'preview' && <p className="text-xs text-muted mt-2">النسخة التجريبية لا ترسل بريدًا: انسخ رابط الدعوة وافتحه. في النسخة الرسمية يلزم تأكيد البريد قبل القبول.</p>}
        </Card>
      )}
      <Card>
        {list.length ? <div className="overflow-x-auto"><table className="tbl"><thead><tr><th>البريد</th><th>الأدوار</th><th>بواسطة</th><th>تنتهي</th><th>الحالة</th><th /></tr></thead><tbody>{list.map((i) => {
          const st = effectiveStatus(i, now);
          return <tr key={i.id}><td dir="ltr" className="text-end">{i.email}</td><td>{i.roles.map((r) => ROLE_LABELS[r]).join('، ') || '—'}</td><td>{name(i.invitedBy)}</td><td className="whitespace-nowrap">{fmtDateTime(i.expiresAt)}</td>
            <td><Badge tone={INVITE_TONE[st]}>{INVITE_STATUS_LABELS[st]}</Badge></td>
            <td><div className="flex gap-1 flex-wrap">
              {st === 'pending' && <Button variant="ghost" className="!min-h-0 !py-1 text-xs" onClick={() => { void navigator.clipboard?.writeText(`${location.origin}${location.pathname}#/invite/${i.id}`); run(() => undefined, 'نُسخ رابط الدعوة'); }}>نسخ الرابط</Button>}
              {can('accounts.manage') && (st === 'pending' || st === 'awaiting_review') && <Button variant="ghost" className="!min-h-0 !py-1 text-xs" onClick={() => run(() => act.invitations.revoke(i.id), 'أُلغيت الدعوة')}>إلغاء</Button>}
              {st === 'awaiting_review' && can('roles.grant_leadership') && <Button className="!min-h-0 !py-1 text-xs" disabled={me?.id === i.invitedBy} onClick={() => run(() => act.invitations.confirm(i.id), 'أُكّدت الدعوة وفُعّل الحساب')}>تأكيد القيادة</Button>}
            </div></td></tr>;
        })}</tbody></table></div> : <Empty title="لا توجد دعوات" />}
        <p className="text-xs text-muted mt-3">الدعوة لا تُنشئ حسابًا ولا تمنح صلاحيات بذاتها: يسجّل المدعو حسابه ويقبل الدعوة. تُفعَّل الأدوار الأساسية فقط تلقائيًا، وما سواها يحتاج تأكيدًا من القيادة لا يجريه صاحب الدعوة ولا المدعو.</p>
      </Card>
    </div>
  );
}
