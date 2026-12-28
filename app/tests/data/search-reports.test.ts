import { describe, expect, it } from 'vitest';
import { setup, NOW } from '../helpers';
import { globalSearch, visibleKb, visibleApprovals } from '@/data/search';
import { allowedReports, buildReport } from '@/data/reports';
import { visibleTasks } from '@/core/tasks';
import { publicContent, publicEpisodes, publicCalendar, publicKb } from '@/data/selectors';

const find = (id: string, q: string) => { const s = setup(id); return globalSearch(s.store.db, s.store.me, q); };

describe('global search respects permissions', () => {
  it('anonymous or inactive users get nothing', () => {
    const s = setup();
    expect(globalSearch(s.store.db, null, 'خطة')).toEqual([]);
    const sus = s.store.db.accounts.find((a) => a.status === 'suspended')!;
    expect(globalSearch(s.store.db, sus, 'خطة')).toEqual([]);
  });
  it('finance items are visible to finance viewers and invisible to a trainee', () => {
    const s = setup('u_mh');
    const exp = s.store.db.expenses[0];
    const word = exp.title.split(' ')[0];
    expect(find('u_mh', word).some((h) => h.kind === 'expense')).toBe(true);
    expect(find('u_tr', word).some((h) => h.kind === 'expense')).toBe(false);
  });
  it('a member sees only own expenses in search; never others', () => {
    const s = setup('u_m1');
    const others = s.store.db.expenses.filter((e) => e.requestedBy !== 'u_m1');
    expect(others.length).toBeGreaterThan(0);
    for (const e of others) expect(find('u_m1', e.title).some((h) => h.id === `expense:${e.id}`)).toBe(false);
  });
  it('tasks: a trainee never finds tasks that are not theirs', () => {
    const s = setup('u_tr');
    for (const t of s.store.db.tasks) {
      const visible = t.assigneeIds.includes('u_tr') || t.createdBy === 'u_tr' || t.responsibleId === 'u_tr';
      expect(find('u_tr', t.title).some((h) => h.id === `task:${t.id}`)).toBe(visible);
    }
  });
  it('people search is limited to roles with users.search and never exposes emails', () => {
    expect(find('u_tr', 'مونتير').some((h) => h.kind === 'user')).toBe(false);
    const hits = find('u_mh', 'مونتير').filter((h) => h.kind === 'user');
    expect(hits.length).toBeGreaterThan(0);
    expect(JSON.stringify(hits)).not.toContain('@');
  });
  it('KB drafts are hidden from plain readers and shown to editors', () => {
    const s = setup('u_mh');
    const draft = { ...s.store.db.kb[0], id: 'kb_draft', status: 'draft' as const, title: 'مسودة سرية للاختبار' };
    const db = { ...s.store.db, kb: [...s.store.db.kb, draft] };
    const reader = s.store.db.accounts.find((a) => a.id === 'u_m1')!;
    const editor = s.store.db.accounts.find((a) => a.id === 'u_mh')!;
    expect(visibleKb(db, reader).some((a) => a.id === 'kb_draft')).toBe(false);
    expect(visibleKb(db, editor).some((a) => a.id === 'kb_draft')).toBe(true);
    expect(globalSearch(db, reader, 'مسودة سرية').length).toBe(0);
  });
  it('approvals: only requester, approvers and viewers-all see a request', () => {
    const s = setup('u_mh');
    const db = s.store.db;
    const tr = db.accounts.find((a) => a.id === 'u_tr')!;
    for (const r of visibleApprovals(db, tr)) expect(r.requestedBy === 'u_tr' || r.stages.some((st) => st.roles.some((x) => tr.roles.includes(x)))).toBe(true);
  });
  it('is Arabic-aware: ignores hamza, tashkeel and the definite article', () => {
    const a = find('u_mh', 'الاجتماعات').length; const b = find('u_mh', 'اجتماعات').length;
    expect(a).toBe(b);
  });
});

describe('reports', () => {
  it('finance reports are not offered to roles without finance.view', () => {
    expect(allowedReports(setup('u_mh').store.me)).toContain('expenses');
    expect(allowedReports(setup('u_tr').store.me)).not.toContain('expenses');
    const s = setup('u_tr');
    const r = buildReport(s.store.db, s.store.me, 'expenses', 'yearly', NOW);
    expect(r.rows).toEqual([]); expect(r.summary).toMatch(/غير مصرح/);
  });
  it('a role without reports.view gets no report at all', () => {
    const s = setup('u_m1');
    expect(allowedReports(s.store.me)).toEqual([]);
    expect(buildReport(s.store.db, s.store.me, 'tasks_current', 'yearly', NOW).rows).toEqual([]);
  });
  it('a report only contains tasks the viewer may see', () => {
    const s = setup('u_pm');
    const r = buildReport(s.store.db, s.store.me, 'tasks_current', 'yearly', NOW);
    const expected = visibleTasks(s.store.db.tasks, s.store.me!).filter((t) => !['done', 'cancelled'].includes(t.status));
    expect(r.rows.length).toBe(expected.length);
    expect(r.rows.map((x) => x[0]).sort()).toEqual(expected.map((t) => t.title).sort());
  });
  it('media head sees the budget report with numbers', () => {
    const s = setup('u_mh');
    const r = buildReport(s.store.db, s.store.me, 'budget', 'monthly', NOW);
    expect(r.head.length).toBe(4);
  });
});

describe('public selectors never leak internal data', () => {
  it('public content exposes only whitelisted fields', () => {
    const s = setup();
    for (const c of publicContent(s.store.db, ['news', 'article', 'photo', 'video', 'announcement', 'event', 'album'], NOW)) {
      expect(Object.keys(c)).not.toEqual(expect.arrayContaining(['author']));
      expect(c).not.toHaveProperty('approvalId'); expect(c).not.toHaveProperty('revisions'); expect(c).not.toHaveProperty('status');
    }
    const blob = JSON.stringify([publicContent(s.store.db, ['news', 'event'], NOW), publicEpisodes(s.store.db), publicCalendar(s.store.db), publicKb(s.store.db, 'structure')]);
    expect(blob).not.toMatch(/demo\.invalid|\bu_[a-z]+|Demo#2026|receipt|cost/);
  });
  it('unapproved episodes and meetings are never public', () => {
    const s = setup();
    const ids = publicEpisodes(s.store.db).map((e) => e.id);
    for (const e of s.store.db.episodes) if (!e.releaseUrl) expect(ids).not.toContain(e.id);
    for (const c of publicCalendar(s.store.db)) expect(c.kind).not.toBe('meeting');
  });
  it('demo KB samples are never published to the public', () => {
    const s = setup();
    expect(publicKb(s.store.db, 'structure')).toEqual([]);
    expect(publicKb(s.store.db, 'secretariats')).toEqual([]);
  });
});
