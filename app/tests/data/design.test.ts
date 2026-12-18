import { afterEach, describe, expect, it } from 'vitest';
import { setup } from '../helpers';
import { ROLE_KEYS, ROLE_PERMISSIONS, can, type Permission } from '@/core/roles';
import { DEFAULT_IDENTITY, DEFAULT_THEME_ID, DEFAULT_TOKENS, ORDINARY_IDENTITY_FIELDS, OFFICIAL_FIELDS, officialChanges, resolveActive, type DesignTokens, type Identity } from '@/core/design';
import { publicIdentity } from '@/data/selectors';
import type { DB } from '@/data/db';

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const tokens = (over: (t: DesignTokens) => void = () => {}): DesignTokens => { const t = clone(DEFAULT_TOKENS); t.dark.accent = '#F2C94C'; over(t); return t; };
const input = (name = 'هوية اختبار', over?: (t: DesignTokens) => void, identity: Identity = DEFAULT_IDENTITY) => ({ name, tokens: tokens(over), identity });
/** Everything except the design collections: activation must never touch any of it. */
const otherData = (db: DB) => { const { designThemes: _a, designState: _b, audit: _c, ...rest } = db; void _a; void _b; void _c; return JSON.stringify(rest); };

describe('permissions (owner decision 2026-12-18)', () => {
  it('manage: media head, deputy, designer · approve: media head and deputy only · view adds the secretary general and the branch secretary', () => {
    const has = (p: Permission) => ROLE_KEYS.filter((r) => ROLE_PERMISSIONS[r].includes(p)).sort();
    expect(has('design.manage')).toEqual(['deputy_media_head', 'designer', 'media_head']);
    expect(has('design.approve')).toEqual(['deputy_media_head', 'media_head']);
    expect(has('design.view')).toEqual(['deputy_media_head', 'designer', 'media_head', 'secretary_branch', 'secretary_general']);
  });
  it('the designer prepares and submits but holds no approval; leadership only views', () => {
    expect(ROLE_PERMISSIONS.designer).toContain('design.manage'); expect(ROLE_PERMISSIONS.designer).not.toContain('design.approve');
    for (const r of ['secretary_general', 'secretary_branch'] as const) { expect(ROLE_PERMISSIONS[r]).toContain('design.view'); expect(ROLE_PERMISSIONS[r]).not.toContain('design.manage'); expect(ROLE_PERMISSIONS[r]).not.toContain('design.approve'); }
  });
  it('the extra institutional approval is held by the Secretary General alone, and grants no right to create, edit, approve the design or activate', () => {
    expect(ROLE_KEYS.filter((r) => ROLE_PERMISSIONS[r].includes('design.approve_official'))).toEqual(['secretary_general']);
    for (const p of ['design.manage', 'design.approve'] as const) expect(ROLE_PERMISSIONS.secretary_general).not.toContain(p);
    const sg = setup('u_sg');
    expect(() => sg.act.design.save(input())).toThrow(); expect(() => sg.act.design.fork('dsn_demo_green')).toThrow();
    expect(() => sg.act.design.activate('dsn_demo_green')).toThrow(); expect(() => sg.act.design.decide('dsn_demo_royal', true)).toThrow();
    expect(() => sg.act.design.restore(DEFAULT_THEME_ID, 'سبب')).toThrow(); expect(() => sg.act.design.retire('dsn_demo_green')).toThrow();
  });
  it('a suspended account holds none', () => { expect(can({ id: 'x', status: 'suspended', roles: ['media_head'] }, 'design.view')).toBe(false); });
  it('a member and the leadership cannot draft, approve, activate or restore; the designer cannot approve, activate or restore', () => {
    for (const who of ['u_cw', 'u_sg', 'u_sb']) {
      const m = setup(who); expect(() => m.act.design.save(input()), who).toThrow(); expect(() => m.act.design.decide('dsn_demo_royal', true), who).toThrow();
      expect(() => m.act.design.activate('dsn_demo_green'), who).toThrow(); expect(() => m.act.design.restore(DEFAULT_THEME_ID, 'سبب الاختبار'), who).toThrow(); expect(() => m.act.design.retire('dsn_demo_green'), who).toThrow();
      expect(() => m.act.design.approveOfficial('dsn_demo_green'), who).toThrow();
    }
    const s = setup('u_ds');
    expect(() => s.act.design.decide('dsn_demo_royal', true)).toThrow(); expect(() => s.act.design.activate('dsn_demo_green')).toThrow();
    expect(() => s.act.design.restore(DEFAULT_THEME_ID, 'سبب الاختبار')).toThrow(); expect(() => s.act.design.retire('dsn_demo_green')).toThrow();
    expect(setup('u_ds').store.db.designState.activeId).toBe(DEFAULT_THEME_ID);
  });
  it('the leadership can read the design screen data (view) but every write is refused', () => {
    const { act, store } = setup('u_sg');
    expect(can(store.me, 'design.view')).toBe(true);
    expect(() => act.design.fork('dsn_demo_green')).toThrow();
  });
});

