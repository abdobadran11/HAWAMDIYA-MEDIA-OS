import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '@/app/context';
import { Badge, Card, Empty, Field, Input, PageHeader, Select } from '@/ui/kit';
import { HELP_CATEGORIES, HELP_CATEGORY_LABELS, searchGuides, visibleGuides, type HelpCategory, type HelpGuide } from '@/core/help';
import guides from '@/data/helpGuides.json';
import { HelpTabs } from './Support';

/** Help centre: Arabic guides written only for functions that exist in this build; each guide shows only to people who can actually use that function. */
export default function Help() {
  const { me, can } = useApp();
  const [q, setQ] = useState(''); const [cat, setCat] = useState<HelpCategory | 'all'>('all');
  const mine = useMemo(() => visibleGuides(guides as HelpGuide[], (p) => can(p as never), me?.roles ?? []), [me, can]);
  const list = searchGuides(mine, q, cat);
  return (
    <>
      <PageHeader title="مركز المساعدة" subtitle="أدلة عربية لما هو متاح فعلًا في هذه النسخة. لم تجد إجابتك؟ افتح تذكرة دعم." />
      <HelpTabs current="help" />
      <Card>
        <div className="grid sm:grid-cols-3 gap-3">
          <Field label="ابحث في الأدلة">{(i) => <Input id={i} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="مثال: صلاحية، نشر، تحديث" />}</Field>
          <Field label="التصنيف">{(i) => <Select id={i} value={cat} onChange={(e) => setCat(e.target.value as HelpCategory | 'all')}><option value="all">الكل</option>{HELP_CATEGORIES.map((c) => <option key={c} value={c}>{HELP_CATEGORY_LABELS[c]}</option>)}</Select>}</Field>
        </div>
      </Card>
      <div className="grid lg:grid-cols-2 gap-4 mt-4" aria-live="polite">
        {list.length === 0 ? <Empty title="لا نتائج" text="جرّب كلمة أخرى أو افتح تذكرة دعم." /> : list.map((g) => (
          <Card key={g.id} as="article">
            <div className="flex items-start justify-between gap-2"><h2 className="font-black">{g.title}</h2><Badge>{HELP_CATEGORY_LABELS[g.category]}</Badge></div>
            <p className="text-sm mt-1">{g.summary}</p>
            <ol className="list-decimal ps-5 mt-2 text-sm space-y-1">{g.steps.map((s, n) => <li key={n}>{s}</li>)}</ol>
            {g.route && <Link to={g.route} className="inline-block mt-3 text-sm text-gold underline">فتح الشاشة</Link>}
          </Card>
        ))}
      </div>
    </>
  );
}
