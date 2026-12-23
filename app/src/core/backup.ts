import type { DB } from '@/data/db';
import { sha256Hex } from './sha256';
import type { ID, ISODate } from './types';

/**
 * Backups of the Preview's local (synthetic) data — pure rules.
 *  - A backup file is a JSON envelope: what it holds, when/by whom, versions, per-collection counts and a SHA-256 checksum of its content.
 *  - It carries two groups. WORK data (plans, tasks, content, …) is what a restore brings back. GOVERNANCE data (visual identity, legal documents, consents)
 *    is archived for reference but never restored here: a restore must not become a way around the approval cycles. Accounts, roles, passwords, sessions,
 *    invitations, notifications and the audit trail are never in a file and never touched by a restore: a file cannot grant anyone a role.
 *  - Nothing in here touches storage or the clock. The data layer decides what to write; these rules decide whether a file may be trusted.
 */
export const BACKUP_FORMAT = 'hmos-backup';
export const BACKUP_FORMAT_VERSION = 1;
export const MAX_BACKUP_BYTES = 8 * 1024 * 1024;

export const WORK_KEYS = [
  'approvals', 'plans', 'decisions', 'tasks', 'content', 'kb', 'episodes', 'guests', 'calendar', 'messages', 'templates', 'budget', 'expenses', 'gear', 'archive',
  'training', 'skillRequests', 'evaluations', 'site', 'tickets',
] as const;
export const GOVERNANCE_KEYS = ['designThemes', 'designState', 'legalDocs', 'consents'] as const;
/** In no file and untouched by any restore. */
export const EXCLUDED_KEYS = ['accounts', 'passwords', 'sessions', 'invitations', 'joinRequests', 'roleChanges', 'notifications', 'audit', 'backups'] as const;
export type WorkKey = (typeof WORK_KEYS)[number];
export type GovernanceKey = (typeof GOVERNANCE_KEYS)[number];
const OBJECT_KEYS: readonly string[] = ['site', 'designState'];

export const KEY_LABELS: Record<string, string> = {
  approvals: 'طلبات الاعتماد', plans: 'الخطط', decisions: 'القرارات', tasks: 'المهام', content: 'المحتوى والأخبار', kb: 'الدليل التنظيمي', episodes: 'حلقات البودكاست', guests: 'بطاقات الضيوف',
  calendar: 'التقويم والفعاليات', messages: 'المراسلات', templates: 'قوالب المراسلات', budget: 'بنود الميزانية', expenses: 'المصروفات', gear: 'المعدات', archive: 'الأرشيف', training: 'برامج التدريب',
  skillRequests: 'طلبات المهارات', evaluations: 'التقييمات', site: 'إعدادات الصفحة الرئيسية', tickets: 'تذاكر الدعم', designThemes: 'تصميمات الهوية', designState: 'حالة الهوية الفعّالة',
  legalDocs: 'الوثائق القانونية', consents: 'سجل الموافقات',
};

export interface BackupEnvelope {
  format: typeof BACKUP_FORMAT; formatVersion: number; id: ID; createdAt: ISODate; createdBy: ID; note: string;
  channel: 'preview' | 'stable'; appVersion: string; dbVersion: number;
  /** Preview accepts synthetic backups only: real data is never loaded into a browser demo */
  synthetic: boolean;
  counts: Record<string, number>; checksum: string;
  work: Record<string, unknown>; governance: Record<string, unknown>;
}

