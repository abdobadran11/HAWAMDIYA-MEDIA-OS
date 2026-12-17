import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useApp } from '@/app/context';
import { Badge, Button, Card, DemoNotice, Empty, Field, Input, Modal, PageHeader, Select, Textarea } from '@/ui/kit';
import { fmtDate } from '@/ui/format';
import { searchDocs } from '@/core/arabic';
import { visibleKb } from '@/data/search';
import type { KbArticle, KbSection, KbStatus } from '@/core/types';

export const KB_SECTIONS: Record<KbSection, string> = {
  structure: 'الهيكل التنظيمي', secretariats: 'دليل الأمانات', committees: 'دليل اللجان', roles: 'دليل الأدوار', jobs: 'الوصف الوظيفي', powers: 'الاختصاصات', hierarchy: 'التسلسل الإداري',
  procedures: 'إجراءات العمل', regulations: 'اللوائح والتعليمات', reports: 'دليل التقارير', meetings: 'تنظيم الاجتماعات', events: 'تنظيم الفعاليات', media: 'العمل الإعلامي', training: 'المواد التدريبية', faq: 'الأسئلة الشائعة',
};
const ST: Record<KbStatus, string> = { draft: 'مسودة', in_review: 'قيد المراجعة', approved: 'معتمد داخليًا', published: 'منشور للعموم' };

