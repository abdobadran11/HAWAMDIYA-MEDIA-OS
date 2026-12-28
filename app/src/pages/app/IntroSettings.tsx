import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Play } from 'lucide-react';
import { useApp } from '@/app/context';
import { INTRO_LIMITS, INTRO_SCENES, validateIntro, type IntroConfig } from '@/core/site';
import { IntroPlayer } from '@/ui/intro/Intro';
import { Badge, Button, Card, Field, Input } from '@/ui/kit';

export function IntroSettings({ canManage }: { canManage: boolean }) {
  const { db, act, run } = useApp();
  const saved = db.site.intro; const [draft, setDraft] = useState<IntroConfig>(saved); const [playing, setPlaying] = useState<IntroConfig | null>(null);
  const problem = validateIntro(draft); const changed = JSON.stringify(draft) !== JSON.stringify(saved);
  const options = [...INTRO_SCENES, { id: 'off' as const, name: 'بدون افتتاحية' }];
  return (
    <Card>
      <fieldset disabled={!canManage}><legend className="card-title mb-3">شكل الافتتاحية</legend>
        <div className="grid gap-3 sm:grid-cols-2">{options.map((o) => (
          <div key={o.id} className={`flex items-center gap-3 rounded-xl border-2 p-3 ${draft.scene === o.id ? 'border-gold bg-gold/10' : 'border-gold/20'}`}>
            <label className="flex flex-1 cursor-pointer items-center gap-2 font-bold"><input type="radio" name="scene" checked={draft.scene === o.id} onChange={() => setDraft({ ...draft, scene: o.id })} />{o.name}{saved.scene === o.id && <Badge tone="green">الحالية</Badge>}</label>
            {o.id !== 'off' && <Button type="button" variant="ghost" aria-label={`تشغيل افتتاحية ${o.name}`} onClick={() => setPlaying({ ...draft, scene: o.id })}><Play size={15} /> عرض</Button>}
          </div>))}</div>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <Field label="العنوان">{(id) => <Input id={id} maxLength={INTRO_LIMITS.title} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />}</Field>
          <Field label="السطر الثاني">{(id) => <Input id={id} maxLength={INTRO_LIMITS.subtitle} value={draft.subtitle} onChange={(e) => setDraft({ ...draft, subtitle: e.target.value })} />}</Field>
        </div>
        {problem && <p role="alert" className="mt-2 text-sm text-red-300">{problem}</p>}
        <Button className="mt-4" disabled={!!problem || !changed} onClick={() => run(() => act.site.setIntro(draft), 'تغيّرت الافتتاحية')}>حفظ</Button>
      </fieldset>
      {playing && createPortal(<IntroPlayer intro={playing} onClose={() => setPlaying(null)} />, document.body)}
    </Card>
  );
}
