// @vitest-environment node
// 0012 on PGlite (an in-process Postgres, NOT real Supabase): the identity approval rules must hold in the database itself,
// for clients (RLS + functions) and for privileged callers (table triggers), not only in the UI.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { contrastReport, DEFAULT_IDENTITY, DEFAULT_TOKENS, officialChanges, validateShape, type DesignTokens, type Identity } from '../../src/core/design';
import { makeDb, readSql, seedUsers, U, type Harness } from './harness';

let h: Harness;
const D = {
  dp: '00000000-0000-4000-8000-0000000000d1', ds: '00000000-0000-4000-8000-0000000000d2', ds2: '00000000-0000-4000-8000-0000000000d3',
  multi: '00000000-0000-4000-8000-0000000000d4', sgDeputy: '00000000-0000-4000-8000-0000000000d5', instDesigner: '00000000-0000-4000-8000-0000000000d6',
};
const call = (who: string | null, sql: string, params?: unknown[]) => h.q(who ? 'authenticated' : 'anon', who, sql, params);
const js = (v: unknown) => JSON.stringify(v);
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

const ordinary = (): DesignTokens => { const t = clone(DEFAULT_TOKENS); t.dark.accent = '#9CC3FF'; return t; };
const officialGold = (): DesignTokens => { const t = clone(DEFAULT_TOKENS); t.brand.gold = '#E0B23C'; return t; };
const ident = (o: Partial<Identity> = {}): Identity => ({ ...DEFAULT_IDENTITY, ...o });

const save = async (who: string, name: string, tokens: DesignTokens = ordinary(), identity: Identity = ident({ unitName: 'وحدة تجريبية' }), id: string | null = null) => {
  const r = await call(who, `select public.design_save($1, $2, $3::jsonb, $4::jsonb, '') as id`, [id, name, js(tokens), js(identity)]);
  return { id: r.rows[0]?.id as string, error: r.error };
};
const fn = (who: string | null, name: string, ...args: unknown[]) => call(who, `select public.${name}(${args.map((_, i) => `$${i + 1}`).join(', ')})`, args);
const row = async (id: string) => (await h.owner(`select * from public.design_themes where id = $1`, [id]))[0]!;
const live = async () => (await h.owner(`select active_id from public.design_state`))[0]!.active_id as string;
/** designer ds prepares and submits; deputy dp approves */
const approved = async (name: string, tokens: DesignTokens = ordinary(), identity: Identity = ident({ unitName: name })) => {
  const { id } = await save(D.ds, name, tokens, identity);
  expect((await fn(D.ds, 'design_submit', id)).error).toBeUndefined();
  expect((await fn(D.dp, 'design_decide', id, true, '')).error).toBeUndefined();
  return id;
};

beforeAll(async () => {
  h = await makeDb(); await seedUsers(h);
  const specs: [string, string, string[]][] = [
    [D.dp, 'dp@demo.invalid', ['deputy_media_head']], [D.ds, 'ds@demo.invalid', ['designer']], [D.ds2, 'ds2@demo.invalid', ['designer']],
    [D.multi, 'multi@demo.invalid', ['designer', 'deputy_media_head']],
    [D.instDesigner, 'instd@demo.invalid', ['secretary_general', 'designer']], [D.sgDeputy, 'sgd@demo.invalid', ['secretary_general', 'deputy_media_head']],
  ];
  for (const [id, email, roles] of specs) await h.user(id, email, { status: 'active', roles });
});
afterAll(async () => { await h.db.close(); });

