import type { Account, ApprovalRequest, ContentCategory, ContentItem, ContentStatus, ContentType, ID } from './types';
import { can } from './roles';
import { unitOf } from './units';
import { canExecute } from './approvals';
import { isAllowedImage } from './site';
import { isAttachment, type Attachment } from './media';
import { isDocumentLink, isVideoLink, type InvalidLink, type ParsedLink } from './links';

export const CONTENT_STATUS_LABELS: Record<ContentStatus, string> = {
  draft: 'مسودة', in_review: 'قيد المراجعة', approved: 'معتمد للنشر', scheduled: 'مجدول', published: 'منشور', unpublished: 'ملغى النشر',
};
export const CONTENT_TYPE_LABELS: Record<ContentType, string> = {
  news: 'خبر', article: 'مقال', photo: 'صورة', video: 'فيديو', announcement: 'إعلان', event: 'فعالية', album: 'ألبوم',
  press_release: 'بيان صحفي', initiative: 'مبادرة', reel: 'ريل', document: 'مستند',
};
export const CONTENT_CATEGORY_LABELS: Record<ContentCategory, string> = {
  general: 'عام', events: 'فعاليات', initiatives: 'مبادرات', podcast: 'صوت الأمانات', services: 'خدمات', national: 'مناسبات وطنية', training: 'تدريب',
};
/** Types that carry video: a link is required so the public page is never an empty shell. */
export const NEEDS_VIDEO_LINK: ContentType[] = ['video', 'reel'];
/** Types where "breaking" makes sense. */
export const BREAKING_TYPES: ContentType[] = ['news', 'announcement', 'press_release'];
export const MAX_PINNED = 3;
export const LIMITS = { title: 160, summary: 400, body: 20000, tags: 8, tagLen: 30, media: 10, images: 30, files: 10 } as const;

const HTML_LIKE = /<[a-z!/][^>]*>|javascript:|data:text\/html/i;

export interface ContentInput { type: ContentType; title: string; summary: string; body: string; category: ContentCategory; tags: string[]; cover?: string; media: (ParsedLink | InvalidLink)[]; images?: string[]; files?: Attachment[] }

/** Single validation used by the UI, the actions, and (mirrored in SQL) the database guard. Returns an Arabic error or null. */
export function validateContent(i: ContentInput): string | null {
  const title = i.title.trim();
  if (title.length < 3) return 'العنوان مطلوب (3 أحرف على الأقل)';
  if (title.length > LIMITS.title) return 'العنوان أطول من المسموح';
  if (i.summary.length > LIMITS.summary) return 'الملخص أطول من المسموح';
  if (i.body.length > LIMITS.body) return 'النص أطول من المسموح';
  if (!(i.type in CONTENT_TYPE_LABELS)) return 'نوع المحتوى غير معروف';
  if (!(i.category in CONTENT_CATEGORY_LABELS)) return 'التصنيف غير معروف';
  if (HTML_LIKE.test(`${i.title} ${i.summary} ${i.body} ${i.tags.join(' ')}`)) return 'لا يُسمح بوسوم HTML أو روابط برمجية في النص';
  if (i.tags.length > LIMITS.tags) return `الوسوم حتى ${LIMITS.tags} وسوم`;
  if (new Set(i.tags).size !== i.tags.length) return 'وسم مكرر';
  if (i.tags.some((t) => t.length < 2 || t.length > LIMITS.tagLen)) return `طول الوسم بين 2 و${LIMITS.tagLen} حرفًا`;
  if (i.cover && !isAllowedImage(i.cover)) return 'مسار الغلاف غير مسموح (صور الهوية أو مخزن المشروع فقط)';
  if (i.media.length > LIMITS.media) return `الروابط حتى ${LIMITS.media}`;
  const bad = i.media.find((m): m is InvalidLink => !m.ok);
  if (bad) return `رابط غير صالح: ${bad.error}`;
  if ((i.images ?? []).length > LIMITS.images || (i.files ?? []).length > LIMITS.files) return `حتى ${LIMITS.images} صورة و${LIMITS.files} ملفات`;
  if (!(i.images ?? []).every(isAllowedImage) || !(i.files ?? []).every(isAttachment)) return 'ملف مرفق غير مسموح';
  const has = (kind: Attachment['kind']) => (i.files ?? []).some((f) => f.kind === kind);
  const ok = i.media.filter((m): m is ParsedLink => m.ok);
  if (NEEDS_VIDEO_LINK.includes(i.type) && !has('video') && !ok.some(isVideoLink)) return 'هذا النوع يتطلب ملف فيديو أو رابط فيديو صالحًا (Facebook أو YouTube أو ملف فيديو على Drive أو رابط ملف فيديو)';
  if (i.type === 'document' && !has('document') && !ok.some(isDocumentLink)) return 'المستند يتطلب ملف PDF أو رابط Google Drive أو مستند Google أو رابط ملف مستند (PDF أو Word أو Excel أو PowerPoint)';
  return null;
}

export const normaliseTags = (raw: string): string[] => [...new Set(raw.split(/[,،\n]/).map((t) => t.trim().replace(/\s+/g, ' ')).filter(Boolean))];

