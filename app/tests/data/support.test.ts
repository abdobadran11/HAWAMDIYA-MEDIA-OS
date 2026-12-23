import { beforeEach, describe, expect, it } from 'vitest';
import { setup } from '../helpers';
import { ROLE_KEYS, ROLE_PERMISSIONS, can, permissionsOf, type Permission } from '@/core/roles';
import { Store } from '@/data/store';
import { buildSeed } from '@/data/seed';
import { DB_VERSION } from '@/data/db';
import { NOW } from '../helpers';

const input = (over: Record<string, unknown> = {}) => ({ kind: 'technical' as const, priority: 'normal' as const, title: 'عنوان تجريبي', description: 'وصف كافٍ لشرح المشكلة التجريبية', area: 'content', ...over });
const holders = (p: Permission) => ROLE_KEYS.filter((r) => ROLE_PERMISSIONS[r].includes(p)).sort();
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

describe('permissions', () => {
  it('everyone opens and follows their own tickets; handling all tickets is the media head, the deputy and the technical role; reports add the leadership', () => {
    expect(holders('support.view')).toEqual([...ROLE_KEYS].sort());
    expect(holders('support.manage')).toEqual(['deputy_media_head', 'media_head', 'technical_support']);
    expect(holders('support.report')).toEqual(['deputy_media_head', 'media_head', 'secretary_branch', 'secretary_general', 'technical_support']);
  });
  it('the technical role is independent: it holds none of the institutional, administrative or approval permissions and no key-related power', () => {
    const p = permissionsOf({ id: 'x', status: 'active', roles: ['technical_support'] });
    expect([...p].sort()).toEqual(['backup.verify', 'backup.view', 'developer.view', 'legal.view', 'support.manage', 'support.report', 'support.view', 'tasks.view_own']);
    for (const bad of ['kb.read_internal', 'content.read_drafts', 'finance.view', 'finance.view_own', 'archive.view', 'backup.manage', 'backup.restore', 'audit.view', 'accounts.manage', 'accounts.review', 'roles.grant', 'design.approve', 'design.approve_official', 'legal.approve', 'site.manage', 'reports.view', 'messages.view'] as Permission[]) expect(p.has(bad), bad).toBe(false);
  });
  it('a suspended or pending account holds no support permission', () => { for (const status of ['suspended', 'pending'] as const) expect(can({ id: 'x', status, roles: ['technical_support'] }, 'support.manage')).toBe(false); });
});