describe('0012 grants and the original identity', () => {
  it('role matrix is exactly the owner decision; the Secretary General alone holds the institutional approval', async () => {
    const who = async (p: string) => (await h.owner(`select role_key from public.role_permissions where permission = $1 order by 1`, [p])).map((r) => r.role_key);
    expect(await who('design.view')).toEqual(['deputy_media_head', 'designer', 'media_head', 'secretary_branch', 'secretary_general']);
    expect(await who('design.manage')).toEqual(['deputy_media_head', 'designer', 'media_head']);
    expect(await who('design.approve')).toEqual(['deputy_media_head', 'media_head']);
    expect(await who('design.approve_official')).toEqual(['secretary_general']);   // Preview decision: the Secretary General alone
  });
  it('the built-in row equals the client original and is the live identity', async () => {
    const b = (await h.owner(`select tokens, identity, status, builtin from public.design_themes where builtin`))[0]!;
    expect(b.tokens).toEqual(DEFAULT_TOKENS); expect(b.identity).toEqual(DEFAULT_IDENTITY);
    expect(b.status).toBe('approved'); expect(await live()).toBe('dsn_default');
  });
  it('SQL validators agree with the client ones (shape, contrast, official fields)', async () => {
    const cases: [DesignTokens, Identity][] = [
      [DEFAULT_TOKENS, DEFAULT_IDENTITY], [ordinary(), DEFAULT_IDENTITY], [officialGold(), DEFAULT_IDENTITY],
      [DEFAULT_TOKENS, ident({ orgName: 'جهة أخرى' })], [DEFAULT_TOKENS, ident({ logo: 'cover' })], [DEFAULT_TOKENS, ident({ tagline: 'x' })],
      [{ ...DEFAULT_TOKENS, dark: { ...DEFAULT_TOKENS.dark, ink: '#0A0F35' } }, DEFAULT_IDENTITY],
      [{ ...DEFAULT_TOKENS, brand: { gold: '#808080', red: '#C8102E' } }, DEFAULT_IDENTITY],
      [{ ...DEFAULT_TOKENS, light: { ...DEFAULT_TOKENS.light, muted: '#999999' } }, DEFAULT_IDENTITY],
      [{ ...DEFAULT_TOKENS, font: 'comic' } as unknown as DesignTokens, DEFAULT_IDENTITY],
      [DEFAULT_TOKENS, ident({ orgName: '<b>x</b>' })], [DEFAULT_TOKENS, ident({ loginSubtitle: 'a{b}' })], [DEFAULT_TOKENS, ident({ loginHeadline: '  ' })],
      [DEFAULT_TOKENS, ident({ orgName: 'x'.repeat(61) })], [DEFAULT_TOKENS, ident({ logo: 'evil' as never })],
      [{ ...DEFAULT_TOKENS, brand: { gold: '#fff;}', red: '#C8102E' } }, DEFAULT_IDENTITY],
    ];
    for (const [t, i] of cases) {
      const shape = validateShape(t, i).length === 0;
      const sqlShape = (await h.owner(`select public.design_shape_error($1::jsonb, $2::jsonb) e`, [js(t), js(i)]))[0]!.e === null;
      expect(sqlShape, `shape ${js(t).slice(0, 80)} ${js(i)}`).toBe(shape);
      if (!shape) continue;
      const okContrast = contrastReport(t).every((r) => r.ok);
      const sqlContrast = (await h.owner(`select public.design_contrast_error($1::jsonb) e`, [js(t)]))[0]!.e === null;
      expect(sqlContrast, `contrast ${js(t)}`).toBe(okContrast);
      const off = officialChanges(t, i).slice().sort();
      const sqlOff = ((await h.owner(`select public.design_official_fields($1::jsonb, $2::jsonb) f`, [js(t), js(i)]))[0]!.f as string[]).slice().sort();
      expect(sqlOff).toEqual(off);
    }
  });
});

describe('0012 reading and direct writes', () => {
  it('design.view holders read; others see nothing; anonymous has no access', async () => {
    for (const who of [U.mh, D.dp, D.ds, U.sg, U.sb]) expect((await call(who, `select id from public.design_themes`)).rows.length, who).toBeGreaterThan(0);
    for (const who of [U.m1, U.tr, U.pend, U.susp, U.pb]) expect((await call(who, `select id from public.design_themes`)).rows, who).toEqual([]);
    expect((await call(null, `select * from public.design_themes`)).error).toMatch(/permission denied/);
    expect((await call(null, `select * from public.design_state`)).error).toMatch(/permission denied/);
    expect((await call(U.m1, `select * from public.design_history`)).rows).toEqual([]);
  });
  it('no client role can insert, update or delete directly — not even the media head', async () => {
    const sql = [
      `insert into public.design_themes (id, name, rev, tokens, identity, created_by, revisions) values ('dsn_x1', 'x', 1, '{}', '{}', '${U.mh}', '[{}]')`,
      `update public.design_themes set status = 'approved' where id = 'dsn_default'`, `update public.design_themes set name = 'x'`, `delete from public.design_themes`,
      `update public.design_state set active_id = 'dsn_default'`, `insert into public.design_history (theme_id, by, kind) values ('dsn_default', '${U.mh}', 'activate')`, `delete from public.design_history`,
    ];
    for (const who of [U.mh, D.dp, D.ds, U.sg, U.m1, null]) for (const q of sql) {
      const r = await call(who, q);
      expect(r.error, `${who} ${q.slice(0, 40)}`).toMatch(/permission denied/);
    }
  });
});

describe('0012 permissions of the functions', () => {
  it('leadership and members cannot prepare anything', async () => {
    for (const who of [U.sg, U.sb, U.m1, U.tr, U.pend, U.susp]) {
      expect((await save(who, 'محاولة')).error, who).toMatch(/design\.manage required/);
      expect((await fn(who, 'design_fork', 'dsn_default')).error, who).toMatch(/design\.manage required/);
    }
    expect((await fn(null, 'design_save', null, 'x', '{}', '{}')).error).toMatch(/permission denied/);
  });
  it('the designer prepares and submits but cannot approve, activate, restore, retire or give the institutional approval', async () => {
    const { id } = await save(D.ds, 'للمراجعة'); expect(id).toBeTruthy();
    expect((await fn(D.ds, 'design_submit', id)).error).toBeUndefined();
    expect((await fn(D.ds, 'design_decide', id, true, '')).error).toMatch(/design\.approve required/);
    expect((await fn(D.ds, 'design_activate', id)).error).toMatch(/design\.approve required/);
    expect((await fn(D.ds, 'design_restore', 'dsn_default', 'سبب')).error).toMatch(/design\.approve required/);
    expect((await fn(D.ds, 'design_retire', id)).error).toMatch(/design\.approve required/);
    expect((await fn(D.ds, 'design_approve_official', id, '')).error).toMatch(/design\.approve_official required/);
  });
  it('the two secretaries read only: every write path is refused', async () => {
    const id = await approved('للاطلاع');
    for (const who of [U.sg, U.sb]) {
      expect((await fn(who, 'design_decide', id, true, '')).error).toMatch(/design\.approve required/);
      expect((await fn(who, 'design_activate', id)).error).toMatch(/design\.approve required/);
      if (who === U.sb) expect((await fn(who, 'design_approve_official', id, '')).error).toMatch(/design\.approve_official required/);
    }
  });
  it('the deputy and the media head can approve and activate (design.approve)', async () => {
    const id = await approved('نائب يفعّل');
    expect((await fn(D.dp, 'design_activate', id)).error).toBeUndefined();
    expect(await live()).toBe(id);
    expect((await fn(U.mh, 'design_restore', 'dsn_default', 'سبب الاختبار')).error).toBeUndefined();
    expect(await live()).toBe('dsn_default');
  });
});

