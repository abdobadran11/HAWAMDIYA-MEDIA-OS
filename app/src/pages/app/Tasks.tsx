import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import arLocale from '@fullcalendar/core/locales/ar';
import { useApp } from '@/app/context';
import { useActiveUsers, useNames } from '@/app/hooks';
import { Badge, Button, Card, Empty, Field, Input, Modal, PageHeader, Progress, Select, STATUS_TONE, Tabs, Textarea } from '@/ui/kit';
import { fmtDate, fmtDateTime, fromInputDateTime, toInputDateTime } from '@/ui/format';
import { blockedByApproval, isAssignee, isOverdue, isReviewer, PRIORITY_LABELS, TASK_STATUS_LABELS, visibleTasks } from '@/core/tasks';
import type { Task, TaskStatus } from '@/core/types';

type View = 'mine' | 'kanban' | 'list' | 'calendar' | 'timeline';
const COLUMNS: TaskStatus[] = ['assigned', 'acknowledged', 'in_progress', 'submitted', 'changes_requested', 'done'];

export default function Tasks() {
  const { me, db, can } = useApp();
  const name = useNames();
  const [view, setView] = useState<View>('mine');
  const [open, setOpen] = useState<string | null>(null);
  const [neu, setNeu] = useState(false);
  const [q, setQ] = useState('');
  const tasks = useMemo(() => me ? visibleTasks(db.tasks, me) : [], [db.tasks, me]);
  if (!me) return null;
  const filtered = tasks.filter((t) => !q || t.title.includes(q));
  const mine = filtered.filter((t) => isAssignee(t, me) && !['done', 'cancelled'].includes(t.status));
  const cur = open ? db.tasks.find((t) => t.id === open) : null;

  return (
    <>
      <PageHeader title="المهام والتكليفات" subtitle="يظهر لك ما أُسند إليك أو أنشأته؛ وتظهر كل المهام لمن يملك صلاحية المتابعة الشاملة."
        actions={can('tasks.create') && <Button onClick={() => setNeu(true)}><Plus size={16} /> تكليف جديد</Button>} />
      <div className="flex flex-wrap gap-3 items-center mb-3"><Tabs value={view} onChange={setView} tabs={[{ id: 'mine', label: 'مهامي', count: mine.length }, { id: 'kanban', label: 'Kanban' }, { id: 'list', label: 'قائمة' }, { id: 'calendar', label: 'تقويم' }, { id: 'timeline', label: 'خط زمني' }]} />
        <div className="ms-auto w-56"><label className="sr-only" htmlFor="tq">بحث</label><Input id="tq" placeholder="بحث في المهام" value={q} onChange={(e) => setQ(e.target.value)} /></div></div>

      {view === 'mine' && (mine.length ? <div className="grid md:grid-cols-2 gap-3">{mine.map((t) => <TaskCard key={t.id} t={t} onOpen={() => setOpen(t.id)} />)}</div> : <Card><Empty title="لا توجد مهام نشطة مسندة إليك" /></Card>)}
      {view === 'kanban' && (
        <div className="grid gap-3 overflow-x-auto" style={{ gridTemplateColumns: `repeat(${COLUMNS.length}, minmax(220px, 1fr))` }}>
          {COLUMNS.map((c) => (
            <div key={c} className="glass p-3 min-h-[200px]"><h2 className="font-bold text-sm mb-2 flex justify-between">{TASK_STATUS_LABELS[c]}<span className="text-muted">{filtered.filter((t) => t.status === c).length}</span></h2>
              <div className="space-y-2">{filtered.filter((t) => t.status === c).map((t) => <TaskCard key={t.id} t={t} compact onOpen={() => setOpen(t.id)} />)}</div></div>))}
        </div>
      )}
      {view === 'list' && (
        <Card><div className="overflow-x-auto"><table className="tbl"><thead><tr><th>المهمة</th><th>المكلَّف</th><th>الأولوية</th><th>الموعد</th><th>الحالة</th><th>الإنجاز</th></tr></thead><tbody>
          {filtered.map((t) => <tr key={t.id} className="cursor-pointer hover:bg-white/5" onClick={() => setOpen(t.id)}><td className="font-semibold"><button className="link" onClick={() => setOpen(t.id)}>{t.title}</button></td><td>{t.assigneeIds.map(name).join('، ')}</td><td>{PRIORITY_LABELS[t.priority]}</td><td className={isOverdue(t) ? 'text-red-300' : ''}>{fmtDate(t.dueAt)}</td><td><Badge tone={STATUS_TONE[t.status]}>{TASK_STATUS_LABELS[t.status]}</Badge></td><td className="w-32"><Progress value={t.progress} /></td></tr>)}
        </tbody></table></div>{!filtered.length && <Empty title="لا مهام" />}</Card>
      )}
      {view === 'calendar' && <Card><FullCalendar plugins={[dayGridPlugin]} locale={arLocale} direction="rtl" initialView="dayGridMonth" height="auto" events={filtered.map((t) => ({ id: t.id, title: t.title, start: t.dueAt, color: isOverdue(t) ? '#C8102E' : '#1A2A7A' }))} eventClick={(i) => setOpen(i.event.id)} headerToolbar={{ start: 'title', end: 'prev,next' }} /></Card>}
      {view === 'timeline' && <Timeline tasks={filtered} onOpen={setOpen} />}

      {cur && <TaskDetail t={cur} onClose={() => setOpen(null)} />}
      {neu && <NewTask onClose={() => setNeu(false)} />}
    </>
  );
}

