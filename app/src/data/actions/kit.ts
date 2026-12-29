import type { ApprovalRequest, ArchiveItem, CalItem, ContentItem, Decision, Episode, Expense, GearItem, ID, KbArticle, Message, Plan, Task } from '@/core/types';
import * as appr from '@/core/approvals';
import type { DB } from '../db';
import type { Store } from '../store';

type Lists = {
  plans: Plan; expenses: Expense; content: ContentItem; tasks: Task; decisions: Decision; kb: KbArticle; episodes: Episode;
  calendar: CalItem; messages: Message; gear: GearItem; archive: ArchiveItem;
};

export const now = () => new Date().toISOString();
export const must = <T,>(v: T | undefined | null, msg: string): T => { if (v == null) throw new Error(msg); return v; };

/** What every group of actions works with: the store and the few helpers they share. */
export function makeKit(st: Store) {
  const upd = <K extends keyof Lists>(key: K, id: ID, fn: (x: Lists[K]) => Lists[K]) => {
    st.commit((d) => ({ ...d, [key]: (d[key] as unknown as Lists[K][]).map((x) => ((x as { id: ID }).id === id ? fn(x) : x)) }) as DB);
  };
  const acc = (id: ID) => st.db.accounts.find((a) => a.id === id);
  const approversOf = (r: ApprovalRequest) => st.db.accounts.filter((a) => appr.canDecide(r, a, st.db.accounts).ok).map((a) => a.id);
  const approval = (id: ID) => must(st.db.approvals.find((a) => a.id === id), 'الطلب غير موجود');
  return { st, upd, acc, approversOf, approval };
}
export type Kit = ReturnType<typeof makeKit>;
