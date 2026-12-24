import { useSyncExternalStore } from 'react';
import { registerSW } from 'virtual:pwa-register';
import { cleanNote, HISTORY_LIMIT, parseHistory, shouldRecord, type UpdateHistoryItem } from '@/core/updates';
import { CURRENT, isNewer, parseVersionInfo, type VersionInfo } from '@/app/version';

/**
 * Service-worker lifecycle + update state.
 * - Precache only (no runtime caching) → no API responses, sessions or internal data are stored by the worker.
 * - A "new version" is announced only when the published version.json differs from the running build (code identity, not deploy time).
 * - Never silent: the user decides when to reload; unsaved form input blocks the reload until confirmed.
 * - Reload-loop guard, one announcement per version, and a persisted history of the real outcome of each update.
 */
export type UpdatePhase = 'idle' | 'checking' | 'up_to_date' | 'downloading' | 'ready' | 'activating' | 'error';
export type { UpdateHistoryItem } from '@/core/updates';
export interface PwaState { phase: UpdatePhase; published: VersionInfo | null; checkedAt?: string; error?: string; history: UpdateHistoryItem[]; postponed: string | null; supported: boolean }

const HIST_KEY = 'hmos.update.history', LAST_KEY = 'hmos.update.last', RELOAD_KEY = 'hmos.update.reloadAt', POSTPONE_KEY = 'hmos.update.postponed';
const CHECK_EVERY_MS = 30 * 60 * 1000, DOWNLOAD_TIMEOUT_MS = 60_000, RELOAD_GUARD_MS = 20_000;