describe('opening and replying', () => {
  it('any signed-in user opens a ticket: status new, numbered, logged, audited, and handlers are notified', () => {
    const { act, store } = setup('u_cw');
    const t = act.support.open(input());
    expect(t).toMatchObject({ status: 'new', requesterId: 'u_cw', number: 8, reopenCount: 0 });
    expect(t.log).toHaveLength(1); expect(t.log[0].reason).toBeTruthy();
    expect(store.db.audit.some((a) => a.action === 'ticket_open' && a.entityId === t.id)).toBe(true);
    for (const id of ['u_ts', 'u_mh', 'u_dp']) expect(store.db.notifications.some((n) => n.userId === id && n.title.includes('تذكرة دعم جديدة'))).toBe(true);
    expect(store.db.notifications.some((n) => n.userId === 'u_cw' && n.title.includes('تذكرة دعم جديدة'))).toBe(false);
  });
  it('signed-out users cannot, invalid or secret-bearing input is refused, and a requester cannot pick urgent', () => {
    expect(() => setup().act.support.open(input())).toThrow();
    const { act } = setup('u_cw');
    expect(() => act.support.open(input({ title: ' ' }))).toThrow();
    expect(() => act.support.open(input({ description: 'password: hunter2hunter2 لا يعمل الدخول' }))).toThrow(/حساسة/);
    expect(() => act.support.open(input({ priority: 'urgent' }))).toThrow(/عاجلة/);
    expect(() => act.support.open(input({ kind: 'nope' }))).toThrow();
    expect(setup('u_ts').act.support.open(input({ priority: 'urgent' })).priority).toBe('urgent'); // a handler may
  });
  it('a requester sees only their own tickets (no internal notes); a handler sees all', () => {
    const cw = setup('u_cw'); cw.act.support.open(input());
    expect(cw.act.support.list().map((t) => t.requesterId)).toEqual(['u_cw', 'u_cw']) /* the seeded demo ticket and the new one */;
    const pb = setup('u_pb');
    const mineList = pb.act.support.list(); expect(mineList.map((t) => t.requesterId)).toEqual(['u_pb']); expect(mineList[0].messages.some((m) => m.internal)).toBe(false);
    expect(setup('u_ts').act.support.list().length).toBe(7); expect(setup('u_mh').act.support.list().length).toBe(7);
  });
  it('replies: the requester and handlers may; a stranger and an internal note by a requester are refused; the first handler reply stamps the first response', () => {
    const { act, store, login } = setup('u_cw');
    const t = act.support.open(input());
    act.support.reply(t.id, 'معلومة إضافية');
    expect(() => act.support.reply(t.id, 'ملاحظة', true)).toThrow(/الدعم فقط/);
    login('u_pb'); expect(() => act.support.reply(t.id, 'تطفل')).toThrow(/غير مصرح/);
    login('u_ts'); expect(store.db.tickets.find((x) => x.id === t.id)!.firstResponseAt).toBeUndefined();
    act.support.reply(t.id, 'ملاحظة داخلية', true);
    expect(store.db.tickets.find((x) => x.id === t.id)!.firstResponseAt).toBeUndefined(); // a note is not a response
    act.support.reply(t.id, 'نعمل على الأمر');
    const after = store.db.tickets.find((x) => x.id === t.id)!;
    expect(after.firstResponseAt).toBeTruthy(); expect(after.messages).toHaveLength(3);
    login('u_cw'); expect(act.support.list().find((x) => x.id === t.id)!.messages.map((m) => m.internal)).toEqual([false, false]);
    expect(() => act.support.reply(t.id, 'سموم <img src=x>')).toThrow();
  });
  it('a requester’s reply to a ticket awaiting them moves it back to in progress and logs why', () => {
    const { act, store, login } = setup('u_ed');
    login('u_ts'); act.support.setStatus('tk_demo_4', 'in_progress', 'استئناف'); act.support.setStatus('tk_demo_4', 'awaiting_user', 'نحتاج معلومة');
    login('u_ed'); act.support.reply('tk_demo_4', 'المتصفح كروم وأعدت التحميل');
    const t = store.db.tickets.find((x) => x.id === 'tk_demo_4')!;
    expect(t.status).toBe('in_progress'); expect(t.log.at(-1)).toMatchObject({ from: 'awaiting_user', to: 'in_progress', reason: 'رد صاحب التذكرة' });
  });
});

