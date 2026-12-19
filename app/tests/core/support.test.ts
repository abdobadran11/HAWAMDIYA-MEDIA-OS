import { describe, expect, it } from 'vitest';
import {
  FIRST_RESPONSE_HOURS, TICKET_STATUSES, TRANSITIONS, canReopen, canTransition, filterTickets, isOpen, nextNumber, sensitiveFindings, supportReport, ticketCode, validateMessage,
  validateTicketInput, validateTickets, visibleTickets, type Ticket,
} from '@/core/support';
import { supportSeed } from '@/data/seedSupport';

const NOW = '2026-12-19T10:00:00.000Z';
const tickets = () => supportSeed(NOW);
const ok = { kind: 'technical', priority: 'normal', title: 'عنوان', description: 'وصف كافٍ للمشكلة هنا' };

describe('lifecycle', () => {
  it('follows new → reviewing → in progress → awaiting user → resolved → closed, with no shortcuts from new to resolved or from closed back', () => {
    expect(canTransition('new', 'reviewing')).toBe(true);
    expect(canTransition('reviewing', 'in_progress')).toBe(true);
    expect(canTransition('in_progress', 'awaiting_user')).toBe(true);
    expect(canTransition('in_progress', 'resolved')).toBe(true);
    expect(canTransition('resolved', 'closed')).toBe(true);
    expect(canTransition('new', 'resolved')).toBe(false);
    expect(canTransition('new', 'in_progress')).toBe(false);
    expect(TRANSITIONS.closed).toEqual([]);
    expect(canTransition('closed', 'reviewing')).toBe(false); // only an explicit reopen can leave closed
  });
  it('every status has a rule and only resolved/closed are not open', () => {
    for (const s of TICKET_STATUSES) expect(TRANSITIONS[s]).toBeDefined();
    expect(TICKET_STATUSES.filter((s) => !isOpen(s))).toEqual(['resolved', 'closed']);
  });
  it('a requester may reopen within 14 days of the end; a handler always may; an open ticket cannot be reopened', () => {
    const ended = { status: 'closed' as const, closedAt: '2026-12-10T10:00:00.000Z' };
    expect(canReopen(ended, NOW, false)).toBe(true);
    expect(canReopen({ ...ended, closedAt: '2026-11-01T10:00:00.000Z' }, NOW, false)).toBe(false);
    expect(canReopen({ ...ended, closedAt: '2026-11-01T10:00:00.000Z' }, NOW, true)).toBe(true);
    expect(canReopen({ status: 'in_progress' }, NOW, true)).toBe(false);
  });
});

describe('input safety', () => {
  it('accepts a normal ticket and rejects bad kind, priority, empty/long title, short/long description and HTML', () => {
    expect(validateTicketInput(ok)).toBeNull();
    expect(validateTicketInput({ ...ok, kind: 'x' })).not.toBeNull();
    expect(validateTicketInput({ ...ok, priority: 'x' })).not.toBeNull();
    expect(validateTicketInput({ ...ok, title: '  ' })).not.toBeNull();
    expect(validateTicketInput({ ...ok, title: 'ع'.repeat(121) })).not.toBeNull();
    expect(validateTicketInput({ ...ok, description: 'قصير' })).not.toBeNull();
    expect(validateTicketInput({ ...ok, description: 'ع'.repeat(4001) })).not.toBeNull();
    expect(validateTicketInput({ ...ok, description: 'نص <script>x</script> طويل كفاية' })).not.toBeNull();
    expect(validateTicketInput({ ...ok, area: 'nope' })).not.toBeNull();
  });
  it('refuses secrets and identity numbers in a ticket or a reply, naming what was found but never echoing it', () => {
    const cases: [string, string][] = [
      ['password: hunter2hunter2', 'كلمة مرور'], ['كلمة المرور: abc12345', 'كلمة مرور'],
      ['token ghp_abcdefghijklmnopqrstuv', 'مفتاح أو رمز وصول'], ['eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.SflKxwRJSMeKKF2QT4fw', 'رمز JWT'],
      ['-----BEGIN ' + 'PRIVATE KEY-----', 'مفتاح خاص'], ['رقمي القومي 29901011234567', 'رقم قومي'],
    ];
    for (const [text, label] of cases) {
      expect(sensitiveFindings(text), text).toContain(label);
      const e = validateTicketInput({ ...ok, description: `${text} وبقية الوصف` }); expect(e, text).toContain(label); expect(e).not.toContain('hunter2');
      expect(validateMessage(text), text).not.toBeNull();
    }
    expect(sensitiveFindings('تعذر فتح صفحة المهام رقم 12 بعد الدخول')).toEqual([]);
    expect(sensitiveFindings('الكود 1234567890123')).toEqual([]); // 13 digits: not a national id
  });
  it('a reply needs text, no HTML, a bounded length', () => {
    expect(validateMessage('  ')).not.toBeNull(); expect(validateMessage('<b>x</b>')).not.toBeNull(); expect(validateMessage('ع'.repeat(4001))).not.toBeNull(); expect(validateMessage('رد سليم')).toBeNull();
  });
});

