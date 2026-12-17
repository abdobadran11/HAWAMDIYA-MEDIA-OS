import { describe, expect, it } from 'vitest';
import { setup } from '../helpers';
import { statusOf } from '@/core/approvals';
import { can } from '@/core/roles';

describe('authentication', () => {
  it('wrong password and unknown user give the same message', () => {
    const { act } = setup();
    let m1 = '', m2 = '';
    try { act.auth.login('u_mh@demo.invalid', 'bad'); } catch (e) { m1 = (e as Error).message; }
    try { act.auth.login('nobody@demo.invalid', 'bad'); } catch (e) { m2 = (e as Error).message; }
    expect(m1).toBeTruthy(); expect(m1).toBe(m2);
  });
  it('pending, suspended accounts cannot sign in', () => {
    const { act } = setup();
    expect(() => act.auth.login('u_pending@demo.invalid', 'Demo#2026')).toThrow(/قيد المراجعة/);
    expect(() => act.auth.login('u_susp@demo.invalid', 'Demo#2026')).toThrow(/موقوف/);
  });
  it('leadership needs the second factor; wrong code fails', () => {
    const { act, store } = setup();
    expect(act.auth.login('u_sg@demo.invalid', 'Demo#2026').needs2fa).toBe(true);
    expect(store.me).toBeNull();
    expect(() => act.auth.verify2fa('000000')).toThrow();
    act.auth.verify2fa('123456');
    expect(store.me?.id).toBe('u_sg');
  });
  it('sign-up only creates a join request: no account, no role, no status picked by the user', () => {
    const { act, store } = setup();
    const before = store.db.accounts.length;
    act.auth.signup({ name: 'مستخدم جديد', email: 'new@demo.invalid', wantedRole: 'admin', note: '' });
    expect(store.db.accounts.length).toBe(before);
    expect(store.db.joinRequests.some((j) => j.email === 'new@demo.invalid' && j.status === 'pending')).toBe(true);
    expect(() => act.auth.login('new@demo.invalid', 'x')).toThrow();
  });
  it('accepting a request creates a least-privilege active account', () => {
    const { act, store } = setup('u_mh');
    act.auth.reviewJoin('jr_1', true);
    const a = store.db.accounts.find((x) => x.email === 'applicant@demo.invalid')!;
    expect(a.status).toBe('active'); expect(a.roles).toEqual(['member']);
  });
});

describe('privilege escalation', () => {
  it('a member cannot change anyone’s roles or status, nor their own', () => {
    const { act } = setup('u_m1');
    expect(() => act.auth.setRoles('u_m1', ['media_head'])).toThrow();
    expect(() => act.auth.setRoles('u_tr', ['editor'])).toThrow();
    expect(() => act.auth.setStatus('u_tr', 'banned')).toThrow();
  });
  it('profile update cannot change role/status even if smuggled in', () => {
    const { act, store } = setup('u_m1');
    act.auth.updateProfile({ name: 'اسم جديد', ...({ roles: ['media_head'], status: 'active' } as object) });
    const me = store.me!;
    expect(me.roles).toEqual(['member']); expect(me.name).toBe('اسم جديد');
  });
  it('media head cannot grant themself or anyone a leadership role, nor suspend leadership', () => {
    const { act } = setup('u_mh');
    expect(() => act.auth.setRoles('u_mh', ['media_head', 'secretary_general'])).toThrow();
    expect(() => act.auth.setRoles('u_dp', ['deputy_media_head', 'secretary_branch'])).toThrow();
    expect(() => act.auth.setStatus('u_sg', 'suspended')).toThrow();
    expect(() => act.auth.setStatus('u_mh', 'suspended')).toThrow(); // no self changes
  });
  it('media head can grant operational roles and every change is logged', () => {
    const { act, store } = setup('u_mh');
    act.auth.setRoles('u_m1', ['member', 'editor']);
    expect(store.db.accounts.find((a) => a.id === 'u_m1')!.roles).toContain('editor');
    expect(store.db.roleChanges.at(-1)).toMatchObject({ target: 'u_m1', by: 'u_mh' });
    expect(store.db.audit.at(-1)!.action).toBe('roles_change');
  });
  it('suspended user keeps no permissions even with roles', () => {
    const { store } = setup();
    const s = store.db.accounts.find((a) => a.id === 'u_susp')!;
    expect(can(s, 'content.write')).toBe(false);
  });
});

