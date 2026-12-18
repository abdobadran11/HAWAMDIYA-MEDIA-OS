import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { filterReleases, openDecisions, validateReleases, type MigrationRecord, type ReleaseNote } from '@/core/releases';
import { MIGRATIONS, RELEASE_NOTES } from '@/data/releaseNotes';

const mig: MigrationRecord[] = [{ id: '0001', title: 'أ', rollback: true, testedOn: 'pglite', production: 'not_applied' }];
const note = (o: Partial<ReleaseNote> = {}): ReleaseNote => ({ batch: '1', date: '2026-12-01', title: 'عنوان', areas: ['data'], highlights: ['بند'], migrations: [], ownerDecisions: [], ...o });

describe('validateReleases', () => {
  it('accepts well-formed notes', () => { expect(validateReleases([note({ batch: '2', date: '2026-12-02', migrations: ['0001'] }), note()], mig)).toEqual([]); });
  it('rejects duplicates, bad dates, wrong order, empty content, unknown areas, dangling migrations, markup and bad PR numbers', () => {
    expect(validateReleases([note(), note()], mig)).toContain('الدفعة 1: مكررة');
    expect(validateReleases([note({ date: '2026-13-45' })], mig).join()).toMatch(/تاريخ غير صالح/);
    expect(validateReleases([note({ batch: 'a', date: '2026-01-01' }), note({ batch: 'b', date: '2026-02-01' })], mig).join()).toMatch(/الترتيب/);
    expect(validateReleases([note({ title: ' ' })], mig).join()).toMatch(/مطلوبة/);
    expect(validateReleases([note({ highlights: [] })], mig).join()).toMatch(/مطلوبة/);
    expect(validateReleases([note({ areas: ['nope' as never] })], mig).join()).toMatch(/مجال/);
    expect(validateReleases([note({ migrations: ['0999'] })], mig).join()).toMatch(/0999/);
    expect(validateReleases([note({ highlights: ['<img src=x onerror=1>'] })], mig).join()).toMatch(/وسوم/);
    expect(validateReleases([note({ pr: 0 })], mig).join()).toMatch(/PR/);
    expect(validateReleases([], [mig[0]!, mig[0]!]).join()).toMatch(/مكررة/);
  });
});

describe('filterReleases / openDecisions', () => {
  const notes = [note({ batch: '2', areas: ['identity'], title: 'الهوية', highlights: ['شعار'] }), note({ batch: '1', areas: ['data'], highlights: ['جدول'], ownerDecisions: ['قرار'] })];
  it('filters by area and by text (title, highlights, decisions)', () => {
    expect(filterReleases(notes, 'all', '').map((n) => n.batch)).toEqual(['2', '1']);
    expect(filterReleases(notes, 'identity', '').map((n) => n.batch)).toEqual(['2']);
    expect(filterReleases(notes, 'all', 'شعار').map((n) => n.batch)).toEqual(['2']);
    expect(filterReleases(notes, 'all', 'قرار').map((n) => n.batch)).toEqual(['1']);
    expect(filterReleases(notes, 'identity', 'جدول')).toEqual([]);
  });
  it('lists open decisions once', () => { expect(openDecisions([...notes, ...notes])).toEqual(['قرار']); });
});

describe('the shipped release data', () => {
  const root = resolve(process.cwd(), '..', 'supabase');
  it('is valid', () => { expect(validateReleases(RELEASE_NOTES, MIGRATIONS)).toEqual([]); });
  it('has one record per migration file, and the rollback flag matches the files on disk', () => {
    const files = readdirSync(resolve(root, 'migrations')).filter((f) => f.endsWith('.sql')).sort();
    const prefix = (f: string) => f.split('_')[0]!;
    expect(MIGRATIONS.map((m) => m.id)).toEqual(files.map((f) => prefix(f).slice(-4)));
    for (const f of files) {
      const m = MIGRATIONS.find((x) => x.id === prefix(f).slice(-4))!;
      expect(existsSync(resolve(root, 'rollback', `${prefix(f)}_down.sql`)), `${f} rollback`).toBe(m.rollback);
    }
  });
  it('never claims a migration was applied to production', () => { expect(MIGRATIONS.every((m) => m.production === 'not_applied' && m.testedOn === 'pglite')).toBe(true); });
});
