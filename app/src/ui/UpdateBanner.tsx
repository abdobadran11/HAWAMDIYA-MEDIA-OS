import { Link } from 'react-router-dom';
import { useState } from 'react';
import { applyUpdate, postponeUpdate, usePwa } from '@/pwa';
import { CURRENT } from '@/app/version';

/** One announcement per version; offers to reload only when a newer build has really been downloaded. */
export function UpdateBanner() {
  const s = usePwa();
  const [msg, setMsg] = useState<string | null>(null);
  const to = s.published?.appCommit;
  if (!(s.phase === 'ready' || s.phase === 'activating') || !to || s.postponed === to) return null;
  return (
    <div role="status" aria-live="polite" id="pwa-update" className="fixed bottom-4 start-4 z-[99] glass px-4 py-3 text-sm flex flex-wrap gap-3 items-center no-print max-w-[92vw]">
      <span>يتوفر إصدار جديد: <b dir="ltr">{s.published?.version}</b> <span className="text-muted" dir="ltr">({to})</span> — الحالي <span dir="ltr">{CURRENT.version} ({CURRENT.appCommit})</span></span>
      <button className="btn btn-gold !min-h-0 !py-1" disabled={s.phase === 'activating'} onClick={() => setMsg(applyUpdate())}>{s.phase === 'activating' ? 'جارٍ التفعيل…' : 'تحديث الآن'}</button>
      <button className="btn btn-ghost !min-h-0 !py-1" onClick={postponeUpdate}>لاحقًا</button>
      <Link className="link" to="/app/updates">التفاصيل</Link>
      {msg && <span role="alert" className="text-red-300 w-full">{msg}</span>}
    </div>
  );
}
