import type { Account, ApprovalRequest, ContentItem, ContentStatus } from './types';
import { can } from './roles';
import { canExecute } from './approvals';

export const CONTENT_STATUS_LABELS: Record<ContentStatus, string> = {
  draft: 'مسودة', in_review: 'قيد المراجعة', approved: 'معتمد للنشر', scheduled: 'مجدول', published: 'منشور', unpublished: 'ملغى النشر',
};
export const CONTENT_TYPE_LABELS = { news: 'خبر', article: 'مقال', photo: 'صورة', video: 'فيديو', announcement: 'إعلان', event: 'فعالية', album: 'ألبوم' } as const;

const NEXT: Record<ContentStatus, ContentStatus[]> = {
  draft: ['in_review'],
  in_review: ['draft', 'approved'],
  approved: ['scheduled', 'published', 'draft'],
  scheduled: ['published', 'approved', 'unpublished'],
  published: ['unpublished'],
  unpublished: ['draft', 'approved'],
};

export function moveContent(item: ContentItem, to: ContentStatus, actor: Account, approvals: ApprovalRequest[], opts: { scheduledAt?: string; now?: Date } = {}): ContentItem {
  const now = opts.now ?? new Date();
  if (!NEXT[item.status].includes(to)) throw new Error('انتقال غير مسموح');
  const need: Record<string, Parameters<typeof can>[1]> = { in_review: 'content.write', approved: 'content.approve', scheduled: 'content.publish', published: 'content.publish', unpublished: 'content.unpublish', draft: 'content.write' };
  if (!can(actor, need[to])) throw new Error('غير مصرح بهذا الإجراء');
  if (to === 'approved' && item.author === actor.id) throw new Error('لا يجوز اعتماد محتوى كتبته بنفسك');
  if ((to === 'scheduled' || to === 'published') && item.status !== 'scheduled') {
    // publication needs a fully approved publish request when the content is not purely internal
    const req = approvals.find((a) => a.id === item.approvalId);
    if (!canExecute(req) && item.status !== 'approved') throw new Error('النشر يتطلب اعتمادًا');
  }
  if (to === 'scheduled') {
    if (!opts.scheduledAt || new Date(opts.scheduledAt).getTime() <= now.getTime()) throw new Error('موعد الجدولة يجب أن يكون في المستقبل');
  }
  const note = `${CONTENT_STATUS_LABELS[item.status]} ← ${CONTENT_STATUS_LABELS[to]}`;
  return {
    ...item, status: to, scheduledAt: to === 'scheduled' ? opts.scheduledAt : to === 'published' ? undefined : item.scheduledAt,
    publishedAt: to === 'published' ? now.toISOString() : item.publishedAt, updatedAt: now.toISOString(),
    revisions: [...item.revisions, { at: now.toISOString(), by: actor.id, note, title: item.title }],
  };
}

/** Public visibility: published, or scheduled whose time has come. Nothing else ever leaves the internal system. */
export function isPublic(item: ContentItem, now = new Date()): boolean {
  if (item.status === 'published') return true;
  return item.status === 'scheduled' && !!item.scheduledAt && new Date(item.scheduledAt).getTime() <= now.getTime();
}

/** Strip every internal field before a record is handed to the public site. */
export function toPublic(item: ContentItem) {
  const { id, type, title, summary, body, media, images, publishedAt, scheduledAt, demoSample } = item;
  return { id, type, title, summary, body, media, images, publishedAt: publishedAt ?? scheduledAt, demoSample };
}
export type PublicContent = ReturnType<typeof toPublic>;

export function editContent(item: ContentItem, patch: Partial<Pick<ContentItem, 'title' | 'summary' | 'body' | 'media' | 'images'>>, actor: Account, material: boolean): ContentItem {
  if (!can(actor, 'content.write')) throw new Error('غير مصرح بالتعديل');
  const now = new Date().toISOString();
  const back = material && ['approved', 'scheduled', 'published'].includes(item.status);
  return {
    ...item, ...patch, status: back ? 'in_review' : item.status, updatedAt: now,
    revisions: [...item.revisions, { at: now, by: actor.id, note: back ? 'تعديل جوهري — أُعيد للمراجعة' : 'تعديل', title: patch.title ?? item.title }],
  };
}
