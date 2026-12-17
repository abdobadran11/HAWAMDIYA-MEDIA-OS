import { describe, expect, it } from 'vitest';
import { buildSeed } from '@/data/seed';
import { statusOf } from '@/core/approvals';

const db = buildSeed(new Date('2026-12-17T10:00:00Z'));
const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

describe('rich synthetic demo data', () => {
  it('reaches the demo targets', () => {
    expect(db.accounts.length).toBeGreaterThanOrEqual(30);
    expect(db.tasks.length).toBeGreaterThanOrEqual(50);
    expect(db.plans.length).toBeGreaterThanOrEqual(12);
    expect(db.calendar.filter((c) => c.kind === 'event').length).toBeGreaterThanOrEqual(10);
    expect(db.calendar.filter((c) => c.kind === 'meeting').length).toBeGreaterThanOrEqual(10);
    expect(db.episodes.length).toBeGreaterThanOrEqual(6);
    expect(new Set(db.episodes.map((e) => e.season)).size).toBeGreaterThanOrEqual(3);
    expect(db.content.length).toBeGreaterThanOrEqual(40);
    expect(db.approvals.length).toBeGreaterThanOrEqual(20);
    expect(db.decisions.length).toBeGreaterThanOrEqual(15);
    expect(db.gear.length).toBeGreaterThanOrEqual(20);
    expect(db.expenses.length).toBeGreaterThanOrEqual(30);
    expect(db.notifications.length).toBeGreaterThanOrEqual(50);
    expect(db.messages.length).toBeGreaterThanOrEqual(30);
    expect(db.archive.length).toBeGreaterThanOrEqual(20);
  });
  it('ids are unique per collection', () => {
    for (const k of ['accounts', 'tasks', 'plans', 'calendar', 'episodes', 'content', 'approvals', 'decisions', 'gear', 'expenses', 'notifications', 'messages', 'archive'] as const) {
      const list = ids(db[k] as { id: string }[]); expect(new Set(list).size, k).toBe(list.length);
    }
  });
  it('references are consistent (users, plans, approvals)', () => {
    const users = new Set(ids(db.accounts)); const plans = new Set(ids(db.plans)); const approvals = new Set(ids(db.approvals));
    for (const t of db.tasks) { expect(users.has(t.createdBy), t.id).toBe(true); t.assigneeIds.forEach((u) => expect(users.has(u), t.id).toBe(true)); if (t.link?.type === 'plan') expect(plans.has(t.link.id), t.id).toBe(true); if (t.requiresApprovalId) expect(approvals.has(t.requiresApprovalId)).toBe(true); }
    for (const p of db.plans) for (const id of p.tasks) expect(db.tasks.some((t) => t.id === id), p.id).toBe(true);
    for (const c of db.content) if (c.approvalId) expect(approvals.has(c.approvalId), c.id).toBe(true);
    for (const e of db.expenses) { expect(users.has(e.requestedBy)).toBe(true); if (e.approvalId) expect(approvals.has(e.approvalId), e.id).toBe(true); }
    for (const n of db.notifications) expect(users.has(n.userId), n.id).toBe(true);
    for (const m of db.messages) { expect(users.has(m.from)).toBe(true); m.to.forEach((u) => expect(users.has(u)).toBe(true)); }
  });
  it('publish/pay gates are consistent with the data: published content and paid expenses have a completed approval', () => {
    const byId = new Map(db.approvals.map((a) => [a.id, a]));
    for (const c of db.content.filter((x) => x.status === 'published')) expect(c.approvalId && statusOf(byId.get(c.approvalId)!), c.id).toBe('approved');
    for (const e of db.expenses.filter((x) => x.status === 'paid')) if (e.approvalId) expect(statusOf(byId.get(e.approvalId)!), e.id).toBe('approved');
  });
  it('approvals cover every outcome', () => {
    const states = new Set(db.approvals.map(statusOf));
    for (const s of ['approved', 'pending', 'changes_requested', 'rejected'] as const) expect(states.has(s), s).toBe(true);
  });
  it('is 100% labelled synthetic and holds no real contact data', () => {
    expect(db.accounts.every((a) => a.email.endsWith('@demo.invalid'))).toBe(true);
    expect(db.content.every((c) => c.demoSample)).toBe(true);
    expect(JSON.stringify(db)).not.toMatch(/\b01[0-25]\d{8}\b/);
  });
});