/** Stable key order, `undefined` dropped like JSON does — so the checksum does not depend on how an object was built. */
export function canonical(v: unknown): string {
  if (v === undefined || typeof v === 'function') return 'null';
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined && typeof o[k] !== 'function').sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(',')}}`;
}
export const countOf = (v: unknown) => (Array.isArray(v) ? v.length : v && typeof v === 'object' ? 1 : 0);
export const checksumOf = (e: Pick<BackupEnvelope, 'formatVersion' | 'dbVersion' | 'work' | 'governance'>) => sha256Hex(canonical({ formatVersion: e.formatVersion, dbVersion: e.dbVersion, work: e.work, governance: e.governance }));
const pick = (db: Record<string, unknown>, keys: readonly string[]) => Object.fromEntries(keys.filter((k) => db[k] !== undefined).map((k) => [k, JSON.parse(JSON.stringify(db[k]))]));

export interface BuildMeta { id: ID; createdAt: ISODate; createdBy: ID; note: string; channel: 'preview' | 'stable'; appVersion: string; synthetic: boolean }
export function buildEnvelope(db: DB, meta: BuildMeta): BackupEnvelope {
  const d = db as unknown as Record<string, unknown>;
  const work = pick(d, WORK_KEYS), governance = pick(d, GOVERNANCE_KEYS);
  const env: BackupEnvelope = {
    format: BACKUP_FORMAT, formatVersion: BACKUP_FORMAT_VERSION, ...meta, note: meta.note.trim().slice(0, 200), dbVersion: db.version,
    counts: Object.fromEntries([...Object.entries(work), ...Object.entries(governance)].map(([k, v]) => [k, countOf(v)])), checksum: '', work, governance,
  };
  env.checksum = checksumOf(env);
  return env;
}

const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);
function hasForbiddenKey(v: unknown, depth = 0): boolean {
  if (depth > 40) return true;
  if (!v || typeof v !== 'object') return false;
  for (const k of Object.keys(v)) { if (FORBIDDEN.has(k)) return true; if (hasForbiddenKey((v as Record<string, unknown>)[k], depth + 1)) return true; }
  return false;
}

export type ParseResult = { ok: true; env: BackupEnvelope } | { ok: false; problems: string[] };
/** Text → envelope, with size, JSON and prototype-pollution guards. Does not trust the content yet: call `verifyEnvelope` next. */
export function parseEnvelope(text: string): ParseResult {
  if (new TextEncoder().encode(text).length > MAX_BACKUP_BYTES) return { ok: false, problems: ['الملف أكبر من الحد المسموح (8 ميغابايت)'] };
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return { ok: false, problems: ['الملف تالف أو مقطوع: ليس JSON صالحًا'] }; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, problems: ['بنية الملف غير صالحة'] };
  if (hasForbiddenKey(raw)) return { ok: false, problems: ['الملف يحوي مفاتيح محظورة (محاولة تلاعب)'] };
  return { ok: true, env: raw as BackupEnvelope };
}

/** Every reason this envelope must not be trusted (empty = intact). Checks structure, content shapes, id uniqueness, counts and the checksum. */
export function verifyEnvelope(env: BackupEnvelope, opts: { allowReal?: boolean } = {}): string[] {
  const p: string[] = [];
  if (!env || typeof env !== 'object') return ['بنية الملف غير صالحة'];
  if (env.format !== BACKUP_FORMAT) return ['ليس ملف نسخة احتياطية لهذه المنظومة'];
  if (!Number.isInteger(env.formatVersion) || env.formatVersion < 1) p.push('رقم صيغة الملف غير صالح');
  else if (env.formatVersion > BACKUP_FORMAT_VERSION) p.push(`صيغة الملف (v${env.formatVersion}) أحدث مما يفهمه هذا الإصدار (v${BACKUP_FORMAT_VERSION})`);
  if (typeof env.id !== 'string' || !env.id) p.push('معرّف النسخة مفقود');
  if (typeof env.createdAt !== 'string' || Number.isNaN(Date.parse(env.createdAt))) p.push('تاريخ الإنشاء غير صالح');
  if (typeof env.createdBy !== 'string' || !env.createdBy) p.push('منشئ النسخة مفقود');
  if (!Number.isInteger(env.dbVersion) || env.dbVersion < 1) p.push('إصدار مخطط البيانات غير صالح');
  if (env.synthetic !== true && !opts.allowReal) p.push('النسخة ليست صناعية؛ لا تُحمَّل بيانات حقيقية في النسخة التجريبية');
  if (!env.work || typeof env.work !== 'object' || Array.isArray(env.work) || !env.governance || typeof env.governance !== 'object' || Array.isArray(env.governance)) { p.push('أقسام البيانات مفقودة'); return p; }
  const groups: [string, Record<string, unknown>, readonly string[]][] = [['work', env.work, WORK_KEYS], ['governance', env.governance, GOVERNANCE_KEYS]];
  for (const [name, part, allowed] of groups) {
    for (const [k, v] of Object.entries(part)) {
      if (!allowed.includes(k)) { p.push(`مجموعة غير معروفة في قسم ${name}: ${k}`); continue; }
      const wantObject = OBJECT_KEYS.includes(k);
      if (wantObject ? !v || typeof v !== 'object' || Array.isArray(v) : !Array.isArray(v)) { p.push(`نوع بيانات غير صالح للمجموعة ${k}`); continue; }
      if (Array.isArray(v)) {
        const ids = new Set<unknown>();
        for (const item of v) {
          if (!item || typeof item !== 'object' || Array.isArray(item)) { p.push(`عنصر غير صالح في ${k}`); break; }
          const id = (item as { id?: unknown }).id;
          if (id !== undefined) { if (ids.has(id)) { p.push(`معرّف مكرر في ${k}`); break; } ids.add(id); }
        }
      }
    }
  }
  if (p.length) return p;
  const expected = Object.fromEntries([...Object.entries(env.work), ...Object.entries(env.governance)].map(([k, v]) => [k, countOf(v)]));
  if (!env.counts || canonical(env.counts) !== canonical(expected)) p.push('أعداد العناصر المسجّلة لا تطابق المحتوى');
  if (typeof env.checksum !== 'string' || env.checksum !== checksumOf(env)) p.push('بصمة المحتوى (SHA-256) لا تطابق: الملف عُدِّل أو تلف');
  return p;
}

export type Compat = 'same' | 'older' | 'newer' | 'too_old';
export const COMPAT_LABELS: Record<Compat, string> = {
  same: 'نفس إصدار البيانات الحالي', older: 'إصدار أقدم: سيُرحَّل تلقائيًا قبل الاستعادة', newer: 'إصدار أحدث من هذا التطبيق: مرفوض', too_old: 'أقدم من أن يُرحَّل: مرفوض',
};
export function assessCompat(env: Pick<BackupEnvelope, 'dbVersion'>, current: { dbVersion: number; minSupported: number }): Compat {
  if (env.dbVersion > current.dbVersion) return 'newer';
  if (env.dbVersion < current.minSupported) return 'too_old';
  return env.dbVersion === current.dbVersion ? 'same' : 'older';
}

export interface PreviewRow { key: string; label: string; inBackup: number; current: number; gained: number; lost: number }
export interface RestorePreview { rows: PreviewRow[]; archivedOnly: string[]; untouched: string[]; totalGained: number; totalLost: number; missingKeys: string[] }
const idsOf = (v: unknown): Set<string> => new Set(Array.isArray(v) ? v.map((x) => (x as { id?: string }).id).filter((x): x is string => typeof x === 'string') : []);
/** What a restore would change, before anyone confirms it: per collection, what comes back (in the file, not in the data now) and what would be lost (in the data now, not in the file). */
export function previewRestore(env: BackupEnvelope, current: DB): RestorePreview {
  const cur = current as unknown as Record<string, unknown>;
  const rows = WORK_KEYS.filter((k) => env.work[k] !== undefined).map((k): PreviewRow => {
    const a = idsOf(env.work[k]), b = idsOf(cur[k]);
    return { key: k, label: KEY_LABELS[k]!, inBackup: countOf(env.work[k]), current: countOf(cur[k]), gained: [...a].filter((x) => !b.has(x)).length, lost: [...b].filter((x) => !a.has(x)).length };
  });
  return {
    rows, archivedOnly: GOVERNANCE_KEYS.filter((k) => env.governance[k] !== undefined).map((k) => KEY_LABELS[k]!),
    untouched: ['الحسابات والأدوار وكلمات المرور', 'الجلسات والدعوات وطلبات الانضمام', 'الإشعارات', 'سجل التدقيق وسجل النسخ الاحتياطي'],
    totalGained: rows.reduce((s, r) => s + r.gained, 0), totalLost: rows.reduce((s, r) => s + r.lost, 0), missingKeys: WORK_KEYS.filter((k) => env.work[k] === undefined),
  };
}

/** Same ids twice in the data after a restore means something duplicated. Returns the offending collections. */
export function duplicateIds(work: Record<string, unknown>): string[] {
  return Object.entries(work).filter(([, v]) => Array.isArray(v) && new Set(v.map((x) => (x as { id?: unknown }).id).filter((x) => x !== undefined)).size !== v.filter((x) => (x as { id?: unknown }).id !== undefined).length).map(([k]) => k);
}

export const BACKUP_LOG_KINDS = ['create', 'export', 'verify', 'inspect', 'restore', 'undo_restore', 'delete'] as const;
export type BackupLogKind = (typeof BACKUP_LOG_KINDS)[number];
export const LOG_KIND_LABELS: Record<BackupLogKind, string> = {
  create: 'إنشاء نسخة محلية', export: 'تصدير إلى ملف', verify: 'فحص سلامة', inspect: 'فحص ملف مستورد', restore: 'استعادة', undo_restore: 'تراجع عن استعادة', delete: 'حذف نسخة محلية',
};
export interface BackupLogEntry { id: ID; at: ISODate; actorId: ID; kind: BackupLogKind; ok: boolean; detail: string; reason?: string; backupId?: ID; checksum?: string }
export const MIN_REASON = 3;
export const validReason = (r: string) => r.trim().length >= MIN_REASON;

export type Freshness = 'none' | 'fresh' | 'stale';
export const STALE_DAYS = 7;
export function freshness(lastAt: ISODate | undefined, nowIso: ISODate): Freshness {
  if (!lastAt) return 'none';
  return Date.parse(nowIso) - Date.parse(lastAt) > STALE_DAYS * 864e5 ? 'stale' : 'fresh';
}