export default function Kb() {
  const { me, db, can } = useApp();
  const [sp] = useSearchParams();
  const [section, setSection] = useState<KbSection | ''>(''); const [q, setQ] = useState(''); const [open, setOpen] = useState<string | null>(sp.get('open')); const [edit, setEdit] = useState<KbArticle | 'new' | null>(null);
  const all = useMemo(() => (me ? visibleKb(db, me) : []), [db, me]);
  const list = useMemo(() => { const base = all.filter((a) => !section || a.section === section); return q.trim() ? searchDocs(base.map((a) => ({ ...a, body: a.body })), q) : base; }, [all, section, q]);
  const cur = open ? all.find((a) => a.id === open) : null;
  return (
    <>
      <PageHeader title="الدليل التنظيمي والمعرفي" subtitle="مرجع داخلي. المحتوى المستخرج من المستندات يمر بدورة مراجعة واعتماد قبل أي نشر عام؛ والمحتوى التجريبي لا يُنشر للعموم أبدًا."
        actions={can('kb.manage') && <Button onClick={() => setEdit('new')}><Plus size={16} /> مقالة جديدة</Button>} />
      <DemoNotice>محتوى Preview مُلخَّص بصياغة تشغيلية غير حساسة وقيد المراجعة. المصدر المرجعي مذكور برقم المستند والصفحة فقط، ولا تُنشر نصوص المستندات.</DemoNotice>
      <div className="grid md:grid-cols-[220px_1fr] gap-4">
        <nav aria-label="أقسام الدليل" className="glass p-2 h-fit"><ul>{[['', 'الكل'], ...Object.entries(KB_SECTIONS)].map(([k, v]) => <li key={k}><button onClick={() => setSection(k as KbSection | '')} aria-current={section === k} className={`w-full text-start px-3 py-1.5 rounded-lg text-sm font-semibold ${section === k ? 'bg-gold/20 text-gold-300' : 'hover:bg-white/5'}`}>{v} <span className="text-muted text-xs">({all.filter((a) => !k || a.section === k).length})</span></button></li>)}</ul></nav>
        <div>
          <form role="search" onSubmit={(e) => e.preventDefault()} className="mb-3"><label className="sr-only" htmlFor="kq">بحث في الدليل</label><Input id="kq" placeholder="بحث عربي في الدليل (يتجاهل التشكيل والهمزات)…" value={q} onChange={(e) => setQ(e.target.value)} /></form>
          {!list.length ? <Card><Empty title="لا توجد مقالات" /></Card> : <ul className="grid sm:grid-cols-2 gap-3">{list.map((a) => <li key={a.id}><button className="glass p-4 text-start w-full h-full hover:shadow-glow transition" onClick={() => setOpen(a.id)}><div className="flex justify-between gap-2"><b>{a.title}</b><Badge tone={a.status === 'published' ? 'green' : a.status === 'approved' ? 'blue' : 'amber'}>{ST[a.status]}</Badge></div><p className="text-xs text-muted mt-1">{KB_SECTIONS[a.section]}{a.demoSample && ' · قيد المراجعة (عينة)'}</p></button></li>)}</ul>}
        </div>
      </div>
      {cur && <Article a={cur} onClose={() => setOpen(null)} onEdit={() => { setEdit(cur); setOpen(null); }} />}
      {edit && <Editor a={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function Article({ a, onClose, onEdit }: { a: KbArticle; onClose: () => void; onEdit: () => void }) {
  const { can, act, run } = useApp();
  const r = a.role;
  const next: Record<KbStatus, { to: KbStatus; label: string; perm: Parameters<typeof can>[0] } | null> = { draft: { to: 'in_review', label: 'إرسال للمراجعة', perm: 'kb.manage' }, in_review: { to: 'approved', label: 'اعتماد داخلي', perm: 'kb.review' }, approved: { to: 'published', label: 'نشر للعموم', perm: 'kb.publish' }, published: null };
  const n = next[a.status];
  return (
    <Modal open onClose={onClose} title={a.title} wide>
      <div className="flex flex-wrap gap-2 mb-3"><Badge>{KB_SECTIONS[a.section]}</Badge><Badge tone="amber">{ST[a.status]}</Badge>{a.demoSample && <Badge tone="red">قيد المراجعة — لا يُنشر للعموم</Badge>}</div>
      <p className="whitespace-pre-line leading-8 text-sm">{a.body}</p>
      {r && (
        <div className="grid md:grid-cols-2 gap-3 mt-4">
          <Block t="المسمى الوظيفي" items={[r.title]} /><Block t="المسؤول المباشر" items={[r.reportsTo]} /><Block t="المسؤوليات" items={r.responsibilities} /><Block t="الاختصاصات" items={r.powers} />
          <Block t="الصلاحيات المعتمدة" items={[r.approvedPermissions]} /><Block t="الجهات التي يتعامل معها" items={r.interactsWith} /><Block t="التقارير المطلوبة" items={r.requiredReports} /><Block t="إجراءات العمل" items={r.procedures} /><Block t="المهام المرتبطة" items={r.relatedTasks} />
        </div>)}
      <p className="text-xs text-muted mt-4 border-t border-gold/15 pt-2">المصدر المرجعي: {a.source ? `المستند ${a.source.doc} — صفحة ${a.source.page}` : 'غير محدد'} · آخر تحديث {fmtDate(a.updatedAt)}</p>
      <div className="flex flex-wrap gap-2 mt-3">{can('kb.manage') && <Button variant="ghost" onClick={onEdit}>تعديل (يعيده إلى مسودة)</Button>}{n && can(n.perm) && !(n.to === 'published' && a.demoSample) && <Button onClick={() => run(() => act.kb.move(a.id, n.to), 'تم الانتقال')}>{n.label}</Button>}{n?.to === 'published' && a.demoSample && <span className="text-xs text-muted self-center">العينات التجريبية لا تُنشر للعموم</span>}</div>
    </Modal>
  );
}
const Block = ({ t, items }: { t: string; items: string[] }) => <div className="glass p-3"><h3 className="font-bold text-sm text-gold-300 mb-1">{t}</h3><ul className="text-sm list-disc ps-5 space-y-0.5">{items.filter(Boolean).map((x, i) => <li key={i}>{x}</li>)}</ul></div>;

function Editor({ a, onClose }: { a?: KbArticle; onClose: () => void }) {
  const { act, run } = useApp();
  const [f, setF] = useState({ title: a?.title ?? '', section: (a?.section ?? 'procedures') as KbSection, body: a?.body ?? '', tags: (a?.tags ?? []).join('، '), doc: a?.source?.doc ?? '', page: String(a?.source?.page ?? '') });
  return (
    <Modal open onClose={onClose} title={a ? 'تعديل مقالة' : 'مقالة جديدة'} wide>
      <div className="grid md:grid-cols-2 gap-3">
        <Field label="العنوان">{(i) => <Input id={i} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />}</Field>
        <Field label="القسم">{(i) => <Select id={i} value={f.section} onChange={(e) => setF({ ...f, section: e.target.value as KbSection })}>{Object.entries(KB_SECTIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}</Field>
        <div className="md:col-span-2"><Field label="النص">{(i) => <Textarea id={i} rows={8} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />}</Field></div>
        <Field label="الوسوم">{(i) => <Input id={i} value={f.tags} onChange={(e) => setF({ ...f, tags: e.target.value })} />}</Field>
        <div className="grid grid-cols-2 gap-2"><Field label="رقم المستند المرجعي">{(i) => <Input id={i} value={f.doc} onChange={(e) => setF({ ...f, doc: e.target.value })} />}</Field><Field label="الصفحة">{(i) => <Input id={i} type="number" min={1} value={f.page} onChange={(e) => setF({ ...f, page: e.target.value })} />}</Field></div>
      </div>
      <Button className="mt-4" onClick={() => run(() => { act.kb.save({ id: a?.id, title: f.title, section: f.section, body: f.body, tags: f.tags.split(/[,،]/).map((t) => t.trim()).filter(Boolean), source: f.doc && Number(f.page) ? { doc: f.doc, page: Number(f.page) } : null }); onClose(); }, 'حُفظت كمسودة وتحتاج إلى المراجعة')}>حفظ كمسودة</Button>
    </Modal>
  );
}
export type { KbStatus };
