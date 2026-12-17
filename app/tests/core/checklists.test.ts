import { describe, expect, it } from 'vitest';
import { buildChecklist, checklistProgress, occasionDate, OCCASIONS, overdueChecklist, upcomingOccasions } from '@/core/checklists';
import { makeActions } from '@/data/actions';
import { Store } from '@/data/store';

let n = 0; const id = (p: string) => `${p}${n++}`;
const item = { startAt: '2026-12-20T10:00:00.000Z', endAt: '2026-12-20T12:00:00.000Z' };

describe('checklist templates', () => {
  it('event coverage has before/during/after phases with deadlines derived from the event', () => {
    const l = buildChecklist('event_coverage', item, id);
    expect(new Set(l.map((i) => i.phase))).toEqual(new Set(['before', 'during', 'after']));
    expect(l.find((i) => i.phase === 'before')!.dueAt).toBe('2026-12-18T10:00:00.000Z');
    expect(l.find((i) => i.phase === 'after')!.dueAt).toBe('2026-12-21T12:00:00.000Z');
    expect(l.every((i) => !i.done)).toBe(true);
  });
  it('progress and overdue are computed from done flags and due dates', () => {
    const l = buildChecklist('event_coverage', item, id);
    l[0].done = true;
    expect(checklistProgress(l)).toEqual({ done: 1, total: l.length, pct: 10 });
    expect(overdueChecklist(l, new Date('2026-12-19T00:00:00Z')).every((i) => i.phase === 'before')).toBe(true);
    expect(overdueChecklist(l, new Date('2026-12-19T00:00:00Z'))).toHaveLength(3); // 4 'before' items, 1 done
    expect(checklistProgress(undefined)).toEqual({ done: 0, total: 0, pct: 0 });
  });
});

describe('occasions', () => {
  it('fixed occasions have dates; religious ones do not', () => {
    expect(occasionDate(OCCASIONS.find((o) => o.key === 'october6')!, 2026)?.toISOString().slice(0, 10)).toBe('2026-10-06');
    expect(occasionDate(OCCASIONS.find((o) => o.key === 'religious')!, 2026)).toBeNull();
  });
  it('upcoming occasions are sorted and within the horizon', () => {
    const u = upcomingOccasions(new Date('2026-12-17T00:00:00Z'), 120);
    expect(u.map((x) => x.occasion.key)).toEqual(['police_day', 'mothers_day']);
  });
});

describe('checklist actions', () => {
  const mk = (who: string) => { const st = new Store({ now: new Date('2026-12-17T10:00:00Z') }); const act = makeActions(st); act.auth.login(`${who}@demo.invalid`, 'Demo#2026'); return { st, act }; };
  it('creating an event adds the coverage checklist automatically; meetings get none', () => {
    const { act } = mk('u_mh');
    const ev = act.calendar.create({ kind: 'event', title: 'فعالية اختبار', startAt: '2027-01-10T10:00:00.000Z', endAt: '2027-01-10T12:00:00.000Z', place: '', agenda: [], attendeeIds: [] });
    const mt = act.calendar.create({ kind: 'meeting', title: 'اجتماع', startAt: '2027-01-11T10:00:00.000Z', endAt: '2027-01-11T11:00:00.000Z', place: '', agenda: [], attendeeIds: [] });
    expect(ev.checklist?.length).toBe(10);
    expect(mt.checklist).toBeUndefined();
  });
  it('a template cannot be added twice; handover and gear templates can be applied to any item', () => {
    const { st, act } = mk('u_mh');
    const mt = act.calendar.create({ kind: 'shoot', title: 'تصوير', startAt: '2027-01-11T10:00:00.000Z', endAt: '2027-01-11T11:00:00.000Z', place: '', agenda: [], attendeeIds: [] });
    act.calendar.applyChecklist(mt.id, 'gear_precheck');
    expect(() => act.calendar.applyChecklist(mt.id, 'gear_precheck')).toThrow(/مضافة/);
    act.calendar.applyChecklist(mt.id, 'handover');
    expect(st.db.calendar.find((c) => c.id === mt.id)!.checklist).toHaveLength(11);
  });
  it('only managers apply templates; only organiser/attendees/managers tick items', () => {
    const st = new Store({ now: new Date('2026-12-17T10:00:00Z') });
    const actM = makeActions(st); actM.auth.login('u_mh@demo.invalid', 'Demo#2026');
    const e2 = actM.calendar.create({ kind: 'event', title: 'فعالية 2', startAt: '2027-01-10T10:00:00.000Z', endAt: '2027-01-10T12:00:00.000Z', place: '', agenda: [], attendeeIds: ['u_m1'] });
    const item = e2.checklist![0].id;
    actM.auth.logout();
    actM.auth.login('u_tr@demo.invalid', 'Demo#2026');
    expect(() => actM.calendar.toggleChecklist(e2.id, item)).toThrow(/غير مصرح/);
    expect(() => actM.calendar.applyChecklist(e2.id, 'handover')).toThrow(/غير مصرح/);
    actM.auth.logout();
    actM.auth.login('u_m1@demo.invalid', 'Demo#2026');
    actM.calendar.toggleChecklist(e2.id, item);
    expect(st.db.calendar.find((c) => c.id === e2.id)!.checklist![0]).toMatchObject({ done: true, doneBy: 'u_m1' });
    actM.calendar.toggleChecklist(e2.id, item);
    expect(st.db.calendar.find((c) => c.id === e2.id)!.checklist![0].done).toBe(false);
    expect(() => actM.calendar.toggleChecklist(e2.id, 'nope')).toThrow(/غير موجود/);
  });
  it('occasions can be added once, only by managers, and movable ones are refused', () => {
    const { st, act } = mk('u_mh');
    const c = act.calendar.addOccasion('police_day', 2027);
    expect(c.kind).toBe('deadline'); expect(c.isPublic).toBe(false);
    expect(() => act.calendar.addOccasion('police_day', 2027)).toThrow(/مضافة/);
    expect(() => act.calendar.addOccasion('religious', 2027)).toThrow(/متغيرة/);
    expect(() => act.calendar.addOccasion('nope', 2027)).toThrow(/غير معروفة/);
    act.auth.logout(); act.auth.login('u_m1@demo.invalid', 'Demo#2026');
    expect(() => act.calendar.addOccasion('labor_day', 2027)).toThrow(/غير مصرح/);
    expect(st.db.calendar.filter((x) => x.title.startsWith('مناسبة:'))).toHaveLength(1);
  });
});