describe('handling', () => {
  it('only support handlers move status; every move needs an allowed edge and a reason, and is logged with actor and time', () => {
    const { act, store, login } = setup('u_cw');
    const t = act.support.open(input());
    expect(() => act.support.setStatus(t.id, 'reviewing', 'ببدء')).toThrow(/غير مصرح/);
    login('u_ts');
    expect(() => act.support.setStatus(t.id, 'resolved', 'قفزة')).toThrow(/غير مسموح/);
    expect(() => act.support.setStatus(t.id, 'reviewing', ' ')).toThrow(/سبب/);
    act.support.setStatus(t.id, 'reviewing', 'بدء المراجعة'); act.support.setStatus(t.id, 'in_progress', 'تأكدنا من الخلل'); act.support.setStatus(t.id, 'resolved', 'تم الإصلاح');
    const x = store.db.tickets.find((y) => y.id === t.id)!;
    expect(x.status).toBe('resolved'); expect(x.resolvedAt).toBeTruthy(); expect(x.firstResponseAt).toBeTruthy();
    expect(x.log.map((l) => l.to)).toEqual(['new', 'reviewing', 'in_progress', 'resolved']);
    expect(x.log.every((l) => l.reason.length >= 3 && l.actorId && l.at)).toBe(true);
    expect(store.db.notifications.some((n) => n.userId === 'u_cw' && n.title.includes('تم الحل'))).toBe(true);
  });
  it('assign: only to active support handlers, with a reason, not to the same person twice, and the assignee is notified', () => {
    const { act, store, login } = setup('u_ts');
    expect(() => act.support.assign('tk_demo_1', 'u_cw', 'سبب')).toThrow(/فريق الدعم/);
    expect(() => act.support.assign('tk_demo_1', 'u_susp', 'سبب')).toThrow();
    expect(() => act.support.assign('tk_demo_1', 'u_ts', '')).toThrow(/سبب/);
    login('u_mh'); act.support.assign('tk_demo_1', 'u_ts', 'إسناد للمختص');
    expect(store.db.tickets.find((x) => x.id === 'tk_demo_1')!.assigneeId).toBe('u_ts');
    expect(store.db.notifications.some((n) => n.userId === 'u_ts' && n.title.includes('أُسندت'))).toBe(true);
    expect(() => act.support.assign('tk_demo_1', 'u_ts', 'مرة أخرى')).toThrow(/نفسه/);
    act.support.assign('tk_demo_1', null, 'سحب الإسناد'); expect(store.db.tickets.find((x) => x.id === 'tk_demo_1')!.assigneeId).toBeUndefined();
    login('u_cw'); expect(() => act.support.assign('tk_demo_1', 'u_ts', 'x')).toThrow(/غير مصرح/);
  });
  it('classify: kind and priority change with a reason and a log line each; invalid values and a no-op are refused; a requester cannot', () => {
    const { act, store, login } = setup('u_ts');
    act.support.classify('tk_demo_1', { kind: 'bug', priority: 'high' }, 'تبيّن أنه خلل');
    const t = store.db.tickets.find((x) => x.id === 'tk_demo_1')!; expect(t.kind).toBe('bug'); expect(t.priority).toBe('high');
    expect(t.log.slice(-2).map((l) => l.action)).toEqual(['kind', 'priority']);
    expect(() => act.support.classify('tk_demo_1', { kind: 'bug' }, 'لا تغيير')).toThrow(/لا يوجد تغيير/);
    expect(() => act.support.classify('tk_demo_1', { priority: 'zzz' as never }, 'سبب')).toThrow();
    expect(() => act.support.classify('tk_demo_1', { kind: 'suggestion' }, '')).toThrow(/سبب/);
    login('u_cw'); expect(() => act.support.classify('tk_demo_1', { kind: 'suggestion' }, 'سبب')).toThrow(/غير مصرح/);
  });
});

describe('closing, reopening and rating', () => {
  const resolved = () => { const s = setup('u_cw'); const t = s.act.support.open(input()); s.login('u_ts'); s.act.support.setStatus(t.id, 'reviewing', 'ب'.repeat(4)); s.act.support.setStatus(t.id, 'resolved', 'تم الحل'); return { ...s, id: t.id }; };
  it('only the requester confirms the closure of a resolved ticket', () => {
    const { act, store, login, id } = resolved();
    login('u_pb'); expect(() => act.support.confirm(id)).toThrow(/غير مصرح/);
    login('u_cw'); act.support.confirm(id);
    const t = store.db.tickets.find((x) => x.id === id)!; expect(t.status).toBe('closed'); expect(t.closedAt).toBeTruthy(); expect(t.log.at(-1)!.reason).toContain('تأكيد');
    expect(() => act.support.confirm(id)).toThrow(/لا يُؤكَّد/);
  });
  it('rating: the requester, once, 1–5, only after the fix; another person or a bad value is refused', () => {
    const { act, store, login, id } = resolved();
    login('u_pb'); expect(() => act.support.rate(id, 5)).toThrow(/لصاحب/);
    login('u_cw');
    expect(() => act.support.rate(id, 0)).toThrow(); expect(() => act.support.rate(id, 6)).toThrow(); expect(() => act.support.rate(id, 3.5)).toThrow();
    act.support.rate(id, 4, 'جيد'); expect(store.db.tickets.find((x) => x.id === id)!.rating).toMatchObject({ stars: 4, comment: 'جيد' });
    expect(() => act.support.rate(id, 5)).toThrow(/سبق/);
    const open = act.support.open(input()); expect(() => act.support.rate(open.id, 5)).toThrow(/بعد حل/);
  });
  it('reopen needs a reason; the requester within the window or a handler; it clears the rating, counts the reopen and notifies the handlers', () => {
    const { act, store, login, id } = resolved();
    login('u_cw'); act.support.rate(id, 2, 'عاد الخلل');
    expect(() => act.support.reopen(id, ' ')).toThrow(/سبب/);
    login('u_pb'); expect(() => act.support.reopen(id, 'سبب')).toThrow(/غير مصرح/);
    login('u_cw'); act.support.reopen(id, 'عاد الخلل نفسه');
    const t = store.db.tickets.find((x) => x.id === id)!;
    expect(t).toMatchObject({ status: 'reviewing', reopenCount: 1 }); expect(t.rating).toBeUndefined(); expect(t.resolvedAt).toBeUndefined();
    expect(t.log.at(-1)).toMatchObject({ action: 'reopened', from: 'resolved', to: 'reviewing', reason: 'عاد الخلل نفسه' });
    expect(t.log.some((l) => l.action === 'rated')).toBe(true); // the old rating stays in the history
    expect(store.db.notifications.some((n) => n.userId === 'u_ts' && n.title.includes('أُعيد فتح'))).toBe(true);
    expect(() => act.support.reopen(id, 'مرة ثانية')).toThrow(/حلها أو أُغلقت/);
  });
  it('past the 14-day window the requester cannot reopen but a handler can; a closed ticket takes no new reply', () => {
    const { act, store, login, id } = resolved();
    login('u_cw'); act.support.confirm(id);
    const old = new Date(Date.now() - 20 * 864e5).toISOString();
    (store as unknown as { _db: { tickets: { id: string; closedAt?: string }[] } })._db.tickets.find((x) => x.id === id)!.closedAt = old;
    expect(() => act.support.reopen(id, 'متأخر')).toThrow(/مهلة/);
    expect(() => act.support.reply(id, 'رد')).toThrow(/منتهية/);
    login('u_ts'); act.support.reopen(id, 'إعادة فتح من الدعم'); expect(store.db.tickets.find((x) => x.id === id)!.status).toBe('reviewing');
  });
});

