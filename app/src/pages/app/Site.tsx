import { useState } from 'react';
import { ArrowDown, ArrowUp, Eye, EyeOff, Plus, Trash2 } from 'lucide-react';
import { useApp } from '@/app/context';
import { Badge, Button, Card, DemoNotice, Empty, Field, Input, Modal, PageHeader, Select, Tabs, Textarea } from '@/ui/kit';
import { BannerCarousel, Ticker } from '@/pages/public/HomeParts';
import { COLLECTOR_PROVIDES } from '@/core/analytics';
import { COUNTER_LABELS, COUNTER_SOURCE, SECTION_LABELS, toPublicBanner, type Banner, type BannerKind } from '@/core/site';
import { SHARED_UNIT } from '@/core/units';
import { ImageField } from '@/ui/Uploader';
import { fmtDateTime } from '@/ui/format';
import { IntroSettings } from './IntroSettings';
import { useNames } from '@/app/hooks';

const KIND_LABELS: Record<BannerKind, string> = { image: 'بنر صورة', video: 'بنر فيديو', text: 'نص متحرك', ticker: 'شريط عاجل' };
const STATUS_LABELS: Record<Banner['status'], string> = { draft: 'مسودة', in_review: 'قيد المراجعة', approved: 'معتمد' };
const TONE: Record<Banner['status'], 'gray' | 'gold' | 'green'> = { draft: 'gray', in_review: 'gold', approved: 'green' };

