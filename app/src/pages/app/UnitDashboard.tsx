import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarPlus, ExternalLink, FileText, Image as ImageIcon, Newspaper, PlayCircle, UserCheck } from 'lucide-react';
import { useApp } from '@/app/context';
import { useNames } from '@/app/hooks';
import { useWorkUnit } from '@/app/units';
import { CONTENT_STATUS_LABELS, CONTENT_TYPE_LABELS } from '@/core/content';
import { canDecide, statusOf } from '@/core/approvals';
import type { ContentItem, ContentStatus, ContentType } from '@/core/types';
import { SOCIAL_LABELS, SOCIAL_NETWORKS, unitPageOf, validateUnitPage, type UnitPage } from '@/core/unitPages';
import { unitName, unitOf, type UnitId } from '@/core/units';
import { Badge, Button, Card, Empty, Field, Input, PageHeader, Select, Stat, STATUS_TONE, Tabs, Textarea } from '@/ui/kit';
import { fmtDate, num } from '@/ui/format';
import { ImageField } from '@/ui/Uploader';
import { ContentEditor } from './ContentEditor';

const QUICK: { type: ContentType; label: string; icon: typeof Newspaper }[] = [
  { type: 'news', label: 'خبر', icon: Newspaper }, { type: 'album', label: 'صور', icon: ImageIcon }, { type: 'video', label: 'فيديو', icon: PlayCircle }, { type: 'document', label: 'مستند', icon: FileText },
];

export default function UnitDashboard() {
  const { can } = useApp(); const work = useWorkUnit(); const [tab, setTab] = useState<'content' | 'page'>('content');
  const unit = work.page;
  if (!unit) return <Card><Empty title="لم تُحدَّد أمانتك بعد" /></Card>;
  return (
    <>
      <PageHeader title={unitName(unit)} actions={<>
        {work.central && <Select aria-label="الأمانة" className="!w-auto" value={unit} onChange={(e) => work.set(e.target.value)}>{work.units.map((id) => <option key={id} value={id}>{unitName(id)}</option>)}</Select>}
        <Link className="btn btn-ghost" to={`/unit/${unit}`}><ExternalLink size={15} /> صفحة الأمانة</Link></>} />
      {can('site.manage') && <Tabs value={tab} onChange={setTab} tabs={[{ id: 'content', label: 'المحتوى' }, { id: 'page', label: 'بيانات الصفحة' }]} />}
      <div className="mt-4">{tab === 'page' && can('site.manage') ? <PageForm key={unit} unit={unit} /> : <Overview unit={unit} />}</div>
    </>
  );
}

