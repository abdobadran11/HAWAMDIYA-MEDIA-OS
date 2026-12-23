import { useState } from 'react';
import { DatabaseBackup, Download, Plus, ShieldCheck, Trash2, Undo2, Upload } from 'lucide-react';
import { useApp } from '@/app/context';
import { Badge, Button, Card, DemoNotice, Empty, Field, Input, Modal, PageHeader } from '@/ui/kit';
import { COMPAT_LABELS, EXCLUDED_KEYS, GOVERNANCE_KEYS, KEY_LABELS, LOG_KIND_LABELS, STALE_DAYS, WORK_KEYS, freshness, type Compat, type RestorePreview } from '@/core/backup';
import { fmtDateTime } from '@/ui/format';

type Header = { id: string; createdAt: string; createdBy: string; note: string; dbVersion: number; counts: Record<string, number>; checksum: string };
type Pending = { title: string; header?: Header; compat: Compat | null; preview: RestorePreview; source: { localId: string } | { text: string } };

const total = (c: Record<string, number>) => Object.values(c).reduce((a, b) => a + b, 0);

/** Backup & restore of the Preview's local synthetic data. A restore needs the media head's permission and a reason, shows what it will change first, takes a safety copy, and can be undone. */
export default function Backup() {
  const { db, act, run, can } = useApp();
  const [note, setNote] = useState(''); const [reason, setReason] = useState('');
  const [pending, setPending] = useState<Pending | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [fileMsg, setFileMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const ov = act.backup.overview();
  const nameOf = (id: string) => db.accounts.find((a) => a.id === id)?.name ?? id;
  const last = ov.copies[0]; const fresh = freshness(last?.createdAt, new Date().toISOString());

  const download = (id: string) => run(() => {
    const f = act.backup.export(id);
    const url = URL.createObjectURL(new Blob([f.text], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = f.filename; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  }, 'صُدِّرت النسخة إلى ملف');
  const openCopy = (h: Header) => run(() => {
    const r = act.backup.previewCopy(h.id);
    if (!r.preview) throw new Error(`النسخة غير سليمة: ${r.problems.join('؛ ')}`);
    setReason(''); setPending({ title: `نسخة ${fmtDateTime(h.createdAt)}`, header: h, compat: r.compat, preview: r.preview, source: { localId: h.id } });
  });
  const onFile = async (f: File | undefined) => {
    setFileMsg(null); if (!f) return;
    const text = await f.text();
    run(() => {
      const r = act.backup.inspect(text);
      if (!r.ok || !r.preview) { setFileMsg({ ok: false, text: `الملف مرفوض: ${r.problems.join('؛ ')}` }); return; }
      setFileMsg({ ok: true, text: 'الملف سليم ومتوافق. راجع ما سيتغير قبل أي استعادة.' });
      if (can('backup.restore')) { setReason(''); setPending({ title: `ملف ${f.name}`, header: r.header, compat: r.compat, preview: r.preview, source: { text } }); }
    });
  };

  return (
    <>
      <PageHeader title="النسخ الاحتياطي والاستعادة" subtitle="نسخ محلية لبيانات Preview الصناعية، مع فحص سلامة، وتصدير واستيراد، ومعاينة قبل الاستعادة، وسجل بمن ومتى ولماذا."
        actions={can('backup.manage') && <Button onClick={() => run(() => { act.backup.create(note); setNote(''); }, 'أُنشئت نسخة محلية')}><Plus size={16} /> إنشاء نسخة الآن</Button>} />
      <DemoNotice>هذه بيانات صناعية على هذا المتصفح فقط. لا نسخ احتياطي مركزي ولا على الخادم في هذه النسخة (انظر حالة النظام). لا تُحمَّل نسخ من بيانات حقيقية في Preview، ولا تُطبَّق أي استعادة على الإنتاج.</DemoNotice>

      <div className="grid lg:grid-cols-3 gap-4">
        <Card>
          <h2 className="font-black mb-1">حالة النسخ</h2>
          <p className="text-sm"><Badge tone={fresh === 'fresh' ? 'green' : fresh === 'stale' ? 'gold' : 'red'}>{fresh === 'fresh' ? 'حديثة' : fresh === 'stale' ? `أقدم من ${STALE_DAYS} أيام` : 'لا نسخ محلية'}</Badge> {last && <span className="text-muted">آخر نسخة: <span dir="ltr">{fmtDateTime(last.createdAt)}</span></span>}</p>
          <p className="text-xs text-muted mt-2">{ov.copies.length} من 3 نسخ محلية{ov.safety ? ' · نسخة أمان قبل آخر استعادة موجودة' : ''}.</p>
          {ov.damaged && <p role="alert" className="text-sm text-red-300 mt-2">مخزن النسخ المحلي تالف ولن يُكتب فوقه. صدّر ما تحتاجه ثم امسحه من إعدادات المتصفح.</p>}
          {can('backup.manage') && <div className="mt-3"><Field label="ملاحظة للنسخة القادمة (اختياري)">{(i) => <Input id={i} maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />}</Field></div>}
        </Card>
        <Card className="lg:col-span-2">
          <h2 className="font-black mb-1">ما الذي تحويه النسخة وما الذي لا تمسّه الاستعادة</h2>
          <p className="text-sm"><b>تُستعاد:</b> {WORK_KEYS.map((k) => KEY_LABELS[k]).join('، ')}.</p>
          <p className="text-sm mt-1"><b>تُحفظ للأرشفة ولا تُستعاد من هنا:</b> {GOVERNANCE_KEYS.map((k) => KEY_LABELS[k]).join('، ')} — لأن تغييرها له دورة اعتماد لا يجوز تجاوزها بالاستعادة.</p>
          <p className="text-sm mt-1"><b>لا تدخل أي ملف ولا تتأثر:</b> الحسابات والأدوار وكلمات المرور، الجلسات، الدعوات، الإشعارات، سجل التدقيق، وسجل النسخ. ولا يمكن لملف منح أحد دورًا.</p>
          <p className="text-xs text-muted mt-2">({EXCLUDED_KEYS.length} مجموعات محجوبة بالكامل)</p>
        </Card>
      </div>

      <h2 className="font-black mt-6 mb-2">النسخ المحلية</h2>
      {ov.copies.length === 0 ? <Empty icon={<DatabaseBackup />} title="لا نسخ محلية" text={can('backup.manage') ? 'أنشئ أول نسخة من الزر أعلاه.' : 'لم تُنشأ نسخ بعد.'} /> : (
        <div className="grid lg:grid-cols-2 gap-3">
          {ov.copies.map((h) => (
            <Card key={h.id} as="article">
              <div className="flex items-start justify-between gap-2 flex-wrap"><h3 className="font-black">نسخة <span dir="ltr">{fmtDateTime(h.createdAt)}</span></h3><Badge>{total(h.counts)} عنصرًا</Badge></div>
              <p className="text-xs text-muted mt-1">أنشأها {nameOf(h.createdBy)} · مخطط v{h.dbVersion} · البصمة <span dir="ltr">{h.checksum.slice(0, 12)}…</span></p>
              {h.note && <p className="text-sm mt-1">{h.note}</p>}
              <div className="mt-3 flex gap-2 flex-wrap">
                {can('backup.verify') && <Button variant="ghost" onClick={() => run(() => { const r = act.backup.verify(h.id); if (!r.ok) throw new Error(`النسخة غير سليمة: ${r.problems.join('؛ ')}`); }, 'النسخة سليمة: البصمة والأعداد والبنية مطابقة')}><ShieldCheck size={16} /> فحص السلامة</Button>}
                {can('backup.manage') && <Button variant="ghost" onClick={() => download(h.id)}><Download size={16} /> تصدير</Button>}
                {can('backup.restore') && <Button variant="ghost" onClick={() => openCopy(h)}>معاينة واستعادة</Button>}
                {can('backup.manage') && <Button variant="red" onClick={() => { setReason(''); setRemoving(h.id); }}><Trash2 size={16} /> حذف</Button>}
              </div>
            </Card>
          ))}
        </div>
      )}

      {can('backup.verify') && (
        <Card className="mt-4">
          <h2 className="font-black mb-1">استيراد ملف نسخة</h2>
          <p className="text-sm text-muted mb-2">يُفحص الملف أولًا (الصيغة والبصمة والأعداد والتوافق) ولا يُغيَّر شيء. الملف التالف أو غير المتوافق يُرفض ويُسجَّل.</p>
          <Field label="ملف النسخة (.json)">{(i) => <input id={i} type="file" accept="application/json,.json" className="input" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ''; }} />}</Field>
          {fileMsg && <p role={fileMsg.ok ? 'status' : 'alert'} className={`text-sm mt-2 ${fileMsg.ok ? 'text-emerald-300' : 'text-red-300'}`}><Upload size={14} className="inline" /> {fileMsg.text}</p>}
        </Card>
      )}

      {can('backup.restore') && ov.safety && (
        <Card className="mt-4">
          <h2 className="font-black mb-1">التراجع عن آخر استعادة</h2>
          <p className="text-sm text-muted mb-2">أُخذت نسخة أمان تلقائيًا قبل الاستعادة (<span dir="ltr">{fmtDateTime(ov.safety.createdAt)}</span>، {total(ov.safety.counts)} عنصرًا). التراجع يعيد بياناتك كما كانت قبلها.</p>
          <div className="flex gap-2 flex-wrap items-end">
            <Field label="سبب التراجع">{(i) => <Input id={i} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
            <Button variant="ghost" onClick={() => run(() => { act.backup.undoRestore(reason); setReason(''); }, 'أُعيدت بياناتك كما كانت قبل الاستعادة')}><Undo2 size={16} /> تراجع</Button>
          </div>
        </Card>
      )}

      <Card className="mt-4">
        <h2 className="font-black mb-2">سجل النسخ الاحتياطي</h2>
        {ov.log.length === 0 ? <Empty title="لا سجلات بعد" text="يُسجَّل هنا كل إنشاء وفحص وتصدير واستيراد واستعادة، بمن ومتى ولماذا، دون أي محتوى." /> : (
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="سجل النسخ الاحتياطي (قابل للتمرير)">
            <table className="w-full text-sm" aria-label="سجل النسخ الاحتياطي">
              <thead><tr className="text-start text-muted"><th className="p-2 text-start">الوقت</th><th className="p-2 text-start">الإجراء</th><th className="p-2 text-start">النتيجة</th><th className="p-2 text-start">بواسطة</th><th className="p-2 text-start">التفاصيل والسبب</th></tr></thead>
              <tbody>{ov.log.map((l) => (
                <tr key={l.id} className="border-t border-gold/10 align-top"><td className="p-2 whitespace-nowrap" dir="ltr">{fmtDateTime(l.at)}</td><td className="p-2">{LOG_KIND_LABELS[l.kind]}</td><td className="p-2"><Badge tone={l.ok ? 'green' : 'red'}>{l.ok ? 'نجح' : 'رُفض/فشل'}</Badge></td><td className="p-2">{nameOf(l.actorId)}</td><td className="p-2">{l.detail}{l.reason ? <span className="text-muted"> — السبب: {l.reason}</span> : null}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal open={!!pending} onClose={() => setPending(null)} title={`معاينة قبل الاستعادة — ${pending?.title ?? ''}`} wide>
        {pending && (
          <>
            <p className="text-sm">{pending.compat ? COMPAT_LABELS[pending.compat] : ''}{pending.header ? ` · أنشأها ${nameOf(pending.header.createdBy)} في ` : ''}{pending.header && <span dir="ltr">{fmtDateTime(pending.header.createdAt)}</span>}</p>
            <p className="text-sm mt-1"><b>سيتغير:</b> يعود {pending.preview.totalGained} عنصرًا غير موجود الآن، ويُفقد {pending.preview.totalLost} عنصرًا أُضيف بعد النسخة. أُخذت نسخة أمان تلقائيًا قبل التنفيذ، ويمكن التراجع.</p>
            <div className="overflow-x-auto mt-2" tabIndex={0} role="region" aria-label="ما سيتغير (قابل للتمرير)"><table className="w-full text-sm" aria-label="ما سيتغير">
              <thead><tr className="text-muted"><th className="p-1 text-start">المجموعة</th><th className="p-1 text-start">في النسخة</th><th className="p-1 text-start">الآن</th><th className="p-1 text-start">يعود</th><th className="p-1 text-start">يُفقد</th></tr></thead>
              <tbody>{pending.preview.rows.map((r) => <tr key={r.key} className={`border-t border-gold/10 ${r.gained || r.lost ? 'font-bold' : ''}`}><td className="p-1">{r.label}</td><td className="p-1">{r.inBackup}</td><td className="p-1">{r.current}</td><td className="p-1">{r.gained}</td><td className="p-1">{r.lost}</td></tr>)}</tbody>
            </table></div>
            {pending.preview.missingKeys.length > 0 && <p className="text-xs text-muted mt-2">لا تحويها النسخة فتبقى كما هي الآن: {pending.preview.missingKeys.map((k) => KEY_LABELS[k]).join('، ')}.</p>}
            <p className="text-xs text-muted mt-2">لا تُستعاد (محفوظة للأرشفة): {pending.preview.archivedOnly.join('، ')}. لا تُمسّ: {pending.preview.untouched.join('، ')}.</p>
            {can('backup.restore') ? (
              <div className="mt-3 flex gap-2 flex-wrap items-end">
                <Field label="سبب الاستعادة (مطلوب، يُسجَّل)">{(i) => <Input id={i} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
                <Button onClick={() => { if (!window.confirm('تنفيذ الاستعادة الآن؟ ستُستبدل بيانات العمل بما في النسخة.')) return; run(() => { act.backup.restore(pending.source, reason); setPending(null); setReason(''); }, 'تمت الاستعادة. أُخذت نسخة أمان ويمكنك التراجع'); }}>استعادة</Button>
                <Button variant="ghost" onClick={() => setPending(null)}>إلغاء</Button>
              </div>
            ) : <p className="text-sm text-amber-300 mt-3">الاستعادة لأمين الإعلام فقط.</p>}
          </>
        )}
      </Modal>
      <Modal open={!!removing} onClose={() => setRemoving(null)} title="حذف نسخة محلية">
        <p className="text-sm mb-2">يُحذف هذا الملف المحلي نهائيًا من هذا الجهاز. صدّره أولًا إن أردت الاحتفاظ به.</p>
        <Field label="سبب الحذف (مطلوب)">{(i) => <Input id={i} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
        <div className="mt-3 flex gap-2"><Button variant="red" onClick={() => run(() => { act.backup.remove(removing!, reason); setRemoving(null); setReason(''); }, 'حُذفت النسخة')}>حذف</Button><Button variant="ghost" onClick={() => setRemoving(null)}>إلغاء</Button></div>
      </Modal>
    </>
  );
}
