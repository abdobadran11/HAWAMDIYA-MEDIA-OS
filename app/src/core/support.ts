import type { ID, ISODate } from './types';

/**
 * Support tickets — pure rules (no storage, no clock of its own).
 *  - Lifecycle: new → reviewing → in progress → awaiting the requester → resolved → closed, plus a reopen. EVERY transition records who, when and a reason.
 *  - Visibility: a requester sees only their own tickets; a support handler (`support.manage`) sees all. Internal notes are never shown to the requester.
 *  - A ticket must not carry secrets or identity numbers: the text is checked before it is stored.
 *  - Reports are aggregates only: no requester, no title, no text.
 */
export const TICKET_KINDS = ['technical', 'administrative', 'bug', 'suggestion'] as const;
export type TicketKind = (typeof TICKET_KINDS)[number];
export const TICKET_KIND_LABELS: Record<TicketKind, string> = {
  technical: 'مشكلة فنية', administrative: 'مشكلة إدارية أو صلاحيات', bug: 'بلاغ عن خلل', suggestion: 'اقتراح تطوير',
};

export const TICKET_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];
export const PRIORITY_LABELS: Record<TicketPriority, string> = { low: 'منخفضة', normal: 'عادية', high: 'مرتفعة', urgent: 'عاجلة' };
/** First-response targets in hours (a target for the demo reports, not a contractual commitment). */
export const FIRST_RESPONSE_HOURS: Record<TicketPriority, number> = { urgent: 4, high: 8, normal: 24, low: 72 };

export const TICKET_STATUSES = ['new', 'reviewing', 'in_progress', 'awaiting_user', 'resolved', 'closed'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export const STATUS_LABELS: Record<TicketStatus, string> = {
  new: 'جديدة', reviewing: 'قيد المراجعة', in_progress: 'قيد المعالجة', awaiting_user: 'انتظار رد المستخدم', resolved: 'تم الحل', closed: 'مغلقة',
};

/** Allowed moves for a handler. Reopening is a separate, always-reasoned action (see `canReopen`). */
export const TRANSITIONS: Record<TicketStatus, readonly TicketStatus[]> = {
  new: ['reviewing', 'closed'],
  reviewing: ['in_progress', 'awaiting_user', 'resolved', 'closed'],
  in_progress: ['reviewing', 'awaiting_user', 'resolved'],
  awaiting_user: ['in_progress', 'resolved', 'closed'],
  resolved: ['closed'],
  closed: [],
};
export const isOpen = (s: TicketStatus) => s !== 'resolved' && s !== 'closed';
export const canTransition = (from: TicketStatus, to: TicketStatus) => TRANSITIONS[from].includes(to);

export interface TicketMessage { id: ID; authorId: ID; at: ISODate; body: string; /** internal note: handlers only */ internal: boolean }
export interface TicketLog { id: ID; at: ISODate; actorId: ID; action: 'created' | 'status' | 'assigned' | 'priority' | 'kind' | 'reopened' | 'rated'; from?: string; to?: string; reason: string }
export interface Ticket {
  id: ID; number: number; kind: TicketKind; priority: TicketPriority; status: TicketStatus; title: string; description: string; area: string;
  requesterId: ID; assigneeId?: ID; createdAt: ISODate; updatedAt: ISODate; firstResponseAt?: ISODate; resolvedAt?: ISODate; closedAt?: ISODate;
  reopenCount: number; rating?: { stars: number; comment: string; at: ISODate }; messages: TicketMessage[]; log: TicketLog[]; demo?: boolean;
}

export const ticketCode = (n: number) => `HMOS-T-${String(n).padStart(4, '0')}`;
export const MIN_REASON = 3;
export const REOPEN_WINDOW_DAYS = 14;
export const MAX_TITLE = 120;
export const MAX_BODY = 4000;

/** The product areas a ticket can point at; kept to the functions that actually exist in Preview. */
export const AREAS = ['account', 'permissions', 'plans_tasks', 'content', 'events_podcast', 'design', 'updates', 'other'] as const;
export const AREA_LABELS: Record<string, string> = {
  account: 'الحساب وتسجيل الدخول', permissions: 'الأدوار والصلاحيات', plans_tasks: 'الخطط والمهام', content: 'الأخبار والنشر',
  events_podcast: 'الفعاليات والبودكاست', design: 'الهوية البصرية', updates: 'التحديثات', other: 'أخرى',
};

/** Patterns that must never be stored in a ticket: credentials, tokens, keys and identity numbers. Returns the labels of what was found. */
const SENSITIVE: [RegExp, string][] = [
  [/(?:password|passwd|pwd|كلمة\s*(?:المرور|السر))\s*[:=：]\s*\S+/i, 'كلمة مرور'],
  [/\b(?:sk|pk|ghp|gho|ghs|github_pat|sbp|xox[bap])[-_][A-Za-z0-9_-]{12,}/, 'مفتاح أو رمز وصول'],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}/, 'رمز JWT'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'مفتاح خاص'],
  [/(?<![\d٠-٩])[23][\d٠-٩]{13}(?![\d٠-٩])/, 'رقم قومي'],
];
export const sensitiveFindings = (text: string): string[] => SENSITIVE.filter(([re]) => re.test(text)).map(([, l]) => l);

