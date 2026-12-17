import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useApp } from '@/app/context';
import { Badge, Button, Card, DemoNotice, Empty, Field, Input, Modal, PageHeader, Select, Textarea } from '@/ui/kit';
import { LEGAL_KINDS, LEGAL_KIND_LABELS, acceptanceCount, consentState, type LegalDoc, type LegalKind, type LegalStatus } from '@/core/legal';
import { fmtDateTime } from '@/ui/format';

const STATUS_LABEL: Record<LegalStatus, string> = { draft: 'مسودة — غير معتمدة', in_review: 'قيد المراجعة — غير معتمدة', approved: 'معتمدة', retired: 'مسحوبة' };
const TONE: Record<LegalStatus, 'gray' | 'gold' | 'green' | 'red'> = { draft: 'gray', in_review: 'gold', approved: 'green', retired: 'red' };

/** Legal documents and the consent log. Drafts are never presented as in force; consent exists only for approved documents. */
export default function Legal() {
  const { db, me, act, run, can } = useApp();
  const [edit, setEdit] = useState<Partial<LegalDoc> | null>(null);
  const [open, setOpen] = useState<LegalDoc | null>(null);
  const [reason, setReason] = useState('');
  if (!me) return null;
  const active = db.accounts.filter((a) => a.status === 'active').map((a) => a.id);
  const mine = db.consents.filter((c) => c.userId === me.id).slice().reverse();
  const title = (id: string) => db.legalDocs.find((d) => d.id === id)?.title ?? id;
  return (
    <>
      <PageHeader title="الوثائق القانونية وسجل الموافقات" subtitle="الوثائق الحقيقية هنا مسودات هندسية بانتظار اعتماد المالك ومراجعة قانونية؛ لا موافقة تُسجَّل إلا على وثيقة معتمدة."
        actions={can('legal.manage') && <Button onClick={() => setEdit({ kind: 'terms', title: '', summary: '', body: '' })}><Plus size={16} /> مسودة جديدة</Button>} />
      <DemoNotice>الوثيقة التجريبية وحدها «معتمدة»، وهي لعرض مسار الموافقة فقط ولا أثر قانوني لها. اعتماد وثيقة حقيقية يتطلب صلاحية لا يملكها أي دور حاليًا.</DemoNotice>
      <div className="grid lg:grid-cols-2 gap-4 mt-4">
        {db.legalDocs.map((d) => {
          const st = consentState(db.consents, me.id, d); const acc = acceptanceCount(db.consents, d, active);
          return (
            <Card key={d.id} as="article">
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-black">{d.title}</h2>
                <Badge tone={TONE[d.status]}>{STATUS_LABEL[d.status]}</Badge>
              </div>
              <p className="text-xs text-muted mt-1">{LEGAL_KIND_LABELS[d.kind]} · الإصدار {d.version}{d.demo ? ' · تجريبية' : ''}</p>
              <p className="text-sm mt-2 line-clamp-3">{d.summary}</p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button variant="ghost" onClick={() => setOpen(d)}>قراءة النص</Button>
                {d.status === 'approved' && st !== 'accepted' && <Button onClick={() => run(() => act.legal.consent(d.id), 'سُجّلت موافقتك على هذا الإصدار')}>أوافق</Button>}
                {d.status === 'approved' && st === 'accepted' && <><Badge tone="green">وافقتَ على هذا الإصدار</Badge><Button variant="ghost" onClick={() => run(() => act.legal.consent(d.id, 'withdrawn'), 'سُحبت موافقتك')}>سحب الموافقة</Button></>}
                {d.status !== 'approved' && <span className="text-xs text-muted">لا تُسجَّل موافقة قبل الاعتماد</span>}
                {can('legal.manage') && !d.demo && <Button variant="ghost" onClick={() => setEdit(d)}>تحرير</Button>}
                {can('legal.manage') && d.status === 'draft' && <Button variant="ghost" onClick={() => run(() => act.legal.submit(d.id), 'رُفعت للمراجعة')}>رفع للاعتماد</Button>}
                {can('legal.approve') && d.status === 'in_review' && <>
                  <Button onClick={() => run(() => act.legal.decide(d.id, true), 'اعتُمدت')}>اعتماد</Button>
                  <Button variant="red" onClick={() => run(() => act.legal.decide(d.id, false, reason), 'أُعيدت للتعديل')}>إرجاع</Button>
                </>}
              </div>
              {d.status === 'approved' && <p className="text-xs text-muted mt-2">الموافقات على هذا الإصدار: {acc.accepted} من {acc.of} حسابًا نشطًا</p>}
            </Card>
          );
        })}
      </div>
      {can('legal.approve') && <div className="mt-3 max-w-md"><Field label="سبب الإرجاع (عند الإرجاع)">{(i) => <Input id={i} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field></div>}

      <Card className="mt-4">
        <h2 className="font-black mb-2">سجل موافقاتي</h2>
        {mine.length === 0 ? <Empty title="لا موافقات مسجّلة" text="يظهر هنا ما وافقتَ عليه أو سحبته، مع رقم الإصدار والوقت." /> : (
          <ul className="space-y-1 text-sm">{mine.map((c) => <li key={c.id} className="glass p-2 flex justify-between gap-2"><span>{title(c.docId)} — إصدار {c.version}</span><span className="text-muted">{c.kind === 'accepted' ? 'موافقة' : 'سحب'} · {fmtDateTime(c.at)}</span></li>)}</ul>
        )}
        <p className="text-xs text-muted mt-2">السجل إلحاقي: لا يُعدَّل ولا يُحذف؛ السحب إدخال جديد. تعديل جوهري لوثيقة يرفع إصدارها فلا تُحتسب الموافقات القديمة عليه.</p>
      </Card>

      <Modal open={!!open} onClose={() => setOpen(null)} title={open?.title ?? ''} wide>
        {open && <><p className="text-xs text-amber-300 mb-2">{STATUS_LABEL[open.status]}{open.status !== 'approved' ? ' — ليست نافذة المفعول' : ''}</p><div className="whitespace-pre-wrap text-sm leading-7">{open.body}</div></>}
      </Modal>
      {edit && <LegalForm initial={edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function LegalForm({ initial, onClose }: { initial: Partial<LegalDoc>; onClose: () => void }) {
  const { act, run } = useApp();
  const [f, setF] = useState({ kind: 'terms' as LegalKind, title: '', summary: '', body: '', ...initial });
  return (
    <Modal open onClose={onClose} title={initial.id ? 'تحرير وثيقة' : 'مسودة جديدة'} wide>
      {initial.status === 'approved' && <p className="text-sm text-amber-300 mb-2">تعديل وثيقة معتمدة يرفع إصدارها ويعيدها «مسودة»، فلا تُحتسب الموافقات السابقة.</p>}
      <div className="grid gap-3">
        <Field label="النوع">{(i) => <Select id={i} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as LegalKind })}>{LEGAL_KINDS.filter((k) => k !== 'demo').map((k) => <option key={k} value={k}>{LEGAL_KIND_LABELS[k]}</option>)}</Select>}</Field>
        <Field label="العنوان">{(i) => <Input id={i} maxLength={160} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />}</Field>
        <Field label="ملخص">{(i) => <Input id={i} maxLength={400} value={f.summary} onChange={(e) => setF({ ...f, summary: e.target.value })} />}</Field>
        <Field label="النص" hint="نص عادي فقط؛ تُرفض وسوم HTML.">{(i) => <Textarea id={i} rows={10} maxLength={20000} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />}</Field>
      </div>
      <div className="mt-4 flex gap-2"><Button onClick={() => run(() => { act.legal.save({ ...f }); onClose(); }, 'حُفظت كمسودة')}>حفظ</Button><Button variant="ghost" onClick={onClose}>إلغاء</Button></div>
    </Modal>
  );
}