describe('seed', () => {
  it('ships the default (active, built-in), one approved sample and one in review', () => {
    const { store } = setup('u_mh');
    expect(store.db.designState).toEqual({ activeId: DEFAULT_THEME_ID, history: [] });
    expect(store.db.designThemes.map((t) => [t.id, t.status])).toEqual([[DEFAULT_THEME_ID, 'approved'], ['dsn_demo_green', 'approved'], ['dsn_demo_royal', 'in_review']]);
    expect(store.db.designThemes[0]!.builtin).toBe(true);
  });
});

describe('drafting', () => {
  it('a designer saves a draft; it stays a draft; unknown fields and bad colours never get stored', () => {
    const { act, store } = setup('u_ds');
    const t = act.design.save(input());
    expect(t).toMatchObject({ status: 'draft', rev: 1, createdBy: 'u_ds' });
    expect(store.db.designThemes.find((x) => x.id === t.id)).toBeTruthy();
    const n = store.db.designThemes.length;
    expect(() => act.design.save(input('س', (x) => { x.dark.paper = 'url(x)'; }))).toThrow();
    expect(() => act.design.save(input('س', (x) => { (x as unknown as Record<string, unknown>).evil = 1; }))).toThrow();
    expect(() => act.design.save(input('<b>x</b>'))).toThrow();
    expect(() => act.design.save({ ...input(), identity: { ...DEFAULT_IDENTITY, orgName: '<script>1</script>' } })).toThrow();
    expect(() => act.design.save({ ...input(), identity: { ...DEFAULT_IDENTITY, logo: 'https://evil.example/x.png' as never } })).toThrow();
    expect(store.db.designThemes).toHaveLength(n);
  });
  it('a draft is edited in place; anything else is not (changes to an approved one go through a new revision)', () => {
    const { act, store } = setup('u_ds');
    const t = act.design.save(input());
    const e = act.design.save({ ...input('اسم جديد'), id: t.id });
    expect(e.id).toBe(t.id); expect(store.db.designThemes.filter((x) => x.id === t.id)).toHaveLength(1); expect(e.name).toBe('اسم جديد');
    expect(() => act.design.save({ ...input(), id: 'dsn_demo_green' })).toThrow(/المسودة/);
    expect(() => act.design.save({ ...input(), id: DEFAULT_THEME_ID })).toThrow();
    expect(() => act.design.save({ ...input(), id: 'dsn_demo_royal' })).toThrow();
  });
  it('contrast failures can be saved as a rough draft but not submitted', () => {
    const { act } = setup('u_ds');
    const t = act.design.save(input('ضعيفة التباين', (x) => { x.dark.ink = '#0A0F35'; }));
    expect(() => act.design.submit(t.id)).toThrow(/4\.5/);
    expect(act.design.save({ ...input('أُصلحت'), id: t.id }).status).toBe('draft');
    act.design.submit(t.id);
  });
});

