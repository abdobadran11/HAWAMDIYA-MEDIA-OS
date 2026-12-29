import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, DatabaseBackup, Globe, LayoutDashboard, Palette, Users } from 'lucide-react';
import { useApp } from '@/app/context';
import { useWorkUnit } from '@/app/units';
import { CURRENT } from '@/app/version';
import { UNITS, unitOf, type UnitId } from '@/core/units';
import type { DB } from '@/data/db';
import type { Overview, Team, UnitOverview, Visits } from '@/data/team';
import { Card, Empty, PageHeader, Progress, Stat } from '@/ui/kit';
import { fmtDateTime, num } from '@/ui/format';

const MB = 1024 * 1024;
const FREE_PLAN = { databaseBytes: 500 * MB, storageBytes: 1024 * MB };

function demoOverview(db: DB): Overview {
  const of = (unit: UnitId): UnitOverview => {
    const items = db.content.filter((c) => unitOf(c) === unit); const status = (s: string) => items.filter((c) => c.status === s).length;
    const people = unit === UNITS[0].id ? db.accounts : [];
    return { members: people.filter((a) => a.status === 'active').length, pending: people.filter((a) => a.status === 'pending').length, drafts: status('draft'), review: status('in_review'), published: status('published'), events: db.calendar.filter((c) => unitOf(c) === unit).length, lastActivity: items.map((c) => c.updatedAt).sort().at(-1) ?? null };
  };
  return { units: Object.fromEntries(UNITS.map((u) => [u.id, of(u.id)])), databaseBytes: JSON.stringify(db).length, files: 0, storageBytes: 0 };
}

function Usage({ label, used, limit }: { label: string; used: number; limit: number }) {
  return <div><div className="mb-1 flex justify-between text-sm"><span>{label}</span><span className="text-muted">{num(Math.ceil(used / MB))} من {num(limit / MB)} ميجابايت</span></div><Progress label={label} value={Math.min(100, Math.round((used / limit) * 100))} /></div>;
}

function VisitsCard({ team }: { team: Team }) {
  const { db } = useApp(); const [v, setV] = useState<Visits | null>(null); const [error, setError] = useState('');
  useEffect(() => { let live = true; team.visits().then((x) => { if (live) setV(x); }, (e: Error) => { if (live) setError(e.message); }); return () => { live = false; }; }, [team]);
  return <Card className="my-4"><h2 className="card-title mb-3">زيارات الموقع</h2>
    {error && <p role="alert" className="text-red-300">{error}</p>}
    {v && <><div className="grid grid-cols-2 gap-2 sm:grid-cols-4"><Stat label="اليوم" value={num(v.today)} /><Stat label="آخر 7 أيام" value={num(v.week)} /><Stat label="آخر 30 يومًا" value={num(v.month)} /><Stat label="الإجمالي" value={num(v.total)} /></div>
      {v.top.length > 0 && <><h3 className="mt-4 font-bold">الأكثر قراءة هذا الشهر</h3><ol className="mt-1 list-decimal space-y-1 ps-5 text-sm">{v.top.map((t) => <li key={t.id}>{db.content.find((c) => c.id === t.id)?.title ?? 'عنصر لم يعد موجودًا'} <span className="text-muted">({num(t.views)})</span></li>)}</ol></>}
      <p className="mt-3 text-xs text-muted">نعدّ الزيارات لا الأشخاص: من يفتح الموقع مرتين يُحسب مرتين. الأرقام تقريبية.</p></>}
  </Card>;
}

export default function Control() {
  const { db, team } = useApp(); const work = useWorkUnit();
  const [remote, setRemote] = useState<Overview | null>(null); const [error, setError] = useState('');
  useEffect(() => { let live = true; team?.overview().then((o) => { if (live) setRemote(o); }, (e: Error) => { if (live) setError(e.message); }); return () => { live = false; }; }, [team, db.content, db.accounts]);
  const data = team ? remote : demoOverview(db);
  if (!work.central) return <Card><Empty title="هذه اللوحة للإدارة المركزية فقط" /></Card>;
  return (
    <>
      <PageHeader title="لوحة المطوّر" subtitle="الأمانتان معًا، وحالة النظام." />
      {error && <Card><p role="alert" className="text-red-300">{error}</p></Card>}
      {data && <>
        <div className="grid gap-4 lg:grid-cols-2">{UNITS.map((u) => { const x = data.units[u.id]; return x && (
          <Card key={u.id}>
            <div className="mb-3 flex items-center justify-between gap-2"><h2 className="card-title">{u.name}</h2><Link className="btn btn-ghost" to="/app/unit" onClick={() => work.set(u.id)}><LayoutDashboard size={15} /> فتح لوحتها</Link></div>
            <div className="grid grid-cols-3 gap-2"><Stat label="الأعضاء" value={num(x.members)} /><Stat label="طلبات انضمام" value={num(x.pending)} tone={x.pending ? 'amber' : undefined} /><Stat label="بانتظار الاعتماد" value={num(x.review)} tone={x.review ? 'amber' : undefined} /><Stat label="منشور" value={num(x.published)} /><Stat label="مسودات" value={num(x.drafts)} /><Stat label="مواعيد" value={num(x.events)} /></div>
            <p className="mt-3 flex items-center gap-1 text-xs text-muted"><Activity size={13} /> {x.lastActivity ? `آخر نشاط ${fmtDateTime(x.lastActivity)}` : 'لا نشاط بعد'}</p>
          </Card>); })}</div>
        {team && <VisitsCard team={team} />}
        <nav aria-label="إدارة النظام" className="my-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Link className="glass flex items-center gap-3 p-4 font-bold" to="/app/admin"><Users className="text-gold" /> الأعضاء والصلاحيات</Link>
          <Link className="glass flex items-center gap-3 p-4 font-bold" to="/app/site"><Palette className="text-gold" /> الافتتاحية والصفحة الرئيسية</Link>
          <Link className="glass flex items-center gap-3 p-4 font-bold" to="/app/backup"><DatabaseBackup className="text-gold" /> النسخ الاحتياطي</Link>
          <Link className="glass flex items-center gap-3 p-4 font-bold" to="/"><Globe className="text-gold" /> الموقع العام</Link>
        </nav>
        <Card><h2 className="card-title mb-3">النظام</h2><div className="space-y-3">
          <Usage label="قاعدة البيانات" used={data.databaseBytes} limit={FREE_PLAN.databaseBytes} />
          <Usage label="الملفات المرفوعة" used={data.storageBytes} limit={FREE_PLAN.storageBytes} />
          <p className="text-sm text-muted">الإصدار {CURRENT.version}{team ? '' : '، بيانات تجريبية على هذا الجهاز'}</p></div></Card>
      </>}
      {!data && !error && <p role="status" className="text-muted">جارٍ التحميل…</p>}
    </>
  );
}
