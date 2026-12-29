import type { Account, ID, ISODate } from './types';
import { ROLE_KEYS, canGrantRole, isLeadershipRole, type RoleKey } from './roles';

/**
 * Invitations. Pure rules, mirrored in supabase/migrations/…0009 (invite_user / accept_invitation / confirm_invitation).
 *  - an invitation never creates an account or elevates anyone by itself
 *  - leadership roles cannot be offered by invitation at all
 *  - only the base roles activate automatically; anything more waits for leadership sign-off
 *  - the inviter and the invitee can never confirm
 */
export type InviteStatus = 'pending' | 'awaiting_review' | 'accepted' | 'declined' | 'revoked' | 'expired';
export interface Invitation {
  id: ID; email: string; roles: RoleKey[]; orgTitle?: string; invitedBy: ID; at: ISODate; expiresAt: ISODate; status: InviteStatus;
  acceptedBy?: ID; resolvedBy?: ID; resolvedAt?: ISODate;
}
/** Roles that activate on acceptance without further review: they carry no write or approval authority. */
export const BASE_ROLES: readonly RoleKey[] = ['trainee', 'member'];
export const INVITE_DEFAULT_DAYS = 7;
export const INVITE_MAX_DAYS = 30;
export const INVITE_MAX_ROLES = 5;
export const INVITE_STATUS_LABELS: Record<InviteStatus, string> = {
  pending: 'بانتظار القبول', awaiting_review: 'بانتظار تأكيد القيادة', accepted: 'مقبولة', declined: 'مرفوضة من المدعو', revoked: 'ملغاة', expired: 'منتهية',
};
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const normaliseEmail = (e: string) => e.trim().toLowerCase();

/** `pending` past its expiry reads as `expired` everywhere, even before anything marks it. */
export const effectiveStatus = (i: Invitation, now: Date): InviteStatus => (i.status === 'pending' && new Date(i.expiresAt) <= now ? 'expired' : i.status);
export const isOpen = (i: Invitation, now: Date) => { const s = effectiveStatus(i, now); return s === 'pending' || s === 'awaiting_review'; };
export const needsLeadershipSignoff = (roles: readonly RoleKey[]) => !roles.every((r) => BASE_ROLES.includes(r));

export function validateInvite(
  input: { email: string; roles: RoleKey[]; days: number; orgTitle?: string },
  inviter: Account, accounts: readonly Account[], invitations: readonly Invitation[], now: Date,
): string | null {
  const email = normaliseEmail(input.email);
  if (!EMAIL_RE.test(email) || email.length > 254) return 'البريد الإلكتروني غير صحيح';
  if (!Number.isInteger(input.days) || input.days < 1 || input.days > INVITE_MAX_DAYS) return `مدة الدعوة من 1 إلى ${INVITE_MAX_DAYS} يومًا`;
  if (email === inviter.email.toLowerCase()) return 'لا يمكنك دعوة نفسك';
  if ((input.orgTitle ?? '').length > 80) return 'المسمى الإداري أطول من المسموح';
  if (input.roles.length > INVITE_MAX_ROLES) return 'عدد الأدوار أكبر من المسموح';
  for (const r of input.roles) {
    if (!ROLE_KEYS.includes(r)) return 'دور غير معروف';
    if (isLeadershipRole(r)) return 'الأدوار القيادية لا تُمنح بالدعوة';
    const g = canGrantRole(inviter, { id: 'invitee', status: 'active', roles: [] }, r);
    if (!g.ok) return g.reason ?? 'لا يجوز منح هذا الدور';
  }
  const existing = accounts.find((a) => a.email.toLowerCase() === email);
  if (existing && ['active', 'suspended', 'banned'].includes(existing.status)) return 'يوجد حساب بهذا البريد بالفعل';
  if (invitations.some((i) => i.email === email && isOpen(i, now))) return 'توجد دعوة مفتوحة لهذا البريد';
  return null;
}