const read = <T,>(k: string, d: T, s: Storage = localStorage): T => { try { const v = s.getItem(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; } };
const write = (k: string, v: unknown, s: Storage = localStorage) => { try { s.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } };

let state: PwaState = { phase: 'idle', published: null, history: parseHistory(read<unknown>(HIST_KEY, [])), postponed: read<string | null>(POSTPONE_KEY, null, sessionStorage), supported: typeof navigator !== 'undefined' && 'serviceWorker' in navigator };
const listeners = new Set<() => void>();
const set = (patch: Partial<PwaState>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
export const getPwaState = () => state;
export const subscribePwa = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const usePwa = () => useSyncExternalStore(subscribePwa, getPwaState, getPwaState);

function pushHistory(item: UpdateHistoryItem) {
  if (!shouldRecord(state.history, item)) return;
  const history = [{ ...item, note: item.note ? cleanNote(item.note) : undefined }, ...state.history].slice(0, HISTORY_LIMIT);
  write(HIST_KEY, history); set({ history });
}

/* ── unsaved input protection ── */
let dirty = false;
export const hasUnsavedInput = () => dirty;
function trackDirty() {
  document.addEventListener('input', (e) => {
    const t = e.target as HTMLElement | null;
    if (!t || !(t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement)) return;
    if (t instanceof HTMLInputElement && ['search', 'password'].includes(t.type)) return;
    if (t.closest('[data-no-dirty]')) return;
    dirty = true;
  }, true);
  document.addEventListener('submit', () => { dirty = false; }, true);
  window.addEventListener('hashchange', () => { dirty = false; });
}

/* ── update flow ── */
let updateSW: ((reload?: boolean) => Promise<void>) | null = null;
let registration: ServiceWorkerRegistration | undefined;
let downloadTimer: ReturnType<typeof setTimeout> | undefined;

export async function fetchPublishedVersion(): Promise<VersionInfo | null> {
  const res = await fetch(new URL(`version.json?t=${Date.now()}`, document.baseURI), { cache: 'no-store' });
  if (!res.ok) throw new Error(`version.json: HTTP ${res.status}`);
  return parseVersionInfo(await res.json());
}

export async function checkForUpdates(): Promise<void> {
  if (state.phase === 'checking' || state.phase === 'activating') return;
  set({ phase: state.phase === 'ready' ? 'ready' : 'checking', error: undefined });
  try {
    const published = await fetchPublishedVersion();
    if (!published) throw new Error('بيانات الإصدار المنشور غير صالحة');
    const checkedAt = new Date().toISOString();
    if (!isNewer(published)) { set({ published, checkedAt, phase: 'up_to_date' }); return; }
    set({ published, checkedAt, phase: state.phase === 'ready' ? 'ready' : 'downloading' });
    if (state.phase === 'downloading') {
      clearTimeout(downloadTimer);
      downloadTimer = setTimeout(() => {
        if (state.phase === 'downloading') { set({ phase: 'error', error: 'انتهت مهلة تنزيل الإصدار الجديد' }); pushHistory({ at: new Date().toISOString(), from: CURRENT.appCommit, to: published.appCommit, result: 'failed', note: 'download timeout' }); }
      }, DOWNLOAD_TIMEOUT_MS);
      await registration?.update();
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'تعذر التحقق من التحديثات';
    set({ phase: 'error', error: msg });
    pushHistory({ at: new Date().toISOString(), from: CURRENT.appCommit, to: '', result: 'check_failed', note: msg });
  }
}

export function postponeUpdate() {
  const to = state.published?.appCommit ?? 'unknown';
  write(POSTPONE_KEY, to, sessionStorage); set({ postponed: to });
  pushHistory({ at: new Date().toISOString(), from: CURRENT.appCommit, to, result: 'postponed' });
}

/** Returns an error string when the reload must not happen, otherwise starts activation. */
export function applyUpdate(confirmDiscard: () => boolean = () => window.confirm('لديك بيانات غير محفوظة في نموذج مفتوح. سيؤدي التحديث إلى إعادة تحميل الصفحة وفقدانها. هل تريد المتابعة؟')): string | null {
  if (state.phase !== 'ready' || !updateSW) return 'لا يوجد إصدار جاهز للتفعيل';
  const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
  if (Date.now() - last < RELOAD_GUARD_MS) return 'تم تحديث الصفحة للتو؛ أُوقفت إعادة التحميل المتكررة. حاول بعد قليل.';
  if (dirty && !confirmDiscard()) return 'أُلغي التحديث للحفاظ على بياناتك غير المحفوظة';
  sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  write(LAST_KEY, { from: CURRENT.appCommit, to: state.published?.appCommit ?? '', pending: true });
  set({ phase: 'activating' });
  void updateSW(true);                                   // skipWaiting + reload once the new worker controls the page
  setTimeout(() => { if (state.phase === 'activating') window.location.reload(); }, 6000);   // fallback when controllerchange is missed
  return null;
}

/** Records the real outcome of the previous update attempt after the page has reloaded. */
function settlePreviousUpdate() {
  const last = read<{ from: string; to: string; pending?: boolean } | null>(LAST_KEY, null);
  if (!last?.pending) return;
  const ok = CURRENT.appCommit === last.to;
  pushHistory({ at: new Date().toISOString(), from: last.from, to: CURRENT.appCommit, result: ok ? 'applied' : 'failed', note: ok ? undefined : `المتوقع ${last.to}` });
  write(LAST_KEY, { ...last, pending: false });
}

export function registerPwa() {
  trackDirty();
  settlePreviousUpdate();
  if (!state.supported || import.meta.env.DEV) { set({ supported: state.supported && !import.meta.env.DEV }); return; }
  updateSW = registerSW({
    immediate: true,
    onRegisteredSW(_url, r) { registration = r; void checkForUpdates(); },
    onNeedRefresh() { clearTimeout(downloadTimer); set({ phase: 'ready', error: undefined }); },
    onRegisterError(e) { const msg = e instanceof Error ? e.message : 'تعذر تسجيل عامل الخدمة'; set({ phase: 'error', error: msg }); pushHistory({ at: new Date().toISOString(), from: CURRENT.appCommit, to: '', result: 'check_failed', note: msg }); },
  });
  setInterval(() => { void checkForUpdates(); }, CHECK_EVERY_MS);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void checkForUpdates(); });
}
