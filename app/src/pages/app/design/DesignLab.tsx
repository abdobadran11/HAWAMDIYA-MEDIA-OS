import { useState } from 'react';
import { useApp } from '@/app/context';
import { Badge, Button, Card, Field, Select } from '@/ui/kit';
import { ThemeScope } from '@/ui/ThemeScope';
import { MIN_CONTRAST, contrastReport, nameOf, shapeErrors, type DesignTheme } from '@/core/design';
import { Gallery, IdentityPreview } from './Gallery';

const DEVICES = [{ id: 'phone', label: 'هاتف (375)', w: 375 }, { id: 'tablet', label: 'لوحي (768)', w: 768 }, { id: 'desktop', label: 'حاسوب (كامل)', w: '100%' as number | string }] as const;
type Device = (typeof DEVICES)[number]['id'];
const SCREENS = [{ id: 'components', label: 'المكونات' }, { id: 'login', label: 'الدخول والهوية' }] as const;
type Screen = (typeof SCREENS)[number]['id'];

/** Design Lab: look at any revision (or two side by side) in light/dark and at phone/tablet/desktop widths, with its accessibility audit. Read-only: nothing here changes the live site. */
export function DesignLab() {
  const { db } = useApp();
  const usable = db.designThemes.filter((t) => shapeErrors(t.tokens, t.identity).length === 0);
  const [a, setA] = useState(db.designState.activeId); const [b, setB] = useState(''); const [mode, setMode] = useState<'dark' | 'light'>('dark');
  const [device, setDevice] = useState<Device>('desktop'); const [screen, setScreen] = useState<Screen>('components');
  const ta = usable.find((t) => t.id === a) ?? usable[0]; const tb = usable.find((t) => t.id === b);
  const w = DEVICES.find((d) => d.id === device)!.w;
  const view = (t: DesignTheme) => (
    <ThemeScope tokens={t.tokens} mode={mode} width={w} label={`معاينة ${nameOf(t)}`}>
      {screen === 'components' ? <Gallery /> : <IdentityPreview identity={t.identity} />}
    </ThemeScope>
  );
  const audit = (t: DesignTheme) => contrastReport(t.tokens);
  if (!ta) return null;
  return (
    <div className="space-y-4">
      <Card>
        <div className="grid md:grid-cols-4 gap-3">
          <Field label="الهوية (أ)">{(i) => <Select id={i} value={ta.id} onChange={(e) => setA(e.target.value)}>{usable.map((t) => <option key={t.id} value={t.id}>{nameOf(t)}</option>)}</Select>}</Field>
          <Field label="مقارنة مع (ب)">{(i) => <Select id={i} value={b} onChange={(e) => setB(e.target.value)}><option value="">— بلا مقارنة —</option>{usable.map((t) => <option key={t.id} value={t.id}>{nameOf(t)}</option>)}</Select>}</Field>
          <Field label="الشاشة">{(i) => <Select id={i} value={screen} onChange={(e) => setScreen(e.target.value as Screen)}>{SCREENS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</Select>}</Field>
          <Field label="الجهاز">{(i) => <Select id={i} value={device} onChange={(e) => setDevice(e.target.value as Device)}>{DEVICES.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}</Select>}</Field>
        </div>
        <div role="group" aria-label="الوضع" className="mt-3 flex gap-1"><Button variant={mode === 'dark' ? 'gold' : 'ghost'} aria-pressed={mode === 'dark'} onClick={() => setMode('dark')}>داكن</Button><Button variant={mode === 'light' ? 'gold' : 'ghost'} aria-pressed={mode === 'light'} onClick={() => setMode('light')}>فاتح</Button></div>
      </Card>
      <div className={`grid gap-4 ${tb ? 'xl:grid-cols-2' : ''}`}>
        <div className="min-w-0"><h2 className="font-black mb-2 text-sm">{nameOf(ta)}</h2>{view(ta)}</div>
        {tb && <div className="min-w-0"><h2 className="font-black mb-2 text-sm">{nameOf(tb)}</h2>{view(tb)}</div>}
      </div>
      <Card>
        <h2 className="font-black mb-2">تدقيق إمكانية الوصول (الحد الأدنى {MIN_CONTRAST}:1)</h2>
        <div className="overflow-x-auto"><table className="tbl"><caption className="sr-only">نسب التباين لكل هوية</caption><thead><tr><th>الهوية</th><th>الزوج</th><th>الوضع</th><th>النسبة</th><th>النتيجة</th></tr></thead>
          <tbody>{[ta, ...(tb ? [tb] : [])].flatMap((t) => audit(t).map((r, i) => <tr key={`${t.id}-${i}`}><td>{nameOf(t)}</td><td>{r.label}</td><td>{r.mode}</td><td dir="ltr">{r.ratio}:1</td><td>{r.ok ? <Badge tone="green">مقبول</Badge> : <Badge tone="red">غير كافٍ</Badge>}</td></tr>))}</tbody></table></div>
      </Card>
    </div>
  );
}