/** Fields whose change after approval invalidates the approval (the item goes back to review). Tags, category and flags do not. */
export function isMaterialChange(item: ContentItem, next: Partial<Pick<ContentItem, 'title' | 'summary' | 'body' | 'media' | 'cover' | 'type' | 'images' | 'files'>>): boolean {
  const same = <T,>(a: T, b: T) => JSON.stringify(a) === JSON.stringify(b);
  return (next.title !== undefined && next.title !== item.title) || (next.summary !== undefined && next.summary !== item.summary) || (next.body !== undefined && next.body !== item.body)
    || (next.type !== undefined && next.type !== item.type) || (next.cover !== undefined && next.cover !== item.cover)
    || (next.images !== undefined && !same(next.images, item.images)) || (next.files !== undefined && !same(next.files, item.files ?? []))
    || (next.media !== undefined && !same(next.media.map((m) => m.url), item.media.map((m) => m.url)));
}

const NEXT: Record<ContentStatus, ContentStatus[]> = {
  draft: ['in_review'],
  in_review: ['draft', 'approved'],
  approved: ['scheduled', 'published', 'draft', 'in_review'],
  scheduled: ['published', 'approved', 'unpublished', 'in_review'],
  published: ['unpublished', 'in_review'],
  unpublished: ['draft', 'approved', 'in_review'],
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
  const leavingPublic = to === 'unpublished' || to === 'draft' || to === 'in_review';
  return {
    ...item, status: to, scheduledAt: to === 'scheduled' ? opts.scheduledAt : to === 'published' ? undefined : item.scheduledAt,
    publishedAt: to === 'published' ? now.toISOString() : item.publishedAt, updatedAt: now.toISOString(),
    // a withdrawn or returned item cannot keep public emphasis
    pinned: leavingPublic ? false : item.pinned, breaking: leavingPublic ? false : item.breaking,
    revisions: [...item.revisions, { at: now.toISOString(), by: actor.id, note, title: item.title }],
  };
}

/** Public visibility: published, or scheduled whose time has come. Nothing else ever leaves the internal system. */
export function isPublic(item: ContentItem, now = new Date()): boolean {
  if (item.status === 'published') return true;
  return item.status === 'scheduled' && !!item.scheduledAt && new Date(item.scheduledAt).getTime() <= now.getTime();
}

/** Strip every internal field before a record is handed to the public site. `relatedEvents` is filled by the selector with PUBLIC events only. */
export function toPublic(item: ContentItem) {
  const { id, type, title, summary, body, media, images, publishedAt, scheduledAt, demoSample, category, tags, cover, pinned, breaking, files = [] } = item;
  return { id, type, title, summary, body, media, images, cover, category, tags, pinned, breaking, publishedAt: publishedAt ?? scheduledAt, demoSample, files, unit: unitOf(item), relatedEvents: [] as { id: ID; title: string; startAt: string }[] };
}
export type PublicContent = ReturnType<typeof toPublic>;

export type ContentPatch = Partial<Pick<ContentItem, 'title' | 'summary' | 'body' | 'media' | 'images' | 'category' | 'tags' | 'cover' | 'files' | 'unit' | 'relatedEventIds'>>;
export function editContent(item: ContentItem, patch: ContentPatch, actor: Account, material: boolean): ContentItem {
  if (!can(actor, 'content.write')) throw new Error('غير مصرح بالتعديل');
  const now = new Date().toISOString();
  const back = material && ['approved', 'scheduled', 'published'].includes(item.status);
  return {
    ...item, ...patch, status: back ? 'in_review' : item.status, updatedAt: now,
    pinned: back ? false : item.pinned, breaking: back ? false : item.breaking,
    revisions: [...item.revisions, { at: now, by: actor.id, note: back ? 'تعديل جوهري — أُعيد للمراجعة' : 'تعديل', title: patch.title ?? item.title }],
  };
}

/** Pin / breaking flags: publishing authority only, never on a draft, breaking only for news-like types, and at most MAX_PINNED public pinned items. */
export function setFlags(item: ContentItem, flags: { pinned?: boolean; breaking?: boolean }, actor: Account, all: ContentItem[], now = new Date()): ContentItem {
  if (!can(actor, 'content.publish')) throw new Error('غير مصرح بتثبيت المحتوى أو وسمه عاجلًا');
  if (!isPublic(item, now) && item.status !== 'approved') throw new Error('التثبيت والعاجل للمحتوى المعتمد أو المنشور فقط');
  const pinned = flags.pinned ?? item.pinned; const breaking = flags.breaking ?? item.breaking;
  if (breaking && !BREAKING_TYPES.includes(item.type)) throw new Error('الوسم «عاجل» للأخبار والإعلانات والبيانات الصحفية فقط');
  if (pinned && !item.pinned && all.filter((x) => x.pinned && x.id !== item.id && isPublic(x, now)).length >= MAX_PINNED) throw new Error(`الحد الأقصى للمحتوى المثبت ${MAX_PINNED}`);
  return { ...item, pinned, breaking, updatedAt: now.toISOString(), revisions: [...item.revisions, { at: now.toISOString(), by: actor.id, note: `${pinned ? 'تثبيت' : 'إلغاء تثبيت'} · ${breaking ? 'عاجل' : 'غير عاجل'}`, title: item.title }] };
}
