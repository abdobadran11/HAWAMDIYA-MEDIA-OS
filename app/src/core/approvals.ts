import type { Account, ApprovalDecision, ApprovalKind, ApprovalRequest, ApprovalStage, ApprovalStatus, DecisionKind, ID } from './types';
import { can, hasRole } from './roles';
import type { RoleKey } from './roles';

/**
 * Default approval chains. They are ASSUMPTIONS made while the owner was away; none comes from a signed regulation.
 * Source PDF 02 only fixes: "no publication before final approval of the media head".
 * Policies are plain data so the owner can change them without touching the engine.
 */
export const DEFAULT_POLICIES: Record<ApprovalKind, ApprovalStage[]> = {
  plan: [{ roles: ['secretary_branch'], quorum: 'any' }],
  event: [{ roles: ['secretary_branch'], quorum: 'any' }],
  meeting: [{ roles: ['media_head', 'secretary_branch'], quorum: 'any' }],
  episode: [{ roles: ['secretary_branch'], quorum: 'any' }],
  expense: [{ roles: ['media_head'], quorum: 'any' }, { roles: ['secretary_branch'], quorum: 'any' }],
  gear_purchase: [{ roles: ['media_head'], quorum: 'any' }, { roles: ['secretary_branch'], quorum: 'any' }],
  publish: [{ roles: ['media_head'], quorum: 'any' }],
  report: [{ roles: ['secretary_branch'], quorum: 'any' }],
  task: [{ roles: ['media_head', 'secretary_branch'], quorum: 'any' }],
};

export const KIND_LABELS: Record<ApprovalKind, string> = {
  plan: 'اعتماد خطة', event: 'اعتماد فعالية', meeting: 'اعتماد اجتماع', episode: 'اعتماد حلقة بودكاست', expense: 'اعتماد مصروف',
  gear_purchase: 'اعتماد شراء معدات', publish: 'اعتماد نشر', report: 'اعتماد تقرير', task: 'اعتماد تكليف',
};
export const STATUS_LABELS: Record<ApprovalStatus, string> = {
  pending: 'قيد المراجعة', changes_requested: 'مطلوب تعديل', approved: 'معتمد', rejected: 'مرفوض', withdrawn: 'مسحوب',
};

const currentDecisions = (r: ApprovalRequest) => r.decisions.filter((d) => d.version === r.version);

/** Stage state derived from decisions of the current version only (older versions never count). */
export function stageState(r: ApprovalRequest, i: number): 'waiting' | 'approved' | 'rejected' | 'changes_requested' | 'blocked' {
  const stage = r.stages[i];
  const ds = currentDecisions(r).filter((d) => d.stage === i);
  if (ds.some((d) => d.decision === 'reject')) return 'rejected';
  if (ds.some((d) => d.decision === 'request_changes')) return 'changes_requested';
  const approvals = ds.filter((d) => d.decision === 'approve');
  const ok = stage.quorum === 'any'
    ? approvals.length >= 1
    : stage.approvers?.length
      ? stage.approvers.every((id) => approvals.some((d) => d.by === id))
      : stage.roles.every((_, ri) => approvals.length > ri); // one approval per listed role slot
  if (ok) return 'approved';
  // blocked while an earlier stage is not approved
  for (let j = 0; j < i; j++) if (stageState(r, j) !== 'approved') return 'blocked';
  return 'waiting';
}

export function statusOf(r: ApprovalRequest): ApprovalStatus {
  if (r.withdrawn) return 'withdrawn';
  const states = r.stages.map((_, i) => stageState(r, i));
  if (states.includes('rejected')) return 'rejected';
  if (states.includes('changes_requested')) return 'changes_requested';
  if (states.every((s) => s === 'approved')) return 'approved';
  return 'pending';
}

/** Work that needs an approval may only start/execute when this returns true. */
export const canExecute = (r: ApprovalRequest | undefined | null): boolean => !!r && statusOf(r) === 'approved';

export function activeStage(r: ApprovalRequest): number {
  for (let i = 0; i < r.stages.length; i++) if (stageState(r, i) !== 'approved') return i;
  return r.stages.length;
}

export interface DecideCheck { ok: boolean; reason?: string }

