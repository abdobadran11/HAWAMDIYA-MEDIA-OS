// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { makeDb, readSql, type Harness } from './harness';

let h: Harness;
const id = (n: number) => `00000000-0000-4000-8000-0000000002${String(n).padStart(2, '0')}`;
const P = { central: id(1), hHead: id(2), aHead: id(3), hWriter: id(4), aWriter: id(5) };
type Who = keyof typeof P;
const q = (w: Who | null, sql: string, p?: unknown[]) => h.q(w ? 'authenticated' : 'anon', w ? P[w] : null, sql, p);
const put = (w: Who, coll: string, docId: string, data: object) => q(w, 'insert into public.app_docs (collection, id, data) values ($1, $2, $3) returning unit', [coll, docId, JSON.stringify(data)]);
const patch = (w: Who, coll: string, docId: string, data: object) => q(w, 'update public.app_docs set data = data || $3 where collection = $1 and id = $2 returning id', [coll, docId, JSON.stringify(data)]);
const file = (unit: string, ext: string) => `media/${unit}/11111111-2222-4333-8444-555555555555.${ext}`;
const news = (over: object = {}) => ({ type: 'news', title: 'عنوان اختباري', summary: '', body: 'نص', status: 'draft', ...over });
const page = (unit: string, over: object = {}) => ({ unit, about: 'نبذة', secretary: 'اسم صناعي', facebook: 'https://www.facebook.com/example', ...over });

beforeAll(async () => {
  h = await makeDb({ unit: null });
  await h.user(P.central, 'c@demo.invalid', { status: 'active', roles: ['media_head'], units: ['hawamdiya', 'abu_nomros'] });
  await h.user(P.hHead, 'hh@demo.invalid', { status: 'active', roles: ['media_head'], units: ['hawamdiya'] });
  await h.user(P.aHead, 'ah@demo.invalid', { status: 'active', roles: ['media_head'], units: ['abu_nomros'] });
  await h.user(P.hWriter, 'hw@demo.invalid', { status: 'active', roles: ['content_writer'], units: ['hawamdiya'] });
  await h.user(P.aWriter, 'aw@demo.invalid', { status: 'active', roles: ['content_writer'], units: ['abu_nomros'] });
});

describe('unit pages', () => {
  it('each head writes the page of their own unit only', async () => {
    expect((await put('hHead', 'unit_pages', 'hawamdiya', page('hawamdiya'))).error).toBeUndefined();
    expect((await put('hHead', 'unit_pages', 'abu_nomros', page('abu_nomros'))).error).toMatch(/row-level security/);
    expect((await put('aHead', 'unit_pages', 'abu_nomros', page('abu_nomros'))).error).toBeUndefined();
    expect((await patch('hHead', 'unit_pages', 'abu_nomros', { about: 'تلاعب' })).rows).toHaveLength(0);
    expect((await patch('central', 'unit_pages', 'abu_nomros', { about: 'نبذة معدلة' })).rows).toHaveLength(1);
    expect((await patch('hWriter', 'unit_pages', 'hawamdiya', { about: 'كاتب' })).rows).toHaveLength(0);
  });
  it.each<[string, object]>([['markup', { about: '<script>x</script>' }], ['another site behind a social link', { facebook: 'https://facebook.com.evil.example/x' }], ['plain http', { youtube: 'http://youtube.com/x' }],
    ['a third-party image', { cover: 'https://evil.example/a.jpg' }], ['a parent path', { logo: 'brand/../x.png' }], ['an svg upload', { logo: file('hawamdiya', 'svg') }], ['an unknown field', { secret: 'x' }], ['a bad phone', { phone: 'اتصل' }]])('refuses %s', async (_, over) => {
    expect((await patch('hHead', 'unit_pages', 'hawamdiya', over)).error).toMatch(/not allowed|official|unknown|invalid/);
  });
  it('a page is stored under its own unit', async () => { expect((await put('central', 'unit_pages', 'giza', page('hawamdiya'))).error).toMatch(/own unit/); });
  it('visitors read both pages through the view and never the table', async () => {
    const r = await q(null, 'select * from public.public_units order by id');
    expect(r.rows.map((x) => x.about)).toEqual(['نبذة معدلة', 'نبذة']); expect(Object.keys(r.rows[0]!)).not.toContain('owner_id');
    expect((await q(null, 'select 1 from public.app_docs')).error).toMatch(/permission denied/);
  });
});

