import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useApp } from '@/app/context';
import { useActiveUsers, useNames } from '@/app/hooks';
import { Badge, Button, Card, Empty, Field, Input, Modal, PageHeader, Progress, STATUS_TONE, Textarea } from '@/ui/kit';
import { MediaEmbed } from '@/ui/Embed';
import { fmtDate, fromInputDateTime, toInputDateTime } from '@/ui/format';
import { PODCAST_STAGES, canCompleteStage, episodeCost, progressOf, currentStage, isPublicEpisode } from '@/core/podcast';
import { money } from '@/core/finance';
import { statusOf } from '@/core/approvals';
import type { Episode } from '@/core/types';

export default function Podcast() {
  const { db, can, act, run } = useApp();
  const [open, setOpen] = useState<string | null>(null);
  const [neu, setNeu] = useState(false);
  const [f, setF] = useState({ title: '', topic: '', secretariat: '' });
  const ep = open ? db.episodes.find((e) => e.id === open) : null;
  return (
    <>
      <PageHeader title="بودكاست «صوت الأمانات»" subtitle="23 مرحلة لكل حلقة. مرحلتا الاعتماد (7 و18) لا تُكتملان قبل موافقة الجهات المعنية."
        actions={can('podcast.manage') && <Button onClick={() => setNeu(true)}><Plus size={16} /> حلقة جديدة</Button>} />
      {!db.episodes.length ? <Card><Empty title="لا توجد حلقات" /></Card> : (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-3">{[...db.episodes].sort((a, b) => b.number - a.number).map((e) => {
          const cur = currentStage(e);
          return <button key={e.id} className="glass p-4 text-start hover:shadow-glow transition" onClick={() => setOpen(e.id)}>
            <div className="flex justify-between gap-2"><h2 className="font-black">#{e.number} {e.title}</h2>{isPublicEpisode(e, db.approvals) ? <Badge tone="green">منشورة</Badge> : <Badge>داخلية</Badge>}</div>
            <p className="text-xs text-muted my-1">{e.secretariat || '—'} · المرحلة الحالية: {PODCAST_STAGES[cur - 1]?.name ?? 'اكتملت'}</p>
            <Progress value={progressOf(e)} />{e.demoSample && <p className="text-[11px] text-red-300 mt-1">محتوى تجريبي</p>}</button>;
        })}</div>)}
      {ep && <EpisodeModal ep={ep} onClose={() => setOpen(null)} />}
      <Modal open={neu} onClose={() => setNeu(false)} title="حلقة جديدة (اقتراح)">
        <div className="space-y-3"><Field label="عنوان الحلقة">{(i) => <Input id={i} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />}</Field><Field label="الموضوع">{(i) => <Input id={i} value={f.topic} onChange={(e) => setF({ ...f, topic: e.target.value })} />}</Field><Field label="الأمانة المستضافة">{(i) => <Input id={i} value={f.secretariat} onChange={(e) => setF({ ...f, secretariat: e.target.value })} />}</Field>
          <Button onClick={() => run(() => { const e = act.podcast.create(f); setNeu(false); setOpen(e.id); setF({ title: '', topic: '', secretariat: '' }); }, 'أُنشئت الحلقة')}>إنشاء</Button></div>
      </Modal>
    </>
  );
}