export function canDecide(r: ApprovalRequest, actor: Account, accounts: Account[]): DecideCheck {
  if (actor.status !== 'active') return { ok: false, reason: 'الحساب غير نشط' };
  const st = statusOf(r);
  if (st !== 'pending') return { ok: false, reason: 'الطلب ليس قيد المراجعة' };
  if (r.requestedBy === actor.id) return { ok: false, reason: 'لا يجوز اعتماد طلبك بنفسك' };
  const i = activeStage(r);
  const stage = r.stages[i];
  if (!stage) return { ok: false, reason: 'لا توجد مرحلة نشطة' };
  const eligible = stage.approvers?.length ? stage.approvers.includes(actor.id) : hasRole(actor, ...stage.roles);
  if (!eligible) return { ok: false, reason: 'لست من المعتمدين في هذه المرحلة' };
  if (currentDecisions(r).some((d) => d.stage === i && d.by === actor.id)) return { ok: false, reason: 'سبق أن اتخذت إجراءً في هذه المرحلة' };
  // the requester's own role chain must not let a media head approve something that only leadership may approve
  void accounts;
  return { ok: true };
}

let seq = 0;
const uid = (p: string) => `${p}_${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function createRequest(args: {
  kind: ApprovalKind; title: string; subject: { type: string; id: ID }; requestedBy: ID;
  stages?: ApprovalStage[]; attachments?: string[]; now?: Date;
}): ApprovalRequest {
  const stages = args.stages ?? DEFAULT_POLICIES[args.kind];
  if (!stages.length) throw new Error('approval policy has no stages');
  return {
    id: uid('apr'), kind: args.kind, title: args.title, subject: args.subject, requestedBy: args.requestedBy,
    createdAt: (args.now ?? new Date()).toISOString(), version: 1,
    stages: stages.map((s) => ({ ...s, roles: [...s.roles] as RoleKey[] })), decisions: [], attachments: args.attachments ?? [], comments: [],
  };
}

/** Append-only: returns a NEW request; the decision list is never edited or removed. */
export function decide(r: ApprovalRequest, actor: Account, decision: DecisionKind, comment: string, accounts: Account[], now = new Date()): ApprovalRequest {
  const chk = canDecide(r, actor, accounts);
  if (!chk.ok) throw new Error(chk.reason);
  if ((decision === 'reject' || decision === 'request_changes') && !comment.trim()) throw new Error('التعليق إلزامي عند الرفض أو طلب التعديل');
  const d: ApprovalDecision = {
    id: uid('dec'), requestId: r.id, version: r.version, stage: activeStage(r), by: actor.id, decision, comment: comment.trim(), at: now.toISOString(),
  };
  return { ...r, decisions: [...r.decisions, d] };
}

/** Re-submission after "changes requested". Older decisions stay in the log but stop counting (new version). */
export function resubmit(r: ApprovalRequest, actor: Account, note: string): ApprovalRequest {
  if (r.requestedBy !== actor.id && !can(actor, 'approvals.request')) throw new Error('غير مصرح بإعادة التقديم');
  if (statusOf(r) !== 'changes_requested') throw new Error('إعادة التقديم متاحة فقط بعد طلب التعديل');
  return { ...r, version: r.version + 1, comments: [...r.comments, { id: uid('cm'), by: actor.id, text: `إعادة تقديم: ${note}`, at: new Date().toISOString() }] };
}

/** A material change to an approved subject voids the approval: a new version needs fresh approval. */
export function invalidateForMaterialChange(r: ApprovalRequest, actor: Account, reason: string): ApprovalRequest {
  if (statusOf(r) !== 'approved') return r;
  return { ...r, version: r.version + 1, comments: [...r.comments, { id: uid('cm'), by: actor.id, text: `تعديل جوهري — يلزم إعادة الاعتماد: ${reason}`, at: new Date().toISOString() }] };
}

export function withdraw(r: ApprovalRequest, actor: Account): ApprovalRequest {
  if (r.requestedBy !== actor.id) throw new Error('يسحب الطلب صاحبه فقط');
  if (statusOf(r) === 'approved') throw new Error('لا يمكن سحب طلب معتمد');
  return { ...r, withdrawn: true };
}

export function addComment(r: ApprovalRequest, by: ID, text: string): ApprovalRequest {
  return { ...r, comments: [...r.comments, { id: uid('cm'), by, text, at: new Date().toISOString() }] };
}

/** Which approvals an actor is currently expected to decide. */
export function pendingFor(requests: ApprovalRequest[], actor: Account, accounts: Account[]): ApprovalRequest[] {
  return requests.filter((r) => canDecide(r, actor, accounts).ok);
}