export default function Site() {
  const { db, me, act, run, can, mode } = useApp();
  const name = useNames();
  const [tab, setTab] = useState<'intro' | 'sections' | 'banners' | 'counters'>('banners');
  const [edit, setEdit] = useState<Partial<Banner> | null>(null);
  const [preview, setPreview] = useState<Banner | null>(null);
  if (!me) return null;
  const cfg = db.site;
  const canManage = can('site.manage');
  return (
    <>
      <PageHeader title="الصفحة الرئيسية والبنرات" subtitle="الافتتاحية وترتيب الأقسام والبنرات." />
      {mode === 'preview' && <DemoNotice>التغييرات هنا تُحفظ على هذا الجهاز فقط.</DemoNotice>}
      <Tabs tabs={[{ id: 'intro', label: 'الافتتاحية' }, { id: 'banners', label: 'البنرات', count: cfg.banners.length }, { id: 'sections', label: 'أقسام الرئيسية' }, { id: 'counters', label: 'العدادات' }]} value={tab} onChange={setTab} />

      {tab === 'intro' && <IntroSettings key={cfg.version} canManage={canManage} />}
      {tab === 'sections' && (
        <Card>
          <ul className="space-y-2">{cfg.sections.map((s, i) => (
            <li key={s.id} className="glass p-3 flex items-center justify-between gap-2">
              <span className="font-semibold">{SECTION_LABELS[s.id]} {!s.visible && <Badge>مخفي</Badge>}</span>
              <span className="flex gap-1">
                <Button variant="ghost" disabled={!canManage || i === 0} aria-label={`رفع ${SECTION_LABELS[s.id]}`} onClick={() => run(() => act.site.moveSection(s.id, -1))}><ArrowUp size={14} /></Button>
                <Button variant="ghost" disabled={!canManage || i === cfg.sections.length - 1} aria-label={`خفض ${SECTION_LABELS[s.id]}`} onClick={() => run(() => act.site.moveSection(s.id, 1))}><ArrowDown size={14} /></Button>
                <Button variant="ghost" disabled={!canManage} onClick={() => run(() => act.site.setSection(s.id, !s.visible), s.visible ? 'أُخفي القسم' : 'أُظهر القسم')}>{s.visible ? <><EyeOff size={14} /> إخفاء</> : <><Eye size={14} /> إظهار</>}</Button>
              </span>
            </li>))}</ul>
          <label className="flex items-center gap-2 mt-3 text-sm"><input type="checkbox" disabled={!canManage} checked={cfg.autoplay} onChange={(e) => run(() => act.site.setAutoplay(e.target.checked))} /> تقليب البنرات تلقائيًا (يُعطَّل تلقائيًا لمن يفضّل تقليل الحركة)</label>
        </Card>
      )}

      {tab === 'counters' && (
        <Card>
          <ul className="space-y-2">{cfg.counters.filter((c) => mode === 'preview' || COLLECTOR_PROVIDES[c.key]).map((c) => (
            <li key={c.key} className="glass p-3 flex items-center justify-between gap-2">
              <span>{COUNTER_LABELS[c.key]} {mode === 'preview' && <Badge tone={COUNTER_SOURCE[c.key] === 'content' ? 'green' : COLLECTOR_PROVIDES[c.key] ? 'gold' : 'gray'}>{COUNTER_SOURCE[c.key] === 'content' ? 'من المحتوى المنشور فعليًا' : COLLECTOR_PROVIDES[c.key] ? 'عدّاد مجمّع بلا معرّفات (النسخة الرسمية) — رقم تجريبي هنا' : 'لن يكون حقيقيًا: يتطلب تعريف الزائر أو تتبّع حضوره — رقم تجريبي هنا فقط'}</Badge>}</span>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={!canManage} checked={c.visible} onChange={(e) => run(() => act.site.setCounter(c.key, e.target.checked))} /> إظهار</label>
            </li>))}</ul>
          <p className="text-xs text-muted mt-3">{mode === 'preview'
            ? 'أعداد الزيارات والزوار هنا صناعية ثابتة. في النسخة المشتركة تأتي الزيارات والمشاهدات والأعضاء من عدّاد حقيقي لا يتعرف على الزائر، ولا يُعرض «الزوار الفريدون» و«المتصلون الآن» لأنهما يتطلبان تعريفه.'
            : 'تظهر العدادات للزوار عندما يكون قسم «العدادات العامة» ظاهرًا في «أقسام الرئيسية».'}</p>
        </Card>
      )}

      {tab === 'banners' && (
        <>
          {canManage && <div className="mb-3"><Button onClick={() => setEdit({ kind: 'image', title: '', text: '', durationMs: 6000, transition: 'fade', showOn: 'all', active: true })}><Plus size={14} /> بنر جديد</Button></div>}
          {cfg.banners.length ? (
            <ul className="space-y-2">{cfg.banners.map((b, i) => (
              <li key={b.id} className="glass p-3">
                <div className="flex flex-wrap items-center gap-2 justify-between">
                  <div><b>{b.title}</b> <Badge>{KIND_LABELS[b.kind]}</Badge> <Badge tone={TONE[b.status]}>{STATUS_LABELS[b.status]}</Badge> {!b.active && <Badge>معطّل</Badge>}
                    <div className="text-xs text-muted mt-1">{b.startAt ? `من ${fmtDateTime(b.startAt)}` : 'بلا بداية'} — {b.endAt ? `حتى ${fmtDateTime(b.endAt)}` : 'بلا نهاية'} · {b.durationMs / 1000}ث · {b.showOn === 'all' ? 'كل الأجهزة' : b.showOn === 'mobile' ? 'الهاتف' : 'الكمبيوتر'}</div></div>
                  <div className="flex flex-wrap gap-1">
                    <Button variant="ghost" onClick={() => setPreview(b)}>معاينة</Button>
                    {canManage && <>
                      <Button variant="ghost" aria-label="رفع" hidden={mode !== 'preview'} disabled={i === 0} onClick={() => run(() => act.site.moveBanner(b.id, -1))}><ArrowUp size={14} /></Button>
                      <Button variant="ghost" aria-label="خفض" hidden={mode !== 'preview'} disabled={i === cfg.banners.length - 1} onClick={() => run(() => act.site.moveBanner(b.id, 1))}><ArrowDown size={14} /></Button>
                      <Button variant="ghost" onClick={() => setEdit(b)}>تعديل</Button>
                      <Button variant="ghost" onClick={() => run(() => act.site.setBannerActive(b.id, !b.active))}>{b.active ? 'تعطيل' : 'تفعيل'}</Button>
                      {b.status === 'draft' && <Button onClick={() => run(() => act.site.submitBanner(b.id), 'رُفع للاعتماد')}>رفع للاعتماد</Button>}
                      <Button variant="red" aria-label="حذف" onClick={() => { if (window.confirm('حذف البنر نهائيًا؟')) run(() => act.site.deleteBanner(b.id)); }}><Trash2 size={14} /></Button>
                    </>}
                    {b.status === 'in_review' && can('content.approve') && <>
                      <Button disabled={b.submittedBy === me.id} title={b.submittedBy === me.id ? 'لا يجوز اعتماد ما رفعته بنفسك' : undefined} onClick={() => run(() => act.site.approveBanner(b.id, true), 'اعتُمد البنر')}>اعتماد</Button>
                      <Button variant="ghost" disabled={b.submittedBy === me.id} onClick={() => { const n = window.prompt('سبب الإرجاع؟'); if (n) run(() => act.site.approveBanner(b.id, false, n), 'أُعيد للمسودة'); }}>إرجاع</Button>
                    </>}
                  </div>
                </div>
                <details className="mt-2 text-xs text-muted"><summary>سجل التعديلات ({b.revisions.length})</summary><ul className="mt-1">{b.revisions.map((r, k) => <li key={k}>{fmtDateTime(r.at)} — {name(r.by)}: {r.note}</li>)}</ul></details>
              </li>))}</ul>
          ) : <Empty title="لا توجد بنرات" />}
        </>
      )}

      {edit && <BannerForm initial={edit} onClose={() => setEdit(null)} />}
      <Modal open={!!preview} onClose={() => setPreview(null)} title={`معاينة: ${preview?.title ?? ''}`} wide>
        {preview && <><p className="text-xs text-muted mb-2">معاينة داخلية؛ لا يراها الزوار قبل الاعتماد.</p>{preview.kind === 'ticker' ? <Ticker items={[toPublicBanner(preview)]} /> : <BannerCarousel banners={[{ ...toPublicBanner(preview), showOn: 'all' }]} autoplay={false} />}</>}
      </Modal>
    </>
  );
}

