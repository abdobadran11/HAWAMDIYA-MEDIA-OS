import { Link } from 'react-router-dom';
import { Play, RotateCcw, UserCog } from 'lucide-react';
import { useApp } from '@/app/context';
import { Badge, Button, Card, PageHeader } from '@/ui/kit';
import { PERMISSION_LABELS, PERMISSIONS, ROLE_LABELS, permissionsOf } from '@/core/roles';
import { DEMO_2FA_CODE, DEMO_PASSWORD } from '@/data/seed';

/** Step list of the 5-minute executive walkthrough. Every step is a real, executable action in this Preview. */
const SCENARIO: { as: string; to: string; text: string }[] = [
  { as: 'u_sg', to: '/app', text: 'الأمين العام: استعرض مؤشرات لوحة القيادة' },
  { as: 'u_sg', to: '/app/approvals', text: 'افتح طلب اعتماد خطة وراجع تفاصيله ثم وافق عليه' },
  { as: 'u_sb', to: '/app/tasks', text: 'أمين الحوامدية: تابع التكليفات ونسب الإنجاز' },
  { as: 'u_mh', to: '/app/tasks', text: 'أمين الإعلام: وزّع مهمة جديدة على عضو' },
  { as: 'u_mh', to: '/app/calendar', text: 'جهّز فعالية: تظهر قائمة المراجعة (قبل/أثناء/بعد) تلقائيًا' },
  { as: 'u_mh', to: '/app/podcast', text: 'راجع مراحل حلقة بودكاست ولاحظ منع تجاوز الاعتماد' },
  { as: 'u_mh', to: '/app/finance', text: 'أضف مصروفًا واطلب اعتماده (لا يُصرف قبل الاعتماد)' },
  { as: 'u_sg', to: '/app', text: 'عد إلى لوحة القيادة وشاهد تحديث المؤشرات' },
];

export default function Demo() {
  const { me, db, act, run, mode } = useApp();
  if (!me) return null;
  const mine = permissionsOf(me);
  const demoAccounts = db.accounts.filter((a) => a.email.endsWith('@demo.invalid') && a.status === 'active');
  return (
    <>
      <PageHeader title="مركز العرض التجريبي" subtitle="خاص بالنسخة التجريبية: بيانات صناعية، تبديل سريع بين الحسابات، وإعادة ضبط. لا يوجد اتصال بالإنتاج، ولا تُرسل أي رسائل أو إشعارات خارجية." />
      {mode !== 'preview' ? <Card>هذه الصفحة متاحة في النسخة التجريبية فقط.</Card> : (
        <div className="grid lg:grid-cols-2 gap-4">
          <Card>
            <h2 className="font-black mb-2 flex items-center gap-2"><UserCog size={18} /> الحسابات التجريبية</h2>
            <p className="text-xs text-muted mb-3">كلمة المرور <code dir="ltr">{DEMO_PASSWORD}</code> ورمز التحقق للقيادات <code dir="ltr">{DEMO_2FA_CODE}</code>. التبديل المباشر هنا يتجاوز الرمز في العرض فقط.</p>
            <ul className="space-y-1">{demoAccounts.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-2 glass p-2 text-sm">
                <span><b>{a.name.replace('حساب تجريبي — ', '')}</b><br /><span className="text-xs text-muted">{a.roles.map((r) => ROLE_LABELS[r]).join('، ') || '—'}</span></span>
                {a.id === me.id ? <Badge tone="green">الحالي</Badge> : <Button variant="ghost" onClick={() => run(() => act.demo.switchTo(a.id), 'تم التبديل')}>تبديل</Button>}
              </li>
            ))}</ul>
            <Button className="mt-3" variant="red" onClick={() => { if (window.confirm('إعادة ضبط كل البيانات التجريبية؟ ستُسجَّل خروجك.')) run(() => act.demo.reset(), 'أُعيد ضبط العرض'); }}><RotateCcw size={14} /> إعادة ضبط البيانات التجريبية</Button>
          </Card>
          <Card>
            <h2 className="font-black mb-2 flex items-center gap-2"><Play size={18} /> سيناريو العرض (5 دقائق)</h2>
            <ol className="list-decimal ps-5 space-y-1 text-sm">{SCENARIO.map((s, i) => (
              <li key={i}><Link className="link" to={s.to} onClick={() => { if (me.id !== s.as) run(() => act.demo.switchTo(s.as)); }}>{s.text}</Link></li>
            ))}</ol>
            <p className="text-xs text-muted mt-2">كل خطوة تنفّذ عملية فعلية على البيانات الصناعية وتحدّث المؤشرات. الدليل الكامل (5 و15 دقيقة) في <code dir="ltr">docs/DEMO-SCRIPT.md</code>.</p>
          </Card>
          <Card className="lg:col-span-2">
            <h2 className="font-black mb-2">الصلاحيات الفعلية للحساب الحالي ({mine.size} من {PERMISSIONS.length})</h2>
            <ul className="flex flex-wrap gap-1.5">{PERMISSIONS.map((p) => <li key={p}><Badge tone={mine.has(p) ? 'green' : 'gray'}>{mine.has(p) ? '✓' : '✗'} {PERMISSION_LABELS[p]}</Badge></li>)}</ul>
            <p className="text-xs text-muted mt-2">مصفوفة الصلاحيات مسودة تنتظر اعتماد المالك. الوحدات التي لا يملك الحساب صلاحيتها لا تظهر في القائمة: بدّل إلى حساب يملكها.</p>
          </Card>
        </div>
      )}
    </>
  );
}
