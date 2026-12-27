import { describe, expect, it } from 'vitest';
import * as T from '@/core/tasks';
import * as P from '@/core/podcast';
import * as C from '@/core/calendar';
import * as F from '@/core/finance';
import * as G from '@/core/gear';
import * as AR from '@/core/archive';
import * as CN from '@/core/content';
import { parseMediaLink } from '@/core/links';
import * as R from '@/core/report';
import * as L from '@/core/links';
import { normalizeArabic, searchDocs } from '@/core/arabic';
import * as A from '@/core/approvals';
import type { Account, CalItem, ContentItem, Episode, Expense, GearItem, Task } from '@/core/types';
import type { AccountStatus, RoleKey } from '@/core/roles';

const mk = (id: string, roles: RoleKey[], status: AccountStatus = 'active'): Account => ({ id, name: id, email: id, orgTitle: '', roles, status, twoFactor: false, skills: [], createdAt: '' });
const mh = mk('mh', ['media_head']); const w = mk('w', ['content_writer']); const m = mk('m', ['member']); const sb = mk('sb', ['secretary_branch']);
const task = (o: Partial<Task> = {}): Task => ({ id: 't', title: 't', description: '', scope: 'individual', assigneeIds: ['w'], responsibleId: 'w', createdBy: 'mh', priority: 'normal', dueAt: '2026-12-20T00:00:00Z', status: 'assigned', progress: 0, subtasks: [], checklist: [], comments: [], attachments: [], activity: [], createdAt: '', ...o });

describe('tasks', () => {
  it('full happy path with review by creator, not by assignee', () => {
    let t = task();
    t = T.transition(t, 'acknowledged', w, { approvals: [] });
    t = T.transition(t, 'in_progress', w, { approvals: [] });
    t = T.transition(t, 'submitted', w, { approvals: [] });
    expect(t.progress).toBe(100);
    expect(() => T.transition(t, 'done', w, { approvals: [] })).toThrow(); // assignee cannot approve own work
    t = T.transition(t, 'done', mh, { approvals: [] });
    expect(t.status).toBe('done');
    expect(T.transition(t, 'changes_requested', mh, { approvals: [], note: 'تحسين' }).status).toBe('changes_requested');
  });
  it('rejects illegal jumps and non-assignee work', () => {
    expect(() => T.transition(task(), 'done', mh, { approvals: [] })).toThrow();
    expect(() => T.transition(task(), 'acknowledged', m, { approvals: [] })).toThrow();
    expect(() => T.transition(task({ status: 'submitted' }), 'changes_requested', mh, { approvals: [] })).toThrow(); // needs reason
  });
  it('blocked until required approval is approved', () => {
    const req = A.createRequest({ kind: 'event', title: 'e', subject: { type: 'x', id: '1' }, requestedBy: 'w' });
    const t = task({ requiresApprovalId: req.id });
    expect(() => T.transition(t, 'acknowledged', w, { approvals: [req] })).toThrow(/الاعتماد/);
    const ok = A.decide(req, sb, 'approve', '', [w, sb]);
    expect(T.transition(t, 'acknowledged', w, { approvals: [ok] }).status).toBe('acknowledged');
  });
  it('visibility: members see only their own tasks; leaders/heads see all', () => {
    const ts = [task({ id: '1' }), task({ id: '2', assigneeIds: ['x'], responsibleId: 'x', createdBy: 'q' })];
    expect(T.visibleTasks(ts, w).map((x) => x.id)).toEqual(['1']);
    expect(T.visibleTasks(ts, mh)).toHaveLength(2);
    expect(T.visibleTasks(ts, mk('p', ['member'], 'pending'))).toHaveLength(0);
  });
  it('extension: only later dates, with reason; grant moves the deadline', () => {
    const t = task();
    expect(() => T.requestExtension(t, w, '2026-12-19T00:00:00Z', 'x')).toThrow();
    expect(() => T.requestExtension(t, w, '2026-12-25T00:00:00Z', '')).toThrow();
    const r = T.requestExtension(t, w, '2026-12-25T00:00:00Z', 'ظرف');
    expect(T.decideExtension(r, mh, true).dueAt).toBe('2026-12-25T00:00:00Z');
    expect(T.decideExtension(r, mh, false).dueAt).toBe(t.dueAt);
    expect(() => T.decideExtension(r, w, true)).toThrow();
  });
  it('overdue detection', () => {
    expect(T.isOverdue(task({ dueAt: '2020-01-01T00:00:00Z' }))).toBe(true);
    expect(T.isOverdue(task({ dueAt: '2020-01-01T00:00:00Z', status: 'done' }))).toBe(false);
  });
});

