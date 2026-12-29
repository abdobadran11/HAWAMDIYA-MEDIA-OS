import { useCallback, useEffect, useState } from 'react';
import { DatabaseBackup, Download, Plus, Undo2 } from 'lucide-react';
import { useApp } from '@/app/context';
import { BACKUP_KIND_LABELS, COLLECTION_LABELS, type BackupChange, type BackupDoc, type BackupRow, type RestoreResult } from '@/core/teamBackup';
import { unitName } from '@/core/units';
import type { Team } from '@/data/team';
import { Badge, Button, Card, Empty, Field, Input, Modal, PageHeader } from '@/ui/kit';
import { fmtDateTime, num } from '@/ui/format';

const total = (c: Record<string, number>) => Object.values(c).reduce((a, b) => a + b, 0);
const outcome = (r: RestoreResult) => [`العناصر المستعادة: ${num(r.restored)}`, r.drafts > 0 && `منها مسودات تحتاج اعتمادًا: ${num(r.drafts)}`, r.skipped > 0 && `بقي كما هو: ${num(r.skipped)}`].filter(Boolean).join('، ');
function save(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' })); const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
}

type Choice = { from: 'server'; row: BackupRow; changes: BackupChange[] } | { from: 'file'; name: string; docs: BackupDoc[] };
/** Backups of the shared version: kept by the server, brought back under its rules. */
export default function TeamBackup({ team }: { team: Team }) {
  const { db, can, runAsync, toast } = useApp();
  const [rows, setRows] = useState<BackupRow[] | null>(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [choice, setChoice] = useState<Choice | null>(null); const [changed, setChanged] = useState(false); const [reason, setReason] = useState('');
  const reload = useCallback(() => team.backups().then((r) => { setRows(r); setError(''); }, (e: Error) => setError(e.message)), [team]);
  useEffect(() => { void reload(); }, [reload]);
  const work = async (fn: () => Promise<unknown>, ok?: string) => { setBusy(true); const done = await runAsync(fn, ok); setBusy(false); return done; };
  const open = (c: Choice) => { setChanged(false); setReason(''); setChoice(c); };
  const missing = choice?.from === 'server' ? choice.changes.reduce((n, c) => n + c.missing, 0) : choice?.docs.length ?? 0;
  const edited = choice?.from === 'server' ? choice.changes.reduce((n, c) => n + c.changed, 0) : 0;
  const restore = () => work(async () => {
    const r = choice!.from === 'server' ? await team.restoreBackup(choice!.row.id, reason, changed) : await team.restoreFile(choice!.docs);
    setChoice(null); await reload(); toast(outcome(r));
  });
  const nameOf = (id: string) => db.accounts.find((a) => a.id === id)?.name ?? 'عضو سابق';

  return (
    <>
      <PageHeader title="النسخ الاحتياطي" subtitle="نسخة تُحفظ تلقائيًا كل يوم يُفتح فيه النظام، ويمكنك حفظ نسخة في أي وقت."
        actions={can('backup.manage') && <Button disabled={busy} onClick={() => void work(async () => { await team.createBackup(''); await reload(); }, 'حُفظت النسخة')}><Plus size={16} /> حفظ نسخة الآن</Button>} />
      <Card className="mb-4"><ul className="list-disc space-y-1 ps-5 text-sm leading-7">
        <li>تشمل النسخة الأخبار والمهام والخطط والتقويم وباقي بيانات العمل. لا تشمل الصور والملفات المرفوعة، ولا الرسائل، ولا الحسابات والصلاحيات.</li>
        <li>الاستعادة لا تحذف شيئًا، وتُحفظ نسخة قبلها لتتمكن من التراجع. ما كان معتمدًا أو منشورًا ثم حُذف يعود مسودة.</li>
        <li>نزّل ملفًا من وقت لآخر واحفظه في مكان خاص، ففيه بيانات داخلية.</li></ul></Card>
      {error && <Card><p role="alert" className="text-red-300">{error}</p></Card>}
      {!rows && !error && <p role="status" className="text-muted">جارٍ التحميل…</p>}
      {rows && (rows.length === 0 ? <Empty icon={<DatabaseBackup />} title="لا توجد نسخ بعد" /> : (
        <div className="grid gap-3 lg:grid-cols-2">{rows.map((b) => (
          <Card key={b.id} as="article">
            <div className="flex flex-wrap items-start justify-between gap-2"><h2 className="font-black" dir="ltr">{fmtDateTime(b.createdAt)}</h2><Badge tone={b.kind === 'before_restore' ? 'gold' : 'gray'}>{BACKUP_KIND_LABELS[b.kind]}</Badge></div>
            <p className="mt-1 text-sm text-muted">العناصر: {num(total(b.counts))} — {b.units.filter((u) => u !== 'shared').map(unitName).join(' و')}{b.kind === 'daily' ? '' : ` — ${nameOf(b.createdBy)}`}</p>
            {b.note && <p className="mt-1 text-sm">{b.note}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              {can('backup.manage') && <Button variant="ghost" disabled={busy} onClick={() => void work(async () => save(`amanati-backup-${b.createdAt.slice(0, 10)}.json`, await team.backupFile(b.id)))}><Download size={16} /> تنزيل</Button>}
              {can('backup.restore') && <Button variant="ghost" disabled={busy} onClick={() => void work(async () => open({ from: 'server', row: b, changes: await team.backupChanges(b.id) }))}><Undo2 size={16} /> استعادة</Button>}
            </div>
          </Card>))}</div>))}
      {can('backup.restore') && <Card className="mt-4"><h2 className="card-title mb-2">استعادة من ملف</h2>
        <Field label="ملف نسخة نزّلته من هنا" hint="يعيد المحذوف فقط، ويعود كل شيء مسودة أو في بدايته.">{(id) => <input id={id} type="file" accept="application/json,.json" className="input" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void work(async () => open({ from: 'file', name: f.name, docs: await team.inspectFile(await f.text()) })); }} />}</Field></Card>}

      <Modal open={!!choice} onClose={() => setChoice(null)} title={choice?.from === 'file' ? `استعادة من ${choice.name}` : 'استعادة نسخة'}>
        {choice && (missing + edited === 0 ? <p className="text-sm">لا يوجد ما يُستعاد: كل ما في النسخة موجود الآن كما هو.</p> : (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void restore(); }}>
            {choice.from === 'server' && <ul className="space-y-1 text-sm">{choice.changes.map((c) => <li key={c.collection} className="flex justify-between gap-2"><span>{COLLECTION_LABELS[c.collection] ?? c.collection}</span><span className="text-muted">{[c.missing > 0 && `محذوف ${num(c.missing)}`, c.changed > 0 && `معدّل ${num(c.changed)}`].filter(Boolean).join('، ')}</span></li>)}</ul>}
            {choice.from === 'file' && <p className="text-sm">عناصر في الملف غير موجودة الآن: {num(missing)}.</p>}
            {choice.from === 'server' && edited > 0 && <label className="flex gap-2 text-sm"><input type="checkbox" checked={changed} onChange={(e) => setChanged(e.target.checked)} /> أعد أيضًا ما تعدّل بعد النسخة إلى صورته القديمة</label>}
            {choice.from === 'server' && <Field label="سبب الاستعادة">{(id) => <Input id={id} required minLength={3} maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>}
            <div className="flex gap-2"><Button type="submit" disabled={busy || (missing === 0 && !changed)}>{busy ? 'جارٍ الاستعادة…' : 'استعادة'}</Button><Button type="button" variant="ghost" onClick={() => setChoice(null)}>إلغاء</Button></div>
          </form>))}
      </Modal>
    </>
  );
}
