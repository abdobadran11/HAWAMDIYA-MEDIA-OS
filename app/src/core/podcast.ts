import type { Account, ApprovalRequest, Episode, PodcastStageState } from './types';
import { PODCAST_STAGE_COUNT } from './types';
import { can } from './roles';
import { canExecute } from './approvals';

/** The 23 production stages as listed by the owner's brief (section 13). */
export const PODCAST_STAGES: { index: number; name: string; needs?: 'plan' | 'publish'; gate?: boolean }[] = [
  { index: 1, name: 'اقتراح الحلقة' },
  { index: 2, name: 'تحديد الموضوع' },
  { index: 3, name: 'اختيار الضيف' },
  { index: 4, name: 'إعداد ملف الضيف' },
  { index: 5, name: 'إعداد الأسئلة' },
  { index: 6, name: 'إعداد السيناريو' },
  { index: 7, name: 'طلب الاعتماد', needs: 'plan', gate: true },
  { index: 8, name: 'إرسال الدعوة' },
  { index: 9, name: 'تأكيد الحضور' },
  { index: 10, name: 'جدولة التصوير' },
  { index: 11, name: 'تحديد فريق الإنتاج' },
  { index: 12, name: 'تجهيز المعدات' },
  { index: 13, name: 'التصوير' },
  { index: 14, name: 'تسجيل المواد الخام' },
  { index: 15, name: 'المونتاج' },
  { index: 16, name: 'تصميم الغلاف' },
  { index: 17, name: 'مراجعة المحتوى' },
  { index: 18, name: 'اعتماد النشر', needs: 'publish', gate: true },
  { index: 19, name: 'جدولة النشر' },
  { index: 20, name: 'إضافة رابط الحلقة' },
  { index: 21, name: 'إضافة المقاطع القصيرة' },
  { index: 22, name: 'أرشفة الحلقة' },
  { index: 23, name: 'التقرير النهائي' },
];

export function newStages(): PodcastStageState[] {
  return PODCAST_STAGES.map((s) => ({ index: s.index, status: 'todo', cost: 0, taskIds: [] }));
}

export function currentStage(ep: Episode): number {
  const next = ep.stages.find((s) => s.status === 'todo' || s.status === 'doing');
  return next ? next.index : PODCAST_STAGE_COUNT + 1;
}

export function progressOf(ep: Episode): number {
  const done = ep.stages.filter((s) => s.status === 'done' || s.status === 'skipped').length;
  return Math.round((done / ep.stages.length) * 100);
}

export const episodeCost = (ep: Episode) => ep.stages.reduce((a, s) => a + (s.cost || 0), 0);

/**
 * A stage can be completed only when every earlier stage is done/skipped, and — for gate stages —
 * the required approval request is fully approved. Stages after a gate cannot start before the gate is passed.
 */
export function canCompleteStage(ep: Episode, index: number, actor: Account, approvals: ApprovalRequest[]): { ok: boolean; reason?: string } {
  if (!can(actor, 'podcast.manage') && ep.stages[index - 1]?.ownerId !== actor.id) return { ok: false, reason: 'غير مصرح بإدارة هذه المرحلة' };
  const st = ep.stages[index - 1];
  if (!st) return { ok: false, reason: 'مرحلة غير موجودة' };
  if (st.status === 'done') return { ok: false, reason: 'المرحلة مكتملة' };
  const earlier = ep.stages.slice(0, index - 1).find((s) => s.status === 'todo' || s.status === 'doing');
  if (earlier) return { ok: false, reason: `أكمل أولًا المرحلة ${earlier.index}: ${PODCAST_STAGES[earlier.index - 1].name}` };
  const meta = PODCAST_STAGES[index - 1];
  if (meta.gate && meta.needs) {
    const id = ep.approvalIds[meta.needs];
    const req = approvals.find((a) => a.id === id);
    if (!canExecute(req)) return { ok: false, reason: 'هذه المرحلة تتطلب اعتمادًا مكتملًا قبل المتابعة' };
  }
  return { ok: true };
}

export function completeStage(ep: Episode, index: number, actor: Account, approvals: ApprovalRequest[], now = new Date()): Episode {
  const c = canCompleteStage(ep, index, actor, approvals);
  if (!c.ok) throw new Error(c.reason);
  const stages = ep.stages.map((s) => (s.index === index ? { ...s, status: 'done' as const, doneAt: now.toISOString() } : s));
  return { ...ep, stages };
}

/** Public library: only published episodes with an approved publish request and a release link. */
export function isPublicEpisode(ep: Episode, approvals: ApprovalRequest[]): boolean {
  const pub = ep.stages[17];
  return pub?.status === 'done' && canExecute(approvals.find((a) => a.id === ep.approvalIds.publish)) && !!ep.releaseUrl;
}
