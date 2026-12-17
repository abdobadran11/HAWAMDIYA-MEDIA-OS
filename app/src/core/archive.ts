import type { Account, ArchiveItem, ArchiveKind } from './types';
import { can } from './roles';

/** Upload policy (enforced client-side and again by Storage policies in Stable). */
export const UPLOAD_POLICY: Record<string, { kind: ArchiveKind; maxMb: number }> = {
  'image/jpeg': { kind: 'image', maxMb: 15 }, 'image/png': { kind: 'image', maxMb: 15 }, 'image/webp': { kind: 'image', maxMb: 15 },
  'video/mp4': { kind: 'video', maxMb: 50 }, 'audio/mpeg': { kind: 'audio', maxMb: 25 }, 'audio/mp4': { kind: 'audio', maxMb: 25 },
  'application/pdf': { kind: 'pdf', maxMb: 20 },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': { kind: 'document', maxMb: 15 },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': { kind: 'document', maxMb: 15 },
};
const BLOCKED_EXT = /\.(exe|bat|cmd|sh|js|mjs|html?|svg|php|jar|msi|dll|scr|ps1|vbs)$/i;

export function validateUpload(f: { name: string; mime: string; sizeBytes: number }): string | null {
  if (!f.name || f.name.length > 180) return 'اسم الملف غير صالح';
  if (/[\\/]/.test(f.name) || f.name.includes('\u0000') || f.name.includes('..')) return 'اسم الملف يحتوي رموزًا غير مسموحة';
  if (BLOCKED_EXT.test(f.name)) return 'نوع الملف غير مسموح';
  const rule = UPLOAD_POLICY[f.mime];
  if (!rule) return 'نوع الملف غير مسموح';
  if (f.sizeBytes <= 0) return 'الملف فارغ';
  if (f.sizeBytes > rule.maxMb * 1024 * 1024) return `الحد الأقصى لهذا النوع ${rule.maxMb} ميجابايت`;
  return null;
}

export const ARCHIVE_FOLDERS = ['01_Podcast_Episodes', '02_Events_Coverage', '03_Official_Designs_Logos', '04_Reports_And_Documents', '05_Raw_Materials', '06_Final_Materials'] as const;

export function visibleArchive(items: ArchiveItem[], u: Account, opts: { trash?: boolean } = {}): ArchiveItem[] {
  if (!can(u, 'archive.view')) return [];
  return items.filter((i) => (opts.trash ? i.trashed : !i.trashed));
}
export function toggleFavorite(i: ArchiveItem, userId: string): ArchiveItem {
  return { ...i, favoriteBy: i.favoriteBy.includes(userId) ? i.favoriteBy.filter((x) => x !== userId) : [...i.favoriteBy, userId] };
}
export function trash(i: ArchiveItem, actor: Account): ArchiveItem {
  if (!can(actor, 'archive.delete')) throw new Error('غير مصرح بالحذف');
  return { ...i, trashed: true, trashedAt: new Date().toISOString() };
}
export function restore(i: ArchiveItem, actor: Account): ArchiveItem {
  if (!can(actor, 'archive.delete')) throw new Error('غير مصرح');
  return { ...i, trashed: false, trashedAt: undefined };
}
export function addVersion(i: ArchiveItem, actor: Account, note: string): ArchiveItem {
  if (!can(actor, 'archive.write')) throw new Error('غير مصرح');
  return { ...i, versions: [...i.versions, { v: i.versions.length + 1, at: new Date().toISOString(), by: actor.id, note }] };
}
