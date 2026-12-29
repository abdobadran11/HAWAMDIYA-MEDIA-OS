import { afterEach, describe, expect, it } from 'vitest';
import { addComment, createRequest, decide, invalidateForMaterialChange, resubmit, withdraw } from '@/core/approvals';
import { diffApprovals, mapApprovals, type ApprovalOp } from '@/data/approvalSync';
import { emptyDb } from '@/data/empty';
import { publicRemote, setPublicRemote } from '@/data/publicRemote';
import { buildSeed } from '@/data/seed';
import { Store } from '@/data/store';
import { arabicReason, signUpReason } from '@/data/team';

const NOW = new Date('2026-12-27T10:00:00Z'); const db = buildSeed(NOW); const acc = (id: string) => db.accounts.find((a) => a.id === id)!;
const base = createRequest({ kind: 'publish', title: 'خبر', subject: { type: 'content', id: 'c1' }, requestedBy: 'u_cw', now: NOW });

describe('approvals travel as operations, never as documents', () => {
  it('names the operation the person performed', () => {
    const ok = decide(base, acc('u_mh'), 'approve', '', db.accounts); const back = decide(base, acc('u_mh'), 'request_changes', 'عدّل العنوان', db.accounts);
    expect(diffApprovals([], [base])).toEqual([{ op: 'request', localId: base.id, kind: 'publish', title: 'خبر', subjectType: 'content', subjectId: 'c1' }]);
    expect(diffApprovals([base], [ok])).toEqual([{ op: 'decide', id: base.id, decision: 'approve', comment: '' }]);
    expect(diffApprovals([back], [resubmit(back, acc('u_cw'), 'تم')]).map((o) => o.op)).toEqual(['resubmit', 'comment']);
    expect(diffApprovals([ok], [invalidateForMaterialChange(ok, acc('u_cw'), 'نص')]).map((o) => o.op)).toEqual(['void', 'comment']);
    expect(diffApprovals([base], [addComment(base, 'u_cw', 'سؤال')])).toEqual([{ op: 'comment', id: base.id, text: 'سؤال' }]);
    expect(diffApprovals([base], [withdraw(base, acc('u_cw'))])).toEqual([{ op: 'withdraw', id: base.id }]); expect(diffApprovals([base], [base])).toEqual([]);
  });
  it('rebuilds a request from its rows, decisions in the order they were made', () => {
    const r = mapApprovals([{ id: 'x', kind: 'publish', title: 'ط', subject_type: 'content', subject_id: 'c', requested_by: 'u', created_at: 't', version: 2, stages: base.stages, withdrawn: false }],
      [{ id: 12, request_id: 'x', version: 2, stage: 0, decided_by: 'b', decision: 'approve', comment: '', decided_at: 't' }, { id: 9, request_id: 'x', version: 1, stage: 0, decided_by: 'a', decision: 'request_changes', comment: 'c', decided_at: 't' }, { id: 1, request_id: 'other', version: 1, stage: 0 }], [])[0];
    expect(r.decisions.map((d) => d.by)).toEqual(['a', 'b']); expect(r.version).toBe(2);
  });
  it('runs approvals before the documents that depend on them, and undoes the screen when the server refuses', async () => {
    const log: string[] = []; let refuse = false; const start = emptyDb(NOW);
    const s = new Store({ db: { ...start, accounts: db.accounts }, gateway: { load: async () => ({ approvals: [], tasks: [] }), save: async (c) => { if (c.length) log.push('docs'); }, saveApprovals: async (o: ApprovalOp[]) => { if (refuse) throw new Error('refused'); log.push(o[0].op); } } });
    s.setSession({ userId: 'u_cw', pending2fa: null });
    s.commit((d) => ({ ...d, approvals: [base], tasks: [db.tasks[0]] })); await s.flush(); expect(log).toEqual(['request', 'docs']); expect(s.db.approvals).toEqual([]);   // replaced by what the server holds
    refuse = true; s.commit((d) => ({ ...d, approvals: [base] })); await s.flush(); expect(s.syncState).toEqual({ status: 'error', message: 'refused' }); expect(s.db.approvals).toEqual([]);
  });
});

describe('the shared version starts empty and leaves nothing behind', () => {
  it('holds no synthetic person, password, document or figure', () => {
    const e = emptyDb(NOW); for (const [k, v] of Object.entries(e)) if (Array.isArray(v) && k !== 'designThemes') expect(v, k).toEqual([]);
    expect(e.passwords).toEqual({}); expect(e.site.banners).toEqual([]); expect(e.designThemes).toHaveLength(1); expect(JSON.stringify(e)).not.toMatch(/demo\.invalid|تجريبي/);
  });
  it('reset drops the session and the data', () => { const s = new Store({ db, gateway: { load: async () => ({}), save: async () => undefined } }); s.setSession({ userId: 'u_mh', pending2fa: null }); s.reset(emptyDb(NOW)); expect(s.me).toBeNull(); expect(s.db.content).toEqual([]); });
  it('a sign-up stopped by the server settings does not blame the applicant', () => {
    expect(signUpReason({ code: 'email_address_not_authorized', message: 'Email address "x@y.z" cannot be used as it is not authorized' })).toContain('غير متاح الآن');
    expect(signUpReason({ code: 'over_email_send_rate_limit', message: 'email rate limit exceeded' })).toContain('بعد ساعة');
    expect(signUpReason({ code: 'email_address_invalid', message: 'Email address "x" is invalid' })).toContain('البريد'); expect(signUpReason({ message: 'Password should be at least 10 characters' })).toContain('كلمة المرور');
  });
  it('server refusals are explained in Arabic and never shown raw', () => { expect(arabicReason('the account is outside your unit')).toContain('خارج أمانتك'); expect(arabicReason('too many roles')).toBe('اختر 5 أدوار على الأكثر'); expect(arabicReason('Request rate limit reached')).toContain('محاولات كثيرة'); expect(arabicReason('relation "x" broke')).toBe('تعذر تنفيذ الإجراء على الخادم'); });
});

describe('public rows', () => {
  afterEach(() => setPublicRemote(null));
  it('maps only the published columns and tolerates missing ones', () => { setPublicRemote({ content: [{ id: 'a', type: 'news', title: 'خ', author: 'hidden-author', unit: 'hawamdiya' }], calendar: [], episodes: [], units: [{ id: 'abu_nomros', about: 'نبذة', phone: null }], banners: [], site: [] }); expect(publicRemote()!.content[0]).toMatchObject({ id: 'a', media: [], tags: [], demoSample: false }); expect(JSON.stringify(publicRemote())).not.toContain('hidden-author'); });
});