describe('podcast pipeline', () => {
  const ep = (): Episode => ({ id: 'e', number: 1, title: '', topic: '', secretariat: '', stages: P.newStages(), approvalIds: {}, shorts: [], archived: false, demoSample: true, createdAt: '' });
  const pm = mk('pm', ['production_manager']);
  it('has 23 stages in order and cannot skip ahead', () => {
    expect(P.PODCAST_STAGES).toHaveLength(23);
    expect(P.canCompleteStage(ep(), 3, pm, []).ok).toBe(false);
  });
  it('gate stages need approvals', () => {
    let e = ep();
    for (let i = 1; i <= 6; i++) e = P.completeStage(e, i, pm, []);
    expect(P.canCompleteStage(e, 7, pm, []).ok).toBe(false);
    const req = A.createRequest({ kind: 'episode', title: '', subject: { type: 'episode', id: 'e' }, requestedBy: 'pm' });
    e = { ...e, approvalIds: { plan: req.id } };
    expect(P.canCompleteStage(e, 7, pm, [req]).ok).toBe(false);
    const ok = A.decide(req, sb, 'approve', '', [pm, sb]);
    e = P.completeStage(e, 7, pm, [ok]);
    expect(e.stages[6].status).toBe('done');
    expect(P.progressOf(e)).toBe(Math.round((7 / 23) * 100));
  });
  it('non-managers cannot complete stages they do not own', () => {
    expect(P.canCompleteStage(ep(), 1, m, []).ok).toBe(false);
  });
  it('episode is public only after publish stage + approval + release link', () => {
    expect(P.isPublicEpisode(ep(), [])).toBe(false);
  });
});