describe('0012 content validation is in the database', () => {
  it('rejects CSS injection, unknown keys, unknown fonts, markup, bad logo and bad names', async () => {
    const bad = (t: unknown, i: unknown) => call(D.ds, `select public.design_save(null, 'x', $1::jsonb, $2::jsonb, '')`, [js(t), js(i)]);
    const t = clone(DEFAULT_TOKENS);
    expect((await bad({ ...t, brand: { gold: '#fff;}body{display:none', red: '#C8102E' } }, DEFAULT_IDENTITY)).error).toMatch(/invalid design/);
    expect((await bad({ ...t, extra: 1 }, DEFAULT_IDENTITY)).error).toMatch(/invalid design/);
    expect((await bad({ ...t, font: 'url(x)' }, DEFAULT_IDENTITY)).error).toMatch(/invalid design/);
    expect((await bad(t, { ...DEFAULT_IDENTITY, orgName: '<img src=x onerror=alert(1)>' })).error).toMatch(/invalid design/);
    expect((await bad(t, { ...DEFAULT_IDENTITY, logo: '../../secret.png' })).error).toMatch(/invalid design/);
    expect((await call(D.ds, `select public.design_save(null, '<b>x</b>', $1::jsonb, $2::jsonb, '')`, [js(t), js(DEFAULT_IDENTITY)])).error).toMatch(/name required/);
    expect((await call(D.ds, `select public.design_save(null, 'x', $1::jsonb, $2::jsonb, '<script>')`, [js(t), js(DEFAULT_IDENTITY)])).error).toMatch(/check constraint|notes/);
    expect((await h.owner(`select count(*)::int n from public.design_themes where name = 'x'`))[0]!.n).toBe(0);
  });
  it('a low-contrast draft can be saved but not submitted or approved', async () => {
    const low = clone(DEFAULT_TOKENS); low.dark.ink = '#0A0F35';
    const { id, error } = await save(D.ds, 'تباين ضعيف', low); expect(error).toBeUndefined();
    expect((await fn(D.ds, 'design_submit', id)).error).toMatch(/cannot submit: contrast/);
    expect((await row(id)).status).toBe('draft');
  });
  it('colours are stored canonically (upper case) and only drafts are edited', async () => {
    const t = ordinary(); t.dark.accent = '#9cc3ff';
    const { id } = await save(D.ds, 'حالة أحرف', t);
    expect(((await row(id)).tokens as DesignTokens).dark.accent).toBe('#9CC3FF');
    await fn(D.ds, 'design_submit', id);
    expect((await save(D.ds, 'حالة أحرف', ordinary(), ident(), id)).error).toMatch(/only a draft is edited/);
  });
});

describe('0012 nobody approves what they took part in (multi-role included)', () => {
  it('approval by the creator, an editor or the submitter is refused; an independent person succeeds', async () => {
    const { id } = await save(D.ds, 'استقلالية');                                    // created by designer ds
    expect((await save(D.dp, 'استقلالية', ordinary(), ident({ unitName: 'عدّله النائب' }), id)).error).toBeUndefined();   // edited by deputy dp
    expect((await fn(U.mh, 'design_submit', id)).error).toBeUndefined();            // submitted by the media head
    expect((await fn(D.dp, 'design_decide', id, true, '')).error).toMatch(/nobody who prepared, edited or submitted/);   // editor
    expect((await fn(U.mh, 'design_decide', id, true, '')).error).toMatch(/nobody who prepared, edited or submitted/);   // submitter
    expect((await fn(D.ds, 'design_decide', id, true, '')).error).toMatch(/design\.approve required/);                    // creator has no permission anyway
    expect((await row(id)).status).toBe('in_review');
    expect((await fn(D.multi, 'design_decide', id, true, '')).error).toBeUndefined();   // none of the three: allowed
    expect((await row(id)).approved_by).toBe(D.multi);
  });
  it('a person holding designer + deputy roles cannot approve their own work', async () => {
    const { id } = await save(D.multi, 'متعدد الأدوار');
    await fn(D.multi, 'design_submit', id);
    expect((await fn(D.multi, 'design_decide', id, true, '')).error).toMatch(/nobody who prepared, edited or submitted/);
    expect((await fn(D.dp, 'design_decide', id, true, '')).error).toBeUndefined();
  });
  it('returning a design needs a reason and keeps the contributors, so a returned-then-resubmitted design stays barred for them', async () => {
    const { id } = await save(D.ds, 'يُرجَع');
    await fn(D.ds, 'design_submit', id);
    expect((await fn(D.dp, 'design_decide', id, false, '  ')).error).toMatch(/reason is required/);
    expect((await fn(D.dp, 'design_decide', id, false, 'عدّل الألوان')).error).toBeUndefined();
    expect((await row(id)).status).toBe('draft');
    await save(D.dp, 'يُرجَع', ordinary(), ident({ unitName: 'بعد الإرجاع' }), id);
    await fn(D.ds2, 'design_submit', id);
    expect((await fn(D.dp, 'design_decide', id, true, '')).error).toMatch(/nobody who prepared/);            // deputy edited it
    expect((await fn(U.mh, 'design_decide', id, true, '')).error).toBeUndefined();
  });
  it('forking records the forker as a contributor of the new revision', async () => {
    const base = await approved('أساس للتفرّع');
    const nid = (await fn(D.dp, 'design_fork', base)).rows[0]!.design_fork as string;
    const r = await row(nid);
    expect(r.rev).toBe(2); expect(r.parent_id).toBe(base); expect(r.status).toBe('draft'); expect(r.approved_by).toBeNull(); expect(r.official_approved_by).toBeNull();
    await fn(D.ds, 'design_submit', nid);
    expect((await fn(D.dp, 'design_decide', nid, true, '')).error).toMatch(/nobody who prepared/);
    expect((await fn(U.mh, 'design_decide', nid, true, '')).error).toBeUndefined();
  });
});

