import { describe, expect, it, vi } from 'vitest';
import { buildSeed } from '@/data/seed';
import { Store } from '@/data/store';
import { diffDocs, DOC_COLLECTIONS, SupabaseGateway, type DocClient, type DataGateway, type DocChange } from '@/data/gateway';

const NOW = new Date('2026-12-17T10:00:00Z');

describe('diffDocs', () => {
  it('returns nothing for identical snapshots and for untouched collections', () => {
    const a = buildSeed(NOW);
    expect(diffDocs(a, a)).toEqual([]);
    expect(diffDocs(a, { ...a, tasks: [...a.tasks] })).toEqual([]); // new array, same docs by reference
  });
  it('detects upserts, edits and deletes with the right collection names', () => {
    const a = buildSeed(NOW);
    const t0 = a.tasks[0];
    const b = { ...a, tasks: [{ ...t0, title: 'عنوان معدّل' }, ...a.tasks.slice(2)], episodes: [...a.episodes, { ...a.episodes[0], id: 'new_ep' }] };
    const d = diffDocs(a, b);
    expect(d.find((c) => c.collection === 'tasks' && c.id === t0.id)?.op).toBe('upsert');
    expect(d.find((c) => c.collection === 'tasks' && c.id === a.tasks[1].id)?.op).toBe('delete');
    expect(d.find((c) => c.collection === 'podcast' && c.id === 'new_ep')?.op).toBe('upsert'); // episodes → podcast
    expect(d.filter((c) => c.collection === 'plans')).toEqual([]);
  });
  it('never syncs accounts, passwords, sessions, approvals or audit through documents', () => {
    expect(Object.keys(DOC_COLLECTIONS)).not.toEqual(expect.arrayContaining(['accounts', 'passwords', 'sessions', 'approvals', 'audit', 'decisions']));
    const a = buildSeed(NOW);
    expect(diffDocs(a, { ...a, passwords: { x: 'y' }, audit: [], accounts: [] })).toEqual([]);
  });
});

function fakeClient(rows: { collection: string; id: string; data: unknown }[], fail?: 'update' | 'insert' | 'select' | 'delete') {
  const calls: string[] = [];
  const err = (m: string) => ({ error: { message: m } });
  const client: DocClient = {
    from: () => ({
      select: () => ({ order: () => ({ order: () => ({ range: async (from: number, to: number) => (fail === 'select' ? { data: null, error: { message: 'denied' } } : { data: rows.slice(from, to + 1), error: null }) }) }) }),
      update: (v) => ({ eq: (_c, coll) => ({ eq: (_i, id) => ({ select: async () => {
        calls.push(`update:${coll}:${id}`);
        if (fail === 'update') return { data: null, error: { message: 'rls' } };
        const row = rows.find((r) => r.collection === coll && r.id === id);
        if (row) row.data = v.data;
        return { data: row ? [{ id }] : [], error: null };
      } }) }) }),
      insert: async (row) => { calls.push(`insert:${row.collection}:${row.id}`); if (fail === 'insert') return err('row-level security'); rows.push(row); return { error: null }; },
      delete: () => ({ eq: (_c, coll) => ({ eq: async (_i, id) => { calls.push(`delete:${coll}:${id}`); if (fail === 'delete') return err('nope'); const i = rows.findIndex((r) => r.collection === coll && r.id === id); if (i >= 0) rows.splice(i, 1); return { error: null }; } }) }),
    }),
  };
  return { client, calls, rows };
}

