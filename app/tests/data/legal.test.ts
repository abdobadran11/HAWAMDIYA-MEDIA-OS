import { afterEach, describe, expect, it } from 'vitest';
import { setup } from '../helpers';
import { ROLE_KEYS, ROLE_PERMISSIONS, can, type Permission } from '@/core/roles';
import { acceptanceCount, canConsentTo, consentState, isMaterialLegalEdit, pendingConsents, validateLegal, type Consent, type LegalDoc } from '@/core/legal';
import { buildSeed } from '@/data/seed';
import { NOW } from '../helpers';

/** Give a role `legal.approve` for one test only: no role holds it by default (that is a rule under test below). */
const granted: { role: (typeof ROLE_KEYS)[number]; list: Permission[] }[] = [];
const grantApprove = (role: (typeof ROLE_KEYS)[number]) => { const list = ROLE_PERMISSIONS[role] as Permission[]; list.push('legal.approve'); granted.push({ role, list }); };
afterEach(() => { for (const g of granted.splice(0)) g.list.splice(g.list.lastIndexOf('legal.approve'), 1); });

const draftInput = { kind: 'terms' as const, title: 'شروط تجريبية', summary: 'ملخص', body: 'نص الوثيقة' };

describe('permissions', () => {
  it('everyone reads and consents; only the media head edits; NO role approves by default', () => {
    for (const r of ROLE_KEYS) expect(ROLE_PERMISSIONS[r]).toContain('legal.view');
    expect(ROLE_KEYS.filter((r) => ROLE_PERMISSIONS[r].includes('legal.manage'))).toEqual(['media_head']);
    expect(ROLE_KEYS.filter((r) => ROLE_PERMISSIONS[r].includes('legal.approve'))).toEqual([]);
  });
  it('a suspended or pending account holds none of them', () => {
    expect(can({ id: 'x', status: 'pending', roles: ['media_head'] }, 'legal.manage')).toBe(false);
    expect(can({ id: 'x', status: 'suspended', roles: ['member'] }, 'legal.view')).toBe(false);
  });
});

describe('seed', () => {
  it('ships the six engineering drafts unapproved plus one clearly-demo approved document', () => {
    const docs = buildSeed(NOW).legalDocs;
    expect(docs.filter((d) => !d.demo)).toHaveLength(6);
    expect(docs.filter((d) => !d.demo).every((d) => d.status === 'draft' && d.version === 1 && !d.approvedBy)).toBe(true);
    expect(docs.filter((d) => d.demo).map((d) => d.status)).toEqual(['approved']);
  });
});

describe('actions — drafts', () => {
  it('the media head creates and edits drafts; a member cannot', () => {
    const { act } = setup('u_mh');
    const d = act.legal.save(draftInput);
    expect(d).toMatchObject({ status: 'draft', version: 1 });
    expect(act.legal.save({ ...draftInput, id: d.id, body: 'نص مختلف' })).toMatchObject({ version: 2, status: 'draft' });
    const m = setup('u_cw'); expect(() => m.act.legal.save(draftInput)).toThrow();
  });
  it('rejects markup, empty or oversized text, and the demo kind', () => {
    const { act } = setup('u_mh');
    expect(() => act.legal.save({ ...draftInput, body: '<script>x</script>' })).toThrow(/HTML/);
    expect(() => act.legal.save({ ...draftInput, title: ' ' })).toThrow(/عنوان/);
    expect(() => act.legal.save({ ...draftInput, body: 'x'.repeat(20001) })).toThrow(/أطول/);
    expect(() => act.legal.save({ ...draftInput, kind: 'demo' })).toThrow(/نوع/);
    expect(() => act.legal.save({ ...draftInput, id: 'legal_demo' })).toThrow(/للعرض فقط/);
  });
  it('an edit that changes nothing does not raise the version', () => {
    const { act } = setup('u_mh'); const d = act.legal.save(draftInput);
    expect(act.legal.save({ ...draftInput, id: d.id }).version).toBe(1);
  });
});

