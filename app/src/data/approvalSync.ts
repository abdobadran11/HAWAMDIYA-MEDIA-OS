import type { ApprovalRequest, DecisionKind } from '@/core/types';
import type { ApprovalStage } from '@/core/types';

/**
 * Approvals never travel as documents: a client that could write a decision could forge one. A local change is translated into the
 * operation the person performed, and the database performs it again under its own rules (stage, role, not your own request).
 */
export type ApprovalOp =
  | { op: 'request'; localId: string; kind: string; title: string; subjectType: string; subjectId: string }
  | { op: 'decide'; id: string; decision: DecisionKind; comment: string }
  | { op: 'resubmit'; id: string }
  | { op: 'void'; id: string; reason: string }
  | { op: 'withdraw'; id: string }
  | { op: 'comment'; id: string; text: string };

/** What the person did between two snapshots. Withdrawal has no database function yet, so the gateway refuses it and the screen is restored. */
export function diffApprovals(prev: ApprovalRequest[], next: ApprovalRequest[]): ApprovalOp[] {
  if (prev === next) return [];
  const before = new Map(prev.map((r) => [r.id, r])); const out: ApprovalOp[] = [];
  for (const r of next) {
    const old = before.get(r.id);
    if (old === r) continue;
    if (!old) { out.push({ op: 'request', localId: r.id, kind: r.kind, title: r.title, subjectType: r.subject.type, subjectId: r.subject.id }); continue; }
    if (r.withdrawn && !old.withdrawn) { out.push({ op: 'withdraw', id: r.id }); continue; }
    const notes = r.comments.slice(old.comments.length);
    if (r.version > old.version) {
      const wanted = old.decisions.some((d) => d.version === old.version && d.decision === 'request_changes');
      out.push(wanted ? { op: 'resubmit', id: r.id } : { op: 'void', id: r.id, reason: notes[0]?.text ?? '' });
    }
    for (const d of r.decisions.slice(old.decisions.length)) out.push({ op: 'decide', id: r.id, decision: d.decision, comment: d.comment });
    for (const c of notes) out.push({ op: 'comment', id: r.id, text: c.text });
  }
  return out;
}

type Row = Record<string, unknown>;
export function mapApprovals(requests: Row[], decisions: Row[], comments: Row[]): ApprovalRequest[] {
  const of = (rows: Row[], id: string) => rows.filter((x) => String(x.request_id) === id).sort((a, b) => Number(a.id) - Number(b.id));
  return requests.map((r) => {
    const id = String(r.id);
    return {
      id, kind: r.kind, title: String(r.title ?? ''), subject: { type: String(r.subject_type), id: String(r.subject_id) }, requestedBy: String(r.requested_by), createdAt: String(r.created_at),
      version: Number(r.version), stages: (r.stages ?? []) as ApprovalStage[], withdrawn: r.withdrawn === true, attachments: [],
      decisions: of(decisions, id).map((d) => ({ id: String(d.id), requestId: id, version: Number(d.version), stage: Number(d.stage), by: String(d.decided_by), decision: d.decision as DecisionKind, comment: String(d.comment ?? ''), at: String(d.decided_at) })),
      comments: of(comments, id).map((c) => ({ id: String(c.id), by: String(c.author), text: String(c.body), at: String(c.at) })),
    } as ApprovalRequest;
  });
}
