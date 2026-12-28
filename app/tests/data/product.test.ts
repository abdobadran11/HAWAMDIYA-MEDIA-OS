import { describe, expect, it } from 'vitest';
import { STEPS } from '@/data/localMigrate';
import { diffDocs, SupabaseGateway, type DocClient } from '@/data/gateway';
import { publicIntro, publicUnit } from '@/data/selectors';
import { unitPageOf } from '@/core/unitPages';
import { NOW, setup } from '../helpers';
import { buildSeed } from '@/data/seed';

const intro = { scene: 'gates' as const, title: ' عنوان ', subtitle: 'سطر' };

describe('intro and secretariat page actions', () => {
  it('need site.manage', () => {
    const { store, act } = setup('u_cw'); const page = unitPageOf(store.db.unitPages, 'hawamdiya');
    expect(() => act.site.setIntro(intro)).toThrow(/غير مصرح/); expect(() => act.site.savePage(page)).toThrow(/غير مصرح/);
  });
  it('save for the public, and are audited', () => {
    const { store, act } = setup('u_mh');
    act.site.setIntro(intro); act.site.savePage({ ...unitPageOf(store.db.unitPages, 'abu_nomros'), about: ' نبذة جديدة ', phone: '' });
    expect(publicIntro(store.db)).toEqual({ scene: 'gates', title: 'عنوان', subtitle: 'سطر' }); expect(publicUnit(store.db, 'abu_nomros').about).toBe('نبذة جديدة'); expect(publicUnit(store.db, 'hawamdiya').about).toContain('الحوامدية');
    expect(store.db.audit.map((a) => a.action)).toEqual(expect.arrayContaining(['site_intro', 'unit_page']));
  });
  it('refuse bad input and another secretariat’s page', () => {
    const { store, act } = setup('u_mh');
    expect(() => act.site.setIntro({ ...intro, title: ' ' })).toThrow(); expect(() => act.site.savePage({ ...unitPageOf([], 'hawamdiya'), phone: 'x' })).toThrow(/الهاتف/);
    store.commitAccounts(store.db.accounts.map((a) => (a.id === 'u_mh' ? { ...a, units: ['hawamdiya'] } : a))); expect(() => act.site.savePage(unitPageOf([], 'abu_nomros'))).toThrow(/أمانة أخرى/);
  });
  it('new content carries its unit, images and files; changing them drops the approval', () => {
    const { store, act } = setup('u_cw'); const image = 'media/abu_nomros/11111111-2222-4333-8444-555555555555.webp';
    const c = act.content.create({ type: 'news', title: 'خبر', summary: '', body: '', unit: 'abu_nomros', images: [image] }); expect(c).toMatchObject({ unit: 'abu_nomros', images: [image] });
    store.commit((d) => ({ ...d, content: d.content.map((x) => (x.id === c.id ? { ...x, status: 'published' } : x)) }));
    act.content.edit(c.id, { images: [] }); expect(store.db.content.find((x) => x.id === c.id)).toMatchObject({ images: [], status: 'in_review' });
  });
});

describe('storage of the site settings', () => {
  it('the settings are one document and every banner its own', () => {
    const a = buildSeed(NOW); const [first] = a.site.banners;
    expect(diffDocs(a, { ...a, site: { ...a.site, intro } }).map((c) => [c.collection, c.id, 'banners' in Object(c.data)])).toEqual([['site', 'config', false]]);
    expect(diffDocs(a, { ...a, site: { ...a.site, banners: [{ ...first!, title: 'جديد' }, ...a.site.banners.slice(1)] } }).map((c) => [c.collection, c.id])).toEqual([['banners', first!.id]]);
  });
  it('come back whole, with defaults for what is missing', async () => {
    const rows = [{ collection: 'site', id: 'config', data: { intro, autoplay: false } }, { collection: 'banners', id: 'b1', data: { title: 'بنر' } }, { collection: 'unit_pages', id: 'hawamdiya', data: { about: 'نبذة' } }];
    const client = { from: () => ({ select: () => ({ order: () => ({ order: () => ({ range: async () => ({ data: rows, error: null }) }) }) }) }) } as unknown as DocClient;
    const db = await new SupabaseGateway(client).load(); expect(db.site).toMatchObject({ intro: { scene: 'gates' }, autoplay: false, banners: [{ id: 'b1' }] }); expect(db.site!.sections.length).toBeGreaterThan(5); expect(db.unitPages).toMatchObject([{ id: 'hawamdiya', about: 'نبذة' }]);
  });
  it('an older browser snapshot gains the new parts and keeps its own choices', () => {
    const seed = buildSeed(NOW); const { unitPages: _, ...old } = seed; const { intro: __, ...site } = seed.site;
    const next = STEPS[12]!({ ...old, version: 12, site: { ...site, sections: [{ id: 'hero', visible: true }, { id: 'news', visible: false }] } } as never, seed) as unknown as typeof seed;
    expect(next.site.sections).toEqual([{ id: 'hero', visible: true }, { id: 'units', visible: true }, { id: 'news', visible: false }]); expect(next.site.intro).toEqual(seed.site.intro); expect(next.unitPages).toHaveLength(2); expect(next.version).toBe(13);
  });
});
