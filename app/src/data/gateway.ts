import type { DB } from './db';
import type { ApprovalOp } from './approvalSync';

/**
 * Data gateway: the seam between the in-memory Store (domain state) and a persistent backend.
 * Preview uses no gateway (synthetic, local). Stable uses `SupabaseGateway` over the guarded `app_docs`
 * table (supabase/migrations/…0006): the DATABASE decides who may read or write each collection.
 */

/** DB key → app_docs.collection */
export const DOC_COLLECTIONS = {
  plans: 'plans', tasks: 'tasks', content: 'content', kb: 'kb', episodes: 'podcast', guests: 'guests', calendar: 'calendar',
  messages: 'messages', templates: 'templates', notifications: 'notifications', budget: 'budget', expenses: 'expenses',
  gear: 'gear', archive: 'archive', training: 'training', skillRequests: 'skill_requests', evaluations: 'evaluations',
} as const;
export type DocKey = keyof typeof DOC_COLLECTIONS;
export const DOC_KEYS = Object.keys(DOC_COLLECTIONS) as DocKey[];

export interface DocChange { collection: string; id: string; op: 'upsert' | 'delete'; data?: unknown }
type Doc = { id: string };

/** Pure diff between two snapshots, per collection. Unchanged collections (same reference) are skipped in O(1). */
export function diffDocs(prev: DB, next: DB): DocChange[] {
  const out: DocChange[] = [];
  for (const key of DOC_KEYS) {
    const a = prev[key] as unknown as Doc[]; const b = next[key] as unknown as Doc[];
    if (a === b) continue;
    const before = new Map(a.map((d) => [d.id, d]));
    const seen = new Set<string>();
    for (const d of b) {
      seen.add(d.id);
      const old = before.get(d.id);
      if (old === d) continue;
      if (!old || JSON.stringify(old) !== JSON.stringify(d)) out.push({ collection: DOC_COLLECTIONS[key], id: d.id, op: 'upsert', data: d });
    }
    for (const d of a) if (!seen.has(d.id)) out.push({ collection: DOC_COLLECTIONS[key], id: d.id, op: 'delete' });
  }
  return out;
}

export interface DataGateway {
  /** Everything the signed-in user is allowed to read (the database filters rows by RLS). */
  load(): Promise<Partial<DB>>;
  save(changes: DocChange[]): Promise<void>;
  /** Present when approvals are shared too; always runs before the documents that depend on them. */
  saveApprovals?(ops: ApprovalOp[]): Promise<void>;
}

type Res = { error: { message: string } | null };
/** The slice of supabase-js used here (so tests can pass a fake without network). */
export interface DocClient {
  from(table: 'app_docs'): {
    select(cols: string): { order(col: string): { order(col: string): { range(from: number, to: number): PromiseLike<{ data: { collection: string; id: string; data: unknown }[] | null; error: { message: string } | null }> } } };
    update(values: { data: unknown }): { eq(col: string, v: string): { eq(col: string, v: string): { select(cols: string): PromiseLike<Res & { data: unknown[] | null }> } } };
    insert(row: { collection: string; id: string; data: unknown }): PromiseLike<Res>;
    delete(): { eq(col: string, v: string): { eq(col: string, v: string): PromiseLike<Res> } };
  };
}

const PAGE = 1000;
const KEY_BY_COLLECTION = Object.fromEntries(Object.entries(DOC_COLLECTIONS).map(([k, v]) => [v, k])) as Record<string, DocKey>;

export class SupabaseGateway implements DataGateway {
  constructor(private client: DocClient) {}

  async load(): Promise<Partial<DB>> {
    const out: Record<string, unknown[]> = Object.fromEntries(DOC_KEYS.map((k) => [k, []]));
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await this.client.from('app_docs').select('collection,id,data').order('collection').order('id').range(from, from + PAGE - 1);
      if (error) throw new Error(`تعذر تحميل البيانات: ${error.message}`);
      for (const row of data ?? []) {
        const key = KEY_BY_COLLECTION[row.collection];
        if (key && row.data && typeof row.data === 'object') out[key].push({ ...(row.data as object), id: row.id });
      }
      if (!data || data.length < PAGE) break;
    }
    return out as unknown as Partial<DB>;
  }

  /**
   * Update first, insert only when no row was updated: the database applies DIFFERENT rules to creating and
   * changing a document (e.g. an assignee may update a task but not create one), so a blind upsert is wrong.
   */
  async save(changes: DocChange[]): Promise<void> {
    const t = () => this.client.from('app_docs');
    for (const c of changes) {
      if (c.op === 'delete') {
        const { error } = await t().delete().eq('collection', c.collection).eq('id', c.id);
        if (error) throw new Error(`تعذر الحذف: ${error.message}`);
        continue;
      }
      const upd = await t().update({ data: c.data }).eq('collection', c.collection).eq('id', c.id).select('id');
      if (upd.error) throw new Error(`تعذر الحفظ: ${upd.error.message}`);
      if (upd.data && upd.data.length) continue;
      const ins = await t().insert({ collection: c.collection, id: c.id, data: c.data });
      if (ins.error) throw new Error(`تعذر الحفظ: ${ins.error.message}`);
    }
  }
}
