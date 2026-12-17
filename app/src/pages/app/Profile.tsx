import { useState } from 'react';
import { useApp } from '@/app/context';
import { Badge, Button, Card, DemoNotice, Field, Input, PageHeader } from '@/ui/kit';
import { fmtDateTime } from '@/ui/format';
import { ROLE_LABELS } from '@/core/roles';

export default function Profile() {
  const { me, db, act, run } = useApp();
  const [name, setName] = useState(me?.name.replace('حساب تجريبي — ', '') ?? ''); const [skills, setSkills] = useState(me?.skills.join('، ') ?? '');
  if (!me) return null;
  const mine = db.sessions.filter((s) => s.userId === me.id);
  return (
    <>
      <PageHeader title="الملف الشخصي" subtitle="لا يمكنك تعديل دورك أو حالة حسابك بنفسك؛ هذه من اختصاص الجهات المخوّلة." />
      <div className="grid md:grid-cols-2 gap-4">
        <Card><div className="space-y-3"><Field label="الاسم">{(i) => <Input id={i} value={name} onChange={(e) => setName(e.target.value)} />}</Field><Field label="المهارات (مفصولة بفاصلة)">{(i) => <Input id={i} value={skills} onChange={(e) => setSkills(e.target.value)} />}</Field>
          <Button onClick={() => run(() => act.auth.updateProfile({ name, skills: skills.split(/[,،]/).map((s) => s.trim()).filter(Boolean) }), 'حُفظ الملف')}>حفظ</Button></div></Card>
        <Card><dl className="text-sm space-y-2"><div className="flex justify-between"><dt className="text-muted">المسمى التنظيمي</dt><dd>{me.orgTitle}</dd></div><div className="flex justify-between"><dt className="text-muted">الأدوار التقنية</dt><dd className="flex flex-wrap gap-1 justify-end">{me.roles.map((r) => <Badge key={r}>{ROLE_LABELS[r]}</Badge>)}</dd></div><div className="flex justify-between"><dt className="text-muted">الحالة</dt><dd>{me.status}</dd></div><div className="flex justify-between"><dt className="text-muted">المصادقة الثنائية</dt><dd>{me.twoFactor ? 'مفعّلة' : 'غير مفعّلة'}</dd></div></dl>
          <DemoNotice>المصادقة الثنائية للقيادات في Preview برمز تجريبي ثابت؛ في النسخة المستقرة تُنفَّذ عبر Supabase MFA.</DemoNotice></Card>
        <Card className="md:col-span-2"><h2 className="font-bold mb-2">الجلسات</h2><ul className="text-sm space-y-1">{mine.map((s) => <li key={s.id} className="flex items-center gap-3">{s.device} — {fmtDateTime(s.at)} {s.current && <Badge tone="green">الحالية</Badge>}{!s.current && <Button variant="ghost" className="!min-h-0 !py-1 text-xs" onClick={() => run(() => act.auth.revokeSession(s.id), 'أُنهيت الجلسة')}>إنهاء</Button>}</li>)}</ul></Card>
      </div>
    </>
  );
}
