import { useState } from 'react';
import { useApp } from '@/app/context';
import { useNames } from '@/app/hooks';
import { Badge, Button, Card, Empty, Field, Input, PageHeader, Progress, Select, Tabs } from '@/ui/kit';
import { fmtDate } from '@/ui/format';
import { ROLE_LABELS } from '@/core/roles';
import { isAssignee } from '@/core/tasks';

const CRITERIA = ['الجودة', 'الالتزام بالموعد', 'التعاون', 'الالتزام بالهوية والتعليمات'];

export default function Team() {
  const { me, db, can, act, run } = useApp(); const name = useNames();
  const [tab, setTab] = useState<'dir' | 'train' | 'eval'>('dir'); const [skill, setSkill] = useState('');
  const [ev, setEv] = useState({ task: '', score: CRITERIA.map(() => 4) });
  if (!me) return null;
  const members = db.accounts.filter((a) => a.status === 'active');
  const doneTasks = db.tasks.filter((t) => t.status === 'done');
  const trainees = (tid: string) => members.find((m) => m.id === tid);
  return (
    <>
      <PageHeader title="الفريق والتدريب" subtitle="دليل الفريق ومهامه والتدريب. التقييم وفق معايير وظيفية معلنة فقط، دون استنتاج صفات شخصية أو سياسية." />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'dir', label: 'دليل الفريق', count: members.length }, { id: 'train', label: 'التدريب' }, ...(can('tasks.review') ? [{ id: 'eval' as const, label: 'تقييم الأعمال' }] : [])]} />
      {tab === 'dir' && <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3">{members.map((m) => {
        const cur = db.tasks.filter((t) => isAssignee(t, m) && !['done', 'cancelled'].includes(t.status)); const past = db.tasks.filter((t) => isAssignee(t, m) && t.status === 'done');
        const showTasks = can('tasks.view_all') || m.id === me.id;
        return <Card key={m.id} as="article"><h2 className="font-black">{name(m.id)}</h2><p className="text-xs text-muted">{m.orgTitle}</p><div className="flex flex-wrap gap-1 my-2">{m.roles.map((r) => <Badge key={r} tone="gold">{ROLE_LABELS[r]}</Badge>)}</div>{m.skills.length > 0 && <p className="text-xs">المهارات: {m.skills.join('، ')}</p>}{showTasks && <p className="text-xs text-muted mt-1">تكليفات حالية: {cur.length} · سابقة: {past.length}</p>}</Card>; })}</div>}
      {tab === 'train' && <div className="grid md:grid-cols-2 gap-4">
        <div className="space-y-3">{db.training.map((p) => { const done = p.completed.includes(me.id); return <Card key={p.id}><h2 className="font-black">{p.title}</h2><ul className="list-disc ps-5 text-sm my-2">{p.materials.map((m) => <li key={m}>{m}</li>)}</ul><div className="flex items-center gap-3"><Progress value={Math.round((p.completed.length / Math.max(1, members.length)) * 100)} label="إكمال الفريق" /><span className="text-xs text-muted whitespace-nowrap">{p.completed.length}/{members.length}</span></div>{done ? <Badge tone="green">أكملتَه</Badge> : <Button className="mt-2" onClick={() => run(() => act.team.completeTraining(p.id), 'سُجّل إكمال التدريب')}>تسجيل إكمال</Button>}</Card>; })}{!db.training.length && <Card><Empty title="لا برامج تدريبية" /></Card>}</div>
        <Card><h2 className="font-black mb-2">طلب تطوير مهارة</h2><div className="flex gap-2"><Input aria-label="المهارة" placeholder="مثال: مونتاج متقدم" value={skill} onChange={(e) => setSkill(e.target.value)} /><Button onClick={() => run(() => { act.team.requestSkill(skill); setSkill(''); }, 'أُرسل الطلب')}>إرسال</Button></div>
          <ul className="text-sm mt-3 space-y-1">{db.skillRequests.filter((s) => s.userId === me.id || can('team.manage')).map((s) => <li key={s.id}>{can('team.manage') && `${name(s.userId)}: `}{s.skill} <span className="text-xs text-muted">({fmtDate(s.at)})</span></li>)}</ul></Card></div>}
      {tab === 'eval' && can('tasks.review') && <div className="grid md:grid-cols-2 gap-4">
        <Card><h2 className="font-black mb-2">تقييم مهمة منجزة</h2><Field label="المهمة المنجزة">{(i) => <Select id={i} value={ev.task} onChange={(e) => setEv({ ...ev, task: e.target.value })}><option value="">اختر</option>{doneTasks.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}</Select>}</Field>
          {CRITERIA.map((c, i) => <div key={c} className="flex items-center gap-2 mt-2"><label className="text-sm flex-1" htmlFor={`cr${i}`}>{c}</label><input id={`cr${i}`} type="range" min={1} max={5} value={ev.score[i]} onChange={(e) => setEv({ ...ev, score: ev.score.map((s, j) => (j === i ? +e.target.value : s)) })} /><span className="w-4 text-sm">{ev.score[i]}</span></div>)}
          <Button className="mt-3" onClick={() => run(() => { const t = db.tasks.find((x) => x.id === ev.task); if (!t) throw new Error('اختر مهمة'); act.team.evaluate(t.id, t.responsibleId, CRITERIA.map((name, i) => ({ name, score: ev.score[i] }))); }, 'سُجّل التقييم')}>حفظ التقييم</Button>
          <p className="text-xs text-muted mt-2">معايير وظيفية فقط. لا تُسجَّل ملاحظات شخصية، ولا يجوز تقييم النفس.</p></Card>
        <Card><h2 className="font-black mb-2">التقييمات المسجلة</h2><ul className="text-sm space-y-1">{db.evaluations.map((e) => <li key={e.id}>{trainees(e.userId) ? name(e.userId) : '—'} — {db.tasks.find((t) => t.id === e.taskId)?.title}: {e.criteria.map((c) => `${c.name} ${c.score}`).join(' · ')}</li>)}{!db.evaluations.length && <li className="text-muted">لا تقييمات</li>}</ul></Card></div>}
    </>
  );
}
