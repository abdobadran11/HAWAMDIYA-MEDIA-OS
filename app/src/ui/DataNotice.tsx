import { useState } from 'react';
import { useApp } from '@/app/context';

/** Tells the user what happened to their local (Preview) data: migrated, refused, or could not be saved. Never silent. */
export function DataNotice() {
  const { store, act, toast } = useApp();
  const s = store.localData;
  const [hidden, setHidden] = useState(() => { try { return sessionStorage.getItem('hmos.datanotice.hidden') === s.message; } catch { return false; } });
  if (s.status === 'fresh' || s.status === 'ok' || hidden) return null;
  const dismiss = () => { setHidden(true); try { sessionStorage.setItem('hmos.datanotice.hidden', s.message); } catch { /* ignore */ } };
  const tone = s.status === 'migrated' ? 'text-gold-300' : 'text-red-300';
  return (
    <div role={s.status === 'migrated' ? 'status' : 'alert'} id="data-notice" className="fixed top-3 inset-x-3 md:inset-x-auto md:start-4 md:max-w-lg z-[98] glass px-4 py-3 text-sm flex flex-wrap gap-2 items-center no-print">
      <span className={tone}>{s.message}</span>
      {s.status === 'refused' && (s.reason === 'corrupt' || s.reason === 'invalid') && (
        <button className="btn btn-gold !min-h-0 !py-1" onClick={() => { const r = store.restoreBackup(); toast(r.message, r.ok ? 'ok' : 'err'); }}>استعادة النسخة الاحتياطية</button>
      )}
      {s.status === 'refused' && (
        <button className="btn btn-ghost !min-h-0 !py-1" onClick={() => { if (window.confirm('سيُعاد ضبط البيانات التجريبية على هذا الجهاز. المتابعة؟')) act.demo.reset(); }}>إعادة ضبط البيانات التجريبية</button>
      )}
      <button className="btn btn-ghost !min-h-0 !py-1" onClick={dismiss}>إخفاء</button>
    </div>
  );
}
