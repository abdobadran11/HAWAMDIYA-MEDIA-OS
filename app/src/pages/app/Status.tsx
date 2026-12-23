import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useApp } from '@/app/context';
import { Badge, Button, Card, DemoNotice, Empty, PageHeader } from '@/ui/kit';
import { BASIS_LABELS, LEVEL_LABELS, buildStatus, summarize, validateStatus, type Level } from '@/core/status';
import { verifyEnvelope } from '@/core/backup';
import { probeStorage, storageEstimate } from '@/data/statusProbes';
import { DB_VERSION } from '@/data/db';
import { CURRENT } from '@/app/version';
import { checkForUpdates, usePwa } from '@/pwa';
import { fmtDateTime } from '@/ui/format';
import { HelpTabs } from './Support';

const TONE: Record<Level, 'green' | 'gold' | 'red' | 'gray' | 'blue'> = { ok: 'green', degraded: 'gold', down: 'red', simulated: 'blue', not_connected: 'gray' };

/** System status: each line says whether it was measured now, is simulated by Preview, or is not connected. Nothing is shown as working without a probe. */
export default function Status() {
  const { store, db, online, me } = useApp();
  const pwa = usePwa();
  const [probe, setProbe] = useState<{ at: string; storage: { ok: boolean; error?: string; usedBytes?: number; quotaBytes?: number } } | null>(null);
  const [busy, setBusy] = useState(false);
  const check = useCallback(async () => {
    setBusy(true);
    const est = await storageEstimate();
    setProbe({ at: new Date().toISOString(), storage: { ...probeStorage(localStorage), ...est } });
    setBusy(false);
  }, []);
  useEffect(() => { void check(); }, [check]);
  const localBackupState = () => { const c = store.vault.list(); return { count: c.length, lastAt: c[0]?.createdAt, newestIntact: c[0] ? verifyEnvelope(c[0]).length === 0 : null }; };
  const items = probe ? buildStatus({
    nowIso: probe.at, channel: CURRENT.channel, version: CURRENT.version, appCommit: CURRENT.appCommit, online, storage: probe.storage,
    localData: store.localData, dbVersion: db.version, expectedDbVersion: DB_VERSION, published: pwa.published, checkedAt: pwa.checkedAt, updatePhase: pwa.phase,
    swSupported: pwa.supported, hasSession: !!me, localBackup: localBackupState(),
  }) : [];
  const problems = validateStatus(items);
  const sum = summarize(items);
  const incidents = [
    ...pwa.history.filter((h) => h.result === 'failed').map((h) => ({ at: h.at, text: `فشل تحديث من ${h.from} إلى ${h.to}${h.note ? ` — ${h.note}` : ''}` })),
    ...(store.localData.status === 'refused' || store.localData.status === 'write_failed' ? [{ at: probe?.at ?? '', text: store.localData.message }] : []),
  ];
  return (
    <>
      <PageHeader title="حالة النظام" subtitle="كل بند يوضح كيف عُرفت حالته: قياس فعلي الآن، أو محاكاة داخل Preview، أو خدمة غير مربوطة."
        actions={<><Button variant="ghost" disabled={busy} onClick={() => { void check(); void checkForUpdates(); }}><RefreshCw size={16} /> فحص الآن</Button></>} />
      <HelpTabs current="status" />
      <DemoNotice>هذه نسخة تجريبية: لا تُعرض أي خدمة على أنها تعمل ما لم تُقَس فعلًا على جهازك الآن. قاعدة البيانات الخادمية والنسخ الاحتياطي المركزي والتوقيع والبيئة الرسمية غير مربوطة بعد.</DemoNotice>
      {probe && <p className="text-sm text-muted mb-3">آخر فحص: <span dir="ltr">{fmtDateTime(probe.at)}</span> · البيئة: {CURRENT.channel === 'preview' ? 'تجريبية (Preview)' : 'رسمية (Stable)'} · {sum.measured} مقيس · {sum.synthetic} محاكى · {sum.unlinked} غير مربوط{sum.problems ? ` · ${sum.problems} يحتاج انتباهًا` : ''}</p>}
      {problems.length > 0 && <p role="alert" className="text-sm text-red-300">خلل في تعريف الحالة: {problems.join('، ')}</p>}
      <div className="grid md:grid-cols-2 gap-3">
        {items.map((i) => (
          <Card key={i.id} as="article">
            <div className="flex items-start justify-between gap-2">
              <h2 className="font-black">{i.label}</h2>
              <span className="flex gap-1 flex-wrap"><Badge tone={TONE[i.level]}>{LEVEL_LABELS[i.level]}</Badge><Badge>{BASIS_LABELS[i.basis]}</Badge></span>
            </div>
            <p className="text-sm mt-2">{i.detail}</p>
          </Card>
        ))}
      </div>
      <Card className="mt-4">
        <h2 className="font-black mb-2">سجل الأعطال والصيانة على هذا الجهاز</h2>
        {incidents.length === 0 ? <Empty title="لا أعطال مسجّلة" text="يُسجَّل هنا ما قاسه التطبيق فعلًا على هذا الجهاز: فشل تحديث أو تعذّر حفظ البيانات المحلية. لا يوجد سجل مركزي لأن الخدمات الخادمية غير مربوطة." /> : (
          <ul className="space-y-1 text-sm">{incidents.map((x, n) => <li key={n} className="glass p-2">{x.at && <span className="text-xs text-muted" dir="ltr">{fmtDateTime(x.at)} · </span>}{x.text}</li>)}</ul>
        )}
      </Card>
    </>
  );
}