describe('0012 the official identity needs an additional institutional approval', () => {
  let off: string;
  it('an approved change of the party colour cannot be activated with design.approve alone', async () => {
    off = await approved('هوية رسمية مُغيَّرة', officialGold());
    expect((await row(off)).official_fields).toEqual(['brand.gold']);
    const r = await fn(D.dp, 'design_activate', off);
    expect(r.error).toMatch(/additional institutional approval/);
    expect(await live()).toBe('dsn_default');
    expect((await fn(U.mh, 'design_activate', off)).error).toMatch(/additional institutional approval/);
    expect((await fn(D.dp, 'design_approve_official', off, '')).error).toMatch(/design\.approve_official required/);
    expect((await fn(U.mh, 'design_approve_official', off, '')).error).toMatch(/design\.approve_official required/);
    expect((await h.owner(`select count(*)::int n from public.design_history where theme_id = $1`, [off]))[0]!.n).toBe(0);
  });
  it('organisation name, tagline and logo are official too; unit name and fonts are not', async () => {
    for (const [i, f] of [[ident({ orgName: 'اسم آخر' }), 'identity.orgName'], [ident({ tagline: 'وصف آخر' }), 'identity.tagline'], [ident({ logo: 'cover' }), 'identity.logo']] as const) {
      const { id } = await save(D.ds, `رسمي ${f}`, DEFAULT_TOKENS, i);
      expect((await row(id)).official_fields).toEqual([f]);
    }
    const { id } = await save(D.ds, 'عادي', { ...clone(DEFAULT_TOKENS), font: 'serif', radius: 'lg' }, ident({ unitName: 'وحدة', loginHeadline: 'أهلًا' }));
    expect((await row(id)).official_fields).toEqual([]);
  });
  it('official fields cannot be hidden by a forged column: the server recomputes them on every write', async () => {
    const r = await h.owner(`insert into public.design_themes (id, name, rev, tokens, identity, created_by, official_fields, revisions)
      values ('dsn_forged', 'مزوّر', 1, $1::jsonb, $2::jsonb, $3, '{}', '[{"at":"2026-01-01","by":"x","note":"n"}]') returning official_fields`, [js(officialGold()), js(DEFAULT_IDENTITY), D.ds]);
    expect(r[0]!.official_fields).toEqual(['brand.gold']);
  });
  it('the institutional approver must hold the extra permission, be independent, and approve only after the design approval', async () => {
    {
      expect((await fn(U.sg, 'design_approve_official', 'dsn_default', '')).error).toMatch(/only be given|institutional approval comes after|does not change/);
      const draft = (await save(D.ds, 'لم يُعتمد بعد', officialGold())).id; await fn(D.ds, 'design_submit', draft);
      expect((await fn(U.sg, 'design_approve_official', draft, '')).error).toMatch(/comes after the design approval/);
      const ordinaryId = await approved('عادي لا يحتاج');
      expect((await fn(U.sg, 'design_approve_official', ordinaryId, '')).error).toMatch(/does not change the official identity/);
      // a person who took part cannot give the extra approval, even if they hold the permission
      const mine = (await save(D.instDesigner, 'مسهم مؤسسي', officialGold())).id;
      await fn(D.instDesigner, 'design_submit', mine); await fn(D.dp, 'design_decide', mine, true, '');
      expect((await fn(D.instDesigner, 'design_approve_official', mine, '')).error).toMatch(/took no part/);
      expect((await fn(D.dp, 'design_approve_official', off, '')).error).toMatch(/design\.approve_official required/);
      expect((await fn(U.sg, 'design_approve_official', off, 'اعتماد المالك')).error).toBeUndefined();
      expect((await fn(U.sg, 'design_approve_official', off, '')).error).toMatch(/already given/);
      const r = await row(off);
      expect(r.official_approved_by).toBe(U.sg); expect(r.official_approved_at).toBeTruthy();
      expect(JSON.stringify(r.revisions)).toContain('اعتماد مؤسسي');
      expect((await fn(D.dp, 'design_activate', off)).error).toBeUndefined();
      expect(await live()).toBe(off);
      expect(((await call(null, `select unit_name, tagline from public.public_design`)).rows[0]!)).toBeTruthy();
      // the original can always be restored, and it needs no institutional approval
      expect((await fn(D.dp, 'design_restore', 'dsn_default', 'سبب الاختبار')).error).toBeUndefined();
      expect(await live()).toBe('dsn_default');
      // restoring an official identity is allowed only because it carries its approval; a tampered one is not
      await h.owner(`alter table public.design_themes disable trigger design_themes_guard_t`);
      await h.owner(`update public.design_themes set official_approved_by = null, official_approved_at = null where id = $1`, [off]);
      await h.owner(`alter table public.design_themes enable trigger design_themes_guard_t`);
      expect((await fn(D.dp, 'design_restore', off, 'سبب')).error).toMatch(/additional institutional approval/);
      expect(await live()).toBe('dsn_default');
    }
  });
  it('restore cannot reach a theme that was never live, an unapproved one, or one already live', async () => {
    const id = await approved('لم تُفعَّل'); const { id: draft } = await save(D.ds, 'مسودة'); 
    expect((await fn(D.dp, 'design_restore', id, 'سبب')).error).toMatch(/never live/);
    expect((await fn(D.dp, 'design_restore', draft, 'سبب')).error).toMatch(/only an approved/);
    expect((await fn(D.dp, 'design_restore', 'dsn_default', 'سبب الاختبار')).error).toMatch(/already live/);
  });
});

