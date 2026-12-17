import type { ID, ISODate } from './types';

/**
 * Legal documents and the consent log — pure rules.
 *  - Every document starts as a DRAFT and stays one until a holder of `legal.approve` approves it. No role holds that permission
 *    by default: approval is a decision of the owner, made through a reviewed change, never an automatic step.
 *  - Consent can only be recorded for an APPROVED document and for its CURRENT version. A material edit raises the version,
 *    drops the approval and makes every earlier consent stop counting. Consents are append-only (withdrawal is a new entry).
 *  - Demo documents (`demo: true`) exist only to show the flow in Preview and are labelled as having no legal effect.
 */
export const LEGAL_KINDS = ['terms', 'privacy', 'acceptable_use', 'cookies', 'retention', 'ip_notice', 'demo'] as const;
export type LegalKind = (typeof LEGAL_KINDS)[number];
export const LEGAL_KIND_LABELS: Record<LegalKind, string> = {
  terms: 'شروط الاستخدام', privacy: 'سياسة الخصوصية', acceptable_use: 'سياسة الاستخدام المقبول', cookies: 'التخزين المحلي وملفات الارتباط',
  retention: 'سياسة الاحتفاظ بالبيانات', ip_notice: 'إشعار الملكية الفكرية والحقوق', demo: 'وثيقة تجريبية (لا أثر قانوني)',
};
export type LegalStatus = 'draft' | 'in_review' | 'approved' | 'retired';
export interface LegalDoc {
  id: ID; kind: LegalKind; title: string; summary: string; body: string; version: number; status: LegalStatus; demo?: boolean;
  submittedBy?: ID; approvedBy?: ID; approvedAt?: ISODate; updatedAt: ISODate;
  revisions: { at: ISODate; by: ID; note: string; version: number }[];
}
export interface Consent { id: ID; userId: ID; docId: ID; version: number; kind: 'accepted' | 'withdrawn'; at: ISODate }

export const MAX_BODY = 20_000;
export function validateLegal(d: Pick<LegalDoc, 'title' | 'summary' | 'body'>): string | null {
  if (!d.title.trim()) return 'عنوان الوثيقة مطلوب';
  if (d.title.length > 160 || d.summary.length > 400) return 'النص أطول من المسموح';
  if (!d.body.trim()) return 'نص الوثيقة مطلوب';
  if (d.body.length > MAX_BODY) return 'نص الوثيقة أطول من المسموح';
  if (/<[a-z!/][^>]*>|javascript:|data:text\/html/i.test(`${d.title} ${d.summary} ${d.body}`)) return 'لا يُسمح بوسوم HTML أو روابط برمجية';
  return null;
}
/** A change to any of these is material: it needs a new version and a new approval. */
export const isMaterialLegalEdit = (a: Pick<LegalDoc, 'title' | 'summary' | 'body' | 'kind'>, b: Pick<LegalDoc, 'title' | 'summary' | 'body' | 'kind'>) =>
  a.title !== b.title || a.summary !== b.summary || a.body !== b.body || a.kind !== b.kind;

export const canConsentTo = (d: LegalDoc): boolean => d.status === 'approved';
/** The user's standing on one document: the latest entry for the CURRENT version decides; older versions never count. */
export function consentState(consents: Consent[], userId: ID, d: LegalDoc): 'accepted' | 'withdrawn' | 'none' {
  const mine = consents.filter((c) => c.userId === userId && c.docId === d.id && c.version === d.version);
  const last = mine[mine.length - 1];
  return last ? last.kind : 'none';
}
/** Approved documents this user has not accepted at their current version. Drafts never create an obligation. */
export const pendingConsents = (docs: LegalDoc[], consents: Consent[], userId: ID): LegalDoc[] =>
  docs.filter((d) => d.status === 'approved' && consentState(consents, userId, d) !== 'accepted');
/** Aggregated acceptance for the current version of a document (counts only; no per-person view outside the log). */
export function acceptanceCount(consents: Consent[], d: LegalDoc, userIds: ID[]): { accepted: number; of: number } {
  return { accepted: userIds.filter((u) => consentState(consents, u, d) === 'accepted').length, of: userIds.length };
}