describe('calendar', () => {
  const item: CalItem = { id: 'c1', kind: 'meeting', title: 'اجتماع، مهم; جدًا', startAt: '2026-12-20T10:00:00Z', endAt: '2026-12-20T11:00:00Z', place: 'مقر', agenda: ['بند 1'], organizer: 'mh', requiresApproval: true, status: 'planned', attendees: [{ userId: 'w', rsvp: 'invited' }], decisions: [], isPublic: false, reminders: [60] };
  it('ICS is valid, escaped and CRLF folded', () => {
    const ics = C.toICS([item], { now: new Date('2026-12-17T00:00:00Z') });
    expect(ics).toContain('BEGIN:VCALENDAR'); expect(ics).toContain('DTSTART:20261220T100000Z'); expect(ics).toContain('SUMMARY:اجتماع\\، مهم\\; جدًا'.replace('اجتماع\\،', 'اجتماع،'));
    expect(ics.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });
  it('google calendar link is a template url without claiming sync', () => {
    expect(C.googleCalendarUrl(item)).toMatch(/^https:\/\/calendar\.google\.com\/calendar\/render\?action=TEMPLATE/);
  });
  it('cannot confirm before approval; rsvp rules', () => {
    expect(C.canConfirm(item, []).ok).toBe(false);
    expect(() => C.rsvp(item, 'stranger', 'confirmed')).toThrow();
    expect(() => C.rsvp(item, 'w', 'declined')).toThrow();
    expect(C.rsvp(item, 'w', 'declined', 'سفر').attendees[0].rsvp).toBe('declined');
  });
});

describe('finance', () => {
  const ex = (o: Partial<Expense>): Expense => ({ id: 'e', title: 't', category: 'الإنتاج', amount: 100, source: 's', date: '2026-12-05', requestedBy: 'w', status: 'approved', receipts: [], history: [], ...o });
  it('members never see finance; requesters see only their own', () => {
    const list = [ex({ id: '1' }), ex({ id: '2', requestedBy: 'x' })];
    expect(F.visibleExpenses(list, m)).toHaveLength(0);
    expect(F.visibleExpenses(list, mk('gr', ['gear_officer']))).toHaveLength(0);
    expect(F.visibleExpenses(list, w).map((e) => e.id)).toEqual(['1']);
    expect(F.visibleExpenses(list, mh)).toHaveLength(2);
    expect(F.visibleBudget([{ id: 'b', period: '2026-12', category: 'الإنتاج', planned: 1 }], w)).toHaveLength(0);
  });
  it('actual counts only approved/paid in the period', () => {
    const rows = F.planVsActual([{ id: 'b', period: '2026-12', category: 'الإنتاج', planned: 1000 }], [ex({}), ex({ status: 'pending', amount: 500 }), ex({ status: 'draft' }), ex({ status: 'paid', amount: 200 }), ex({ date: '2026-11-30', amount: 999 })], '2026-12');
    expect(rows[0]).toMatchObject({ planned: 1000, actual: 300, variance: 700, pct: 30 });
  });
  it('validates amounts and categories', () => {
    expect(F.validateExpense({ title: 'a', amount: -1, category: 'الإنتاج', source: 's' })).toBeTruthy();
    expect(F.validateExpense({ title: 'a', amount: NaN, category: 'الإنتاج', source: 's' })).toBeTruthy();
    expect(F.validateExpense({ title: 'a', amount: 5, category: 'x', source: 's' })).toBeTruthy();
    expect(F.validateExpense({ title: 'a', amount: 5, category: 'الإنتاج', source: 's' })).toBeNull();
  });
});

describe('gear', () => {
  const g = (o: Partial<GearItem> = {}): GearItem => ({ id: 'g', name: 'g', category: '', serial: '', condition: 'ready', location: '', log: [], reservations: [], ...o });
  const gr = mk('gr', ['gear_officer']);
  it('blocks double booking and unavailable gear', () => {
    const r = G.reserve(g(), gr, '2026-12-20T09:00:00Z', '2026-12-20T12:00:00Z');
    expect(() => G.reserve(r, gr, '2026-12-20T11:00:00Z', '2026-12-20T13:00:00Z')).toThrow();
    expect(G.reserve(r, gr, '2026-12-20T12:00:00Z', '2026-12-20T13:00:00Z').reservations).toHaveLength(2);
    expect(() => G.reserve(g({ condition: 'faulty' }), gr, '2026-12-20T09:00:00Z', '2026-12-20T12:00:00Z')).toThrow();
    expect(() => G.reserve(g(), mk('t', ['trainee']), '2026-12-20T09:00:00Z', '2026-12-20T12:00:00Z')).toThrow();
  });
  it('custody checkout/return cycle', () => {
    let x = G.checkout(g(), gr, 'w');
    expect(x.custodianId).toBe('w');
    expect(() => G.checkout(x, gr, 'm')).toThrow();
    x = G.giveBack(x, gr, false, 'كسر');
    expect(x.condition).toBe('faulty');
    expect(() => G.checkout(x, gr, 'w')).toThrow();
    expect(G.markRepaired(x, gr, 'تم').condition).toBe('ready');
    expect(() => G.checkout(g(), w, 'w')).toThrow();
  });
});

describe('archive uploads', () => {
  it('allowlist, size and name checks', () => {
    expect(AR.validateUpload({ name: 'a.png', mime: 'image/png', sizeBytes: 1000 })).toBeNull();
    expect(AR.validateUpload({ name: 'a.exe', mime: 'image/png', sizeBytes: 1000 })).toBeTruthy();
    expect(AR.validateUpload({ name: 'a.svg', mime: 'image/svg+xml', sizeBytes: 1000 })).toBeTruthy();
    expect(AR.validateUpload({ name: '../a.png', mime: 'image/png', sizeBytes: 1000 })).toBeTruthy();
    expect(AR.validateUpload({ name: 'a.png', mime: 'image/png', sizeBytes: 16 * 1024 * 1024 })).toBeTruthy();
    expect(AR.validateUpload({ name: 'a.html', mime: 'text/html', sizeBytes: 10 })).toBeTruthy();
    expect(AR.validateUpload({ name: 'a.png', mime: 'image/png', sizeBytes: 0 })).toBeTruthy();
  });
  it('only archivists/heads may delete', () => {
    const it = { id: 'a', name: '', kind: 'image', folder: '', tags: [], sizeKb: 1, mime: '', versions: [], favoriteBy: [], trashed: false, storage: 'demo-metadata', addedBy: '', addedAt: '' } as never;
    expect(() => AR.trash(it, w)).toThrow();
    expect(AR.trash(it, mk('ar', ['archivist'])).trashed).toBe(true);
  });
});

describe('cms', () => {
  const item = (o: Partial<ContentItem> = {}): ContentItem => ({ id: 'c', type: 'news', title: 't', summary: '', body: '', media: [], images: [], category: 'general', tags: [], pinned: false, breaking: false, relatedEventIds: [], status: 'draft', author: 'w', createdAt: '', updatedAt: '', demoSample: true, revisions: [], ...o });
  const now = new Date('2026-12-17T10:00:00Z');
  it('public visibility: only published or due scheduled; internal fields stripped', () => {
    expect(CN.isPublic(item({ status: 'draft' }), now)).toBe(false);
    expect(CN.isPublic(item({ status: 'approved' }), now)).toBe(false);
    expect(CN.isPublic(item({ status: 'in_review' }), now)).toBe(false);
    expect(CN.isPublic(item({ status: 'unpublished' }), now)).toBe(false);
    expect(CN.isPublic(item({ status: 'published' }), now)).toBe(true);
    expect(CN.isPublic(item({ status: 'scheduled', scheduledAt: '2026-12-18T00:00:00Z' }), now)).toBe(false);
    expect(CN.isPublic(item({ status: 'scheduled', scheduledAt: '2026-12-17T09:00:00Z' }), now)).toBe(true);
    const pub = CN.toPublic(item({ status: 'published', approvalId: 'secret', author: 'u_secret' })) as Record<string, unknown>;
    expect(pub.author).toBeUndefined(); expect(pub.approvalId).toBeUndefined(); expect(pub.revisions).toBeUndefined(); expect(pub.status).toBeUndefined();
  });
  it('writers cannot approve or publish; authors cannot approve their own', () => {
    expect(() => CN.moveContent(item({ status: 'in_review' }), 'approved', w, [])).toThrow();
    expect(() => CN.moveContent(item({ status: 'in_review', author: 'mh' }), 'approved', mh, [])).toThrow(/بنفسك/);
    expect(CN.moveContent(item({ status: 'in_review' }), 'approved', mh, []).status).toBe('approved');
  });
  it('cannot skip review, cannot schedule in the past', () => {
    expect(() => CN.moveContent(item(), 'published', mh, [])).toThrow();
    expect(() => CN.moveContent(item({ status: 'approved' }), 'scheduled', mh, [], { scheduledAt: '2020-01-01T00:00:00Z', now })).toThrow();
    expect(CN.moveContent(item({ status: 'approved' }), 'scheduled', mh, [], { scheduledAt: '2026-12-30T00:00:00Z', now }).status).toBe('scheduled');
  });
  it('a material edit of published content sends it back to review', () => {
    expect(CN.editContent(item({ status: 'published' }), { title: 'جديد' }, w, true).status).toBe('in_review');
    expect(CN.editContent(item({ status: 'published' }), { title: 'جديد' }, w, false).status).toBe('published');
  });
});

describe('reports export', () => {
  it('CSV has BOM, quotes and neutralises formula injection', () => {
    const csv = R.toCSV([['a', '=1+1'], ['x,y', 'q"r'], ['@cmd', '-5']]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain("'=1+1"); expect(csv).toContain('"x,y"'); expect(csv).toContain('"q""r"'); expect(csv).toContain("'@cmd");
  });
  it('excel xml escapes markup', () => {
    expect(R.toExcelXml('s', [['<b>&"']])).toContain('&lt;b&gt;&amp;&quot;');
  });
});

describe('media links', () => {
  it('accepts supported platforms and builds official embeds', () => {
    const y = L.parseMediaLink('https://youtu.be/dQw4w9WgXcQ'); expect(y).toMatchObject({ ok: true, kind: 'youtube_video', embedUrl: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ' });
    expect(L.parseMediaLink('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toMatchObject({ ok: true, kind: 'youtube_short' });
    expect(L.parseMediaLink('https://www.facebook.com/reel/123456789')).toMatchObject({ ok: true, kind: 'facebook_reel' });
    expect(L.parseMediaLink('https://www.facebook.com/page/videos/123')).toMatchObject({ ok: true, kind: 'facebook_video' });
    expect(L.parseMediaLink('https://www.facebook.com/page/posts/123')).toMatchObject({ ok: true, kind: 'facebook_post' });
    expect(L.parseMediaLink('https://drive.google.com/file/d/1AbCdEfGhIjK/view?usp=sharing')).toMatchObject({ ok: true, kind: 'google_drive_file', embeddable: true });
    expect(L.parseMediaLink('https://drive.google.com/drive/folders/1AbCdEfGhIjK')).toMatchObject({ ok: true, kind: 'google_drive_folder', embeddable: true });   // batch 19: shown through Drive's official folder viewer (was link-only)
  });
  it('rejects unsafe or unsupported input', () => {
    for (const bad of ['', 'not a url', 'http://youtube.com/watch?v=dQw4w9WgXcQ', 'javascript:alert(1)', 'https://user:pw@www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/watch?v=short', 'https://www.facebook.com/page/', 'https://drive.google.com/']) {
      expect(L.parseMediaLink(bad).ok, bad).toBe(false);
    }
  });
  it('a look-alike host is never taken for the platform: it is only an external link, shown with its real host and never embedded', () => {
    for (const lookalike of ['https://evil.com/watch?v=dQw4w9WgXcQ', 'https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ', 'https://drive.google.com.evil.com/file/d/1AbCdEfGhIjK/view']) {
      const r = L.parseMediaLink(lookalike);
      expect(r, lookalike).toMatchObject({ ok: true, kind: 'external_link', embeddable: false });
      expect((r as L.ParsedLink).embedUrl).toBeUndefined(); expect((r as L.ParsedLink).label).toContain('.com');
    }
  });
  it('embed allow-list only passes official frame hosts', () => {
    expect(L.isAllowedEmbedUrl('https://www.youtube-nocookie.com/embed/abc')).toBe(true);
    expect(L.isAllowedEmbedUrl('https://evil.com/embed/abc')).toBe(false);
    expect(L.isAllowedEmbedUrl('javascript:alert(1)')).toBe(false);
    expect(L.isAllowedEmbedUrl('https://www.facebook.com/login')).toBe(false);
  });
});

describe('arabic search', () => {
  it('normalises alef/ya/ta marbuta/diacritics/digits', () => {
    expect(normalizeArabic('أَمَانَةُ')).toBe(normalizeArabic('امانه'));
    expect(normalizeArabic('إعلام')).toBe('اعلام');
    expect(normalizeArabic('٢٠٢٦')).toBe('2026');
  });
  it('matches with/without article and ranks title hits first', () => {
    const docs = [{ id: '1', title: 'قواعد التغطية', body: 'نص' }, { id: '2', title: 'أخرى', body: 'تتضمن التغطية الميدانية' }, { id: '3', title: 'لا علاقة', body: 'x' }];
    expect(searchDocs(docs, 'التغطيه').map((d) => d.id)).toEqual(['1', '2']);
    expect(searchDocs(docs, 'تغطية ميدانية').map((d) => d.id)).toEqual(['2']);
    expect(searchDocs(docs, '')).toEqual([]);
  });
});

describe('Facebook page links (source references, never embeds)', () => {
  const urls = [
    'https://www.facebook.com/61593211148892/',
    'https://www.facebook.com/profile.php?id=61593211148892&rdid=x&share_url=y',
    'https://www.facebook.com/people/%D8%AD%D8%B2%D8%A8/61593211148892/',
  ];
  it.each(urls)('page link %s resolves to the same page id and is not embeddable', (u) => {
    const r = parseMediaLink(u);
    expect(r.ok && r.kind).toBe('facebook_page');
    if (r.ok) { expect(r.id).toBe('61593211148892'); expect(r.embeddable).toBe(false); expect(r.embedUrl).toBeUndefined(); expect(r.url).toBe('https://www.facebook.com/profile.php?id=61593211148892'); }
  });
  it('a /share/<token>/ page share is a reference; post/video shares keep their embeds', () => {
    const page = parseMediaLink('https://www.facebook.com/share/154GzHTCdiW/');
    expect(page.ok && page.kind).toBe('facebook_page');
    expect(parseMediaLink('https://www.facebook.com/share/p/AbCdEf123/')).toMatchObject({ ok: true, kind: 'facebook_post', embeddable: true });
    expect(parseMediaLink('https://www.facebook.com/share/r/AbCdEf123/')).toMatchObject({ ok: true, kind: 'facebook_reel' });
  });
  it('other unknown facebook paths are still rejected', () => {
    expect(parseMediaLink('https://www.facebook.com/somepage/').ok).toBe(false);
  });
});