describe('approval: never by the author, never of an unreadable theme', () => {
  it('submit → approve by someone else → activate; each step is audited', () => {
    const s = setup('u_ds');
    const t = s.act.design.save(input()); s.act.design.submit(t.id);
    expect(s.store.db.designThemes.find((x) => x.id === t.id)).toMatchObject({ status: 'in_review', submittedBy: 'u_ds' });
    s.login('u_mh');
    s.act.design.decide(t.id, true);
    expect(s.store.db.designThemes.find((x) => x.id === t.id)).toMatchObject({ status: 'approved', approvedBy: 'u_mh' });
    s.act.design.activate(t.id);
    expect(s.store.db.designState.activeId).toBe(t.id);
    const actions = s.store.db.audit.filter((a) => a.entity === 'design').map((a) => a.action);
    expect(actions).toEqual(['design_save', 'design_submit', 'design_approve', 'design_activate']);
  });
  it('the media head cannot approve a theme they drafted or submitted themselves — but the deputy can', () => {
    const { act } = setup('u_mh');
    const t = act.design.save(input()); act.design.submit(t.id);
    expect(() => act.design.decide(t.id, true)).toThrow(/بنفسك/);
  });
  it('returning needs a reason and sends it back to draft with approval cleared', () => {
    const { act, store } = setup('u_mh');
    expect(() => act.design.decide('dsn_demo_royal', false)).toThrow(/سبب/);
    act.design.decide('dsn_demo_royal', false, 'الألوان غير مناسبة');
    expect(store.db.designThemes.find((x) => x.id === 'dsn_demo_royal')).toMatchObject({ status: 'draft', approvedBy: undefined });
  });
  it('only an in-review theme can be decided', () => {
    const { act } = setup('u_mh');
    expect(() => act.design.decide('dsn_demo_green', true)).toThrow(); expect(() => act.design.decide(DEFAULT_THEME_ID, true)).toThrow();
  });
  it('a tampered in-review theme with unreadable text is not approvable', () => {
    const { act, store } = setup('u_mh');
    const r = store.db.designThemes.find((x) => x.id === 'dsn_demo_royal')!; r.tokens.dark.ink = '#0A1030';
    expect(() => act.design.decide('dsn_demo_royal', true)).toThrow(/4\.5/);
  });
});

describe('activation and restore', () => {
  it('activating changes only the design state: tasks, content, accounts, site and legal are byte-identical', () => {
    const { act, store } = setup('u_mh');
    const before = otherData(store.db);
    act.design.activate('dsn_demo_green');
    expect(otherData(store.db)).toBe(before);
    expect(store.db.designState.activeId).toBe('dsn_demo_green');
    expect(resolveActive(store.db.designThemes, store.db.designState).tokens.dark.paper).toBe('#06241C');
  });
  it('only approved themes activate; the live one cannot be re-activated', () => {
    const { act } = setup('u_mh');
    expect(() => act.design.activate('dsn_demo_royal')).toThrow(/معتمدة/);
    expect(() => act.design.activate('nope')).toThrow();
    act.design.activate('dsn_demo_green');
    expect(() => act.design.activate('dsn_demo_green')).toThrow(/بالفعل/);
  });
  it('restore goes back to a revision that was live (or the default), and refuses one that never was', () => {
    const s = setup('u_ds');
    const t = s.act.design.save(input('هوية ثانية')); s.act.design.submit(t.id); s.login('u_mh'); s.act.design.decide(t.id, true);
    const { act, store } = s;
    act.design.activate('dsn_demo_green');
    expect(() => act.design.restore(t.id, 'سبب الاختبار')).toThrow(/سابقًا/);
    act.design.activate(t.id);
    act.design.restore('dsn_demo_green', 'سبب الاختبار');
    expect(store.db.designState.activeId).toBe('dsn_demo_green');
    act.design.restore(DEFAULT_THEME_ID, 'سبب الاختبار');
    expect(store.db.designState.activeId).toBe(DEFAULT_THEME_ID);
    expect(store.db.designState.history.map((h) => h.kind)).toEqual(['activate', 'activate', 'restore', 'reset']);
    expect(resolveActive(store.db.designThemes, store.db.designState).tokens).toEqual(DEFAULT_TOKENS);
  });
  it('a new revision of an approved theme never alters the approved one, which stays restorable', () => {
    const { act, store } = setup('u_mh');
    act.design.activate('dsn_demo_green');
    const approvedBefore = JSON.stringify(store.db.designThemes.find((x) => x.id === 'dsn_demo_green'));
    const f = act.design.fork('dsn_demo_green');
    expect(f).toMatchObject({ status: 'draft', rev: 2, parentId: 'dsn_demo_green' });
    act.design.save({ id: f.id, name: f.name, tokens: tokens((x) => { x.brand.gold = '#E0B23C'; }), identity: f.identity, notes: '' });
    expect(JSON.stringify(store.db.designThemes.find((x) => x.id === 'dsn_demo_green'))).toBe(approvedBefore);
    expect(resolveActive(store.db.designThemes, store.db.designState).tokens.brand.gold).toBe(DEFAULT_TOKENS.brand.gold); // the live look did not change
    expect(resolveActive(store.db.designThemes, store.db.designState).tokens.dark.paper).toBe('#06241C');
  });
  it('the whole lineage keeps counting revisions', () => {
    const { act } = setup('u_mh');
    const a = act.design.fork('dsn_demo_green'); const b = act.design.fork('dsn_demo_green');
    expect([a.rev, b.rev]).toEqual([2, 3]);
  });
});