describe('0012 the rules also bind privileged callers (table triggers)', () => {
  let a: string;
  beforeAll(async () => { a = await approved('للتجاوز'); });
  it('an approved revision is immutable, from the owner or from the service role', async () => {
    for (const q of [`update public.design_themes set tokens = jsonb_set(tokens, '{brand,gold}', '"#123456"') where id = '${a}'`, `update public.design_themes set name = 'تغيير' where id = '${a}'`, `update public.design_themes set notes = 'x' where id = '${a}'`]) {
      expect((await h.q('service_role', null, q)).error ?? 'none', q).not.toBe('none');
      await expect(h.owner(q)).rejects.toThrow();
    }
    expect(((await row(a)).tokens as DesignTokens).brand.gold).toBe('#D4AF37');
  });
  it('even with a valid-looking institutional approval, approved content cannot be rewritten; and the institutional approver must be independent', async () => {
    const o = await approved('محتوى رسمي', officialGold());
    const rev = `revisions = revisions || '[{"at":"2026","by":"x","note":"n"}]'::jsonb`;
    await expect(h.owner(`update public.design_themes set tokens = jsonb_set(tokens, '{brand,red}', '"#AA0000"'), official_approved_by = '${U.sg}', official_approved_at = now(), ${rev} where id = '${o}'`)).rejects.toThrow(/immutable/);
    for (const bad of [D.ds, D.dp]) {   // ds is the creator/submitter, dp approved the design
      await expect(h.owner(`update public.design_themes set official_approved_by = '${bad}', official_approved_at = now(), ${rev} where id = '${o}'`)).rejects.toThrow(/took no part/);
    }
    await expect(h.owner(`update public.design_themes set official_approved_by = '${U.sg}', official_approved_at = now(), ${rev} where id = '${a}'`)).rejects.toThrow(/does not change the official identity/);
    await h.owner(`update public.design_themes set official_approved_by = '${U.sg}', official_approved_at = now(), ${rev} where id = '${o}'`);   // independent: accepted at trigger level (privileged caller; see the stated limit)
    await expect(h.owner(`update public.design_themes set official_approved_by = '${D.multi}', official_approved_at = now(), ${rev} where id = '${o}'`)).rejects.toThrow(/only the first/);
  });
  it('status cannot jump: draft→approved, approved→draft, retired→anything', async () => {
    const { id } = await save(D.ds, 'قفزة');
    await expect(h.owner(`update public.design_themes set status = 'approved', approved_by = '${D.dp}', approved_at = now(), revisions = revisions || '[{"at":"2026","by":"x","note":"n"}]'::jsonb where id = '${id}'`)).rejects.toThrow(/not allowed/);
    await expect(h.owner(`update public.design_themes set status = 'draft', approved_by = null, approved_at = null, revisions = revisions || '[{"at":"2026","by":"x","note":"n"}]'::jsonb where id = '${a}'`)).rejects.toThrow(/not allowed/);
    const r = await approved('للسحب'); await fn(D.dp, 'design_retire', r);
    await expect(h.owner(`update public.design_themes set status = 'approved', revisions = revisions || '[{"at":"2026","by":"x","note":"n"}]'::jsonb where id = '${r}'`)).rejects.toThrow(/not allowed/);
  });
  it('a contributor cannot be recorded as approver even by direct SQL', async () => {
    const { id } = await save(D.ds, 'اعتماد مباشر'); await fn(D.ds, 'design_submit', id);
    await expect(h.owner(`update public.design_themes set status = 'approved', approved_by = '${D.ds}', approved_at = now(), revisions = revisions || '[{"at":"2026","by":"x","note":"n"}]'::jsonb where id = '${id}'`)).rejects.toThrow(/nobody who prepared/);
    // a signed-in user cannot record somebody else as the approver either
    await expect(h.owner(`select set_config('request.jwt.claim.sub', '${D.dp}', false)`).then(() => h.owner(`update public.design_themes set status = 'approved', approved_by = '${U.mh}', approved_at = now(), revisions = revisions || '[{"at":"2026","by":"x","note":"n"}]'::jsonb where id = '${id}'`))).rejects.toThrow(/signed-in user/);
    await h.owner(`select set_config('request.jwt.claim.sub', '', false)`);
  });
  it('the live state can only point to an approved identity that has its institutional approval', async () => {
    const { id } = await save(D.ds, 'غير معتمد');
    await expect(h.owner(`update public.design_state set active_id = '${id}'`)).rejects.toThrow(/only an approved/);
    const o = await approved('رسمية بلا مؤسسي', officialGold());
    await expect(h.owner(`update public.design_state set active_id = '${o}'`)).rejects.toThrow(/institutional approval/);
    await expect(h.owner(`update public.design_state set active_id = 'dsn_missing'`)).rejects.toThrow();
    expect(await live()).toBe('dsn_default');
  });
  it('a live identity cannot be retired; the original cannot be touched, deleted or duplicated', async () => {
    const live1 = await approved('حيّة'); await fn(D.dp, 'design_activate', live1);
    await expect(h.owner(`update public.design_themes set status = 'retired', revisions = revisions || '[{"at":"2026","by":"x","note":"n"}]'::jsonb where id = '${live1}'`)).rejects.toThrow(/live identity cannot be retired/);
    expect((await fn(D.dp, 'design_retire', live1)).error).toMatch(/cannot be retired/);
    await fn(D.dp, 'design_restore', 'dsn_default', 'سبب الاختبار');
    await expect(h.owner(`update public.design_themes set name = 'x' where id = 'dsn_default'`)).rejects.toThrow(/immutable/);
    await expect(h.owner(`delete from public.design_themes where id = 'dsn_default'`)).rejects.toThrow(/never deleted/);
    await expect(h.owner(`delete from public.design_themes where id = '${live1}'`)).rejects.toThrow(/never deleted/);
    expect((await fn(D.dp, 'design_retire', 'dsn_default')).error).toMatch(/never retired/);
    await expect(h.owner(`insert into public.design_themes (id, name, rev, status, builtin, tokens, identity, created_by, revisions) values ('dsn_default2', 'y', 1, 'approved', true, $1::jsonb, $2::jsonb, '${D.ds}', '[{}]')`, [js(DEFAULT_TOKENS), js(DEFAULT_IDENTITY)])).rejects.toThrow();
  });
  it('a new row can only start as a draft without approvals', async () => {
    await expect(h.owner(`insert into public.design_themes (id, name, rev, status, tokens, identity, created_by, approved_by, approved_at, revisions) values ('dsn_pre', 'x', 1, 'approved', $1::jsonb, $2::jsonb, '${D.ds}', '${D.dp}', now(), '[{"at":"2026","by":"x","note":"n"}]')`, [js(DEFAULT_TOKENS), js(DEFAULT_IDENTITY)])).rejects.toThrow(/starts as a draft/);
  });
  it('revision log and activation history are append-only; truncation is refused', async () => {
    await expect(h.owner(`update public.design_themes set revisions = '[{"at":"2026","by":"x","note":"n"}]'::jsonb where id = '${a}'`)).rejects.toThrow(/append-only/);
    await expect(h.owner(`update public.design_themes set revisions = revisions || '[{"at":"2026","by":"x","note":"n"}]'::jsonb, tokens = tokens where id = '${a}'`)).rejects.toThrow();   // approved→approved needs the institutional fields
    expect((await h.owner(`select count(*)::int n from public.design_history`))[0]!.n).toBeGreaterThan(0);
    await expect(h.owner(`update public.design_history set kind = 'reset'`)).rejects.toThrow(/append-only/);
    await expect(h.owner(`delete from public.design_history`)).rejects.toThrow(/append-only/);
    await expect(h.owner(`truncate public.design_history`)).rejects.toThrow(/truncated/);
    await expect(h.owner(`truncate public.design_themes cascade`)).rejects.toThrow(/truncated/);
  });
  it('contributors can only grow', async () => {
    const { id } = await save(D.ds, 'مشاركون');
    await expect(h.owner(`update public.design_themes set contributors = '{}', revisions = revisions || '[{"at":"2026","by":"x","note":"n"}]'::jsonb where id = '${id}'`)).rejects.toThrow(/contributors/);
  });
});

