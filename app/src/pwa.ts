import { registerSW } from 'virtual:pwa-register';

/**
 * Service worker: precaches the app shell and public static assets only.
 * No runtime caching → no API responses, sessions or internal data are ever stored by the worker.
 * Updates are never silent: the page shows a banner and the user decides when to reload.
 */
export function registerPwa() {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  const update = registerSW({
    onNeedRefresh() {
      if (document.getElementById('pwa-update')) return;
      const bar = document.createElement('div');
      bar.id = 'pwa-update'; bar.setAttribute('role', 'alert');
      bar.className = 'fixed bottom-4 start-4 z-[99] glass px-4 py-3 text-sm flex gap-3 items-center no-print';
      bar.innerHTML = '<span>يتوفر إصدار جديد من التطبيق</span>';
      const btn = document.createElement('button'); btn.className = 'btn btn-gold !min-h-0 !py-1'; btn.textContent = 'تحديث الآن';
      btn.onclick = () => { void update(true); };
      bar.appendChild(btn); document.body.appendChild(bar);
    },
  });
}