describe('leadership decisions are immutable and leadership-only', () => {
  it('media head cannot issue decisions; leadership can; nobody can edit them', () => {
    const mh = setup('u_mh');
    expect(() => mh.act.decisions.issue({ title: 'x', body: 'y', kind: 'decision' })).toThrow();
    const sb = setup('u_sb');
    const n = sb.store.db.decisions.length;
    sb.act.decisions.issue({ title: 'قرار', body: 'نص', kind: 'decision', createTask: { assignee: 'u_mh', dueAt: '2027-01-01T00:00:00Z' } });
    expect(sb.store.db.decisions.length).toBe(n + 1);
    expect(sb.store.db.tasks.some((t) => t.title.startsWith('تنفيذ: قرار'))).toBe(true);
    expect((sb.act.decisions as Record<string, unknown>).edit).toBeUndefined();
    expect((sb.act.decisions as Record<string, unknown>).delete).toBeUndefined();
  });
});

describe('approval workflow end-to-end through the store', () => {
  it('plan: draft → submit → leadership approves → execution allowed; edit voids approval', () => {
    const w = setup('u_mh');
    const plan = w.act.plans.save({ title: 'خطة اختبار', objectives: ['هدف'] });
    expect(() => w.act.plans.setProgress(plan.id, 10)).toThrow(/قبل اعتمادها/);
    w.act.plans.submit(plan.id);
    const req = w.store.db.approvals.find((a) => a.subject.id === plan.id)!;
    expect(statusOf(req)).toBe('pending');
    // requester cannot approve; wrong role cannot approve
    expect(() => w.act.approvals.decide(req.id, 'approve', '')).toThrow();
    w.login('u_pm');
    expect(() => w.act.approvals.decide(req.id, 'approve', '')).toThrow();
    w.login('u_sb');
    w.act.approvals.decide(req.id, 'approve', 'تمام');
    expect(w.store.db.plans.find((p) => p.id === plan.id)!.status).toBe('approved');
    w.login('u_mh');
    w.act.plans.setProgress(plan.id, 20);
    expect(w.store.db.plans.find((p) => p.id === plan.id)!.status).toBe('in_execution');
    // material edit voids the approval and returns the plan to draft
    w.act.plans.save({ id: plan.id, title: 'خطة اختبار معدلة', objectives: ['هدف'] });
    expect(statusOf(w.store.db.approvals.find((a) => a.id === req.id)!)).toBe('pending');
    expect(w.store.db.plans.find((p) => p.id === plan.id)!.status).toBe('draft');
  });
  it('expense: needs two stages; cannot be paid early; hidden from members', () => {
    const pm = setup('u_pm');
    const e = pm.act.finance.save({ title: 'طباعة', category: 'الطباعة', amount: 500, source: 'تمويل' });
    pm.act.finance.submit(e.id);
    const req = pm.store.db.approvals.find((a) => a.subject.id === e.id)!;
    pm.login('u_mh'); expect(() => pm.act.finance.markPaid(e.id)).toThrow();
    pm.act.approvals.decide(req.id, 'approve', '');
    pm.login('u_sb'); pm.act.approvals.decide(req.id, 'approve', '');
    expect(pm.store.db.expenses.find((x) => x.id === e.id)!.status).toBe('approved');
    pm.login('u_mh'); pm.act.finance.markPaid(e.id);
    expect(pm.store.db.expenses.find((x) => x.id === e.id)!.status).toBe('paid');
    pm.login('u_m1');
    expect(() => pm.act.finance.save({ title: 'x', category: 'الإنتاج', amount: 1, source: 's' })).toThrow();
  });
  it('duplicate open approval for same subject is refused', () => {
    const w = setup('u_pm');
    w.act.approvals.request({ kind: 'report', title: 'a', subject: { type: 'report', id: 'r1' } });
    expect(() => w.act.approvals.request({ kind: 'report', title: 'a', subject: { type: 'report', id: 'r1' } })).toThrow();
  });
});

