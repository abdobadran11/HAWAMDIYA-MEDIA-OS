import { useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { Badge, Button, Card, Field, Input, PageHeader, Select } from '@/ui/kit';
import { AREAS, AREA_LABELS, filterReleases, openDecisions, validateReleases, type ReleaseArea } from '@/core/releases';
import { MIGRATIONS, RELEASE_NOTES } from '@/data/releaseNotes';
import { CURRENT } from '@/app/version';
import { useApp } from '@/app/context';
import { RESULT_LABELS, nextStep, summarize, trustStatus } from '@/core/updates';
import { DB_VERSION } from '@/data/db';
import { applyUpdate, checkForUpdates, postponeUpdate, usePwa, type UpdatePhase } from '@/pwa';

const PHASE_LABEL: Record<UpdatePhase, string> = {
  idle: 'لم يُفحص بعد', checking: 'جارٍ الفحص…', up_to_date: 'أنت على أحدث إصدار منشور', downloading: 'جارٍ تنزيل الإصدار الجديد…',
  ready: 'الإصدار الجديد جاهز للتفعيل', activating: 'جارٍ التفعيل وإعادة التحميل…', error: 'تعذر إكمال التحديث',
};
const SHOWN_DEFAULT = 8;

/** Update Center: shows the running build, the published build (read from the deployed version.json, never assumed), and the real outcome of each update. */
export default function Updates() {
  const s = usePwa();
  const { store, can } = useApp();
  const [onlyFailures, setOnlyFailures] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const sum = summarize(s.history);
  const trust = trustStatus(s.published);
  const entries = onlyFailures ? s.history.filter((h) => h.result === 'failed' || h.result === 'check_failed') : s.history;
  const copies = can('backup.view') ? store.vault.list().length : null;
  const [msg, setMsg] = useState<string | null>(null);
  const [area, setArea] = useState<ReleaseArea | 'all'>('all');
  const [q, setQ] = useState('');
  const problems = validateReleases(RELEASE_NOTES, MIGRATIONS);
  const filtered = filterReleases(RELEASE_NOTES, area, q);
  const narrowed = area !== 'all' || q.trim() !== '';
  const notes = narrowed || showAll ? filtered : filtered.slice(0, SHOWN_DEFAULT);
  const channelLabel = CURRENT.channel === 'preview' ? 'تجريبية (Preview)' : 'رسمية (Stable)';
  return (
    <>
      <PageHeader title="مركز التحديثات والإصدارات" subtitle="يعرض الإصدار الحالي والمنشور فعليًا. لا يُعلن عن إصدار إلا بعد التحقق من نشره وتنزيله." />
      <div className="grid lg:grid-cols-2 gap-4">
        <Card>
          <h2 className="font-black mb-3">الإصدار الحالي</h2>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted">الرقم (SemVer)</dt><dd dir="ltr" className="text-start">{CURRENT.version}</dd>
            <dt className="text-muted">التزام الكود</dt><dd dir="ltr" className="text-start">{CURRENT.appCommit}</dd>
            <dt className="text-muted">القناة</dt><dd><Badge tone={CURRENT.channel === 'preview' ? 'gold' : 'green'}>{channelLabel}</Badge></dd>
            <dt className="text-muted">الإصدار المنشور</dt><dd dir="ltr" className="text-start">{s.published ? `${s.published.version} (${s.published.appCommit})` : '—'}</dd>
            <dt className="text-muted">تاريخ بناء المنشور</dt><dd dir="ltr" className="text-start">{s.published?.builtAt ?? '—'}</dd>
            <dt className="text-muted">آخر فحص</dt><dd dir="ltr" className="text-start">{s.checkedAt ?? '—'}</dd>
            <dt className="text-muted">الحالة</dt><dd><Badge tone={s.phase === 'error' ? 'red' : s.phase === 'ready' ? 'gold' : 'green'}>{PHASE_LABEL[s.phase]}</Badge></dd>
          </dl>
          {s.error && <p role="alert" className="text-sm text-red-300 mt-2">{s.error}</p>}
          {!s.supported && <p className="text-xs text-muted mt-2">عامل الخدمة غير متاح في هذا المتصفح أو الوضع؛ التحقق يتم يدويًا فقط.</p>}
          <div className="flex flex-wrap gap-2 mt-4">
            <Button variant="ghost" onClick={() => { setMsg(null); void checkForUpdates(); }} disabled={s.phase === 'checking'}><RefreshCw size={14} /> تحقق الآن</Button>
            {s.phase === 'ready' && <Button onClick={() => setMsg(applyUpdate())}><Download size={14} /> تحديث وإعادة التحميل</Button>}
            {s.phase === 'ready' && <Button variant="ghost" onClick={postponeUpdate}>تأجيل</Button>}
          </div>
          {msg && <p role="alert" className="text-sm text-red-300 mt-2">{msg}</p>}
          {CURRENT.channel === 'preview' && <p className="text-xs text-muted mt-3">ملاحظة: بيانات العرض التجريبي محفوظة على هذا الجهاز وتبقى كما هي بعد التحديث (جلساتك وتعديلاتك لا تُمسح). إن أضاف الإصدار الجديد عيّنات جديدة فلن تظهر إلا بعد «إعادة ضبط البيانات التجريبية» من مركز العرض.</p>}
          <p className="text-xs text-muted mt-3">يُفحص تلقائيًا كل 30 دقيقة وعند العودة للتبويب. التحديث لا يمسح جلستك ولا بيانات العرض المحفوظة، ويطلب تأكيدك إذا كان في صفحتك نموذج غير محفوظ. لا يطبّق أي تعديل على قاعدة البيانات.</p>
        </Card>
        <Card>
          <h2 className="font-black mb-3">سجل التحديثات والأخطاء على هذا الجهاز</h2>
          <p className="text-sm" data-testid="update-summary">طُبِّق {sum.applied} · فشل {sum.failed} · تعذّر الفحص {sum.checkFailed} · أُجِّل {sum.postponed}</p>
          <label className="flex items-center gap-2 text-sm mt-2"><input type="checkbox" checked={onlyFailures} onChange={(e) => setOnlyFailures(e.target.checked)} /> الأخطاء فقط</label>
          {entries.length === 0 ? <p className="text-sm text-muted mt-2">{s.history.length === 0 ? 'لا توجد محاولات تحديث مسجَّلة بعد.' : 'لا أخطاء مسجَّلة.'}</p> : (
            <ul className="space-y-1 text-sm mt-2" aria-label="سجل التحديثات">{entries.map((h) => (
              <li key={`${h.at}-${h.result}-${h.note ?? ''}`} className="glass p-2">
                <div className="flex flex-wrap gap-2 items-center"><Badge tone={h.result === 'applied' ? 'green' : h.result === 'failed' || h.result === 'check_failed' ? 'red' : 'gray'}>{RESULT_LABELS[h.result]}</Badge><span dir="ltr">{h.from}{h.to ? ` → ${h.to}` : ''}</span><span className="text-xs text-muted" dir="ltr">{h.at.slice(0, 16).replace('T', ' ')}</span></div>
                {h.note && <p className="text-xs text-muted mt-1">{h.note}</p>}
                {nextStep(h) && <p className="text-xs mt-1">{nextStep(h)}</p>}
              </li>
            ))}</ul>
          )}
          <p className="text-xs text-muted mt-3">سجل الإصدارات الكامل وتفاصيل التغييرات في <code dir="ltr">docs/CHANGELOG.md</code>. تطبيق migrations قاعدة البيانات لا يتم من الواجهة إطلاقًا.</p>
        </Card>
      </div>
      <Card className="mt-4" data-testid="trust-card">
        <h2 className="font-black mb-2">سلامة الإصدار والتوقيع وما يحفظه التحديث</h2>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted">توقيع الإصدار المنشور</dt><dd><Badge tone={trust.level === 'declared' ? 'gold' : 'red'}>{trust.label}</Badge> <span className="text-xs text-muted">{trust.detail}</span>{trust.keyId && <span className="text-xs" dir="ltr"> {trust.keyId}</span>}</dd>
          <dt className="text-muted">migrations</dt><dd>{MIGRATIONS.length} مسجّلة، {MIGRATIONS.filter((m) => m.production !== 'not_applied').length} مطبقة على الإنتاج، ولا يطبّق هذا المركز أي migration.</dd>
          <dt className="text-muted">بيانات هذا الجهاز</dt><dd>مخطط البيانات المحلي v{store.db.version} (الحالي في هذا الإصدار v{DB_VERSION}){copies !== null ? ` · نسخ احتياطية محلية: ${copies}` : ''}. تبقى كما هي بعد التحديث ويُرحَّل المخطط تلقائيًا بنسخة احتياطية قبل الترحيل.</dd>
          <dt className="text-muted">الجلسة والمسودات</dt><dd>الجلسة تبقى، ونموذج فيه كتابة غير محفوظة يمنع إعادة التحميل حتى تؤكد (يغطي ذلك اختبار ترقية حقيقي بين إصدارين).</dd>
        </dl>
      </Card>
      <Card className="mt-4">
        <div className="flex flex-wrap items-end justify-between gap-3 mb-3">
          <h2 className="font-black">ما الجديد في الإصدارات</h2>
          <div className="flex flex-wrap gap-2">
            <Field label="المجال">{(i) => <Select id={i} value={area} onChange={(e) => setArea(e.target.value as ReleaseArea | 'all')}><option value="all">كل المجالات</option>{AREAS.map((a) => <option key={a} value={a}>{AREA_LABELS[a]}</option>)}</Select>}</Field>
            <Field label="بحث في الإصدارات">{(i) => <Input id={i} value={q} onChange={(e) => setQ(e.target.value)} placeholder="كلمة من العنوان أو البنود" />}</Field>
          </div>
        </div>
        {problems.length > 0 && <p role="alert" className="text-sm text-red-300 mb-2">سجل الإصدارات به أخطاء ولن يُعرض: {problems[0]}</p>}
        {problems.length === 0 && notes.length === 0 && <p className="text-sm text-muted">لا إصدارات مطابقة.</p>}
        {problems.length === 0 && (
          <ul className="space-y-3" aria-label="سجل الإصدارات">
            {notes.map((n) => (
              <li key={n.batch} className="glass p-3" data-testid={`release-${n.batch}`}>
                <div className="flex flex-wrap items-center gap-2"><b>الدفعة {n.batch} — {n.title}</b><span className="text-xs text-muted" dir="ltr">{n.date}</span>{n.pr && <Badge tone="gray">PR {n.pr}</Badge>}{n.areas.map((a) => <Badge key={a} tone="gold">{AREA_LABELS[a]}</Badge>)}</div>
                <ul className="list-disc ps-5 text-sm mt-2 space-y-0.5">{n.highlights.map((h) => <li key={h}>{h}</li>)}</ul>
                {n.migrations.length > 0 && <p className="text-xs text-muted mt-2" dir="rtl">migrations: <span dir="ltr">{n.migrations.join('، ')}</span> — غير مطبقة على أي قاعدة</p>}
                {n.ownerDecisions.length > 0 && <p className="text-xs mt-1 text-amber-200">بانتظار قرار المالك: {n.ownerDecisions.join(' ')}</p>}
              </li>
            ))}
          </ul>
        )}
        {openDecisions(RELEASE_NOTES).length > 0 && <p className="text-xs text-muted mt-3">قرارات مفتوحة عبر الدفعات المعروضة: {openDecisions(RELEASE_NOTES).length}.</p>}
        {!narrowed && filtered.length > SHOWN_DEFAULT && <Button variant="ghost" className="mt-3" onClick={() => setShowAll(!showAll)}>{showAll ? 'عرض الأحدث فقط' : `عرض كل الإصدارات (${filtered.length})`}</Button>}
        <p className="text-xs text-muted mt-2">التفاصيل الكاملة لكل دفعة في <code dir="ltr">docs/CHANGELOG.md</code>.</p>
      </Card>
      <Card className="mt-4">
        <h2 className="font-black mb-1">حالة migrations قاعدة البيانات</h2>
        <p className="text-xs text-muted mb-3">للاطلاع فقط. لا تُطبَّق migrations من الواجهة ولا من جلسات التطوير على قاعدة الإنتاج؛ كلها مختبرة على PGlite (وليس Supabase حقيقيًا) وتُطبَّق على بيئة معزولة ثم الإنتاج بموافقة المالك.</p>
        <div className="overflow-x-auto"><table className="w-full text-sm" aria-label="حالة migrations">
          <thead><tr className="text-start text-muted"><th className="text-start p-1">الرقم</th><th className="text-start p-1">الوصف</th><th className="text-start p-1">سكربت الرجوع</th><th className="text-start p-1">الاختبار</th><th className="text-start p-1">الإنتاج</th></tr></thead>
          <tbody>{MIGRATIONS.map((m) => <tr key={m.id} className="border-t border-line/20"><td className="p-1" dir="ltr">{m.id}</td><td className="p-1">{m.title}</td><td className="p-1">{m.rollback ? 'موجود' : 'يُزال برجوع الأساس'}</td><td className="p-1">PGlite</td><td className="p-1"><Badge tone="gray">غير مطبقة</Badge></td></tr>)}</tbody>
        </table></div>
      </Card>
    </>
  );
}
