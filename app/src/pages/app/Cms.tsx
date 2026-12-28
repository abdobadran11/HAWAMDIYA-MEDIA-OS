import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useApp } from '@/app/context';
import { Badge, Button, Card, Empty, Input, PageHeader, Select, STATUS_TONE, Tabs } from '@/ui/kit';
import { fmtDateTime } from '@/ui/format';
import { CONTENT_CATEGORY_LABELS, CONTENT_STATUS_LABELS, CONTENT_TYPE_LABELS } from '@/core/content';
import { unitName, unitOf } from '@/core/units';
import type { ContentStatus } from '@/core/types';
import { ContentEditor } from './ContentEditor';

export default function Cms() {
  const { db, can } = useApp();
  const [tab, setTab] = useState<'all' | ContentStatus>('all'); const [open, setOpen] = useState<string | null>(null); const [neu, setNeu] = useState(false);
  const [q, setQ] = useState(''); const [type, setType] = useState(''); const [cat, setCat] = useState('');
  const list = db.content.filter((c) => (tab === 'all' || c.status === tab) && (!type || c.type === type) && (!cat || c.category === cat) && (!q.trim() || `${c.title} ${c.tags.join(' ')}`.includes(q.trim())))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const cur = open ? db.content.find((c) => c.id === open) : null;
  return (
    <>
      <PageHeader title="إدارة المحتوى" subtitle="مسودة ← اعتماد ← نشر. لا يعتمد الكاتب محتواه بنفسه."
        actions={can('content.write') && <Button onClick={() => setNeu(true)}><Plus size={16} /> محتوى جديد</Button>} />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'all', label: 'الكل', count: db.content.length }, ...(Object.keys(CONTENT_STATUS_LABELS) as ContentStatus[]).map((s) => ({ id: s, label: CONTENT_STATUS_LABELS[s], count: db.content.filter((c) => c.status === s).length }))]} />
      <div className="flex flex-wrap gap-2 my-3" role="search" aria-label="تصفية المحتوى">
        <Input aria-label="بحث في المحتوى" placeholder="بحث بالعنوان أو الوسم" className="!w-56" value={q} onChange={(e) => setQ(e.target.value)} />
        <Select aria-label="تصفية بالنوع" className="!w-40" value={type} onChange={(e) => setType(e.target.value)}><option value="">كل الأنواع</option>{Object.entries(CONTENT_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        <Select aria-label="تصفية بالتصنيف" className="!w-40" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">كل التصنيفات</option>{Object.entries(CONTENT_CATEGORY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
      </div>
      {!list.length ? <Card><Empty title="لا يوجد محتوى" /></Card> : (
        <div className="grid md:grid-cols-2 gap-3">{list.map((c) => <button key={c.id} onClick={() => setOpen(c.id)} className="glass p-4 text-start hover:shadow-glow transition"><div className="flex justify-between gap-2"><b>{c.title}</b><Badge tone={STATUS_TONE[c.status]}>{CONTENT_STATUS_LABELS[c.status]}</Badge></div><p className="text-xs text-muted mt-1">{unitName(unitOf(c))} · {CONTENT_TYPE_LABELS[c.type]} · {CONTENT_CATEGORY_LABELS[c.category]} · {fmtDateTime(c.updatedAt)}{c.demoSample && ' · عينة تجريبية'}{c.pinned && ' · مثبّت'}{c.breaking && ' · عاجل'}</p></button>)}</div>)}
      {cur && <ContentEditor item={cur} onClose={() => setOpen(null)} />}
      {neu && <ContentEditor onClose={() => setNeu(false)} />}
    </>
  );
}