describe('visibility and filters', () => {
  it('a requester sees only their own tickets and never an internal note; a handler sees everything', () => {
    const list = tickets();
    const mine = visibleTickets(list, 'u_pb', false);
    expect(mine.map((t) => t.requesterId)).toEqual(['u_pb']);
    expect(mine[0].messages.some((m) => m.internal)).toBe(false);
    expect(list.find((t) => t.requesterId === 'u_pb')!.messages.some((m) => m.internal)).toBe(true); // the source is untouched
    expect(visibleTickets(list, 'u_nobody', false)).toEqual([]);
    expect(visibleTickets(list, 'u_ts', true)).toHaveLength(list.length);
  });
  it('searches by code, title and text; filters by status, kind, priority and assignee; newest update first', () => {
    const l = tickets();
    expect(filterTickets(l, { q: ticketCode(3) }).map((t) => t.number)).toEqual([3]);
    expect(filterTickets(l, { q: 'الأرشيف' }).length).toBeGreaterThan(0);
    expect(filterTickets(l, { status: 'open' }).every((t) => isOpen(t.status))).toBe(true);
    expect(filterTickets(l, { status: 'closed' }).map((t) => t.number)).toEqual([6]);
    expect(filterTickets(l, { kind: 'bug' }).every((t) => t.kind === 'bug')).toBe(true);
    expect(filterTickets(l, { priority: 'urgent' }).map((t) => t.number)).toEqual([3]);
    expect(filterTickets(l, { assigneeId: 'none' }).every((t) => !t.assigneeId)).toBe(true);
    expect(filterTickets(l, { assigneeId: 'u_ts' }).every((t) => t.assigneeId === 'u_ts')).toBe(true);
    const sorted = filterTickets(l, {}).map((t) => t.updatedAt); expect(sorted).toEqual([...sorted].sort().reverse());
  });
  it('numbers never repeat', () => { expect(nextNumber(tickets())).toBe(8); expect(nextNumber([])).toBe(1); });
});

describe('report', () => {
  const r = supportReport(tickets(), NOW);
  it('counts every ticket exactly once per dimension', () => {
    const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
    expect(r.total).toBe(7); expect(sum(r.byStatus)).toBe(7); expect(sum(r.byKind)).toBe(7); expect(sum(r.byPriority)).toBe(7);
    expect(r.open).toBe(5); expect(r.byStatus.closed).toBe(1);
  });
  it('averages response, resolution and rating from real timestamps, and counts reopens', () => {
    expect(r.avgFirstResponseHours).toBeGreaterThan(0); expect(r.avgResolutionHours).toBeGreaterThan(0);
    expect(r.ratingCount).toBe(1); expect(r.avgRating).toBe(5); expect(r.reopened).toBe(1); expect(r.reopenRate).toBeCloseTo(14.3, 1);
    expect(r.unassigned).toBe(1); // ticket 1 only
  });
  it('counts a first-response breach for a ticket still waiting past its target, and not for a fresh one', () => {
    const old = { ...tickets()[0], createdAt: new Date(Date.parse(NOW) - (FIRST_RESPONSE_HOURS.normal + 2) * 36e5).toISOString(), firstResponseAt: undefined };
    expect(supportReport([old], NOW).firstResponseBreaches).toBe(1);
    expect(supportReport([{ ...old, createdAt: NOW }], NOW).firstResponseBreaches).toBe(0);
  });
  it('is empty-safe', () => { const e = supportReport([], NOW); expect(e.total).toBe(0); expect(e.avgRating).toBeNull(); expect(e.reopenRate).toBeNull(); expect(e.avgFirstResponseHours).toBeNull(); });
  it('exposes no requester, title or text anywhere in its output', () => {
    const text = JSON.stringify(r);
    for (const t of tickets()) { expect(text).not.toContain(t.requesterId); expect(text).not.toContain(t.title); expect(text).not.toContain(t.description); }
  });
});

describe('seed integrity', () => {
  it('the synthetic tickets pass the structural rules and every one is labelled demo', () => {
    expect(validateTickets(tickets())).toEqual([]);
    expect(tickets().every((t) => t.demo)).toBe(true);
  });
  it('the structural check catches a duplicate number, an empty log, a reasonless entry, a bad rating and an ended ticket without a date', () => {
    const t = tickets()[0] as Ticket;
    expect(validateTickets([t, { ...t }]).join()).toContain('مكرر');
    expect(validateTickets([{ ...t, log: [] }]).join()).toContain('السجل فارغ');
    expect(validateTickets([{ ...t, log: [{ ...t.log[0], reason: ' ' }] }]).join()).toContain('بلا سبب');
    expect(validateTickets([{ ...t, rating: { stars: 6, comment: '', at: NOW } }]).join()).toContain('تقييم');
    expect(validateTickets([{ ...t, status: 'resolved' }]).join()).toContain('بلا تاريخ');
  });
});