describe('0012 recording and the public view', () => {
  it('every step is audited with the real actor and the history records who activated what', async () => {
    const id = await approved('للتدقيق'); await fn(D.dp, 'design_activate', id);
    const acts = (await h.owner(`select action, actor from public.audit_log where entity = 'design' and entity_id = $1 order by id`, [id])).map((r) => `${r.action}:${r.actor}`);
    expect(acts).toEqual([`design_save:${D.ds}`, `design_submit:${D.ds}`, `design_approve:${D.dp}`, `design_activate:${D.dp}`]);
    const hist = (await h.owner(`select theme_id, by, kind from public.design_history order by id desc limit 1`))[0]!;
    expect(hist).toMatchObject({ theme_id: id, by: D.dp, kind: 'activate' });
    const revs = (await row(id)).revisions as { by: string; note: string; at: string }[];
    expect(revs.map((r) => r.note)).toEqual(['إنشاء مسودة', 'رُفعت للاعتماد', 'اعتماد']);
    expect(revs.every((r) => r.at && r.by)).toBe(true);
    await fn(D.dp, 'design_restore', 'dsn_default', 'سبب الاختبار');
  });
  it('anonymous visitors get a whitelist: the live identity texts and tokens, nothing about people or workflow', async () => {
    const r = await call(null, `select * from public.public_design`);
    expect(r.error).toBeUndefined(); expect(r.rows).toHaveLength(1);
    expect(Object.keys(r.rows[0]!).sort()).toEqual(['login_headline', 'login_subtitle', 'logo', 'org_name', 'tagline', 'tokens', 'unit_name']);
    expect(r.rows[0]!.org_name).toBe(DEFAULT_IDENTITY.orgName);
    const id = await approved('عامة', ordinary(), ident({ unitName: 'وحدة جديدة' })); await fn(U.mh, 'design_activate', id);
    expect((await call(null, `select unit_name from public.public_design`)).rows[0]!.unit_name).toBe('وحدة جديدة');
    await fn(U.mh, 'design_restore', 'dsn_default', 'سبب الاختبار');
  });
});