describe('retire', () => {
  it('the default and the live theme cannot be retired; a retired one cannot return', () => {
    const { act } = setup('u_mh');
    expect(() => act.design.retire(DEFAULT_THEME_ID)).toThrow(/الأصلية/);
    act.design.activate('dsn_demo_green');
    expect(() => act.design.retire('dsn_demo_green')).toThrow(/مفعّلة/);
    act.design.restore(DEFAULT_THEME_ID, 'سبب الاختبار');
    act.design.retire('dsn_demo_green');
    expect(() => act.design.activate('dsn_demo_green')).toThrow(); expect(() => act.design.restore('dsn_demo_green', 'سبب الاختبار')).toThrow();
    expect(() => act.design.fork('dsn_demo_green')).toThrow();
  });
});

describe('public identity', () => {
  it('follows the active approved theme and exposes only whitelisted fields', () => {
    const { act, store } = setup('u_mh');
    expect(Object.keys(publicIdentity(store.db)).sort()).toEqual(['logoAlt', 'logoPath', 'orgName', 'tagline', 'unitName']);
    expect(publicIdentity(store.db).tagline).toBe(DEFAULT_IDENTITY.tagline);
    act.design.activate('dsn_demo_green');
    expect(publicIdentity(store.db).unitName).toBe('الإعلام الرقمي (نموذج)');
  });
  it('a draft or in-review identity is never shown, even if someone points the state at it', () => {
    const { store } = setup('u_mh');
    store.db.designState.activeId = 'dsn_demo_royal';
    expect(publicIdentity(store.db).tagline).toBe(DEFAULT_IDENTITY.tagline);
    store.db.designState.activeId = 'ghost';
    expect(publicIdentity(store.db).orgName).toBe(DEFAULT_IDENTITY.orgName);
  });
});


describe('approval: nobody who took part may approve, however many roles they hold', () => {
  const draftBy = (who: string) => { const s = setup(who); const t = s.act.design.save(input(`هوية ${who}`)); return { s, t }; };
  it('the deputy approves a theme the designer submitted, and one the media head submitted', () => {
    const { s, t } = draftBy('u_ds'); s.act.design.submit(t.id); s.login('u_dp'); s.act.design.decide(t.id, true);
    expect(s.store.db.designThemes.find((x) => x.id === t.id)).toMatchObject({ status: 'approved', approvedBy: 'u_dp' });
    const m = draftBy('u_mh'); m.s.act.design.submit(m.t.id); m.s.login('u_dp'); m.s.act.design.decide(m.t.id, true);
    expect(m.s.store.db.designThemes.find((x) => x.id === m.t.id)?.status).toBe('approved');
  });
  it('the deputy cannot approve a theme the deputy created, edited or submitted', () => {
    const { s, t } = draftBy('u_dp'); s.act.design.submit(t.id);
    expect(() => s.act.design.decide(t.id, true)).toThrow(/بنفسك/);
    // edits count too: the designer prepares it, the deputy touches it, then the deputy may not approve
    const d = draftBy('u_ds'); d.s.login('u_dp'); d.s.act.design.save({ ...input('عدّلها النائب'), id: d.t.id }); d.s.act.design.submit(d.t.id);
    expect(() => d.s.act.design.decide(d.t.id, true)).toThrow(/بنفسك/);
    d.s.login('u_mh'); d.s.act.design.decide(d.t.id, true); // someone who took no part can
  });
  it('a person holding several roles (designer + deputy + media head) cannot approve their own work', () => {
    const s = setup('u_ds');
    const acc = s.store.db.accounts.find((a) => a.id === 'u_ds')!; acc.roles.push('deputy_media_head', 'media_head');
    expect(can(s.store.me, 'design.approve')).toBe(true); // the roles really do add up
    const t = s.act.design.save(input('هوية متعددة الأدوار')); s.act.design.submit(t.id);
    expect(() => s.act.design.decide(t.id, true)).toThrow(/بنفسك/);
    expect(s.store.db.designThemes.find((x) => x.id === t.id)?.status).toBe('in_review');
  });
  it('a new revision (fork) belongs to whoever forked it: the author of the parent is not barred, the forker is', () => {
    const s = setup('u_dp'); const f = s.act.design.fork('dsn_demo_green'); s.act.design.submit(f.id);
    expect(() => s.act.design.decide(f.id, true)).toThrow(/بنفسك/);
    s.login('u_ds'); expect(() => s.act.design.decide(f.id, true)).toThrow(); // the designer has no approval permission anyway
    s.login('u_mh'); s.act.design.decide(f.id, true);
  });
  it('contributors only grow and survive a return to draft', () => {
    const { s, t } = draftBy('u_ds'); s.act.design.submit(t.id); s.login('u_dp'); s.act.design.decide(t.id, false, 'عدّل الألوان');
    s.act.design.save({ ...input('بعد الإرجاع'), id: t.id }); // the approver edited it: now a contributor
    s.act.design.submit(t.id);
    expect(() => s.act.design.decide(t.id, true)).toThrow(/بنفسك/);
  });
});

