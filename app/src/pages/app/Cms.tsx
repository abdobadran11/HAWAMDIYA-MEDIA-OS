import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useApp } from '@/app/context';
import { useNames } from '@/app/hooks';
import { Badge, Button, Card, DemoNotice, Empty, Field, Input, Modal, PageHeader, Select, STATUS_TONE, Tabs, Textarea } from '@/ui/kit';
import { MediaEmbed } from '@/ui/Embed';
import { fmtDateTime, fromInputDateTime, toInputDateTime } from '@/ui/format';
import { BREAKING_TYPES, CONTENT_CATEGORY_LABELS, CONTENT_STATUS_LABELS, CONTENT_TYPE_LABELS, MAX_PINNED, normaliseTags, validateContent } from '@/core/content';
import { ContentArticle } from '@/pages/public/ContentView';
import { previewContent } from '@/data/selectors';
import { parseMediaLink } from '@/core/links';
import { statusOf } from '@/core/approvals';
import type { ContentCategory, ContentItem, ContentStatus, ContentType } from '@/core/types';

export default function Cms() {
  const { db, can } = useApp();
  const [tab, setTab] = useState<'all' | ContentStatus>('all'); const [open, setOpen] = useState<string | null>(null); const [neu, setNeu] = useState(false);
  const [q, setQ] = useState(''); const [type, setType] = useState(''); const [cat, setCat] = useState('');
  const list = db.content.filter((c) => (tab === 'all' || c.status === tab) && (!type || c.type === type) && (!cat || c.category === cat) && (!q.trim() || `${c.title} ${c.tags.join(' ')}`.includes(q.trim())))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const cur = open ? db.content.find((c) => c.id === open) : null;
  return (
    <>
      <PageHeader title="إدارة المحتوى" subtitle="مسودة ← مراجعة ← اعتماد ← جدولة/نشر. لا ينشر المحتوى للعموم قبل اعتماده، ولا يعتمد الكاتب محتواه بنفسه."
        actions={can('content.write') && <Button onClick={() => setNeu(true)}><Plus size={16} /> محتوى جديد</Button>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'all', label: 'الكل', count: db.content.length }, ...(Object.keys(CONTENT_STATUS_LABELS) as ContentStatus[]).map((s) => ({ id: s, label: CONTENT_STATUS_LABELS[s], count: db.content.filter((c) => c.status === s).length }))]} />
      <div className="flex flex-wrap gap-2 my-3" role="search" aria-label="تصفية المحتوى">
        <Input aria-label="بحث في المحتوى" placeholder="بحث بالعنوان أو الوسم" className="!w-56" value={q} onChange={(e) => setQ(e.target.value)} />
        <Select aria-label="تصفية بالنوع" className="!w-40" value={type} onChange={(e) => setType(e.target.value)}><option value="">كل الأنواع</option>{Object.entries(CONTENT_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        <Select aria-label="تصفية بالتصنيف" className="!w-40" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">كل التصنيفات</option>{Object.entries(CONTENT_CATEGORY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
      </div>
      {!list.length ? <Card><Empty title="لا يوجد محتوى" /></Card> : (
        <div className="grid md:grid-cols-2 gap-3">{list.map((c) => <button key={c.id} onClick={() => setOpen(c.id)} className="glass p-4 text-start hover:shadow-glow transition"><div className="flex justify-between gap-2"><b>{c.title}</b><Badge tone={STATUS_TONE[c.status]}>{CONTENT_STATUS_LABELS[c.status]}</Badge></div><p className="text-xs text-muted mt-1">{CONTENT_TYPE_LABELS[c.type]} · {CONTENT_CATEGORY_LABELS[c.category]} · {fmtDateTime(c.updatedAt)}{c.demoSample && ' · عينة تجريبية'}{c.pinned && ' · مثبّت'}{c.breaking && ' · عاجل'}</p></button>)}</div>)}
      {cur && <Editor item={cur} onClose={() => setOpen(null)} />}
      {neu && <Editor onClose={() => setNeu(false)} />}
    </>
  );
}