describe('uploaded files in content', () => {
  it('accepts uploaded images, video, audio and pdf, and an uploaded video satisfies the video rule', async () => {
    const files = [{ kind: 'video', path: file('hawamdiya', 'mp4'), name: 'لقاء' }, { kind: 'audio', path: file('hawamdiya', 'mp3'), name: 'حلقة' }, { kind: 'document', path: file('hawamdiya', 'pdf'), name: 'بيان' }];
    expect((await put('hWriter', 'content', 'f1', news({ type: 'video', cover: file('hawamdiya', 'webp'), images: [file('hawamdiya', 'jpg')], files }))).error).toBeUndefined();
    expect((await patch('hWriter', 'content', 'f1', { status: 'in_review' })).error).toBeUndefined();
  });
  it.each<[string, object]>([['a foreign image', { images: ['https://evil.example/a.jpg'] }], ['a script as document', { files: [{ kind: 'document', path: file('hawamdiya', 'js'), name: 'x' }] }],
    ['a mismatched kind', { files: [{ kind: 'video', path: file('hawamdiya', 'pdf'), name: 'x' }] }], ['an unknown kind', { files: [{ kind: 'exe', path: file('hawamdiya', 'pdf'), name: 'x' }] }], ['no name', { files: [{ kind: 'document', path: file('hawamdiya', 'pdf') }] }]])('refuses %s', async (_, over) => {
    expect((await put('hWriter', 'content', 'bad', news(over))).error).toMatch(/not allowed/);
  });
  it('changing a file of approved content sends it back to review', async () => {
    await h.owner(`insert into public.app_docs (collection, id, data, owner_id) values ('content', 'live', $1, $2)`, [JSON.stringify({ ...news({ status: 'approved', images: [file('hawamdiya', 'jpg')] }), unit: 'hawamdiya' }), P.hWriter]);
    expect((await patch('hWriter', 'content', 'live', { images: [] })).error).toMatch(/return it to review/);
    expect((await patch('hWriter', 'content', 'live', { images: [], status: 'in_review' })).error).toBeUndefined();
  });
  it('upload rights follow the unit, the permission and the file type', async () => {
    const can = async (w: Who, p: string) => (await q(w, 'select public.can_upload_media($1) as ok', [p])).rows[0]!.ok;
    const p = (u: string, e: string) => file(u, e).slice(6);
    expect(await can('hWriter', p('hawamdiya', 'jpg'))).toBe(true); expect(await can('hWriter', p('abu_nomros', 'jpg'))).toBe(false); expect(await can('hWriter', p('shared', 'jpg'))).toBe(false);
    expect(await can('central', p('shared', 'mp4'))).toBe(true); expect(await can('hWriter', p('hawamdiya', 'html'))).toBe(false); expect(await can('hWriter', 'hawamdiya/../x.jpg')).toBe(false);
    expect((await q('hWriter', 'select public.media_in_use($1) as u', [p('hawamdiya', 'mp4')])).rows[0]!.u).toBe(true);
  });
});

describe('shared site settings', () => {
  const cfg = (over: object = {}) => ({ sections: [{ id: 'hero', visible: true }, { id: 'units', visible: true }, { id: 'news', visible: false }], counters: [], autoplay: true, intro: { scene: 'rings', title: 'منظومة الإعلام', subtitle: 'الأمانتان' }, ...over });
  it('only central management saves them, and visitors see the visible sections and the intro', async () => {
    expect((await put('hHead', 'site', 'config', cfg())).error).toMatch(/row-level security/);
    expect((await put('central', 'site', 'config', cfg())).error).toBeUndefined();
    expect((await q(null, 'select sections, intro from public.public_site_config')).rows[0]).toEqual({ sections: ['hero', 'units'], intro: { scene: 'rings', title: 'منظومة الإعلام', subtitle: 'الأمانتان' } });
  });
  it.each<[string, object]>([['no title', { scene: 'rings', title: ' ' }], ['markup', { scene: 'rings', title: '<b>x</b>' }], ['a path as scene', { scene: '../x', title: 'x' }]])('refuses an intro with %s', async (_, intro) => {
    expect((await patch('central', 'site', 'config', { intro })).error).toMatch(/invalid intro/);
  });
});

describe('system overview', () => {
  it('is for central management with developer access, and holds counts only', async () => {
    for (const w of ['hHead', 'aHead', 'hWriter'] as Who[]) expect((await q(w, 'select public.system_overview()')).error).toMatch(/not authorized/);
    expect((await q(null, 'select public.system_overview()')).error).toMatch(/permission denied/);
    const o = (await q('central', 'select public.system_overview() as o')).rows[0]!.o as { units: Record<string, Record<string, unknown>>; databaseBytes: number };
    expect(o.units.hawamdiya).toMatchObject({ members: 3, review: 2 }); expect(o.units.abu_nomros).toMatchObject({ members: 3, published: 0 }); expect(o.databaseBytes).toBeGreaterThan(0);
    expect(JSON.stringify(o)).not.toMatch(/demo\.invalid|اسم صناعي/);
  });
});

describe('public episodes and rollback', () => {
  it('an episode without an approved publish request never reaches visitors', async () => {
    const stages = Array.from({ length: 18 }, () => ({ status: 'done' }));
    await h.owner(`insert into public.app_docs (collection, id, data, owner_id) values ('podcast', 'e1', $1, $2)`, [JSON.stringify({ unit: 'hawamdiya', number: 1, title: 'حلقة', stages, releaseUrl: { url: 'https://youtu.be/x' }, approvalIds: {} }), P.central]);
    expect((await q(null, 'select id from public.public_podcast')).rows).toEqual([]);
  });
  it('rolls back and applies again without losing a document', async () => {
    const count = async () => (await h.owner('select count(*)::int n from public.app_docs'))[0]!.n;
    const before = await count();
    await h.db.exec(readSql('rollback/20261228000014_down.sql'));
    expect((await q(null, 'select 1 from public.public_units')).error).toMatch(/does not exist/); expect((await q(null, 'select id from public.public_content')).error).toBeUndefined();
    await h.db.exec(readSql('migrations/20261228000014_unit_pages.sql'));
    expect(await count()).toBe(before); expect((await q(null, 'select id from public.public_units')).rows).toHaveLength(2);
  });
});