describe('actions — approval is not available by default', () => {
  it('nobody can approve a submitted draft, not even the secretary general', () => {
    const { act, store, login } = setup('u_mh'); const d = act.legal.save(draftInput); act.legal.submit(d.id);
    for (const who of ['u_sg', 'u_sb', 'u_mh']) { login(who); expect(() => act.legal.decide(d.id, true), who).toThrow(); }
    expect(store.db.legalDocs.find((x) => x.id === d.id)?.status).toBe('in_review');
  });
  it('once the owner grants the permission: approval works, but never by the submitter, and a return needs a reason', () => {
    grantApprove('secretary_general'); grantApprove('media_head');
    const { act, store, login } = setup('u_mh'); const d = act.legal.save(draftInput); act.legal.submit(d.id);
    expect(() => act.legal.decide(d.id, true)).toThrow(/رفعتَها بنفسك/);
    login('u_sg');
    expect(() => act.legal.decide(d.id, false)).toThrow(/سبب الإرجاع/);
    act.legal.decide(d.id, true);
    expect(store.db.legalDocs.find((x) => x.id === d.id)).toMatchObject({ status: 'approved', approvedBy: 'u_sg' });
  });
  it('a material edit of an approved document returns it to draft with a new version and voids earlier consents', () => {
    grantApprove('secretary_general');
    const { act, store, login } = setup('u_mh'); const d = act.legal.save(draftInput); act.legal.submit(d.id);
    login('u_sg'); act.legal.decide(d.id, true);
    login('u_cw'); act.legal.consent(d.id);
    expect(consentState(store.db.consents, 'u_cw', store.db.legalDocs.find((x) => x.id === d.id)!)).toBe('accepted');
    login('u_mh');
    const v2 = act.legal.save({ ...draftInput, id: d.id, body: 'نص معدّل جوهريًا' });
    expect(v2).toMatchObject({ version: 2, status: 'draft' }); expect(v2.approvedBy).toBeUndefined();
    expect(consentState(store.db.consents, 'u_cw', v2)).toBe('none');
    login('u_cw'); expect(() => act.legal.consent(d.id)).toThrow(/غير معتمدة/);
    expect(store.db.consents).toHaveLength(1);    // the earlier entry is kept (append-only)
  });
});

describe('actions — consent', () => {
  it('cannot consent to a draft; can to the demo document; once per version; withdrawal is a new entry', () => {
    const { act, store } = setup('u_cw');
    expect(() => act.legal.consent('legal_terms')).toThrow(/غير معتمدة/);
    act.legal.consent('legal_demo');
    expect(() => act.legal.consent('legal_demo')).toThrow(/سبق/);
    act.legal.consent('legal_demo', 'withdrawn');
    expect(() => act.legal.consent('legal_demo', 'withdrawn')).toThrow(/لا توجد موافقة/);
    expect(store.db.consents.map((c) => c.kind)).toEqual(['accepted', 'withdrawn']);
    expect(store.db.consents.every((c) => c.userId === 'u_cw')).toBe(true);
    act.legal.consent('legal_demo');   // may accept again after withdrawing
    expect(consentState(store.db.consents, 'u_cw', store.db.legalDocs.find((x) => x.id === 'legal_demo')!)).toBe('accepted');
  });
  it('consent is always the caller’s own: there is no way to pass another user id', () => {
    const { act, store } = setup('u_tr');
    act.legal.consent('legal_demo');
    expect(store.db.consents[0].userId).toBe('u_tr');
    expect(act.legal.consent.length).toBeLessThanOrEqual(2);
  });
  it('a pending account cannot consent', () => {
    const { act, store } = setup('u_tr');
    store.setSession({ userId: null, pending2fa: null });
    expect(() => act.legal.consent('legal_demo')).toThrow();
  });
});

describe('core rules', () => {
  const doc = (o: Partial<LegalDoc> = {}): LegalDoc => ({ id: 'd', kind: 'terms', title: 't', summary: '', body: 'b', version: 2, status: 'approved', updatedAt: '', revisions: [], ...o });
  const c = (userId: string, version: number, kind: Consent['kind'], n: number): Consent => ({ id: `c${n}`, userId, docId: 'd', version, kind, at: `2026-12-0${n}` });
  it('only the latest entry for the CURRENT version decides', () => {
    const cs = [c('a', 1, 'accepted', 1), c('a', 2, 'accepted', 2), c('a', 2, 'withdrawn', 3), c('b', 1, 'accepted', 4)];
    expect(consentState(cs, 'a', doc())).toBe('withdrawn'); expect(consentState(cs, 'b', doc())).toBe('none'); expect(consentState(cs, 'zz', doc())).toBe('none');
  });
  it('drafts create no obligation; approved documents not yet accepted do', () => {
    const docs = [doc({ id: 'x', status: 'draft' }), doc({ id: 'y' }), doc({ id: 'z', status: 'retired' })];
    expect(pendingConsents(docs, [], 'a').map((d) => d.id)).toEqual(['y']);
    expect(canConsentTo(docs[0])).toBe(false); expect(canConsentTo(docs[1])).toBe(true); expect(canConsentTo(docs[2])).toBe(false);
  });
  it('aggregated acceptance and material-edit detection', () => {
    expect(acceptanceCount([c('a', 2, 'accepted', 1)], doc(), ['a', 'b'])).toEqual({ accepted: 1, of: 2 });
    expect(isMaterialLegalEdit(doc(), doc())).toBe(false); expect(isMaterialLegalEdit(doc(), doc({ body: 'other' }))).toBe(true);
    expect(validateLegal({ title: 'a', summary: '', body: 'b' })).toBeNull();
  });
});