export function validateTicketInput(i: { kind: string; priority: string; title: string; description: string; area?: string }): string | null {
  if (!(TICKET_KINDS as readonly string[]).includes(i.kind)) return 'نوع التذكرة غير صالح';
  if (!(TICKET_PRIORITIES as readonly string[]).includes(i.priority)) return 'الأولوية غير صالحة';
  if (i.area !== undefined && !(AREAS as readonly string[]).includes(i.area)) return 'المجال غير صالح';
  if (!i.title.trim()) return 'عنوان التذكرة مطلوب';
  if (i.title.trim().length > MAX_TITLE) return 'العنوان أطول من المسموح';
  if (i.description.trim().length < 10) return 'اشرح المشكلة في عشرة أحرف على الأقل';
  if (i.description.length > MAX_BODY) return 'الوصف أطول من المسموح';
  if (/<[a-z!/][^>]*>|javascript:|data:text\/html/i.test(`${i.title} ${i.description}`)) return 'لا يُسمح بوسوم HTML أو روابط برمجية';
  const found = sensitiveFindings(`${i.title}\n${i.description}`);
  if (found.length) return `لا تُدرج بيانات حساسة في التذكرة (${found.join('، ')}). صِف المشكلة دون نسخها`;
  return null;
}
export function validateMessage(body: string): string | null {
  if (!body.trim()) return 'نص الرد مطلوب';
  if (body.length > MAX_BODY) return 'النص أطول من المسموح';
  if (/<[a-z!/][^>]*>|javascript:|data:text\/html/i.test(body)) return 'لا يُسمح بوسوم HTML أو روابط برمجية';
  const found = sensitiveFindings(body);
  if (found.length) return `لا تُدرج بيانات حساسة (${found.join('، ')})`;
  return null;
}
export const validReason = (r: string) => r.trim().length >= MIN_REASON;

/** The requester may reopen a resolved/closed ticket for a limited time after it ended; a handler may always reopen. */
export function canReopen(t: Pick<Ticket, 'status' | 'resolvedAt' | 'closedAt'>, nowIso: ISODate, byHandler: boolean): boolean {
  if (t.status !== 'resolved' && t.status !== 'closed') return false;
  if (byHandler) return true;
  const ended = Date.parse(t.closedAt ?? t.resolvedAt ?? '');
  return Number.isFinite(ended) && Date.parse(nowIso) - ended <= REOPEN_WINDOW_DAYS * 864e5;
}
export const canRate = (t: Pick<Ticket, 'status' | 'rating'>) => (t.status === 'resolved' || t.status === 'closed') && !t.rating;

/** What a person may see of a ticket: own tickets (internal notes removed) or, for handlers, everything. */
export function visibleTickets(list: Ticket[], userId: ID, canManage: boolean): Ticket[] {
  if (canManage) return list;
  return list.filter((t) => t.requesterId === userId).map((t) => ({ ...t, messages: t.messages.filter((m) => !m.internal) }));
}
/** Next ticket number: one above the highest in use, so numbers never repeat even if a ticket were removed. */
export const nextNumber = (list: Ticket[]) => list.reduce((m, t) => Math.max(m, t.number), 0) + 1;