describe('reports', () => {
  it('only holders of support.report read them; the output carries no names or text; a requester and a member are refused', () => {
    for (const who of ['u_ts', 'u_mh', 'u_dp', 'u_sg', 'u_sb']) { const r = setup(who).act.support.report(); expect(r.total, who).toBe(7); }
    for (const who of ['u_cw', 'u_m1', 'u_ds', 'u_tr']) expect(() => setup(who).act.support.report(), who).toThrow(/غير مصرح/);
    const text = JSON.stringify(setup('u_sg').act.support.report());
    expect(text).not.toContain('u_'); expect(text).not.toContain('الأرشيف');
  });
  it('the technical role cannot reach institutional actions', () => {
    const { act } = setup('u_ts');
    expect(() => act.design.save({ name: 'x', tokens: {} as never, identity: {} as never })).toThrow();
    expect(() => act.legal.save({ kind: 'terms', title: 'ت', body: 'ن' })).toThrow();
    expect(() => act.site.setSection('news', false)).toThrow();
  });
});

describe('local data v10 → v11', () => {
  it('a v10 snapshot gains the synthetic tickets; tasks and the user’s own work are untouched; an existing ticket list is never replaced', () => {
    const base = buildSeed(NOW) as unknown as Record<string, unknown> & { tasks: { id: string }[] };
    const { tickets: _t, ...rest } = base; void _t;
    localStorage.setItem('hmos.preview.db.v10', JSON.stringify({ ...rest, version: 10, tasks: [...base.tasks, { ...base.tasks[0], id: 'tk_v10_user', title: 'مهمة قبل الدعم' }] }));
    const st = new Store({ persist: true, now: NOW });
    expect(st.db.version).toBe(DB_VERSION); expect(DB_VERSION).toBeGreaterThanOrEqual(11);
    expect(st.db.tickets.map((t) => t.number)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(st.db.tasks.some((t) => t.id === 'tk_v10_user')).toBe(true);
    expect(st.localData.status).toBe('migrated');
    localStorage.clear();
    const mine = [{ ...(base.tickets as unknown[])[0] as object, id: 'tk_mine', number: 99 }];
    localStorage.setItem('hmos.preview.db.v10', JSON.stringify({ ...base, version: 10, tickets: mine }));
    expect(new Store({ persist: true, now: NOW }).db.tickets.map((t) => t.id)).toEqual(['tk_mine']);
  });
});
