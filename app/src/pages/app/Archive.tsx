import { useMemo, useState } from 'react';
import { Plus, Star, Trash2, Undo2 } from 'lucide-react';
import { useApp } from '@/app/context';
import { useNames } from '@/app/hooks';
import { Badge, Button, Card, DemoNotice, Empty, Field, Input, Modal, PageHeader, Select, Tabs } from '@/ui/kit';
import { fmtDate } from '@/ui/format';
import { ARCHIVE_FOLDERS, UPLOAD_POLICY, validateUpload, visibleArchive } from '@/core/archive';
import { normalizeArabic } from '@/core/arabic';

export default function ArchivePage() {
  const { me, db, can, act, run } = useApp(); const name = useNames();
  const [tab, setTab] = useState<'all' | 'fav' | 'trash'>('all'); const [folder, setFolder] = useState(''); const [q, setQ] = useState('');
  const [neu, setNeu] = useState(false); const [ver, setVer] = useState<string | null>(null); const [note, setNote] = useState('');
  const [file, setFile] = useState<{ name: string; mime: string; sizeBytes: number } | null>(null); const [meta, setMeta] = useState({ folder: ARCHIVE_FOLDERS[0] as string, tags: '' });
  const items = useMemo(() => (me ? visibleArchive(db.archive, me, { trash: tab === 'trash' }) : []), [db.archive, me, tab]);
  if (!me) return null;
  const nq = normalizeArabic(q);
  const list = items.filter((i) => (tab !== 'fav' || i.favoriteBy.includes(me.id)) && (!folder || i.folder === folder) && (!nq || normalizeArabic(`${i.name} ${i.tags.join(' ')}`).includes(nq)));
  const err = file ? validateUpload(file) : null;
  return (
    <>
      <PageHeader title="الأرشيف الإعلامي" subtitle="في Preview تُسجَّل بيانات الملف فقط (لا يُرفع الملف). في النسخة المستقرة تُخزَّن الملفات في Supabase Storage وليس في GitHub."
        actions={can('archive.write') && <Button onClick={() => setNeu(true)}><Plus size={16} /> إضافة ملف</Button>} />
      <div className="flex flex-wrap gap-3 items-center mb-3"><Tabs value={tab} onChange={setTab} tabs={[{ id: 'all', label: 'الأرشيف' }, { id: 'fav', label: 'المفضلة' }, { id: 'trash', label: 'سلة المحذوفات' }]} />
        <div className="ms-auto flex gap-2"><div className="w-48"><label className="sr-only" htmlFor="af">المجلد</label><Select id="af" value={folder} onChange={(e) => setFolder(e.target.value)}><option value="">كل المجلدات</option>{ARCHIVE_FOLDERS.map((f) => <option key={f}>{f}</option>)}</Select></div><div className="w-48"><label className="sr-only" htmlFor="aq">بحث</label><Input id="aq" placeholder="بحث بالاسم أو الوسم" value={q} onChange={(e) => setQ(e.target.value)} /></div></div></div>
      {!list.length ? <Card><Empty title="لا توجد ملفات" /></Card> : (
        <Card><div className="overflow-x-auto"><table className="tbl"><thead><tr><th>الملف</th><th>المجلد</th><th>النوع</th><th>الوسوم</th><th>الإصدار</th><th>أضافه</th><th /></tr></thead><tbody>{list.map((i) => <tr key={i.id}><td className="font-semibold">{i.name}<div className="text-[11px] text-muted">{i.sizeKb} ك.ب · {fmtDate(i.addedAt)} · <Badge>{i.storage === 'demo-metadata' ? 'بيانات وصفية (Preview)' : 'Supabase Storage'}</Badge></div></td><td>{i.folder}</td><td>{i.kind}</td><td>{i.tags.map((t) => <Badge key={t}>{t}</Badge>)}</td><td>v{i.versions[i.versions.length - 1].v}</td><td>{name(i.addedBy)}</td>
          <td className="whitespace-nowrap">{!i.trashed && <><button className="btn btn-ghost !min-h-0 !p-1.5" aria-label={i.favoriteBy.includes(me.id) ? 'إزالة من المفضلة' : 'إضافة للمفضلة'} onClick={() => run(() => act.archive.favorite(i.id))}><Star size={15} fill={i.favoriteBy.includes(me.id) ? '#D4AF37' : 'none'} /></button>{can('archive.write') && <Button variant="ghost" className="!min-h-0 !py-1 text-xs" onClick={() => setVer(i.id)}>إصدار جديد</Button>}{can('archive.delete') && <button className="btn btn-ghost !min-h-0 !p-1.5" aria-label="نقل إلى السلة" onClick={() => run(() => act.archive.trash(i.id), 'نُقل إلى السلة')}><Trash2 size={15} /></button>}</>}{i.trashed && can('archive.delete') && <button className="btn btn-ghost !min-h-0 !p-1.5" aria-label="استعادة" onClick={() => run(() => act.archive.restore(i.id), 'تمت الاستعادة')}><Undo2 size={15} /></button>}</td></tr>)}</tbody></table></div></Card>)}
      <Modal open={neu} onClose={() => setNeu(false)} title="إضافة ملف إلى الأرشيف">
        <div className="space-y-3"><DemoNotice>يُسجَّل اسم الملف ونوعه وحجمه فقط، ولا يُرفع محتواه.</DemoNotice>
          <Field label="اختر ملفًا" hint={`المسموح: ${Object.keys(UPLOAD_POLICY).length} نوعًا (صور، فيديو mp4، صوت، PDF، Word، Excel).`}>{(i) => <input id={i} type="file" className="input" onChange={(e) => { const x = e.target.files?.[0]; setFile(x ? { name: x.name, mime: x.type, sizeBytes: x.size } : null); }} />}</Field>
          {file && <p className={`text-sm ${err ? 'text-red-300' : 'text-emerald-300'}`}>{err ?? `صالح: ${file.name}`}</p>}
          <Field label="المجلد">{(i) => <Select id={i} value={meta.folder} onChange={(e) => setMeta({ ...meta, folder: e.target.value })}>{ARCHIVE_FOLDERS.map((f) => <option key={f}>{f}</option>)}</Select>}</Field>
          <Field label="الوسوم (مفصولة بفاصلة)">{(i) => <Input id={i} value={meta.tags} onChange={(e) => setMeta({ ...meta, tags: e.target.value })} />}</Field>
          <Button disabled={!file || !!err} onClick={() => run(() => { act.archive.add({ ...file!, folder: meta.folder, tags: meta.tags.split(/[,،]/).map((t) => t.trim()).filter(Boolean) }); setNeu(false); setFile(null); }, 'أُضيف إلى الأرشيف')}>إضافة</Button></div>
      </Modal>
      <Modal open={!!ver} onClose={() => setVer(null)} title="إصدار جديد"><Field label="وصف التغيير">{(i) => <Input id={i} value={note} onChange={(e) => setNote(e.target.value)} />}</Field><Button className="mt-3" onClick={() => run(() => { act.archive.version(ver!, note); setVer(null); setNote(''); }, 'سُجّل الإصدار')}>حفظ</Button></Modal>
    </>
  );
}
