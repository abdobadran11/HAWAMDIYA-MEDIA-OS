import { useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { Badge, Button, Card, PageHeader } from '@/ui/kit';
import { CURRENT } from '@/app/version';
import { applyUpdate, checkForUpdates, postponeUpdate, usePwa, type UpdatePhase } from '@/pwa';

const PHASE_LABEL: Record<UpdatePhase, string> = {
  idle: 'لم يُفحص بعد', checking: 'جارٍ الفحص…', up_to_date: 'أنت على أحدث إصدار منشور', downloading: 'جارٍ تنزيل الإصدار الجديد…',
  ready: 'الإصدار الجديد جاهز للتفعيل', activating: 'جارٍ التفعيل وإعادة التحميل…', error: 'تعذر إكمال التحديث',
};
const RESULT_LABEL = { applied: 'طُبِّق', failed: 'فشل', postponed: 'أُجِّل' } as const;

/** Update Center: shows the running build, the published build (read from the deployed version.json, never assumed), and the real outcome of each update. */
export default function Updates() {
  const s = usePwa();
  const [msg, setMsg] = useState<string | null>(null);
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
          <h2 className="font-black mb-3">سجل التحديثات على هذا الجهاز</h2>
          {s.history.length === 0 ? <p className="text-sm text-muted">لا توجد محاولات تحديث مسجَّلة بعد.</p> : (
            <ul className="space-y-1 text-sm">{s.history.map((h, i) => (
              <li key={i} className="glass p-2 flex flex-wrap gap-2 items-center"><Badge tone={h.result === 'applied' ? 'green' : h.result === 'failed' ? 'red' : 'gray'}>{RESULT_LABEL[h.result]}</Badge><span dir="ltr">{h.from} → {h.to}</span><span className="text-xs text-muted" dir="ltr">{h.at.slice(0, 19).replace('T', ' ')}</span>{h.note && <span className="text-xs text-muted">{h.note}</span>}</li>
            ))}</ul>
          )}
          <p className="text-xs text-muted mt-3">سجل الإصدارات الكامل وتفاصيل التغييرات في <code dir="ltr">docs/CHANGELOG.md</code>. تطبيق migrations قاعدة البيانات لا يتم من الواجهة إطلاقًا.</p>
        </Card>
      </div>
    </>
  );
}