describe('SupabaseGateway', () => {
  it('maps rows to DB keys, ignores unknown collections and malformed data, paginates', async () => {
    const rows: { collection: string; id: string; data: unknown }[] = Array.from({ length: 1500 }, (_, i) => ({ collection: 'tasks', id: `t${i}`, data: { title: `m${i}` } }));
    rows.push({ collection: 'podcast', id: 'e1', data: { title: 'حلقة' } }, { collection: 'unknown', id: 'x', data: {} }, { collection: 'plans', id: 'bad', data: null as never });
    const out = await new SupabaseGateway(fakeClient(rows).client).load();
    expect(out.tasks).toHaveLength(1500);
    expect(out.episodes).toEqual([{ title: 'حلقة', id: 'e1' }]);
    expect(out.plans).toEqual([]);
    expect(Object.keys(out)).not.toContain('unknown');
  });
  it('load surfaces backend errors in Arabic', async () => {
    await expect(new SupabaseGateway(fakeClient([], 'select').client).load()).rejects.toThrow(/تعذر تحميل/);
  });
  it('save updates existing documents and inserts only when nothing was updated', async () => {
    const f = fakeClient([{ collection: 'tasks', id: 'a', data: { v: 1 } }]);
    await new SupabaseGateway(f.client).save([
      { collection: 'tasks', id: 'a', op: 'upsert', data: { v: 2 } },
      { collection: 'tasks', id: 'b', op: 'upsert', data: { v: 1 } },
      { collection: 'tasks', id: 'a', op: 'delete' },
    ]);
    expect(f.calls).toEqual(['update:tasks:a', 'update:tasks:b', 'insert:tasks:b', 'delete:tasks:a']);
    expect(f.rows.map((r) => r.id)).toEqual(['b']);
  });
  it('save rejects when the database refuses (RLS) instead of pretending success', async () => {
    await expect(new SupabaseGateway(fakeClient([], 'insert').client).save([{ collection: 'plans', id: 'x', op: 'upsert', data: {} }])).rejects.toThrow(/تعذر الحفظ/);
    await expect(new SupabaseGateway(fakeClient([], 'update').client).save([{ collection: 'plans', id: 'x', op: 'upsert', data: {} }])).rejects.toThrow(/تعذر الحفظ/);
  });
});

describe('Store write-through', () => {
  const mk = (gw: DataGateway) => new Store({ now: NOW, gateway: gw });
  it('persists only the changed documents, in order, and never touches browser storage', async () => {
    const saved: DocChange[][] = [];
    const gw: DataGateway = { load: async () => ({}), save: async (c) => { saved.push(c); } };
    const st = mk(gw);
    const t = st.db.tasks[0];
    st.commit((d) => ({ ...d, tasks: d.tasks.map((x) => (x.id === t.id ? { ...x, title: 'جديد' } : x)) }));
    st.commit((d) => ({ ...d, plans: d.plans.slice(1) }));
    await st.flush();
    expect(saved).toHaveLength(2);
    expect(saved[0]).toEqual([expect.objectContaining({ collection: 'tasks', id: t.id, op: 'upsert' })]);
    expect(saved[1][0].op).toBe('delete');
    expect(st.syncState.status).toBe('idle');
    expect(localStorage.length).toBe(0);
  });
  it('writes made through notify() are picked up by the next commit', async () => {
    const saved: DocChange[][] = [];
    const st = mk({ load: async () => ({}), save: async (c) => { saved.push(c); } });
    st.notify(['u_m1'], { category: 'task', title: 'تنبيه' });
    st.commit((d) => d);
    await st.flush();
    expect(saved.flat().some((c) => c.collection === 'notifications' && c.op === 'upsert')).toBe(true);
  });
  it('a refused write is reported and the local state is resynced from the backend (no silent divergence)', async () => {
    const original = buildSeed(NOW).tasks;
    const gw: DataGateway = { load: vi.fn(async () => ({ tasks: original })), save: async () => { throw new Error('تعذر الحفظ: row-level security'); } };
    const st = mk(gw);
    st.commit((d) => ({ ...d, tasks: [] }));
    expect(st.db.tasks).toHaveLength(0);
    await st.flush();
    expect(st.syncState.status).toBe('error');
    expect(st.syncState.message).toMatch(/row-level security/);
    expect(st.db.tasks).toHaveLength(original.length);
    expect(gw.load).toHaveBeenCalled();
  });
  it('hydrate replaces document collections only, leaving accounts untouched', () => {
    const st = mk({ load: async () => ({}), save: async () => {} });
    const accounts = st.db.accounts;
    st.hydrate({ tasks: [], accounts: [] as never });
    expect(st.db.tasks).toEqual([]);
    expect(st.db.accounts).toBe(accounts);
  });
});