export interface TicketFilter { q?: string; status?: TicketStatus | 'open' | 'all'; kind?: TicketKind | 'all'; priority?: TicketPriority | 'all'; assigneeId?: ID | 'none' | 'all'; requesterId?: ID }
export function filterTickets(list: Ticket[], f: TicketFilter): Ticket[] {
  const q = (f.q ?? '').trim().toLowerCase();
  return list.filter((t) => {
    if (f.status === 'open' && !isOpen(t.status)) return false;
    if (f.status && f.status !== 'open' && f.status !== 'all' && t.status !== f.status) return false;
    if (f.kind && f.kind !== 'all' && t.kind !== f.kind) return false;
    if (f.priority && f.priority !== 'all' && t.priority !== f.priority) return false;
    if (f.assigneeId === 'none' && t.assigneeId) return false;
    if (f.assigneeId && f.assigneeId !== 'none' && f.assigneeId !== 'all' && t.assigneeId !== f.assigneeId) return false;
    if (f.requesterId && t.requesterId !== f.requesterId) return false;
    if (q && !`${ticketCode(t.number)} ${t.title} ${t.description}`.toLowerCase().includes(q)) return false;
    return true;
  }).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

const hours = (a: ISODate, b: ISODate) => (Date.parse(b) - Date.parse(a)) / 36e5;
export interface SupportReport {
  total: number; open: number; byStatus: Record<TicketStatus, number>; byKind: Record<TicketKind, number>; byPriority: Record<TicketPriority, number>;
  unassigned: number; avgFirstResponseHours: number | null; avgResolutionHours: number | null; firstResponseBreaches: number;
  ratingCount: number; avgRating: number | null; reopened: number; reopenRate: number | null;
}
/** Aggregates only. `nowIso` is injected so the result is deterministic. Nothing here reveals who asked or what was written. */
export function supportReport(list: Ticket[], nowIso: ISODate): SupportReport {
  const zero = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;
  const byStatus = zero(TICKET_STATUSES), byKind = zero(TICKET_KINDS), byPriority = zero(TICKET_PRIORITIES);
  let frSum = 0, frN = 0, resSum = 0, resN = 0, breaches = 0, rSum = 0, rN = 0, reopened = 0, unassigned = 0;
  for (const t of list) {
    byStatus[t.status]++; byKind[t.kind]++; byPriority[t.priority]++;
    if (isOpen(t.status) && !t.assigneeId) unassigned++;
    if (t.firstResponseAt) { frSum += hours(t.createdAt, t.firstResponseAt); frN++; }
    if (t.resolvedAt) { resSum += hours(t.createdAt, t.resolvedAt); resN++; }
    const waited = hours(t.createdAt, t.firstResponseAt ?? nowIso);
    if (waited > FIRST_RESPONSE_HOURS[t.priority] && (t.firstResponseAt || isOpen(t.status))) breaches++;
    if (t.rating) { rSum += t.rating.stars; rN++; }
    if (t.reopenCount > 0) reopened++;
  }
  const r1 = (n: number) => Math.round(n * 10) / 10;
  const open = list.filter((t) => isOpen(t.status)).length;
  return {
    total: list.length, open, byStatus, byKind, byPriority, unassigned,
    avgFirstResponseHours: frN ? r1(frSum / frN) : null, avgResolutionHours: resN ? r1(resSum / resN) : null, firstResponseBreaches: breaches,
    ratingCount: rN, avgRating: rN ? r1(rSum / rN) : null, reopened, reopenRate: list.length ? r1((reopened / list.length) * 100) : null,
  };
}

/** Structural check used by the data layer and tests: numbers unique, log never empty, every log entry has a reason, ratings in range. */
export function validateTickets(list: Ticket[]): string[] {
  const out: string[] = [], seen = new Set<number>();
  for (const t of list) {
    if (seen.has(t.number)) out.push(`رقم مكرر ${t.number}`); seen.add(t.number);
    if (!t.log.length) out.push(`${ticketCode(t.number)}: السجل فارغ`);
    for (const l of t.log) if (!validReason(l.reason)) out.push(`${ticketCode(t.number)}: إجراء بلا سبب`);
    if (t.rating && (t.rating.stars < 1 || t.rating.stars > 5 || !Number.isInteger(t.rating.stars))) out.push(`${ticketCode(t.number)}: تقييم خارج النطاق`);
    if ((t.status === 'resolved' || t.status === 'closed') && !t.resolvedAt && !t.closedAt) out.push(`${ticketCode(t.number)}: حالة منتهية بلا تاريخ`);
  }
  return out;
}
