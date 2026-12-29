import type { ISODate } from './types';
import { canonical } from './backup';
import { sha256Hex } from './sha256';

/** Backups of the shared version. The server keeps the copies (migration 0017); a downloaded file is for keeping outside it. */
export type BackupKind = 'manual' | 'daily' | 'before_restore';
export const BACKUP_KIND_LABELS: Record<BackupKind, string> = { manual: 'يدوية', daily: 'يومية تلقائية', before_restore: 'قبل استعادة' };
export interface BackupRow { id: string; createdAt: ISODate; createdBy: string; kind: BackupKind; note: string; units: string[]; counts: Record<string, number> }
export interface BackupChange { collection: string; missing: number; changed: number }
export interface RestoreResult { restored: number; drafts: number; skipped: number }
export const COLLECTION_LABELS: Record<string, string> = {
  content: 'الأخبار والمحتوى', calendar: 'التقويم', podcast: 'البودكاست', guests: 'ضيوف البودكاست', plans: 'الخطط', tasks: 'المهام', kb: 'الدليل الداخلي', templates: 'قوالب المراسلات',
  budget: 'الميزانية', expenses: 'المصروفات', gear: 'المعدات', archive: 'الأرشيف', training: 'التدريب', evaluations: 'التقييمات', unit_pages: 'صفحات الأمانات', site: 'إعدادات الموقع', banners: 'البنرات',
};

export interface BackupDoc { collection: string; id: string; unit: string; data: Record<string, unknown> }
const FORMAT = 'amanati-backup', VERSION = 1, MAX_CHARS = 30 * 1024 * 1024;

export function writeBackupFile(f: { createdAt: ISODate; units: string[]; docs: BackupDoc[] }): string {
  return JSON.stringify({ format: FORMAT, version: VERSION, createdAt: f.createdAt, units: f.units, checksum: sha256Hex(canonical(f.docs)), docs: f.docs });
}
export function readBackupFile(text: string): { createdAt: ISODate; docs: BackupDoc[] } {
  if (text.length > MAX_CHARS) throw new Error('الملف أكبر من الحد المسموح');
  let f: Record<string, unknown>;
  try { f = JSON.parse(text) as Record<string, unknown>; } catch { throw new Error('هذا ليس ملف نسخة احتياطية'); }
  if (!f || f.format !== FORMAT || f.version !== VERSION || !Array.isArray(f.docs)) throw new Error('هذا ليس ملف نسخة احتياطية');
  if (f.checksum !== sha256Hex(canonical(f.docs))) throw new Error('الملف تالف أو جرى تعديله، ولن يُستخدم');
  const docs = (f.docs as BackupDoc[]).filter((d) => d && typeof d.id === 'string' && d.collection in COLLECTION_LABELS && !!d.data && typeof d.data === 'object');
  return { createdAt: String(f.createdAt), docs };
}

const START: Record<string, string> = { content: 'draft', plans: 'draft', kb: 'draft', banners: 'draft', expenses: 'draft', tasks: 'assigned', calendar: 'planned' };
const WORKFLOW = ['approvalId', 'approvalIds', 'approvedBy', 'submittedBy', 'scheduledAt', 'publishedAt', 'pinned', 'breaking', 'releaseUrl'];
/** A file can be edited by anyone, so what it brings back starts its workflow again: nothing arrives approved, published or paid. */
export function asNew(d: BackupDoc): BackupDoc {
  const data = { ...d.data }; for (const k of WORKFLOW) delete data[k];
  if (d.collection === 'podcast') data.approvalIds = {};
  return { ...d, data: START[d.collection] ? { ...data, status: START[d.collection] } : data };
}
/** Only what the server no longer has, and only for the caller's units. */
export function missingFromServer(docs: BackupDoc[], existing: ReadonlySet<string>, units: readonly string[]): BackupDoc[] {
  return docs.filter((d) => units.includes(d.unit) && !existing.has(`${d.collection}/${d.id}`)).map(asNew);
}
