import type { ID } from '@/core/types';
import { APP_MODE } from '../store';
import { must, type Kit } from './kit';

/** The demo centre: Preview only. */
export function demoActions({ st, acc }: Kit) {
  /* ───────── demo centre (Preview ONLY: never available in Stable) ───────── */
  const demo = {
    /** Instant switch between synthetic accounts, bypassing the demo 2FA. Refuses any non-demo account and Stable builds. */
    switchTo(userId: ID) {
      if (APP_MODE !== 'preview') throw new Error('تبديل الحساب متاح في النسخة التجريبية فقط');
      const a = must(acc(userId), 'الحساب غير موجود');
      if (!a.email.endsWith('@demo.invalid')) throw new Error('هذا ليس حسابًا تجريبيًا');
      if (a.status !== 'active') throw new Error('الحساب التجريبي غير نشط');
      st.commit((d) => d, { actor: userId, action: 'demo_switch', entity: 'account', entityId: userId, detail: 'تبديل تجريبي' });
      st.setSession({ userId: a.id, pending2fa: null });
    },
    reset() {
      if (APP_MODE !== 'preview') throw new Error('إعادة الضبط متاحة في النسخة التجريبية فقط');
      st.resetDemo();
    },
  };

  return demo;
}