describe('the OFFICIAL identity needs an extra institutional approval', () => {
  /** gives one role the extra permission for a single test only: no role holds it by default (a rule under test above) */
  const granted: Permission[][] = [];
  afterEach(() => { for (const l of granted.splice(0)) l.splice(l.lastIndexOf('design.approve_official'), 1); });
  const grantOfficial = (role: (typeof ROLE_KEYS)[number]) => { const l = ROLE_PERMISSIONS[role] as Permission[]; if (l.includes('design.approve_official')) return; l.push('design.approve_official'); granted.push(l); };
  const officialDraft = (over: (t: DesignTokens) => void = (t) => { t.brand.gold = '#E0B23C'; }, identity: Identity = DEFAULT_IDENTITY) => {
    const s = setup('u_ds'); const t = s.act.design.save(input('هوية رسمية مقترحة', over, identity)); s.act.design.submit(t.id); return { s, t };
  };

  it('classification: the logo, organisation name, tagline and the two party colours are official; fonts, radius, unit name and login texts are not', () => {
    const base = { tokens: clone(DEFAULT_TOKENS), identity: clone(DEFAULT_IDENTITY) };
    expect(officialChanges(base.tokens, base.identity)).toEqual([]);
    expect(officialChanges(tokens(), DEFAULT_IDENTITY)).toEqual([]); // an accent colour is ordinary design
    expect(officialChanges(tokens((t) => { t.font = 'serif'; t.radius = 'lg'; t.dark.paper = '#0A1030'; }), { ...DEFAULT_IDENTITY, unitName: 'وحدة', loginHeadline: 'أهلًا', loginSubtitle: 'نص' })).toEqual([]);
    expect(officialChanges(tokens((t) => { t.brand.gold = '#e0b23c'; }), DEFAULT_IDENTITY)).toEqual(['brand.gold']);
    expect(officialChanges(tokens((t) => { t.brand.red = '#B3261E'; }), DEFAULT_IDENTITY)).toEqual(['brand.red']);
    expect(officialChanges(DEFAULT_TOKENS, { ...DEFAULT_IDENTITY, orgName: 'اسم آخر' })).toEqual(['identity.orgName']);
    expect(officialChanges(DEFAULT_TOKENS, { ...DEFAULT_IDENTITY, tagline: 'وصف آخر' })).toEqual(['identity.tagline']);
    expect(officialChanges(DEFAULT_TOKENS, { ...DEFAULT_IDENTITY, logo: 'cover' })).toEqual(['identity.logo']);
    // measured against the ORIGINAL (not a parent), so small steps cannot drift away from it
    expect(officialChanges(tokens((t) => { t.brand.gold = '#D4AF38'; }), DEFAULT_IDENTITY)).toEqual(['brand.gold']);
  });

  it('design approval alone does NOT make an official change live: activation and restore are refused until the extra approval', () => {
    const { s, t } = officialDraft(); s.login('u_dp'); s.act.design.decide(t.id, true);
    expect(s.store.db.designThemes.find((x) => x.id === t.id)?.status).toBe('approved');
    expect(() => s.act.design.activate(t.id)).toThrow(/اعتماد مؤسسي/);
    expect(() => s.act.design.restore(t.id, 'سبب الاختبار')).toThrow();
    expect(s.store.db.designState.activeId).toBe(DEFAULT_THEME_ID);
    s.login('u_mh'); expect(() => s.act.design.activate(t.id)).toThrow(/اعتماد مؤسسي/); // however senior the approver
  });
  it('the shipped official-change sample cannot be activated in Preview: nobody holds the extra permission', () => {
    const { act, store } = setup('u_mh'); act.design.decide('dsn_demo_royal', true);
    expect(() => act.design.activate('dsn_demo_royal')).toThrow(/اعتماد مؤسسي/);
    expect(() => act.design.approveOfficial('dsn_demo_royal')).toThrow();
    expect(store.db.designState.activeId).toBe(DEFAULT_THEME_ID);
  });
  it('holding design.approve (media head, deputy) never grants the extra approval', () => {
    const { s, t } = officialDraft(); s.login('u_dp'); s.act.design.decide(t.id, true);
    for (const who of ['u_mh', 'u_dp', 'u_ds']) { s.login(who); expect(() => s.act.design.approveOfficial(t.id), who).toThrow(); }
  });
  it('the Secretary General (independent of the design) gives the extra approval; then the design approver can activate; actor and time are recorded', () => {
    
    const { s, t } = officialDraft(); s.login('u_dp'); s.act.design.decide(t.id, true);
    s.login('u_sg'); s.act.design.approveOfficial(t.id, 'موافقة مؤسسية');
    const rec = s.store.db.designThemes.find((x) => x.id === t.id)!;
    expect(rec).toMatchObject({ officialApprovedBy: 'u_sg', approvedBy: 'u_dp' }); expect(rec.officialApprovedAt).toBeTruthy();
    expect(rec.revisions.map((r) => r.note).some((n) => n.startsWith('اعتماد مؤسسي') && n.includes('لون الهوية الأساسي'))).toBe(true);
    expect(s.store.db.audit.some((a) => a.action === 'design_approve_official' && a.actor === 'u_sg' && a.entityId === t.id)).toBe(true);
    s.login('u_dp'); s.act.design.activate(t.id);
    expect(s.store.db.designState.activeId).toBe(t.id);
    expect(resolveActive(s.store.db.designThemes, s.store.db.designState).tokens.brand.gold).toBe('#E0B23C');
  });
  it('the extra approver must be independent: not the creator, an editor, the submitter or the design approver', () => {
    grantOfficial('designer'); grantOfficial('deputy_media_head'); grantOfficial('media_head'); 
    const { s, t } = officialDraft(); s.login('u_dp'); s.act.design.decide(t.id, true);
    s.login('u_ds'); expect(() => s.act.design.approveOfficial(t.id)).toThrow(/شارك/);   // creator and submitter
    s.login('u_dp'); expect(() => s.act.design.approveOfficial(t.id)).toThrow(/شارك/);   // the design approver
    s.login('u_mh'); s.act.design.approveOfficial(t.id);                                  // took no part
    expect(s.store.db.designThemes.find((x) => x.id === t.id)?.officialApprovedBy).toBe('u_mh');
    expect(() => s.act.design.approveOfficial(t.id)).toThrow(/سبق/);
  });
  it('a person holding every role still cannot give the extra approval to their own work', () => {
    grantOfficial('designer'); grantOfficial('deputy_media_head');
    const { s, t } = officialDraft(); const acc = s.store.db.accounts.find((a) => a.id === 'u_ds')!; acc.roles.push('deputy_media_head');
    s.login('u_mh'); s.act.design.decide(t.id, true); s.login('u_ds');
    expect(() => s.act.design.approveOfficial(t.id)).toThrow(/شارك/);
  });
  it('the extra approval is for approved official changes only', () => {
    
    const s = setup('u_sg');
    expect(() => s.act.design.approveOfficial('dsn_demo_green')).toThrow(/لا تغيير/);        // an ordinary change
    expect(() => s.act.design.approveOfficial('dsn_demo_royal')).toThrow(/بعد الاعتماد/);   // not yet approved
    expect(() => s.act.design.approveOfficial(DEFAULT_THEME_ID)).toThrow();
  });
  it('a new revision of an approved official theme starts again with no approvals', () => {
    
    const { s, t } = officialDraft(); s.login('u_dp'); s.act.design.decide(t.id, true); s.login('u_sg'); s.act.design.approveOfficial(t.id);
    s.login('u_dp'); const f = s.act.design.fork(t.id);
    expect(f.status).toBe('draft'); expect(f.officialApprovedBy).toBeUndefined(); expect(f.approvedBy).toBeUndefined();
    s.act.design.submit(f.id); s.login('u_mh'); s.act.design.decide(f.id, true);
    expect(() => s.act.design.activate(f.id)).toThrow(/اعتماد مؤسسي/);
  });
  it('restoring the ORIGINAL identity is always allowed and never needs the extra approval; restoring an official revision does', () => {
    
    const { s, t } = officialDraft(); s.login('u_dp'); s.act.design.decide(t.id, true); s.login('u_sg'); s.act.design.approveOfficial(t.id); s.login('u_dp'); s.act.design.activate(t.id);
    s.act.design.restore(DEFAULT_THEME_ID, 'سبب الاختبار');
    expect(s.store.db.designState.activeId).toBe(DEFAULT_THEME_ID);
    s.act.design.restore(t.id, 'سبب الاختبار'); expect(s.store.db.designState.activeId).toBe(t.id); // it was approved with the extra approval
    // tamper: strip the extra approval from the stored record, then try to restore through the original
    s.act.design.restore(DEFAULT_THEME_ID, 'سبب الاختبار');
    const rec = s.store.db.designThemes.find((x) => x.id === t.id)!; rec.officialApprovedBy = undefined;
    expect(() => s.act.design.restore(t.id, 'سبب الاختبار')).toThrow(/اعتماد مؤسسي/);
  });
  it('restore cannot be used to reach a theme that was never live, official or not', () => {
    const { s, t } = officialDraft(); s.login('u_dp'); s.act.design.decide(t.id, true);
    expect(() => s.act.design.restore(t.id, 'سبب الاختبار')).toThrow();
  });
  it('an official theme that is live in a tampered snapshot (no extra approval) is not rendered: the original shows', () => {
    const { s, t } = officialDraft(); s.login('u_dp'); s.act.design.decide(t.id, true);
    s.store.db.designState.activeId = t.id; // someone edits the stored state by hand
    const a = resolveActive(s.store.db.designThemes, s.store.db.designState);
    expect(a).toMatchObject({ themeId: DEFAULT_THEME_ID, fellBack: true }); expect(a.tokens).toEqual(DEFAULT_TOKENS);
    expect(publicIdentity(s.store.db).orgName).toBe(DEFAULT_IDENTITY.orgName);
  });
  it('a name or logo change is official too', () => {
    const a = officialDraft(() => {}, { ...DEFAULT_IDENTITY, orgName: 'اسم جديد' }); a.s.login('u_dp'); a.s.act.design.decide(a.t.id, true);
    expect(() => a.s.act.design.activate(a.t.id)).toThrow(/الاسم|اسم الجهة/);
    const b = officialDraft(() => {}, { ...DEFAULT_IDENTITY, logo: 'cover' }); b.s.login('u_dp'); b.s.act.design.decide(b.t.id, true);
    expect(() => b.s.act.design.activate(b.t.id)).toThrow(/الشعار/);
  });
  it('an ordinary change (colours, font) needs only the normal approval', () => {
    const s = setup('u_ds'); const t = s.act.design.save(input('عادية', (x) => { x.font = 'serif'; x.dark.paper = '#0A1030'; })); s.act.design.submit(t.id);
    s.login('u_dp'); s.act.design.decide(t.id, true); s.act.design.activate(t.id);
    expect(s.store.db.designState.activeId).toBe(t.id);
  });
});