describe('0012 the official cycle end to end (Secretary General as institutional approver)', () => {
  const officialSubmitted = async (name: string) => { const { id } = await save(D.ds, name, officialGold(), ident({ unitName: name })); await fn(D.ds, 'design_submit', id); return id; };
  it('the Secretary General holds no right to create, edit, approve the design, activate, restore or retire', async () => {
    const id = await officialSubmitted('الأمين لا يعدّ');
    expect((await save(U.sg, 'x')).error).toMatch(/design\.manage required/);
    expect((await fn(U.sg, 'design_fork', id)).error).toMatch(/design\.manage required/);
    expect((await fn(U.sg, 'design_submit', id)).error).toMatch(/design\.manage required/);
    for (const f of ['design_decide', 'design_activate', 'design_retire']) expect((await fn(U.sg, f, id, ...(f === 'design_decide' ? [true, ''] : []))).error, f).toMatch(/design\.approve required/);
    expect((await fn(U.sg, 'design_restore', 'dsn_default', 'سبب')).error).toMatch(/design\.approve required/);
    expect((await call(U.sg, `select id from public.design_themes`)).rows.length).toBeGreaterThan(0);   // but can read
  });
  it('prepare → submit → technical approval → institutional approval by the Secretary General → activation by the deputy; each step audited with its actor', async () => {
    const id = await officialSubmitted('دورة كاملة');
    expect((await fn(D.dp, 'design_decide', id, true, '')).error).toBeUndefined();
    expect((await fn(D.dp, 'design_activate', id)).error).toMatch(/institutional approval/);
    expect((await fn(U.sg, 'design_approve_official', id, 'موافقة مؤسسية')).error).toBeUndefined();
    expect((await fn(U.sg, 'design_activate', id)).error).toMatch(/design\.approve required/);
    expect((await fn(D.dp, 'design_activate', id)).error).toBeUndefined();
    expect(await live()).toBe(id);
    const acts = (await h.owner(`select action, actor from public.audit_log where entity = 'design' and entity_id = $1 order by id`, [id])).map((r) => `${r.action}:${r.actor}`);
    expect(acts).toEqual([`design_save:${D.ds}`, `design_submit:${D.ds}`, `design_approve:${D.dp}`, `design_approve_official:${U.sg}`, `design_activate:${D.dp}`]);
    const r = await row(id);
    expect(r).toMatchObject({ approved_by: D.dp, official_approved_by: U.sg }); expect(r.official_approved_at).toBeTruthy();
    await fn(D.dp, 'design_restore', 'dsn_default', 'نهاية التجربة');
  });
  it('the two approvals come from two different people even when one person holds several roles', async () => {
    const id = await officialSubmitted('شخصان مختلفان');
    expect((await fn(D.sgDeputy, 'design_decide', id, true, '')).error).toBeUndefined();            // Secretary General + deputy gives the technical approval
    expect((await fn(D.sgDeputy, 'design_approve_official', id, '')).error).toMatch(/took no part and did not approve/);   // …so cannot also give the institutional one
    expect((await fn(U.sg, 'design_approve_official', id, '')).error).toBeUndefined();               // another holder can
    const mine = (await save(D.instDesigner, 'أمين يعدّ', officialGold(), ident({ unitName: 'أمين يعدّ' }))).id;   // Secretary General + designer prepares
    await fn(D.instDesigner, 'design_submit', mine); await fn(D.dp, 'design_decide', mine, true, '');
    expect((await fn(D.instDesigner, 'design_approve_official', mine, '')).error).toMatch(/took no part/);
  });
  it('after the institutional approval the content is frozen; a substantial change is a new revision that restarts the cycle and leaves the live one untouched', async () => {
    const id = await officialSubmitted('تجميد'); await fn(D.dp, 'design_decide', id, true, ''); await fn(U.sg, 'design_approve_official', id, ''); await fn(D.dp, 'design_activate', id);
    expect((await save(D.ds, 'تجميد', officialGold(), ident(), id)).error).toMatch(/only a draft is edited/);
    await expect(h.owner(`update public.design_themes set tokens = jsonb_set(tokens, '{brand,red}', '"#112233"'), revisions = revisions || '[{"at":"2026","by":"x","note":"n"}]'::jsonb where id = '${id}'`)).rejects.toThrow(/immutable/);
    const nid = (await fn(D.ds, 'design_fork', id)).rows[0]!.design_fork as string;
    expect(await row(nid)).toMatchObject({ status: 'draft', approved_by: null, official_approved_by: null });
    expect(await live()).toBe(id);
    await fn(D.ds2, 'design_submit', nid); await fn(D.dp, 'design_decide', nid, true, '');
    expect((await fn(D.dp, 'design_activate', nid)).error).toMatch(/institutional approval/);
    await fn(D.dp, 'design_restore', 'dsn_default', 'نهاية التجربة');
  });
  it('restore requires a reason; who, when and why are recorded; the original is immutable and restoring cannot skip approvals', async () => {
    const id = await officialSubmitted('استعادة بسبب'); await fn(D.dp, 'design_decide', id, true, ''); await fn(U.sg, 'design_approve_official', id, ''); await fn(D.dp, 'design_activate', id);
    for (const bad of ['', '   ', 'x'.repeat(301), '<script>alert(1)</script>']) expect((await fn(D.dp, 'design_restore', 'dsn_default', bad)).error, bad).toMatch(/reason/);
    expect(await live()).toBe(id);
    expect((await fn(D.dp, 'design_restore', 'dsn_default', 'تعذّر عرض الشعار')).error).toBeUndefined();
    const hist = (await h.owner(`select theme_id, by, kind, reason, at from public.design_history order by id desc limit 1`))[0]!;
    expect(hist).toMatchObject({ theme_id: 'dsn_default', by: D.dp, kind: 'reset', reason: 'تعذّر عرض الشعار' }); expect(hist.at).toBeTruthy();
    expect((await h.owner(`select detail from public.audit_log where action = 'design_restore' order by id desc limit 1`))[0]!.detail).toContain('تعذّر عرض الشعار');
    await expect(h.owner(`insert into public.design_history (theme_id, by, kind, reason) values ('dsn_default', '${D.dp}', 'restore', '')`)).rejects.toThrow(/check/);
    await expect(h.owner(`update public.design_themes set name = 'x' where id = 'dsn_default'`)).rejects.toThrow(/immutable/);
    // an official revision whose institutional approval is missing cannot come back through restore
    const o2 = await officialSubmitted('بلا مؤسسي'); await fn(D.dp, 'design_decide', o2, true, '');
    expect((await fn(D.dp, 'design_restore', o2, 'محاولة')).error).toMatch(/never live/);
  });
});