function Editor({ item, onClose }: { item?: ContentItem; onClose: () => void }) {
  const { me, db, can, act, run } = useApp(); const name = useNames();
  const [f, setF] = useState({ type: (item?.type ?? 'news') as ContentType, title: item?.title ?? '', summary: item?.summary ?? '', body: item?.body ?? '', links: (item?.media ?? []).map((m) => m.url).join('\n'),
    category: (item?.category ?? 'general') as ContentCategory, tags: (item?.tags ?? []).join('، '), cover: item?.cover ?? '', related: item?.relatedEventIds ?? [] as string[] });
  const [showPreview, setShowPreview] = useState(false);
  const [when, setWhen] = useState(toInputDateTime(new Date(Date.now() + 864e5).toISOString()));
  const links = f.links.split('\n').map((x) => x.trim()).filter(Boolean);
  const parsed = links.map((l) => ({ l, p: parseMediaLink(l) }));
  const check = validateContent({ type: item?.type ?? f.type, title: f.title, summary: f.summary, body: f.body, category: f.category, tags: normaliseTags(f.tags), cover: f.cover || undefined, media: parsed.map((x) => x.p) });
  const events = db.calendar.filter((e) => e.kind === 'event' || e.isPublic);
  const apr = item?.approvalId ? db.approvals.find((a) => a.id === item.approvalId) : undefined;
  const mv = (to: ContentStatus, ok: string, at?: string) => run(() => act.content.move(item!.id, to, at), ok);
  if (!me) return null;
  const save = () => run(() => {
    const meta = { category: f.category, tags: normaliseTags(f.tags), cover: f.cover, relatedEventIds: f.related };
    if (item) act.content.edit(item.id, { title: f.title, summary: f.summary, body: f.body, links, ...meta });
    else act.content.create({ type: f.type, title: f.title, summary: f.summary, body: f.body, links, ...meta });
    onClose();
  }, 'تم الحفظ');
  const editable = !item || ['draft', 'unpublished', 'in_review'].includes(item.status) || can('content.write');
  return (
    <Modal open onClose={onClose} title={item ? item.title : 'محتوى جديد'} wide>
      {item && <div className="flex flex-wrap gap-2 mb-3"><Badge tone={STATUS_TONE[item.status]}>{CONTENT_STATUS_LABELS[item.status]}</Badge><Badge>الكاتب {name(item.author)}</Badge>{apr && <Badge tone={STATUS_TONE[statusOf(apr)]}>اعتماد النشر: {statusOf(apr)}</Badge>}{item.scheduledAt && <Badge tone="blue">مجدول {fmtDateTime(item.scheduledAt)}</Badge>}{item.demoSample && <Badge tone="red">عينة تجريبية</Badge>}{item.pinned && <Badge tone="green">مثبّت</Badge>}{item.breaking && <Badge tone="red">عاجل</Badge>}</div>}
      <div className="grid md:grid-cols-2 gap-3">
        {!item && <Field label="النوع">{(i) => <Select id={i} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as ContentType })}>{Object.entries(CONTENT_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}</Field>}
        <div className={item ? 'md:col-span-2' : ''}><Field label="العنوان">{(i) => <Input id={i} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} disabled={!editable} />}</Field></div>
        <Field label="التصنيف">{(i) => <Select id={i} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as ContentCategory })}>{Object.entries(CONTENT_CATEGORY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}</Field>
        <Field label="الوسوم (مفصولة بفاصلة)" hint="حتى 8 وسوم، كل وسم من 2 إلى 30 حرفًا.">{(i) => <Input id={i} value={f.tags} onChange={(e) => setF({ ...f, tags: e.target.value })} />}</Field>
        <Field label="صورة الغلاف" hint="صور الهوية فقط حتى يُفعَّل مخزن الملفات.">{(i) => <Select id={i} value={f.cover} onChange={(e) => setF({ ...f, cover: e.target.value })}><option value="">بدون غلاف</option><option value="brand/cover.jpg">غلاف الهوية</option><option value="brand/logo.jpg">الشعار</option></Select>}</Field>
        <div className="md:col-span-2"><Field label="الملخص">{(i) => <Input id={i} value={f.summary} onChange={(e) => setF({ ...f, summary: e.target.value })} />}</Field></div>
        <div className="md:col-span-2"><Field label="النص">{(i) => <Textarea id={i} rows={6} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />}</Field></div>
        <div className="md:col-span-2"><Field label="روابط وسائط (سطر لكل رابط): Facebook / YouTube / Drive" hint="يُتحقق من الرابط ويُعرض التضمين الرسمي عند السماح، مع زر فتح المصدر الأصلي.">{(i) => <Textarea id={i} rows={3} dir="ltr" value={f.links} onChange={(e) => setF({ ...f, links: e.target.value })} />}</Field></div>
      </div>
      {events.length > 0 && <fieldset className="mt-3"><legend className="text-sm font-bold mb-1">فعاليات مرتبطة (تظهر للعموم فقط إن كانت الفعالية نفسها عامة ومعتمدة)</legend><div className="flex flex-wrap gap-3 text-sm">{events.map((e) => <label key={e.id} className="inline-flex items-center gap-1"><input type="checkbox" checked={f.related.includes(e.id)} onChange={(ev) => setF({ ...f, related: ev.target.checked ? [...f.related, e.id] : f.related.filter((x) => x !== e.id) })} /> {e.title}</label>)}</div></fieldset>}
      {check && <p role="alert" className="text-sm text-red-400 mt-2">{check}</p>}
      <ul className="space-y-3 my-3">{parsed.map(({ l, p }) => <li key={l}>{p.ok ? <><Badge tone="green">رابط صالح</Badge> <MediaEmbed link={p} title="معاينة" advice /></> : <Badge tone="red">{p.error}</Badge>}</li>)}</ul>
      <div className="flex flex-wrap gap-2">
        {can('content.write') && <Button onClick={save} disabled={!!check}>{item ? 'حفظ التعديل (يُسجَّل في سجل التعديلات)' : 'إنشاء مسودة'}</Button>}
        <Button variant="ghost" onClick={() => setShowPreview((v) => !v)} aria-expanded={showPreview}>{showPreview ? 'إخفاء المعاينة' : 'معاينة العرض العام'}</Button>
      </div>
      {showPreview && <div className="mt-3"><p className="text-xs text-muted mb-2">معاينة داخلية لما سيراه الزائر بعد النشر؛ لا تظهر للعموم قبل الاعتماد والنشر.</p>
        <ContentArticle preview c={previewContent(db, { ...(item ?? { id: 'preview', status: 'draft', author: me.id, createdAt: '', updatedAt: '', demoSample: false, revisions: [], images: [], pinned: false, breaking: false }), type: item?.type ?? f.type, title: f.title || 'عنوان المحتوى', summary: f.summary, body: f.body, category: f.category, tags: normaliseTags(f.tags), cover: f.cover || undefined, relatedEventIds: f.related, media: parsed.flatMap((x) => (x.p.ok ? [x.p] : [])) } as ContentItem)} /></div>}
      {item && (
        <div className="glass p-3 mt-4"><h3 className="font-bold text-sm mb-2">دورة النشر</h3>
          <div className="flex flex-wrap gap-2 items-center">
            {item.status === 'draft' && can('content.write') && <><Button variant="ghost" onClick={() => mv('in_review', 'أُرسل للمراجعة')}>إرسال للمراجعة</Button><Button variant="ghost" onClick={() => run(() => act.content.requestPublish(item.id), 'رُفع طلب اعتماد النشر')} disabled={!!item.approvalId}>طلب اعتماد النشر</Button></>}
            {item.status === 'in_review' && <><Button disabled={!can('content.approve')} onClick={() => mv('approved', 'تم الاعتماد')}>اعتماد المحتوى</Button><Button variant="ghost" onClick={() => mv('draft', 'أُعيد للمسودة')}>إعادة للمسودة</Button></>}
            {item.status === 'approved' && can('content.publish') && <><Button onClick={() => mv('published', 'تم النشر')}>نشر الآن</Button><Input aria-label="موعد الجدولة" type="datetime-local" className="!w-52" value={when} onChange={(e) => setWhen(e.target.value)} /><Button variant="ghost" onClick={() => mv('scheduled', 'تمت الجدولة', fromInputDateTime(when))}>جدولة</Button></>}
            {item.status === 'scheduled' && can('content.publish') && <Button onClick={() => mv('published', 'تم النشر')}>نشر الآن</Button>}
            {['published', 'scheduled'].includes(item.status) && can('content.unpublish') && <Button variant="red" onClick={() => mv('unpublished', 'أُلغي النشر')}>إلغاء النشر</Button>}
            {item.status === 'unpublished' && can('content.write') && <Button variant="ghost" onClick={() => mv('draft', 'أُعيد للمسودة')}>إعادة للمسودة</Button>}
          </div>
          {item && can('content.publish') && ['approved', 'scheduled', 'published'].includes(item.status) && (
            <div className="flex flex-wrap gap-4 items-center mt-3 text-sm" role="group" aria-label="إبراز المحتوى">
              <label className="inline-flex items-center gap-1"><input type="checkbox" checked={item.pinned} onChange={(e) => run(() => act.content.setFlags(item.id, { pinned: e.target.checked }), e.target.checked ? 'تم التثبيت' : 'أُلغي التثبيت')} /> تثبيت في أعلى القوائم (حتى {MAX_PINNED})</label>
              {BREAKING_TYPES.includes(item.type) && <label className="inline-flex items-center gap-1"><input type="checkbox" checked={item.breaking} onChange={(e) => run(() => act.content.setFlags(item.id, { breaking: e.target.checked }), e.target.checked ? 'وُسم عاجلًا' : 'أُزيل الوسم العاجل')} /> عاجل (شريط الصفحة الرئيسية)</label>}
            </div>)}
          <DemoNotice>في Preview لا يُربط النشر بصفحة فيسبوك فعليًا؛ تكامل Meta Graph API بنية مستقبلية فقط ولا توجد مزامنة.</DemoNotice>
        </div>)}
      {item && <><h3 className="font-bold text-sm mt-4 mb-1">سجل التعديلات</h3><ul className="text-xs text-muted space-y-0.5">{[...item.revisions].reverse().map((r, i) => <li key={i}>{fmtDateTime(r.at)} — {name(r.by)}: {r.note}</li>)}</ul></>}
    </Modal>
  );
}