function TaskCard({ t, onOpen, compact }: { t: Task; onOpen: () => void; compact?: boolean }) {
  const name = useNames();
  const { db } = useApp();
  const blocked = blockedByApproval(t, db.approvals);
  return (
    <button onClick={onOpen} className="glass p-3 text-start w-full hover:shadow-glow transition block">
      <div className="flex justify-between gap-2"><span className="font-bold text-sm">{t.title}</span>{t.priority !== 'normal' && <Badge tone={t.priority === 'urgent' ? 'red' : 'amber'}>{PRIORITY_LABELS[t.priority]}</Badge>}</div>
      {!compact && <div className="text-xs text-muted mt-1">{t.assigneeIds.map(name).join('، ')}</div>}
      <div className="flex items-center gap-2 mt-2 text-xs"><Badge tone={STATUS_TONE[t.status]}>{TASK_STATUS_LABELS[t.status]}</Badge><span className={isOverdue(t) ? 'text-red-300 font-bold' : 'text-muted'}>{isOverdue(t) ? 'متأخرة · ' : ''}{fmtDate(t.dueAt)}</span>{blocked && <Badge tone="amber">بانتظار اعتماد</Badge>}</div>
      <div className="mt-2"><Progress value={t.progress} /></div>
    </button>
  );
}

function Timeline({ tasks, onOpen }: { tasks: Task[]; onOpen: (id: string) => void }) {
  const items = [...tasks].sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  if (!items.length) return <Card><Empty title="لا مهام" /></Card>;
  const min = Math.min(...items.map((t) => new Date(t.createdAt).getTime()));
  const max = Math.max(...items.map((t) => new Date(t.dueAt).getTime()));
  const span = Math.max(1, max - min);
  return (
    <Card>
      <p className="text-xs text-muted mb-3">من تاريخ الإنشاء إلى الموعد النهائي لكل مهمة.</p>
      <ul className="space-y-2">{items.map((t) => { const l = ((new Date(t.createdAt).getTime() - min) / span) * 100; const w = Math.max(3, ((new Date(t.dueAt).getTime() - new Date(t.createdAt).getTime()) / span) * 100);
        return <li key={t.id}><button className="text-xs mb-1 link" onClick={() => onOpen(t.id)}>{t.title} — {fmtDate(t.dueAt)}</button>
          <div className="relative h-3 rounded bg-white/10"><div className="absolute h-3 rounded" style={{ insetInlineStart: `${l}%`, width: `${Math.min(w, 100 - l)}%`, background: isOverdue(t) ? '#C8102E' : t.status === 'done' ? '#2BB673' : '#D4AF37' }} /></div></li>; })}</ul>
    </Card>
  );
}

