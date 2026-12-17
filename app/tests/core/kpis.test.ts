import { describe, expect, it } from 'vitest';
import { computeKpis } from '@/core/kpis';
import { setup } from '../helpers';

describe('leadership indicators', () => {
  it('are computed from the data and agree with it', () => {
    const w = setup('u_mh'); const db = w.store.db; const k = computeKpis(db);
    expect(k.tasks.total).toBe(db.tasks.filter((t) => t.status !== 'cancelled').length);
    expect(k.tasks.done + k.tasks.active).toBe(k.tasks.total);
    expect(k.plans.total).toBe(db.plans.length);
    expect(k.approvals.pending + k.approvals.approved + k.approvals.changes + k.approvals.rejected).toBe(db.approvals.length);
    expect(k.decisions.implemented + k.decisions.inProgress + k.decisions.open).toBe(db.decisions.length);
    expect(k.episodes.length).toBe(db.episodes.length);
  });
  it('move when state changes: a task review, an approval decision and a new expense', () => {
    const w = setup('u_mh');
    const before = computeKpis(w.store.db);
    const sub = w.store.db.tasks.find((t) => t.status === 'submitted' && t.createdBy === 'u_mh')!;
    w.act.tasks.transition(sub.id, 'done');
    expect(computeKpis(w.store.db).tasks.done).toBe(before.tasks.done + 1);
    const e = w.act.finance.save({ title: 'مصروف اختبار', category: 'الإنتاج', amount: 100, source: 'تمويل تجريبي أ' });
    w.act.finance.submit(e.id);
    const after = computeKpis(w.store.db);
    expect(after.finance.pendingCount).toBe(before.finance.pendingCount + 1);
    expect(after.finance.pendingAmount).toBe(before.finance.pendingAmount + 100);
    expect(after.approvals.pending).toBe(before.approvals.pending + 1);
  });
  it('alerts reflect real problems and link to their module', () => {
    const k = computeKpis(setup('u_mh').store.db);
    expect(k.alerts.every((a) => a.to.startsWith('/app/'))).toBe(true);
    if (k.tasks.overdue) expect(k.alerts.some((a) => /متأخر/.test(a.text))).toBe(true);
  });
});