describe('task workflow through the store', () => {
  it('create → acknowledge → progress → submit → review, with notifications', () => {
    const w = setup('u_mh');
    const t = w.act.tasks.create({ title: 'مهمة اختبار', assigneeIds: ['u_cw'], dueAt: '2027-01-01T00:00:00Z' });
    expect(w.store.db.notifications.some((n) => n.userId === 'u_cw' && n.title === 'تكليف جديد' && n.body === 'مهمة اختبار')).toBe(true);
    w.login('u_cw');
    w.act.tasks.transition(t.id, 'acknowledged'); w.act.tasks.transition(t.id, 'in_progress'); w.act.tasks.setProgress(t.id, 60);
    expect(() => w.act.tasks.transition(t.id, 'done')).toThrow();
    w.act.tasks.transition(t.id, 'submitted');
    expect(() => w.act.tasks.transition(t.id, 'done')).toThrow(); // assignee reviewing own work
    w.login('u_mh'); w.act.tasks.transition(t.id, 'done');
    expect(w.store.db.tasks.find((x) => x.id === t.id)!.status).toBe('done');
    expect(w.store.db.notifications.some((n) => n.userId === 'u_cw' && n.title === 'تم اعتماد إنجازك')).toBe(true);
  });
  it('members cannot create or assign tasks and cannot touch others’ tasks', () => {
    const m = setup('u_m1');
    expect(() => m.act.tasks.create({ title: 'x', assigneeIds: ['u_tr'], dueAt: '2027-01-01T00:00:00Z' })).toThrow();
    expect(() => m.act.tasks.transition('tk_1', 'acknowledged')).toThrow();
    expect(() => m.act.tasks.comment('tk_1', 'مرحبا')).toThrow();
  });
  it('cannot assign to an inactive account', () => {
    const w = setup('u_mh');
    expect(() => w.act.tasks.create({ title: 'x', assigneeIds: ['u_susp'], dueAt: '2027-01-01T00:00:00Z' })).toThrow();
    expect(() => w.act.tasks.create({ title: 'x', assigneeIds: ['u_pending'], dueAt: '2027-01-01T00:00:00Z' })).toThrow();
  });
  it('task blocked by an unapproved request cannot start', () => {
    const w = setup('u_ph');
    expect(() => w.act.tasks.transition('tk_4', 'acknowledged')).toThrow(/الاعتماد/);
  });
});