function NewTask({ onClose }: { onClose: () => void }) {
  const { act, run } = useApp();
  const users = useActiveUsers();
  const [f, setF] = useState({ title: '', description: '', assignees: [] as string[], priority: 'normal' as Task['priority'], due: toInputDateTime(new Date(Date.now() + 3 * 864e5).toISOString()), scope: 'individual' as Task['scope'], scopeName: '' });
  return (
    <Modal open onClose={onClose} title="تكليف جديد" wide>
      <div className="grid md:grid-cols-2 gap-3">
        <div className="md:col-span-2"><Field label="العنوان">{(id) => <Input id={id} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />}</Field></div>
        <div className="md:col-span-2"><Field label="الوصف">{(id) => <Textarea id={id} rows={3} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />}</Field></div>
        <Field label="نوع التكليف">{(id) => <Select id={id} value={f.scope} onChange={(e) => setF({ ...f, scope: e.target.value as Task['scope'] })}><option value="individual">فردي</option><option value="group">جماعي</option><option value="secretariat">أمانة</option><option value="committee">لجنة</option></Select>}</Field>
        {(f.scope === 'secretariat' || f.scope === 'committee') && <Field label="اسم الأمانة / اللجنة">{(id) => <Input id={id} value={f.scopeName} onChange={(e) => setF({ ...f, scopeName: e.target.value })} />}</Field>}
        <Field label="الأولوية">{(id) => <Select id={id} value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value as Task['priority'] })}>{Object.entries(PRIORITY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}</Field>
        <Field label="الموعد النهائي">{(id) => <Input id={id} type="datetime-local" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} />}</Field>
        <div className="md:col-span-2"><fieldset><legend className="label">المكلَّفون (الأول هو المسؤول)</legend><div className="grid sm:grid-cols-2 gap-1 max-h-40 overflow-auto">{users.map((u) => <label key={u.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.assignees.includes(u.id)} onChange={(e) => setF({ ...f, assignees: e.target.checked ? [...f.assignees, u.id] : f.assignees.filter((x) => x !== u.id) })} />{u.name.replace('حساب تجريبي — ', '')}</label>)}</div></fieldset></div>
      </div>
      <Button className="mt-4" onClick={() => run(() => { act.tasks.create({ title: f.title, description: f.description, assigneeIds: f.assignees, priority: f.priority, dueAt: fromInputDateTime(f.due), scope: f.scope, scopeName: f.scopeName || undefined }); onClose(); }, 'تم إنشاء التكليف وإشعار المكلَّفين')}>إنشاء وإسناد</Button>
    </Modal>
  );
}