function EpisodeModal({ ep, onClose }: { ep: Episode; onClose: () => void }) {
  const { me, db, can, act, run } = useApp();
  const name = useNames(); const users = useActiveUsers();
  const [rel, setRel] = useState(ep.releaseUrl?.url ?? ''); const [short, setShort] = useState(''); const [rep, setRep] = useState(ep.finalReport ?? '');
  const guest = db.guests.find((g) => g.episodeId === ep.id);
  const [g, setG] = useState({ displayName: guest?.displayName ?? '', officialTitle: guest?.officialTitle ?? '', secretariat: guest?.secretariat ?? ep.secretariat, phone: guest?.phone ?? '', points: (guest?.topPoints ?? []).join('\n'), consent: guest?.consentSigned ?? false });
  if (!me) return null;
  const manage = can('podcast.manage');
  const apr = (w: 'plan' | 'publish') => { const id = ep.approvalIds[w]; const r = id ? db.approvals.find((a) => a.id === id) : undefined; return r ? statusOf(r) : null; };
  return (
    <Modal open onClose={onClose} title={`#${ep.number} ${ep.title}`} wide>
      <div className="flex flex-wrap gap-2 mb-2"><Badge>التكلفة الكلية {money(episodeCost(ep))}</Badge><Badge tone={apr('plan') ? STATUS_TONE[apr('plan')!] : 'gray'}>اعتماد الحلقة: {apr('plan') ?? 'لم يُطلب'}</Badge><Badge tone={apr('publish') ? STATUS_TONE[apr('publish')!] : 'gray'}>اعتماد النشر: {apr('publish') ?? 'لم يُطلب'}</Badge></div>
      <Progress value={progressOf(ep)} />
      {manage && <div className="flex gap-2 my-3"><Button variant="ghost" disabled={!!ep.approvalIds.plan} onClick={() => run(() => act.podcast.requestApproval(ep.id, 'plan'), 'رُفع طلب اعتماد الحلقة')}>طلب اعتماد الحلقة</Button><Button variant="ghost" disabled={!!ep.approvalIds.publish} onClick={() => run(() => act.podcast.requestApproval(ep.id, 'publish'), 'رُفع طلب اعتماد النشر')}>طلب اعتماد النشر</Button></div>}
      <div className="overflow-x-auto"><table className="tbl"><thead><tr><th>#</th><th>المرحلة</th><th>المسؤول</th><th>الموعد</th><th>التكلفة</th><th>الحالة</th><th /></tr></thead><tbody>
        {ep.stages.map((s) => { const def = PODCAST_STAGES[s.index - 1]; const can1 = canCompleteStage(ep, s.index, me, db.approvals);
          return <tr key={s.index}><td>{s.index}</td><td className="font-semibold">{def.name}{def.gate && <Badge tone="amber">بوابة اعتماد</Badge>}</td>
            <td>{manage ? <select aria-label={`مسؤول المرحلة ${s.index}`} className="input !min-h-0 !py-1" value={s.ownerId ?? ''} onChange={(e) => run(() => act.podcast.setStage(ep.id, s.index, { ownerId: e.target.value || undefined }))}><option value="">—</option>{users.map((u) => <option key={u.id} value={u.id}>{name(u.id)}</option>)}</select> : name(s.ownerId)}</td>
            <td>{manage ? <input aria-label={`موعد المرحلة ${s.index}`} type="datetime-local" className="input !min-h-0 !py-1" value={s.dueAt ? toInputDateTime(s.dueAt) : ''} onChange={(e) => e.target.value && run(() => act.podcast.setStage(ep.id, s.index, { dueAt: fromInputDateTime(e.target.value) }))} /> : fmtDate(s.dueAt)}</td>
            <td>{manage ? <input aria-label={`تكلفة المرحلة ${s.index}`} type="number" min={0} className="input !min-h-0 !py-1 w-24" value={s.cost} onChange={(e) => run(() => act.podcast.setStage(ep.id, s.index, { cost: Number(e.target.value) }))} /> : money(s.cost)}</td>
            <td><Badge tone={STATUS_TONE[s.status]}>{{ todo: 'لم تبدأ', doing: 'جارية', done: 'تمت', skipped: 'تخطّي' }[s.status]}</Badge></td>
            <td>{s.status !== 'done' && <Button variant="ghost" className="!min-h-0 !py-1 text-xs" disabled={!can1.ok} title={can1.reason} onClick={() => run(() => act.podcast.complete(ep.id, s.index), 'اكتملت المرحلة')}>إكمال</Button>}{s.status !== 'done' && !can1.ok && <div className="text-[10px] text-muted max-w-[160px]">{can1.reason}</div>}</td></tr>; })}
      </tbody></table></div>
      {manage && <div className="grid md:grid-cols-2 gap-4 mt-4">
        <div className="glass p-3"><h3 className="font-bold text-sm mb-2">رابط الحلقة</h3><div className="flex gap-1"><Input aria-label="رابط الحلقة" placeholder="YouTube / Facebook / Drive" value={rel} onChange={(e) => setRel(e.target.value)} /><Button variant="ghost" onClick={() => run(() => act.podcast.setRelease(ep.id, rel), 'حُفظ الرابط')}>حفظ</Button></div>{ep.releaseUrl && <div className="mt-2"><MediaEmbed link={ep.releaseUrl} title={ep.title} /></div>}</div>
        <div className="glass p-3"><h3 className="font-bold text-sm mb-2">المقاطع القصيرة</h3><ul className="text-sm mb-2">{ep.shorts.map((s) => <li key={s.url}><a className="link" href={s.url} target="_blank" rel="noopener noreferrer">{s.label}</a></li>)}{!ep.shorts.length && <li className="text-muted">لا مقاطع</li>}</ul><div className="flex gap-1"><Input aria-label="رابط مقطع" placeholder="رابط مقطع قصير" value={short} onChange={(e) => setShort(e.target.value)} /><Button variant="ghost" onClick={() => run(() => { act.podcast.addShort(ep.id, short); setShort(''); }, 'أُضيف المقطع')}>إضافة</Button></div></div>
        <div className="glass p-3 md:col-span-2"><h3 className="font-bold text-sm mb-2">ملف الضيف (داخلي)</h3><div className="grid sm:grid-cols-2 gap-2">
          <Field label="الاسم">{(i) => <Input id={i} value={g.displayName} onChange={(e) => setG({ ...g, displayName: e.target.value })} />}</Field><Field label="الصفة">{(i) => <Input id={i} value={g.officialTitle} onChange={(e) => setG({ ...g, officialTitle: e.target.value })} />}</Field>
          <Field label="الأمانة">{(i) => <Input id={i} value={g.secretariat} onChange={(e) => setG({ ...g, secretariat: e.target.value })} />}</Field><Field label="الهاتف (داخلي)">{(i) => <Input id={i} value={g.phone} onChange={(e) => setG({ ...g, phone: e.target.value })} />}</Field>
          <div className="sm:col-span-2"><Field label="أهم النقاط">{(i) => <Textarea id={i} rows={3} value={g.points} onChange={(e) => setG({ ...g, points: e.target.value })} />}</Field></div></div>
          <label className="flex items-center gap-2 text-sm mt-2"><input type="checkbox" checked={g.consent} onChange={(e) => setG({ ...g, consent: e.target.checked })} /> تم توقيع إقرار الموافقة</label>
          <Button className="mt-2" variant="ghost" onClick={() => run(() => act.podcast.saveGuest(ep.id, { displayName: g.displayName, officialTitle: g.officialTitle, secretariat: g.secretariat, phone: g.phone, topPoints: g.points.split('\n').filter(Boolean), consentSigned: g.consent }), 'حُفظ ملف الضيف')}>حفظ ملف الضيف</Button></div>
        <div className="glass p-3 md:col-span-2"><h3 className="font-bold text-sm mb-2">التقرير النهائي</h3><Textarea aria-label="التقرير النهائي" rows={3} value={rep} onChange={(e) => setRep(e.target.value)} /><Button className="mt-2" variant="ghost" onClick={() => run(() => act.podcast.finalReport(ep.id, rep), 'حُفظ التقرير')}>حفظ</Button></div>
      </div>}
    </Modal>
  );
}