function Overview({ unit }: { unit: UnitId }) {
  const { db, me, can, act, store, runAsync } = useApp(); const name = useNames();
  const [neu, setNeu] = useState<ContentType | null>(null); const [open, setOpen] = useState<string | null>(null);
  const items = db.content.filter((c) => unitOf(c) === unit).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const count = (...s: ContentStatus[]) => items.filter((c) => s.includes(c.status)).length;
  const requestOf = (c: ContentItem) => db.approvals.find((a) => a.id === c.approvalId);
  const mine = me ? items.filter((c) => { const r = requestOf(c); return c.status === 'in_review' && r && statusOf(r) === 'pending' && canDecide(r, me, db.accounts).ok; }) : [];
  const applicants = db.accounts.filter((a) => a.status === 'pending' && (!a.requestedUnit || a.requestedUnit === unit));
  const current = items.find((c) => c.id === open);
  const publish = (c: ContentItem) => runAsync(async () => {
    act.approvals.decide(c.approvalId!, 'approve', ''); await store.flush();
    if (can('content.publish')) act.content.move(c.id, 'published');
  }, can('content.publish') ? 'اعتُمد ونُشر' : 'تم الاعتماد');
  return (
    <div className="space-y-5">
      {can('content.write') && <section aria-label="إضافة محتوى" className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {QUICK.map(({ type, label, icon: Icon }) => <button key={type} className="glass flex flex-col items-center gap-2 p-4 font-bold transition hover:shadow-glow" onClick={() => setNeu(type)}><Icon className="text-gold" />{label}</button>)}
        {can('calendar.manage') && <Link to="/app/calendar" className="glass flex flex-col items-center gap-2 p-4 font-bold transition hover:shadow-glow"><CalendarPlus className="text-gold" />موعد</Link>}
      </section>}
      <div className="grid grid-cols-3 gap-3"><Stat label="مسودات" value={num(count('draft', 'unpublished'))} /><Stat label="بانتظار الاعتماد" value={num(count('in_review'))} /><Stat label="منشور" value={num(count('published'))} /></div>
      {applicants.length > 0 && can('accounts.review') && <Card className="flex flex-wrap items-center gap-3"><UserCheck className="text-gold" /><b className="flex-1">طلبات انضمام جديدة: {num(applicants.length)}</b><Link className="btn btn-gold" to="/app/admin">مراجعة</Link></Card>}
      {mine.length > 0 && <Card><h2 className="card-title mb-3">بانتظار قرارك</h2><ul className="space-y-2">{mine.map((c) => (
        <li key={c.id} className="flex flex-wrap items-center gap-2 border-b border-gold/10 pb-2"><span className="min-w-0 flex-1"><b className="block truncate">{c.title}</b><span className="text-xs text-muted">{CONTENT_TYPE_LABELS[c.type]} · {name(c.author)}</span></span>
          <Button variant="ghost" onClick={() => setOpen(c.id)}>عرض</Button><Button aria-label={`اعتماد ${c.title}`} onClick={() => void publish(c)}>{can('content.publish') ? 'اعتماد ونشر' : 'اعتماد'}</Button></li>))}</ul></Card>}
      <Card><div className="mb-3 flex justify-between"><h2 className="card-title">آخر المحتوى</h2><Link className="link text-sm" to="/app/cms">الكل</Link></div>
        {items.length ? <ul className="space-y-1">{items.slice(0, 8).map((c) => <li key={c.id}><button className="flex w-full items-center gap-2 rounded-xl px-2 py-2 text-start hover:bg-gold/10" onClick={() => setOpen(c.id)}><span className="min-w-0 flex-1 truncate font-semibold">{c.title}</span><span className="text-xs text-muted">{fmtDate(c.updatedAt)}</span><Badge tone={STATUS_TONE[c.status]}>{CONTENT_STATUS_LABELS[c.status]}</Badge></button></li>)}</ul> : <Empty title="ابدأ بإضافة أول خبر" />}</Card>
      {neu && <ContentEditor type={neu} onClose={() => setNeu(null)} />}
      {current && <ContentEditor item={current} onClose={() => setOpen(null)} />}
    </div>
  );
}

function PageForm({ unit }: { unit: UnitId }) {
  const { db, act, run } = useApp(); const saved = unitPageOf(db.unitPages, unit);
  const [page, setPage] = useState<UnitPage>(saved); const set = (p: Partial<UnitPage>) => setPage((now) => ({ ...now, ...p }));
  const problem = validateUnitPage(page);
  const text = (key: 'secretary' | 'phone' | 'email' | 'address', label: string, ltr = false) => <Field label={label}>{(id) => <Input id={id} dir={ltr ? 'ltr' : undefined} value={page[key]} onChange={(e) => set({ [key]: e.target.value })} />}</Field>;
  return (
    <Card>
      <div className="mb-4 flex flex-wrap gap-6"><ImageField label="الشعار" unit={unit} value={page.logo} onChange={(logo) => set({ logo })} /><ImageField label="الغلاف" unit={unit} value={page.cover} onChange={(cover) => set({ cover })} /></div>
      <Field label="عن الأمانة">{(id) => <Textarea id={id} rows={5} maxLength={3000} value={page.about} onChange={(e) => set({ about: e.target.value })} />}</Field>
      <div className="mt-3 grid gap-3 md:grid-cols-2">{text('secretary', 'أمين الأمانة')}{text('phone', 'الهاتف', true)}{text('email', 'البريد الإلكتروني', true)}{text('address', 'العنوان')}
        {SOCIAL_NETWORKS.map((n) => <Field key={n} label={SOCIAL_LABELS[n]}>{(id) => <Input id={id} dir="ltr" placeholder={`https://www.${n}.com/`} value={page[n] ?? ''} onChange={(e) => set({ [n]: e.target.value })} />}</Field>)}</div>
      {problem && <p role="alert" className="mt-3 text-sm text-red-300">{problem}</p>}
      <p className="mt-3 text-xs text-muted">تظهر هذه البيانات للجميع فور الحفظ.</p>
      <Button className="mt-2" disabled={!!problem} onClick={() => run(() => act.site.savePage(page), 'حُفظت بيانات الصفحة')}>حفظ</Button>
    </Card>
  );
}