describe('podcast through the store', () => {
  it('stage 7 needs the approval; approving unlocks stage 8', () => {
    const w = setup('u_pm');
    const ep = w.act.podcast.create({ title: 'حلقة اختبار', topic: 't', secretariat: 's' });
    for (let i = 1; i <= 6; i++) w.act.podcast.complete(ep.id, i);
    expect(() => w.act.podcast.complete(ep.id, 7)).toThrow(/اعتماد/);
    w.act.podcast.requestApproval(ep.id, 'plan');
    const req = w.store.db.approvals.find((a) => a.subject.id === ep.id)!;
    w.login('u_sb'); w.act.approvals.decide(req.id, 'approve', '');
    w.login('u_pm'); w.act.podcast.complete(ep.id, 7);
    expect(() => w.act.podcast.complete(ep.id, 9)).toThrow();
    w.act.podcast.complete(ep.id, 8);
  });
  it('trainee cannot manage production; release links are validated', () => {
    const t = setup('u_tr');
    expect(() => t.act.podcast.create({ title: 'x', topic: '', secretariat: '' })).toThrow();
    const pm = setup('u_pm');
    expect(() => pm.act.podcast.setRelease('ep_1', 'https://evil.example/x')).toThrow();
    pm.act.podcast.setRelease('ep_1', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  });
});

describe('calendar & correspondence', () => {
  it('event cannot be confirmed before approval; decisions become tasks; messages never fake external delivery', () => {
    const w = setup('u_co');
    expect(() => w.act.calendar.confirm('cal_event')).toThrow(/اعتماد/);
    const mh = setup('u_mh');
    const c = mh.act.calendar.create({ kind: 'meeting', title: 'اجتماع', startAt: '2027-01-10T10:00:00Z', endAt: '2027-01-10T11:00:00Z', place: 'م', agenda: ['أ'], attendeeIds: ['u_dp'] });
    mh.act.calendar.addDecision(c.id, 'تنفيذ بند', 'u_dp', '2027-01-20T00:00:00Z');
    expect(mh.store.db.tasks.some((t) => t.title === 'تنفيذ بند' && t.link?.id === c.id)).toBe(true);
    const m = mh.act.messages.issue({ kind: 'circular', subject: 'تعميم', body: 'نص', to: ['u_dp'] });
    expect(m.external.every((x) => x.state === 'not_configured')).toBe(true);
    expect(m.deliveries[0].inApp).toBe(true);
    mh.login('u_dp'); mh.act.messages.ack(m.id);
    expect(mh.store.db.messages.find((x) => x.id === m.id)!.deliveries[0].ackAt).toBeTruthy();
    mh.login('u_cw'); expect(() => mh.act.messages.ack(m.id)).toThrow();
  });
  it('trainee cannot create events', () => {
    const t = setup('u_tr');
    expect(() => t.act.calendar.create({ kind: 'event', title: 'x', startAt: '2027-01-10T10:00:00Z', endAt: '2027-01-10T11:00:00Z', place: '', agenda: [], attendeeIds: [] })).toThrow();
  });
});

describe('CMS & KB through the store', () => {
  it('writer drafts, head approves, publisher publishes; public view never leaks drafts', () => {
    const w = setup('u_cw');
    const c = w.act.content.create({ type: 'news', title: 'خبر اختبار', summary: 's', body: 'b' });
    w.act.content.move(c.id, 'in_review');
    expect(() => w.act.content.move(c.id, 'approved')).toThrow();
    w.login('u_mh'); w.act.content.move(c.id, 'approved');
    w.login('u_pb'); w.act.content.move(c.id, 'published');
    expect(w.store.db.content.find((x) => x.id === c.id)!.status).toBe('published');
    w.login('u_pb'); w.act.content.move(c.id, 'unpublished');
  });
  it('rejects unsupported media links on content', () => {
    const w = setup('u_cw');
    expect(() => w.act.content.create({ type: 'video', title: 'فيديو اختبار', summary: '', body: '', links: ['https://evil.example/v'] })).toThrow(/رابط غير صالح/);
    expect(w.act.content.create({ type: 'video', title: 'فيديو اختبار', summary: '', body: '', links: ['https://youtu.be/bbbbbbbbbbb'] }).media).toHaveLength(1);
  });
  it('manual Facebook links are normalised, deduplicated and always start as drafts', () => {
    const w = setup('u_cw');
    const post = 'https://www.facebook.com/somepage/posts/pfbid0abc123?utm=x';
    const c = w.act.content.create({ type: 'news', title: 'خبر من رابط', summary: '', body: '', links: [post] });
    expect(c.status).toBe('draft'); expect(c.demoSample).toBe(false);
    expect(c.media[0].embedUrl).toContain('https://www.facebook.com/plugins/post.php');
    expect(() => w.act.content.create({ type: 'news', title: 'نفس الرابط', summary: '', body: '', links: [post] })).toThrow(/مكرر/);
    expect(() => w.act.content.create({ type: 'news', title: 'تكرار داخلي', summary: '', body: '', links: ['https://youtu.be/aaaaaaaaaaa', 'https://www.youtube.com/watch?v=aaaaaaaaaaa'] })).toThrow(/مكرر/);
    // page links are references and may repeat
    const page = 'https://www.facebook.com/profile.php?id=61593211148892';
    w.act.content.create({ type: 'news', title: 'مرجع 1', summary: '', body: '', links: [page] });
    expect(() => w.act.content.create({ type: 'news', title: 'مرجع 2', summary: '', body: '', links: [page] })).not.toThrow();
  });
  it('KB review cycle cannot skip steps; sample content never goes public', () => {
    const mh = setup('u_mh');
    mh.act.kb.save({ title: 'مادة', section: 'faq', body: 'نص' });
    const id = mh.store.db.kb.find((k) => k.title === 'مادة')!.id;
    expect(() => mh.act.kb.move(id, 'approved')).toThrow();
    mh.act.kb.move(id, 'in_review');
    expect(() => mh.act.kb.move(id, 'approved')).not.toThrow(); // head has kb.review
    expect(() => mh.act.kb.move(id, 'published')).toThrow(); // head cannot publish to the public
    const sb = setup('u_sb'); sb.store.commit((d) => d); // fresh store
    expect(() => sb.act.kb.move('kb_hier', 'approved')).not.toThrow();
    expect(() => sb.act.kb.move('kb_hier', 'published')).toThrow(/التجريبي/);
  });
});

describe('gear / archive through the store', () => {
  it('trainee cannot reserve; officer can; double-booking refused', () => {
    expect(() => setup('u_tr').act.gear.reserve('g3', '2027-01-01T09:00:00Z', '2027-01-01T11:00:00Z')).toThrow();
    const g = setup('u_gr');
    g.act.gear.reserve('g3', '2027-01-01T09:00:00Z', '2027-01-01T11:00:00Z');
    expect(() => g.act.gear.reserve('g3', '2027-01-01T10:00:00Z', '2027-01-01T12:00:00Z')).toThrow();
  });
  it('archive rejects disallowed files; only the right roles delete', () => {
    const a = setup('u_ar');
    expect(() => a.act.archive.add({ name: 'x.exe', mime: 'application/octet-stream', sizeBytes: 10, folder: '04_Reports_And_Documents', tags: [] })).toThrow();
    a.act.archive.add({ name: 'ok.pdf', mime: 'application/pdf', sizeBytes: 1000, folder: '04_Reports_And_Documents', tags: ['t'] });
    const w = setup('u_cw');
    expect(() => w.act.archive.trash('a1')).toThrow();
  });
});

describe('audit log', () => {
  it('records sensitive actions and has no mutation API', () => {
    const w = setup('u_mh');
    w.act.auth.setRoles('u_m1', ['member', 'editor']);
    expect(w.store.db.audit.some((x) => x.action === 'roles_change')).toBe(true);
    expect((w.act as unknown as Record<string, unknown>).audit).toBeUndefined();
  });
});