afterEach(() => { localStorage.clear(); });

describe('the official approval cycle (owner decision, batch 12)', () => {
  const cycle = () => {
    const s = setup('u_ds'); const t = s.act.design.save(input('دورة رسمية', (x) => { x.brand.gold = '#E0B23C'; })); s.act.design.submit(t.id);
    return { s, t };
  };
  it('prepare → submit → technical approval (someone who took no part) → institutional approval (Secretary General) → activation (media head or deputy) → all audited', () => {
    const { s, t } = cycle();
    s.login('u_dp'); s.act.design.decide(t.id, true);
    expect(() => s.act.design.activate(t.id)).toThrow(/اعتماد مؤسسي/);
    s.login('u_sg'); expect(() => s.act.design.activate(t.id)).toThrow(); s.act.design.approveOfficial(t.id, 'موافقة');
    expect(() => s.act.design.activate(t.id)).toThrow();   // the Secretary General does not activate
    s.login('u_mh'); s.act.design.activate(t.id);
    const rec = s.store.db.designThemes.find((x) => x.id === t.id)!;
    expect(rec).toMatchObject({ createdBy: 'u_ds', submittedBy: 'u_ds', approvedBy: 'u_dp', officialApprovedBy: 'u_sg' });
    expect(s.store.db.designState).toMatchObject({ activeId: t.id });
    expect(s.store.db.audit.filter((a) => a.entityId === t.id).map((a) => `${a.action}:${a.actor}`)).toEqual(['design_save:u_ds', 'design_submit:u_ds', 'design_approve:u_dp', 'design_approve_official:u_sg', 'design_activate:u_mh']);
  });
  it('the technical and the institutional approvals come from two different people, whatever roles each holds', () => {
    // the Secretary General also holds the deputy role and gives the technical approval → cannot also give the institutional one
    const { s, t } = cycle(); s.store.db.accounts.find((a) => a.id === 'u_sg')!.roles.push('deputy_media_head');
    s.login('u_sg'); s.act.design.decide(t.id, true);
    expect(() => s.act.design.approveOfficial(t.id)).toThrow(/شارك/);
    // a Secretary General who also holds the designer role and prepared the design cannot approve it institutionally
    const b = setup('u_sg'); b.store.db.accounts.find((a) => a.id === 'u_sg')!.roles.push('designer');
    const own = b.act.design.save(input('هوية الأمين', (x) => { x.brand.gold = '#E0B23C'; })); b.act.design.submit(own.id);
    b.login('u_dp'); b.act.design.decide(own.id, true); b.login('u_sg');
    expect(() => b.act.design.approveOfficial(own.id)).toThrow(/شارك/);
  });
  it('a substantial change after approval restarts the whole cycle: approved content is frozen and a new revision needs both approvals again', () => {
    const { s, t } = cycle(); s.login('u_dp'); s.act.design.decide(t.id, true); s.login('u_sg'); s.act.design.approveOfficial(t.id); s.login('u_mh'); s.act.design.activate(t.id);
    expect(() => s.act.design.save({ ...input('x'), id: t.id })).toThrow(/المسودة/);
    const f = s.act.design.fork(t.id);
    expect(f).toMatchObject({ status: 'draft', parentId: t.id }); expect(f.approvedBy).toBeUndefined(); expect(f.officialApprovedBy).toBeUndefined();
    expect(s.store.db.designState.activeId).toBe(t.id);   // the live one is untouched until the new revision completes its own cycle
    s.act.design.submit(f.id); s.login('u_dp'); s.act.design.decide(f.id, true);
    expect(() => s.act.design.activate(f.id)).toThrow(/اعتماد مؤسسي/);
  });
  it('restore needs a reason (recorded with who and when), never skips an approval, and the original is protected', () => {
    const { s, t } = cycle(); s.login('u_dp'); s.act.design.decide(t.id, true); s.login('u_sg'); s.act.design.approveOfficial(t.id); s.login('u_mh'); s.act.design.activate(t.id);
    for (const bad of ['', '   ', 'x'.repeat(301), '<script>x</script>']) expect(() => s.act.design.restore(DEFAULT_THEME_ID, bad)).toThrow();
    expect(s.store.db.designState.activeId).toBe(t.id);
    s.act.design.restore(DEFAULT_THEME_ID, 'تعذّر عرض الشعار على المطبوعات');
    const last = s.store.db.designState.history.at(-1)!;
    expect(last).toMatchObject({ themeId: DEFAULT_THEME_ID, by: 'u_mh', kind: 'reset', reason: 'تعذّر عرض الشعار على المطبوعات' }); expect(last.at).toBeTruthy();
    expect(s.store.db.audit.at(-1)).toMatchObject({ action: 'design_restore', actor: 'u_mh' }); expect(s.store.db.audit.at(-1)!.detail).toContain('تعذّر');
    expect(() => s.act.design.retire(DEFAULT_THEME_ID)).toThrow();
    expect(s.store.db.designThemes.find((x) => x.id === DEFAULT_THEME_ID)).toMatchObject({ builtin: true, status: 'approved' });
  });
  it('fail-safe classification: every identity field is official unless declared ordinary, so a field added later is protected by default', () => {
    const keys = Object.keys(DEFAULT_IDENTITY);
    for (const o of ORDINARY_IDENTITY_FIELDS) expect(keys).toContain(o);
    const officialIdentity = keys.filter((k) => !(ORDINARY_IDENTITY_FIELDS as readonly string[]).includes(k)).map((k) => `identity.${k}`).sort();
    expect(OFFICIAL_FIELDS.filter((f) => f.startsWith('identity.')).slice().sort()).toEqual(officialIdentity);
    expect(OFFICIAL_FIELDS.filter((f) => f.startsWith('brand.')).sort()).toEqual(['brand.gold', 'brand.red']);
  });
});
