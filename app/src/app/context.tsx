import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, useCallback } from 'react';
import type { ReactNode } from 'react';
import { Store, APP_MODE } from '@/data/store';
import { makeActions, type Actions } from '@/data/actions';
import type { DB } from '@/data/db';
import type { Account } from '@/core/types';
import { can as canPerm, type Permission } from '@/core/roles';
import { compileCss, resolveActive, type Identity } from '@/core/design';
import { applyDesignCss } from '@/ui/designApply';
import type { Team } from '@/data/team';

interface Ctx {
  store: Store; act: Actions; db: DB; me: Account | null; mode: 'preview' | 'stable';
  can: (p: Permission) => boolean;
  run: <T>(fn: () => T, ok?: string) => T | undefined;
  toast: (msg: string, kind?: 'ok' | 'err') => void;
  theme: 'dark' | 'light'; setTheme: (t: 'dark' | 'light') => void;
  online: boolean;
  /** identity of the active approved theme (names, tagline, login texts); the colours are applied to the page by this provider */
  identity: Identity;
  /** the shared backend; null in Preview and in a Stable build without one */
  team: Team | null;
  /** like `run`, for operations that wait for the server */
  runAsync: (fn: () => Promise<unknown>, ok?: string) => Promise<boolean>;
}
export interface AppInstance { store: Store; act: Actions; team?: Team }
const AppCtx = createContext<Ctx | null>(null);

let singleton: { store: Store; act: Actions } | null = null;
function getSingleton() {
  if (!singleton) {
    const store = new Store({ persist: true });
    singleton = { store, act: makeActions(store) };
  }
  return singleton;
}

export function AppProvider({ children, instance }: { children: ReactNode; instance?: AppInstance }) {
  const app: AppInstance = useMemo(() => instance ?? getSingleton(), [instance]);
  const { store, act } = app; const team = app.team ?? null;
  useSyncExternalStore(store.subscribe, store.getSnapshot);
  const [toasts, setToasts] = useState<{ id: number; msg: string; kind: 'ok' | 'err' }[]>([]);
  const [theme, setThemeState] = useState<'dark' | 'light'>(() => (typeof localStorage !== 'undefined' && localStorage.getItem('hmos.theme') === 'light' ? 'light' : 'dark'));
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);

  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  const active = resolveActive(store.db.designThemes, store.db.designState);
  const designCss = compileCss(active.tokens);
  useEffect(() => { applyDesignCss(designCss); }, [designCss]);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  const setTheme = useCallback((t: 'dark' | 'light') => { setThemeState(t); try { localStorage.setItem('hmos.theme', t); } catch { /* ignore */ } }, []);

  const toast = useCallback((msg: string, kind: 'ok' | 'err' = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, msg, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'err' ? 6000 : 3500);
  }, []);
  const run = useCallback(<T,>(fn: () => T, ok?: string): T | undefined => {
    try { const r = fn(); if (ok) toast(ok, 'ok'); return r; } catch (e) { toast((e as Error).message || 'حدث خطأ', 'err'); return undefined; }
  }, [toast]);

  const runAsync = useCallback(async (fn: () => Promise<unknown>, ok?: string) => {
    try { await fn(); if (ok) toast(ok, 'ok'); return true; } catch (e) { toast((e as Error).message || 'حدث خطأ', 'err'); return false; }
  }, [toast]);
  // a write the server refused has already been undone on screen; say so
  const sync = store.syncState;
  useEffect(() => { if (team && sync.status === 'error') toast(sync.message ?? 'لم يُحفظ التغيير', 'err'); }, [team, sync, toast]);

  const me = store.me;
  const value: Ctx = { store, act, db: store.db, me, mode: APP_MODE, can: (p) => canPerm(me, p), run, toast, theme, setTheme, online, identity: active.identity, team, runAsync };
  return (
    <AppCtx.Provider value={value}>
      {children}
      <div className="fixed bottom-4 inset-x-0 z-[90] flex flex-col items-center gap-2 pointer-events-none no-print" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`pointer-events-auto glass px-4 py-2 text-sm font-semibold ${t.kind === 'err' ? 'border-brandred text-red-300' : 'text-gold-300'}`}>{t.msg}</div>
        ))}
      </div>
    </AppCtx.Provider>
  );
}

export function useApp(): Ctx {
  const c = useContext(AppCtx);
  if (!c) throw new Error('AppProvider missing');
  return c;
}