function TaskDetail({ t, onClose }: { t: Task; onClose: () => void }) {
  const { me, act, run, db } = useApp();
  const name = useNames();
  const users = useActiveUsers();
  const [note, setNote] = useState(''); const [cm, setCm] = useState(''); const [ck, setCk] = useState(''); const [sub, setSub] = useState(''); const [file, setFile] = useState('');
  const [ext, setExt] = useState({ to: toInputDateTime(new Date(Date.parse(t.dueAt) + 3 * 864e5).toISOString()), reason: '' });
  const [reas, setReas] = useState<string[]>(t.assigneeIds);
  if (!me) return null;
  const assignee = isAssignee(t, me); const reviewer = isReviewer(t, me);
  const blocked = blockedByApproval(t, db.approvals);
  const go = (to: TaskStatus, ok: string, n?: string) => run(() => act.tasks.transition(t.id, to, n), ok);
  return (
    <Modal open onClose={onClose} title={t.title} wide>
      <div className="flex flex-wrap gap-2 mb-2"><Badge tone={STATUS_TONE[t.status]}>{TASK_STATUS_LABELS[t.status]}</Badge><Badge>{PRIORITY_LABELS[t.priority]}</Badge><Badge tone={isOverdue(t) ? 'red' : 'gray'}>الموعد {fmtDateTime(t.dueAt)}</Badge>{t.scopeName && <Badge>{t.scopeName}</Badge>}{blocked && <Badge tone="amber">لا يبدأ قبل اكتمال الاعتماد</Badge>}</div>
      <p className="text-sm mb-1">{t.description}</p><p className="text-xs text-muted mb-3">المكلَّفون: {t.assigneeIds.map(name).join('، ')} — أنشأها {name(t.createdBy)}</p>
      <Progress value={t.progress} />
      {assignee && ['acknowledged', 'in_progress', 'changes_requested'].includes(t.status) && <div className="flex items-center gap-2 mt-2"><label className="text-xs" htmlFor="pr">الإنجاز</label><input id="pr" type="range" min={0} max={99} value={t.progress} onChange={(e) => run(() => act.tasks.setProgress(t.id, +e.target.value))} className="flex-1" /><span className="text-xs w-8">{t.progress}%</span></div>}
      <div className="flex flex-wrap gap-2 my-4">
        {assignee && t.status === 'assigned' && <Button onClick={() => go('acknowledged', 'تم تأكيد الاستلام')}>تأكيد الاستلام</Button>}
        {assignee && ['acknowledged', 'changes_requested'].includes(t.status) && <Button disabled={blocked} onClick={() => go('in_progress', 'بدأ التنفيذ')}>بدء التنفيذ</Button>}
        {assignee && t.status === 'in_progress' && <Button onClick={() => go('submitted', 'تم تسليم النتائج للمراجعة')}>تسليم النتائج</Button>}
        {reviewer && t.status === 'submitted' && <Button onClick={() => go('done', 'تم اعتماد الإنجاز')}>اعتماد الإنجاز</Button>}
        {reviewer && ['submitted', 'done'].includes(t.status) && <><Input aria-label="سبب إعادة الفتح" className="!w-56" placeholder="سبب إعادة الفتح" value={note} onChange={(e) => setNote(e.target.value)} /><Button variant="ghost" onClick={() => go('changes_requested', 'أُعيد فتح المهمة', note)}>إعادة فتح</Button></>}
        {(t.createdBy === me.id) && !['done', 'cancelled'].includes(t.status) && <Button variant="red" onClick={() => go('cancelled', 'أُلغيت المهمة')}>إلغاء</Button>}
      </div>
      <div className="grid md:grid-cols-2 gap-4">
        <div><h3 className="font-bold text-sm mb-1">قائمة التحقق</h3><ul className="space-y-1 text-sm">{t.checklist.map((c) => <li key={c.id}><label className="flex gap-2"><input type="checkbox" checked={c.done} onChange={() => run(() => act.tasks.toggleChecklist(t.id, c.id))} />{c.text}</label></li>)}</ul>
          <div className="flex gap-1 mt-1"><Input aria-label="بند جديد" placeholder="بند جديد" value={ck} onChange={(e) => setCk(e.target.value)} /><Button variant="ghost" onClick={() => run(() => { act.tasks.addChecklist(t.id, ck); setCk(''); })}>+</Button></div></div>
        <div><h3 className="font-bold text-sm mb-1">المهام الفرعية</h3><ul className="space-y-1 text-sm">{t.subtasks.map((c) => <li key={c.id}><label className="flex gap-2"><input type="checkbox" checked={c.done} onChange={() => run(() => act.tasks.toggleSubtask(t.id, c.id))} />{c.title}</label></li>)}</ul>
          <div className="flex gap-1 mt-1"><Input aria-label="مهمة فرعية" placeholder="مهمة فرعية" value={sub} onChange={(e) => setSub(e.target.value)} /><Button variant="ghost" onClick={() => run(() => { act.tasks.addSubtask(t.id, sub); setSub(''); })}>+</Button></div></div>
      </div>
      <h3 className="font-bold text-sm mt-4 mb-1">المرفقات</h3>
      <ul className="text-sm text-muted">{t.attachments.map((a) => <li key={a}>📎 {a}</li>)}{!t.attachments.length && <li>لا مرفقات</li>}</ul>
      <div className="flex gap-1 mt-1"><Input aria-label="اسم المرفق" placeholder="اسم الملف (pdf, png, jpg)" value={file} onChange={(e) => setFile(e.target.value)} /><Button variant="ghost" onClick={() => run(() => { act.tasks.attach(t.id, file); setFile(''); })}>إرفاق</Button></div>
      <p className="text-[11px] text-muted">في Preview يُسجَّل اسم المرفق فقط؛ الرفع الفعلي إلى Supabase Storage في النسخة المستقرة.</p>

      {assignee && !['done', 'cancelled', 'submitted'].includes(t.status) && (
        <div className="mt-4 glass p-3"><h3 className="font-bold text-sm mb-2">طلب تمديد الموعد {t.extension && <Badge tone={t.extension.status === 'pending' ? 'amber' : t.extension.status === 'granted' ? 'green' : 'red'}>{{ pending: 'معلّق', granted: 'تمت الموافقة', denied: 'مرفوض' }[t.extension.status]}</Badge>}</h3>
          <div className="grid sm:grid-cols-3 gap-2"><Input aria-label="موعد جديد" type="datetime-local" value={ext.to} onChange={(e) => setExt({ ...ext, to: e.target.value })} /><Input aria-label="السبب" placeholder="السبب" value={ext.reason} onChange={(e) => setExt({ ...ext, reason: e.target.value })} /><Button variant="ghost" onClick={() => run(() => act.tasks.requestExtension(t.id, fromInputDateTime(ext.to), ext.reason), 'أُرسل طلب التمديد')}>طلب تمديد</Button></div></div>)}
      {reviewer && t.extension?.status === 'pending' && <div className="mt-3 flex gap-2 items-center text-sm">طلب تمديد إلى {fmtDateTime(t.extension.to)} — {t.extension.reason}<Button onClick={() => run(() => act.tasks.decideExtension(t.id, true), 'تمت الموافقة')}>موافقة</Button><Button variant="ghost" onClick={() => run(() => act.tasks.decideExtension(t.id, false), 'تم الرفض')}>رفض</Button></div>}
      {(t.createdBy === me.id || me.roles.includes('media_head')) && !['done', 'cancelled'].includes(t.status) && (
        <div className="mt-3 glass p-3"><h3 className="font-bold text-sm mb-2">إعادة الإسناد</h3><div className="flex flex-wrap gap-2 mb-2">{users.map((u) => <label key={u.id} className="text-xs flex gap-1"><input type="checkbox" checked={reas.includes(u.id)} onChange={(e) => setReas(e.target.checked ? [...reas, u.id] : reas.filter((x) => x !== u.id))} />{u.name.replace('حساب تجريبي — ', '')}</label>)}</div><Button variant="ghost" onClick={() => run(() => act.tasks.reassign(t.id, reas, reas[0]), 'تمت إعادة الإسناد')}>إعادة إسناد</Button></div>)}
      <h3 className="font-bold text-sm mt-4 mb-1">التعليقات</h3>
      <ul className="space-y-1 text-sm mb-2">{t.comments.map((c) => <li key={c.id}><b>{name(c.by)}:</b> {c.text} <span className="text-xs text-muted">{fmtDateTime(c.at)}</span></li>)}</ul>
      <div className="flex gap-1"><Input aria-label="تعليق" placeholder="أضف تعليقًا" value={cm} onChange={(e) => setCm(e.target.value)} /><Button variant="ghost" onClick={() => run(() => { act.tasks.comment(t.id, cm); setCm(''); })}>إرسال</Button></div>
      <h3 className="font-bold text-sm mt-4 mb-1">سجل النشاط</h3>
      <ul className="text-xs text-muted space-y-0.5">{[...t.activity].reverse().map((a, i) => <li key={i}>{fmtDateTime(a.at)} — {name(a.by)}: {a.text}</li>)}</ul>
    </Modal>
  );
}
