import { Store } from '@/data/store';
import { makeActions } from '@/data/actions';
import { DEMO_PASSWORD } from '@/data/seed';

export const NOW = new Date('2026-12-17T10:00:00.000Z');
export function setup(as?: string) {
  const store = new Store({ persist: false, now: NOW });
  const act = makeActions(store);
  const login = (id: string) => {
    store.setSession({ userId: null, pending2fa: null });
    const a = store.db.accounts.find((x) => x.id === id)!;
    const r = act.auth.login(a.email, DEMO_PASSWORD);
    if (r.needs2fa) act.auth.verify2fa('123456');
  };
  if (as) login(as);
  return { store, act, login };
}