function BannerForm({ initial, onClose }: { initial: Partial<Banner>; onClose: () => void }) {
  const { act, run, db } = useApp();
  const [f, setF] = useState({ ...initial, mediaUrl: initial.media?.url ?? '' } as Partial<Banner> & { mediaUrl: string });
  const set = (p: Partial<Banner> & { mediaUrl?: string }) => setF({ ...f, ...p });
  const isoLocal = (v?: string) => (v ? new Date(v).toISOString().slice(0, 16) : '');
  const news = db.content.filter((c) => c.status === 'published');
  return (
    <Modal open onClose={onClose} title={initial.id ? 'تعديل بنر' : 'بنر جديد'} wide>
      {initial.status === 'approved' && <p className="text-sm text-amber-300 mb-2">تعديل بنر معتمد يعيده إلى «مسودة» ويلزم اعتماده من جديد قبل ظهوره.</p>}
      <div className="grid md:grid-cols-2 gap-3">
        <Field label="النوع">{(i) => <Select id={i} value={f.kind} onChange={(e) => set({ kind: e.target.value as BannerKind })}>{(Object.keys(KIND_LABELS) as BannerKind[]).map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}</Select>}</Field>
        <Field label="العنوان">{(i) => <Input id={i} value={f.title ?? ''} maxLength={120} onChange={(e) => set({ title: e.target.value })} />}</Field>
        {f.kind !== 'ticker' && <div className="md:col-span-2"><Field label="النص" hint="نص عادي فقط؛ تُرفض وسوم HTML.">{(i) => <Textarea id={i} rows={2} maxLength={280} value={f.text ?? ''} onChange={(e) => set({ text: e.target.value })} />}</Field></div>}
        {f.kind === 'image' && <Field label="الصورة">{(i) => <Select id={i} value={f.image ?? ''} onChange={(e) => set({ image: e.target.value })}><option value="">اختر</option>{f.image?.startsWith('media/') && <option value={f.image}>صورة مرفوعة</option>}<option value="brand/cover.jpg">الغلاف الرسمي</option><option value="brand/logo.jpg">الشعار الرسمي</option></Select>}</Field>}
        {f.kind === 'image' && <ImageField label="صورة البنر" unit={SHARED_UNIT} value={f.image?.startsWith('media/') ? f.image : undefined} onChange={(image) => set({ image: image ?? '' })} />}
        {f.kind === 'video' && <Field label="رابط الفيديو (يوتيوب أو فيسبوك)" hint="يُعرض بالمشغّل الرسمي، بلا تشغيل تلقائي للصوت.">{(i) => <Input id={i} dir="ltr" value={f.mediaUrl} onChange={(e) => set({ mediaUrl: e.target.value })} />}</Field>}
        <Field label="ربط بخبر منشور (اختياري)">{(i) => <Select id={i} value={f.link?.id ?? ''} onChange={(e) => set({ link: e.target.value ? { type: 'news', id: e.target.value } : undefined })}><option value="">بدون</option>{news.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</Select>}</Field>
        <Field label="مدة العرض (ملّي ثانية)">{(i) => <Input id={i} type="number" min={2000} max={30000} step={500} value={f.durationMs ?? 6000} onChange={(e) => set({ durationMs: Number(e.target.value) })} />}</Field>
        <Field label="الانتقال">{(i) => <Select id={i} value={f.transition ?? 'fade'} onChange={(e) => set({ transition: e.target.value as Banner['transition'] })}><option value="fade">تلاشي</option><option value="slide">انزلاق</option></Select>}</Field>
        <Field label="العرض على">{(i) => <Select id={i} value={f.showOn ?? 'all'} onChange={(e) => set({ showOn: e.target.value as Banner['showOn'] })}><option value="all">كل الأجهزة</option><option value="desktop">الكمبيوتر فقط</option><option value="mobile">الهاتف فقط</option></Select>}</Field>
        <Field label="بداية العرض">{(i) => <Input id={i} type="datetime-local" value={isoLocal(f.startAt)} onChange={(e) => set({ startAt: e.target.value ? new Date(e.target.value).toISOString() : undefined })} />}</Field>
        <Field label="نهاية العرض">{(i) => <Input id={i} type="datetime-local" value={isoLocal(f.endAt)} onChange={(e) => set({ endAt: e.target.value ? new Date(e.target.value).toISOString() : undefined })} />}</Field>
      </div>
      <div className="mt-4 flex gap-2"><Button onClick={() => run(() => { act.site.saveBanner({ ...f, mediaUrl: f.mediaUrl, title: f.title ?? '', kind: f.kind ?? 'image' }); onClose(); }, 'حُفظ كمسودة')}>حفظ</Button><Button variant="ghost" onClick={onClose}>إلغاء</Button></div>
    </Modal>
  );
}
