import type { ContentItem, ContentStatus, ID, KbArticle, KbStatus } from '@/core/types';
import * as cnt from '@/core/content';
import type { Attachment } from '@/core/media';
import { can } from '@/core/roles';
import { parseMediaLink } from '@/core/links';
import { newId } from '../store';
import { must, now, type Kit } from './kit';
import type { ApprovalActions } from './approvals';

/** Site content and the organisational guide. */
export function contentActions({ st, upd }: Kit, { approvals }: { approvals: ApprovalActions }) {
  /* ───────── CMS ───────── */
  const content = {
    /** Parses and de-duplicates media links. The normalised source URL is the key (within the item and across other items); page links are references and may repeat. */
    _links(links: string[] | undefined, exceptId?: ID) {
      const media = (links ?? []).filter((l) => l.trim()).map((l) => parseMediaLink(l));
      const bad = media.find((m) => !m.ok);
      if (bad && !bad.ok) throw new Error(`رابط غير صالح: ${bad.error}`);
      const parsed = media.filter((m): m is Extract<typeof m, { ok: true }> => m.ok);
      const seen = new Set(st.db.content.filter((x) => x.id !== exceptId).flatMap((x) => x.media.filter((m) => m.kind !== 'facebook_page').map((m) => m.url)));
      for (const m of parsed) {
        if (m.kind === 'facebook_page') continue;
        if (seen.has(m.url)) throw new Error(`الرابط مكرر ومسجَّل مسبقًا: ${m.url}`);
        seen.add(m.url);
      }
      return parsed;
    },
    create(i: { type: ContentItem['type']; title: string; summary: string; body: string; links?: string[]; category?: ContentItem['category']; tags?: string[]; cover?: string; images?: string[]; files?: Attachment[]; unit?: string; relatedEventIds?: ID[] }): ContentItem {
      const me = st.require('content.write');
      const media = content._links(i.links);
      const meta = { type: i.type, title: i.title, summary: i.summary.trim(), body: i.body.trim(), category: i.category ?? 'general', tags: i.tags ?? [], cover: i.cover || undefined, media, images: i.images ?? [], files: i.files ?? [] };
      const err = cnt.validateContent(meta); if (err) throw new Error(err);
      const c: ContentItem = { id: newId('ct'), ...meta, title: meta.title.trim(), ...(i.unit ? { unit: i.unit } : {}), pinned: false, breaking: false, relatedEventIds: i.relatedEventIds ?? [], status: 'draft', author: me.id, createdAt: now(), updatedAt: now(), demoSample: false, revisions: [{ at: now(), by: me.id, note: 'إنشاء', title: meta.title.trim() }] };
      st.commit((d) => ({ ...d, content: [...d.content, c] }), { action: 'content_create', entity: 'content', entityId: c.id, detail: c.title });
      return c;
    },
    /** `material` is derived from what actually changed unless the caller states it: tags, category and related events never invalidate an approval. */
    edit(id: ID, patch: { title?: string; summary?: string; body?: string; links?: string[]; category?: ContentItem['category']; tags?: string[]; cover?: string; images?: string[]; files?: Attachment[]; relatedEventIds?: ID[] }, material?: boolean) {
      const me = st.requireUser();
      const c = must(st.db.content.find((x) => x.id === id), 'المحتوى غير موجود');
      const media = patch.links ? content._links(patch.links, id) : undefined;
      const next = { title: patch.title ?? c.title, summary: patch.summary ?? c.summary, body: patch.body ?? c.body, category: patch.category ?? c.category, tags: patch.tags ?? c.tags, cover: patch.cover === undefined ? c.cover : patch.cover || undefined, media: media ?? c.media, images: patch.images ?? c.images, files: patch.files ?? c.files ?? [] };
      const err = cnt.validateContent({ type: c.type, ...next }); if (err) throw new Error(err);
      const isMaterial = material ?? cnt.isMaterialChange(c, { title: next.title.trim(), summary: next.summary, body: next.body, cover: next.cover, media: next.media, images: next.images, files: next.files });
      upd('content', id, () => cnt.editContent(c, { title: next.title.trim(), summary: next.summary, body: next.body, category: next.category, tags: next.tags, cover: next.cover, media: next.media, images: next.images, files: next.files, ...(patch.relatedEventIds ? { relatedEventIds: patch.relatedEventIds } : {}) }, me, isMaterial));
      st.commit((d) => d, { action: 'content_edit', entity: 'content', entityId: id, detail: c.title });
    },
    /** Pin / breaking: publishing authority only (content.publish). */
    setFlags(id: ID, flags: { pinned?: boolean; breaking?: boolean }) {
      const me = st.requireUser();
      const c = must(st.db.content.find((x) => x.id === id), 'المحتوى غير موجود');
      upd('content', id, () => cnt.setFlags(c, flags, me, st.db.content));
      st.commit((d) => d, { action: 'content_flags', entity: 'content', entityId: id, detail: `${c.title} · pinned=${flags.pinned ?? c.pinned} breaking=${flags.breaking ?? c.breaking}` });
    },
    move(id: ID, to: ContentStatus, scheduledAt?: string) {
      const me = st.requireUser();
      const c = must(st.db.content.find((x) => x.id === id), 'المحتوى غير موجود');
      upd('content', id, () => cnt.moveContent(c, to, me, st.db.approvals, { scheduledAt }));
      st.commit((d) => d, { action: `content_${to}`, entity: 'content', entityId: id, detail: c.title });
      if (to === 'in_review') st.notify(st.db.accounts.filter((a) => can(a, 'content.approve') && a.id !== me.id).map((a) => a.id), { category: 'content', title: 'محتوى بانتظار المراجعة', body: c.title, link: '/app/cms' });
    },
    requestPublish(id: ID) {
      const c = must(st.db.content.find((x) => x.id === id), 'المحتوى غير موجود');
      const r = approvals.request({ kind: 'publish', title: `اعتماد نشر: ${c.title}`, subject: { type: 'content', id } });
      upd('content', id, (x) => ({ ...x, approvalId: r.id, status: x.status === 'draft' ? 'in_review' : x.status }));
    },
  };

  /* ───────── knowledge base ───────── */
  const kb = {
    save(a: Partial<KbArticle> & { title: string; section: KbArticle['section'] }) {
      const me = st.require('kb.manage');
      if (!a.title.trim()) throw new Error('العنوان مطلوب');
      const ex = a.id ? st.db.kb.find((x) => x.id === a.id) : undefined;
      const art: KbArticle = { id: ex?.id ?? newId('kb'), section: a.section, title: a.title.trim(), body: (a.body ?? ex?.body ?? '').trim(), tags: a.tags ?? ex?.tags ?? [], status: 'draft', source: a.source ?? ex?.source ?? null, updatedAt: now(), demoSample: false, role: a.role ?? ex?.role };
      st.commit((d) => ({ ...d, kb: ex ? d.kb.map((x) => (x.id === art.id ? art : x)) : [...d.kb, art] }), { action: 'kb_save', entity: 'kb', entityId: art.id, detail: `${me.id}:${art.title}` });
    },
    /** draft → in_review (kb.manage) → approved (kb.review, internal) → published (kb.publish, public). Never skips a step. */
    move(id: ID, to: KbStatus) {
      const me = st.requireUser();
      const a = must(st.db.kb.find((x) => x.id === id), 'المقال غير موجود');
      const order: KbStatus[] = ['draft', 'in_review', 'approved', 'published'];
      const from = order.indexOf(a.status); const target = order.indexOf(to);
      if (target !== from + 1 && !(target < from)) throw new Error('لا يمكن تخطي مرحلة المراجعة');
      const need = to === 'published' ? 'kb.publish' : to === 'approved' ? 'kb.review' : 'kb.manage';
      if (!can(me, need)) throw new Error('غير مصرح بهذه المرحلة');
      if (to === 'published' && a.demoSample) throw new Error('المحتوى التجريبي لا يُنشر للعموم');
      upd('kb', id, (x) => ({ ...x, status: to, reviewedBy: me.id, updatedAt: now() }));
      st.commit((d) => d, { action: `kb_${to}`, entity: 'kb', entityId: id, detail: a.title });
    },
  };

  return { content, kb };
}
