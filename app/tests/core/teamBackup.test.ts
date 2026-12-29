import { describe, expect, it } from 'vitest';
import { asNew, missingFromServer, readBackupFile, writeBackupFile, type BackupDoc } from '@/core/teamBackup';

const doc = (collection: string, id: string, data: object, unit = 'hawamdiya'): BackupDoc => ({ collection, id, unit, data: { unit, ...data } });
const docs = [doc('content', 'c1', { title: 'خبر', status: 'published', approvalId: 'r1', publishedAt: 'x', pinned: true }), doc('tasks', 't1', { title: 'مهمة', status: 'done' }, 'abu_nomros'), doc('site', 'config', { autoplay: true }, 'shared')];
const file = () => writeBackupFile({ createdAt: '2026-12-29T00:00:00Z', units: ['hawamdiya'], docs });

describe('backup file of the shared version', () => {
  it('reads back what it wrote, whatever the key order', () => { expect(readBackupFile(file()).docs).toEqual(docs); });
  it('refuses a changed, foreign or broken file', () => {
    expect(() => readBackupFile(file().replace('خبر', 'خبر آخر'))).toThrow(/تالف/); expect(() => readBackupFile('{"format":"hmos-backup"}')).toThrow(/ليس ملف/); expect(() => readBackupFile('null')).toThrow(/ليس ملف/); expect(() => readBackupFile('<html>')).toThrow(/ليس ملف/);
  });
  it('drops collections that are not work data, even when the checksum fits', () => {
    const forged = writeBackupFile({ createdAt: '', units: [], docs: [...docs, doc('user_roles', 'x', { role_key: 'media_head' }), doc('notifications', 'n', {})] });
    expect(readBackupFile(forged).docs.map((d) => d.collection)).toEqual(['content', 'tasks', 'site']);
  });
  it('nothing from a file arrives approved, published or paid', () => {
    expect(asNew(docs[0]).data).toEqual({ unit: 'hawamdiya', title: 'خبر', status: 'draft' }); expect(asNew(docs[1]).data.status).toBe('assigned');
    expect(asNew(doc('expenses', 'e', { status: 'paid', approvalId: 'r' })).data).toEqual({ unit: 'hawamdiya', status: 'draft' });
    expect(asNew(doc('podcast', 'p', { approvalIds: { publish: 'r' }, releaseUrl: { url: 'x' }, stages: [] })).data).toEqual({ unit: 'hawamdiya', approvalIds: {}, stages: [] });
  });
  it('offers only what is missing, for the caller’s units', () => {
    const ids = (have: string[], units: string[]) => missingFromServer(docs, new Set(have), units).map((d) => d.id);
    expect(ids([], ['hawamdiya'])).toEqual(['c1']); expect(ids(['content/c1'], ['hawamdiya', 'abu_nomros', 'shared'])).toEqual(['t1', 'config']);
  });
});
