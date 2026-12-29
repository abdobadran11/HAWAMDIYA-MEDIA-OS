import type { Episode, ID } from '@/core/types';
import * as pod from '@/core/podcast';
import { parseMediaLink } from '@/core/links';
import { newId } from '../store';
import { must, now, type Kit } from './kit';
import type { ApprovalActions } from './approvals';

/** Podcast episodes. */
export function podcastActions({ st, acc, upd }: Kit, { approvals }: { approvals: ApprovalActions }) {
  /* ───────── podcast ───────── */
  const podcast = {
    create(i: { title: string; topic: string; secretariat: string }): Episode {
      const me = st.require('podcast.manage');
      if (!i.title.trim()) throw new Error('عنوان الحلقة مطلوب');
      const n = Math.max(0, ...st.db.episodes.map((e) => e.number)) + 1;
      const ep: Episode = { id: newId('ep'), number: n, title: i.title.trim(), topic: i.topic.trim(), secretariat: i.secretariat.trim(), stages: pod.newStages(), approvalIds: {}, shorts: [], archived: false, demoSample: false, createdAt: now() };
      st.commit((d) => ({ ...d, episodes: [...d.episodes, ep] }), { action: 'episode_create', entity: 'episode', entityId: ep.id, detail: `${ep.title} (${me.id})` });
      return ep;
    },
    setStage(id: ID, index: number, patch: { ownerId?: ID; dueAt?: string; cost?: number; note?: string }) {
      st.require('podcast.manage');
      if (patch.cost != null && (!Number.isFinite(patch.cost) || patch.cost < 0)) throw new Error('التكلفة غير صحيحة');
      if (patch.ownerId && acc(patch.ownerId)?.status !== 'active') throw new Error('المسؤول غير نشط');
      upd('episodes', id, (e) => ({ ...e, stages: e.stages.map((s) => (s.index === index ? { ...s, ...patch } : s)) }));
    },
    complete(id: ID, index: number) {
      const me = st.requireUser();
      const e = must(st.db.episodes.find((x) => x.id === id), 'الحلقة غير موجودة');
      const next = pod.completeStage(e, index, me, st.db.approvals);
      upd('episodes', id, () => next);
      st.commit((d) => d, { action: 'episode_stage_done', entity: 'episode', entityId: id, detail: `${index}: ${pod.PODCAST_STAGES[index - 1].name}` });
      const nxt = pod.PODCAST_STAGES[index];
      if (nxt) { const owner = next.stages[index]?.ownerId; if (owner) st.notify([owner], { category: 'podcast', title: 'حان دور مرحلتك في الحلقة', body: `${e.title} — ${nxt.name}`, link: '/app/podcast' }); }
    },
    requestApproval(id: ID, which: 'plan' | 'publish') {
      const e = must(st.db.episodes.find((x) => x.id === id), 'الحلقة غير موجودة');
      const r = approvals.request({ kind: which === 'plan' ? 'episode' : 'publish', title: `${which === 'plan' ? 'اعتماد حلقة' : 'اعتماد نشر حلقة'}: ${e.title}`, subject: { type: 'episode', id } });
      upd('episodes', id, (x) => ({ ...x, approvalIds: { ...x.approvalIds, [which]: r.id } }));
    },
    setRelease(id: ID, url: string) {
      st.require('podcast.manage');
      const p = parseMediaLink(url);
      if (!p.ok) throw new Error(p.error);
      upd('episodes', id, (e) => ({ ...e, releaseUrl: p }));
    },
    addShort(id: ID, url: string) {
      st.require('podcast.manage');
      const p = parseMediaLink(url);
      if (!p.ok) throw new Error(p.error);
      upd('episodes', id, (e) => ({ ...e, shorts: [...e.shorts, p] }));
    },
    saveGuest(episodeId: ID, g: { displayName: string; officialTitle: string; secretariat: string; phone: string; topPoints: string[]; consentSigned: boolean }) {
      st.require('podcast.manage');
      if (!g.displayName.trim() || !g.officialTitle.trim()) throw new Error('اسم الضيف وصفته مطلوبان');
      const ex = st.db.guests.find((x) => x.episodeId === episodeId);
      const sheet = { id: ex?.id ?? newId('gs'), episodeId, ...g, signedAt: g.consentSigned ? ex?.signedAt ?? now() : undefined };
      st.commit((d) => ({ ...d, guests: ex ? d.guests.map((x) => (x.id === sheet.id ? sheet : x)) : [...d.guests, sheet] }), { action: 'guest_sheet_save', entity: 'guest', entityId: sheet.id, detail: 'ملف ضيف' });
      upd('episodes', episodeId, (e) => ({ ...e, guestSheetId: sheet.id }));
    },
    finalReport(id: ID, text: string) {
      st.require('podcast.manage');
      if (!text.trim()) throw new Error('اكتب التقرير');
      upd('episodes', id, (e) => ({ ...e, finalReport: text.trim() }));
    },
  };

  return podcast;
}