describe('0012 rollback', () => {
  it('keeps the revisions in renamed tables, removes every entry point and the grants, and leaves the rest of the schema alone', async () => {
    const hh = await makeDb(); await seedUsers(hh);
    await hh.user(D.dp, 'dp@demo.invalid', { status: 'active', roles: ['deputy_media_head'] });
    await hh.db.exec(readSql('rollback/20261217000012_down.sql'));
    const gone = (await hh.owner(`select to_regclass('public.design_themes') a, to_regclass('public.design_themes_rolled_back') b, to_regclass('public.design_state_rolled_back') c,
      to_regproc('public.design_save') f, to_regproc('public.design_themes_guard') g, to_regclass('public.public_design') v`))[0]!;
    expect(gone.a).toBeNull(); expect(gone.b).not.toBeNull(); expect(gone.c).not.toBeNull(); expect(gone.f).toBeNull(); expect(gone.g).toBeNull(); expect(gone.v).toBeNull();
    expect(Number((await hh.owner(`select count(*)::int n from public.design_themes_rolled_back`))[0]!.n)).toBe(1);   // the original is kept
    const perms = (await hh.owner(`select role_key, permission from public.role_permissions where permission like 'design.%' and role_key in ('secretary_general','secretary_branch','deputy_media_head') order by 1, 2`));
    expect(perms).toEqual([{ role_key: 'deputy_media_head', permission: 'design.view' }]);   // and no design.approve_official for the Secretary General
    expect((await hh.owner(`select count(*)::int n from public.role_permissions where role_key = 'media_head' and permission like 'design.%'`))[0]!.n).toBe(3);
    await hh.db.close();
  });
  it('the migration is re-runnable and does not duplicate the original or its state', async () => {
    await h.db.exec(readSql('migrations/20261217000012_design_themes.sql'));
    expect((await h.owner(`select count(*)::int n from public.design_themes where builtin`))[0]!.n).toBe(1);
    expect((await h.owner(`select count(*)::int n from public.design_state`))[0]!.n).toBe(1);
  });
});
