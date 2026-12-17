import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search as SearchIcon } from 'lucide-react';
import { useApp } from '@/app/context';
import { Badge, Card, Empty, Input, PageHeader } from '@/ui/kit';
import { globalSearch, SEARCH_KIND_LABELS } from '@/data/search';

export default function SearchPage() {
  const { me, db } = useApp();
  const [sp, setSp] = useSearchParams();
  const [q, setQ] = useState(sp.get('q') ?? '');
  const term = sp.get('q') ?? '';
  const hits = globalSearch(db, me, term);
  return (
    <>
      <PageHeader title="البحث الشامل" subtitle="يشمل فقط ما أنت مصرّح بالاطلاع عليه. لا تظهر عناصر أو أسماء لا تملك صلاحيتها." />
      <form role="search" className="flex gap-2 mb-4" onSubmit={(e) => { e.preventDefault(); setSp(q ? { q } : {}); }}>
        <label className="sr-only" htmlFor="sq">كلمة البحث</label><Input id="sq" value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث في المهام والخطط والدليل والحلقات…" />
        <button className="btn btn-gold" type="submit"><SearchIcon size={16} /> بحث</button>
      </form>
      {term && <p className="text-sm text-muted mb-3" aria-live="polite">{hits.length} نتيجة عن «{term}»</p>}
      {term && !hits.length ? <Card><Empty title="لا نتائج" text="جرّب كلمة أخرى؛ البحث يتجاهل التشكيل والهمزات وأل التعريف." /></Card> : (
        <ul className="space-y-2">{hits.map((h) => <li key={h.id}><Link to={h.to} className="glass p-3 block hover:shadow-glow transition"><div className="flex gap-2 items-center"><b>{h.title}</b><Badge tone="gold">{SEARCH_KIND_LABELS[h.kind]}</Badge></div>{h.snippet && <p className="text-xs text-muted mt-1 line-clamp-2">{h.snippet}</p>}</Link></li>)}</ul>)}
    </>
  );
}
