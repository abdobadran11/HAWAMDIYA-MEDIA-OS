import type { Account, ID } from '@/core/types';
import * as bk from '@/core/backup';
import { buildSeed } from '../seed';
import { migrateSnapshot, MIN_SUPPORTED } from '../localMigrate';
import { APP_MODE, newId } from '../store';
import { DB_VERSION } from '../db';
import { must, now, type Kit } from './kit';

declare const __APP_VERSION__: string;

/** Backup and restore of the Preview's local synthetic data. */
export function backupActions({ st }: Kit) {
  /* ───────── backup & restore of the Preview's local (synthetic) data ───────── */
  const appVersion = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '0.0.0-test';
  const logEntry = (actorId: ID, kind: bk.BackupLogKind, ok: boolean, detail: string, extra: Partial<bk.BackupLogEntry> = {}): bk.BackupLogEntry => ({ id: newId('bkl'), at: now(), actorId, kind, ok, detail, ...extra });
  /** Writes one log line (and the audit line) without touching any other data. */
  const record = (e: bk.BackupLogEntry) => st.commit((d) => ({ ...d, backups: [...d.backups, e] }), { action: `backup_${e.kind}${e.ok ? '' : '_failed'}`, entity: 'backup', entityId: e.backupId ?? e.id, detail: e.detail });
  const header = (e: bk.BackupEnvelope) => ({ id: e.id, createdAt: e.createdAt, createdBy: e.createdBy, note: e.note, dbVersion: e.dbVersion, channel: e.channel, synthetic: e.synthetic, counts: e.counts, checksum: e.checksum });
  const summary = (counts: Record<string, number>) => `${Object.values(counts).reduce((a, b) => a + b, 0)} عنصرًا في ${Object.keys(counts).length} مجموعة`;
  const compatNow = { dbVersion: DB_VERSION, minSupported: MIN_SUPPORTED };
  /** Everything a restore decides before writing: the file must be intact, compatible, and migratable. Pure; never touches the data. */
  function planRestore(env: bk.BackupEnvelope): { ok: true; work: Record<string, unknown>; compat: bk.Compat } | { ok: false; detail: string } {
    const problems = bk.verifyEnvelope(env, { allowReal: APP_MODE !== 'preview' });
    if (problems.length) return { ok: false, detail: problems.join('؛ ') };
    const compat = bk.assessCompat(env, compatNow);
    if (compat === 'newer' || compat === 'too_old') return { ok: false, detail: bk.COMPAT_LABELS[compat] };
    const cur = st.db as unknown as Record<string, unknown>;
    const raw = { ...cur, ...env.work, ...env.governance, version: env.dbVersion };
    const out = migrateSnapshot(raw, buildSeed(new Date(st.db.seededAt)));
    if (!out.ok) return { ok: false, detail: `تعذّر ترحيل النسخة: ${out.detail}` };
    const migrated = out.db as unknown as Record<string, unknown>;
    const work = Object.fromEntries(Object.keys(env.work).map((k) => [k, migrated[k]]));
    const dup = bk.duplicateIds(work); if (dup.length) return { ok: false, detail: `تكرار معرّفات بعد الترحيل في: ${dup.join('، ')}` };
    for (const k of Object.keys(work)) if (bk.countOf(work[k]) !== env.counts[k]) return { ok: false, detail: `اختلف عدد عناصر ${bk.KEY_LABELS[k] ?? k} بعد الترحيل` };
    return { ok: true, work, compat };
  }
  /** The one write path of a restore: safety copy first, one commit, read-back check, automatic rollback if the write failed. */
  function applyRestore(me: Account, env: bk.BackupEnvelope, kind: 'restore' | 'undo_restore', reason: string, source: string) {
    const plan = planRestore(env);
    if (!plan.ok) { record(logEntry(me.id, kind, false, `رُفضت الاستعادة (${source}): ${plan.detail}`, { reason: reason.trim(), backupId: env.id })); throw new Error(`رُفضت الاستعادة: ${plan.detail}. لم تتغير بياناتك`); }
    const before = st.db;
    if (kind === 'restore') {
      try { st.vault.putSafety(bk.buildEnvelope(before, { id: newId('bks'), createdAt: now(), createdBy: me.id, note: 'نسخة أمان تلقائية قبل الاستعادة', channel: APP_MODE, appVersion, synthetic: APP_MODE === 'preview' })); }
      catch (e) { record(logEntry(me.id, kind, false, `لم تُنفَّذ الاستعادة: تعذّر حفظ نسخة الأمان (${(e as Error).message})`, { reason: reason.trim(), backupId: env.id })); throw new Error(`لم تُنفَّذ الاستعادة لأن نسخة الأمان لم تُحفظ: ${(e as Error).message}`, { cause: e }); }
    }
    const e = logEntry(me.id, kind, true, `${kind === 'restore' ? 'استُعيدت' : 'استُعيدت نسخة الأمان'} ${source}: ${summary(env.counts)}`, { reason: reason.trim(), backupId: env.id, checksum: env.checksum });
    st.commit((d) => ({ ...d, ...plan.work, backups: [...d.backups, e] }), { action: `backup_${kind}`, entity: 'backup', entityId: env.id, detail: e.detail });
    if (st.localData.status === 'write_failed') {
      const msg = st.localData.message;
      st.commit(() => before); st.localData = { status: 'ok', message: '' };
      record(logEntry(me.id, kind, false, 'أُلغيت الاستعادة تلقائيًا: تعذّر حفظ البيانات على الجهاز', { reason: reason.trim(), backupId: env.id }));
      throw new Error(`أُلغيت الاستعادة وأُعيدت بياناتك كما كانت: ${msg}`);
    }
    return { restored: Object.keys(plan.work).length };
  }
  const backupA = {
    /** Log and the local copies' metadata (no content). */
    overview() {
      st.require('backup.view');
      return { log: [...st.db.backups].reverse(), copies: st.vault.list().map(header), safety: st.vault.safety() ? header(st.vault.safety()!) : null, damaged: st.vault.damaged };
    },
    create(note = ''): bk.BackupEnvelope['id'] {
      const me = st.require('backup.manage');
      const env = bk.buildEnvelope(st.db, { id: newId('bk'), createdAt: now(), createdBy: me.id, note, channel: APP_MODE, appVersion, synthetic: APP_MODE === 'preview' });
      const bad = bk.verifyEnvelope(env, { allowReal: APP_MODE !== 'preview' });
      try {
        if (bad.length) throw new Error(`فشل فحص النسخة بعد إنشائها: ${bad.join('؛ ')}`);
        st.vault.put(env);
      } catch (e) { record(logEntry(me.id, 'create', false, (e as Error).message)); throw e; }
      record(logEntry(me.id, 'create', true, `أُنشئت نسخة محلية: ${summary(env.counts)}`, { backupId: env.id, checksum: env.checksum }));
      return env.id;
    },
    /** The file text for a local copy. Re-checked before it leaves the vault. */
    export(id: ID): { filename: string; text: string } {
      const me = st.require('backup.manage');
      const env = must(st.vault.get(id), 'النسخة غير موجودة');
      const bad = bk.verifyEnvelope(env, { allowReal: APP_MODE !== 'preview' });
      if (bad.length) { record(logEntry(me.id, 'export', false, `رُفض التصدير: ${bad.join('؛ ')}`, { backupId: id })); throw new Error(`النسخة تالفة ولن تُصدَّر: ${bad.join('؛ ')}`); }
      record(logEntry(me.id, 'export', true, `صُدِّرت نسخة إلى ملف: ${summary(env.counts)}`, { backupId: id, checksum: env.checksum }));
      return { filename: `hmos-backup-${env.createdAt.slice(0, 19).replace(/[:T]/g, '-')}.json`, text: JSON.stringify(env) };
    },
    /** Integrity check of a stored copy (checksum, structure, counts, compatibility). Reads no content out. */
    verify(id: ID): { ok: boolean; problems: string[]; compat: bk.Compat | null } {
      const me = st.require('backup.verify');
      const env = must(st.vault.get(id), 'النسخة غير موجودة');
      const problems = bk.verifyEnvelope(env, { allowReal: APP_MODE !== 'preview' });
      const compat = problems.length ? null : bk.assessCompat(env, compatNow);
      if (compat === 'newer' || compat === 'too_old') problems.push(bk.COMPAT_LABELS[compat]);
      const ok = problems.length === 0;
      record(logEntry(me.id, 'verify', ok, ok ? `سليمة (${bk.COMPAT_LABELS[compat!]})` : `غير سليمة: ${problems.join('؛ ')}`, { backupId: id, checksum: env.checksum }));
      return { ok, problems, compat };
    },
    /** Look at a file before anything else: is it intact, compatible, and what would a restore change. Never writes data. */
    inspect(text: string): { ok: boolean; problems: string[]; compat: bk.Compat | null; header?: ReturnType<typeof header>; preview?: bk.RestorePreview; env?: bk.BackupEnvelope } {
      const me = st.require('backup.verify');
      const fail = (problems: string[], detail?: string) => { record(logEntry(me.id, 'inspect', false, `ملف مرفوض: ${detail ?? problems.join('؛ ')}`)); return { ok: false, problems, compat: null }; };
      const parsed = bk.parseEnvelope(text);
      if (!parsed.ok) return fail(parsed.problems);
      const env = parsed.env;
      const problems = bk.verifyEnvelope(env, { allowReal: APP_MODE !== 'preview' });
      if (problems.length) return fail(problems);
      const compat = bk.assessCompat(env, compatNow);
      if (compat === 'newer' || compat === 'too_old') return fail([bk.COMPAT_LABELS[compat]]);
      const plan = planRestore(env); if (!plan.ok) return fail([plan.detail]);
      record(logEntry(me.id, 'inspect', true, `ملف سليم (${bk.COMPAT_LABELS[compat]}): ${summary(env.counts)}`, { backupId: env.id, checksum: env.checksum }));
      return { ok: true, problems: [], compat, header: header(env), preview: bk.previewRestore(env, st.db), env };
    },
    /** What restoring a stored copy would change. */
    previewCopy(id: ID) {
      st.require('backup.verify');
      const env = must(st.vault.get(id), 'النسخة غير موجودة');
      const problems = bk.verifyEnvelope(env, { allowReal: APP_MODE !== 'preview' });
      return { problems, compat: problems.length ? null : bk.assessCompat(env, compatNow), preview: problems.length ? null : bk.previewRestore(env, st.db) };
    },
    /** Restore from a stored copy or an imported file. Media head only; a reason is mandatory; the data is never touched when anything fails. */
    restore(source: { localId: ID } | { text: string }, reason: string) {
      const me = st.require('backup.restore');
      if (!bk.validReason(reason)) throw new Error('سبب الاستعادة مطلوب');
      let env: bk.BackupEnvelope;
      if ('localId' in source) env = must(st.vault.get(source.localId), 'النسخة غير موجودة');
      else {
        const parsed = bk.parseEnvelope(source.text);
        if (!parsed.ok) { record(logEntry(me.id, 'restore', false, `رُفضت الاستعادة (ملف): ${parsed.problems.join('؛ ')}`, { reason: reason.trim() })); throw new Error(`رُفضت الاستعادة: ${parsed.problems.join('؛ ')}. لم تتغير بياناتك`); }
        env = parsed.env;
      }
      return applyRestore(me, env, 'restore', reason, 'localId' in source ? 'من نسخة محلية' : 'من ملف');
    },
    /** Put the data back as it was just before the last restore (the automatic safety copy). */
    undoRestore(reason: string) {
      const me = st.require('backup.restore');
      if (!bk.validReason(reason)) throw new Error('سبب التراجع مطلوب');
      const safety = must(st.vault.safety(), 'لا توجد نسخة أمان للتراجع عنها');
      const out = applyRestore(me, safety, 'undo_restore', reason, 'من نسخة الأمان');
      try { st.vault.clearSafety(); } catch { /* the data is already back; the safety copy just stays */ }
      return out;
    },
    remove(id: ID, reason: string) {
      const me = st.require('backup.manage');
      if (!bk.validReason(reason)) throw new Error('سبب الحذف مطلوب');
      const env = must(st.vault.get(id), 'النسخة غير موجودة');
      st.vault.remove(id);
      record(logEntry(me.id, 'delete', true, `حُذفت نسخة محلية (${summary(env.counts)})`, { reason: reason.trim(), backupId: id, checksum: env.checksum }));
    },
  };

  return backupA;
}
