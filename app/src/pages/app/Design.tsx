import { useState } from 'react';
import { PageHeader, Tabs } from '@/ui/kit';
import { BrandStudio } from './design/BrandStudio';
import { DesignLab } from './design/DesignLab';
import { DesignSystem } from './design/DesignSystem';

type Tab = 'system' | 'studio' | 'lab';
/** Visual identity: the design system (tokens and components), Brand Studio (drafts, approval, activation, restore) and Design Lab (previews and accessibility audit). */
export default function Design() {
  const [tab, setTab] = useState<Tab>('system');
  return (
    <>
      <PageHeader title="التصميم والهوية البصرية" subtitle="نظام التصميم واستوديو الهوية ومختبر التصميم. تغيير المظهر منفصل تمامًا عن الصلاحيات والبيانات، ولا يُفعَّل إلا بعد اعتماد شخص آخر." />
      <Tabs<Tab> value={tab} onChange={setTab} tabs={[{ id: 'system', label: 'نظام التصميم' }, { id: 'studio', label: 'استوديو الهوية' }, { id: 'lab', label: 'مختبر التصميم' }]} />
      {tab === 'system' && <DesignSystem />}
      {tab === 'studio' && <BrandStudio />}
      {tab === 'lab' && <DesignLab />}
    </>
  );
}
