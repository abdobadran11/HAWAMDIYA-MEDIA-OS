import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck } from 'lucide-react';
import { useApp } from '@/app/context';
import { Badge, Button, Card, Empty, PageHeader, Tabs } from '@/ui/kit';
import { fmtDateTime } from '@/ui/format';
import type { NotifCategory } from '@/core/types';

const CAT: Record<NotifCategory, string> = { task: 'التكليفات', approval: 'الموافقات', decision: 'القرارات', meeting: 'الاجتماعات', event: 'الفعاليات', podcast: 'البودكاست', deadline: 'اقتراب الموعد', overdue: 'التأخير', report: 'التقارير', content: 'المحتوى', message: 'المراسلات', system: 'النظام' };

export default function Notifications() {
  const { me, db, act, run } = useApp();
  const [tab, setTab] = useState<'all' | 'unread' | 'ack'>('all');
  const [cat, setCat] = useState<'' | NotifCategory>('');
  if (!me) return null;
  const mine = db.notifications.filter((n) => n.userId === me.id).sort((a, b) => b.at.localeCompare(a.at));
  const list = mine.filter((n) => (tab === 'all' || (tab === 'unread' && !n.read) || (tab === 'ack' && n.requiresAck && !n.ackAt)) && (!cat || n.category === cat));
  return (
    <>
      <PageHeader title="مركز الإشعارات" subtitle="إشعارات داخل التطبيق. إشعارات الخلفية (Web Push) والإرسال الخارجي غير مفعّلة في هذه النسخة."
        actions={<Button variant="ghost" onClick={() => run(() => act.notifications.readAll(), 'تم تعليم الكل كمقروء')}><CheckCheck size={16} /> تعليم الكل كمقروء</Button>} />
      <div className="flex flex-wrap gap-3 items-center mb-3">
        <Tabs value={tab} onChange={setTab} tabs={[{ id: 'all', label: 'الكل', count: mine.length }, { id: 'unread', label: 'غير مقروء', count: mine.filter((n) => !n.read).length }, { id: 'ack', label: 'تنتظر تأكيد الاستلام', count: mine.filter((n) => n.requiresAck && !n.ackAt).length }]} />
        <div className="ms-auto w-48"><label className="sr-only" htmlFor="nc">التصنيف</label>
          <select id="nc" className="input" value={cat} onChange={(e) => setCat(e.target.value as NotifCategory | '')}><option value="">كل التصنيفات</option>{Object.entries(CAT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
      </div>
      {!list.length ? <Card><Empty icon={<Bell />} title="لا توجد إشعارات" /></Card> : (
        <ul className="space-y-2">{list.map((n) => (
          <li key={n.id} className={`glass p-3 flex flex-wrap items-start gap-3 ${n.read ? 'opacity-75' : 'border-gold/50'}`}>
            <div className="flex-1 min-w-[200px]">
              <div className="flex flex-wrap items-center gap-2"><span className="font-bold">{n.title}</span><Badge tone={n.priority === 'high' ? 'red' : 'gray'}>{CAT[n.category]}</Badge>{!n.read && <Badge tone="gold">جديد</Badge>}{n.ackAt && <Badge tone="green">تم تأكيد الاستلام</Badge>}</div>
              <p className="text-sm text-muted">{n.body}</p><p className="text-xs text-muted mt-1">{fmtDateTime(n.at)}</p>
            </div>
            <div className="flex gap-2 items-center">
              {n.link && <Link className="btn btn-ghost !min-h-0 !py-1.5 text-xs" to={n.link.split('#')[0]} onClick={() => act.notifications.read(n.id)}>فتح العنصر</Link>}
              {!n.read && <Button variant="ghost" className="!min-h-0 !py-1.5 text-xs" onClick={() => run(() => act.notifications.read(n.id))}>مقروء</Button>}
              {n.requiresAck && !n.ackAt && <Button className="!min-h-0 !py-1.5 text-xs" onClick={() => run(() => act.notifications.ack(n.id), 'تم تأكيد الاستلام')}>تأكيد الاستلام</Button>}
            </div>
          </li>))}</ul>)}
    </>
  );
}
