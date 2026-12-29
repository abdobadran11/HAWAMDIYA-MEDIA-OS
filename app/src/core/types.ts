import type { Attachment } from './media';
import type { ChecklistItem } from './checklists';
import type { AccountStatus, RoleKey } from './roles';
import type { ParsedLink } from './links';

export type ID = string;
export type ISODate = string; // ISO 8601

export interface Account {
  id: ID;
  name: string;
  email: string;          // synthetic in Preview
  orgTitle: string;       // organisational title (display only)
  roles: RoleKey[];       // technical roles
  status: AccountStatus;
  statusReason?: string;   // shown to the person when a request was rejected
  twoFactor: boolean;     // required for leadership in Stable (Supabase MFA)
  skills: string[];
  createdAt: ISODate;
  units?: string[];         // secretariats the person belongs to (both = central management); shared backend only
  requestedUnit?: string;   // what an applicant asked for; grants nothing
  isOwner?: boolean;        // owns the site: the database refuses to let anyone else change this account
}

/* ───────── approvals ───────── */
export type ApprovalKind = 'plan' | 'event' | 'meeting' | 'episode' | 'expense' | 'gear_purchase' | 'publish' | 'report' | 'task';
export type ApprovalStatus = 'pending' | 'changes_requested' | 'approved' | 'rejected' | 'withdrawn';
export type DecisionKind = 'approve' | 'reject' | 'request_changes';

export interface ApprovalStage {
  /** roles that may decide on this stage */
  roles: RoleKey[];
  /** all = parallel approvals (every listed approver must approve); any = one is enough */
  quorum: 'all' | 'any';
  /** for quorum=all: the concrete approvers that must each approve (account ids) — if empty, any one account per role */
  approvers?: ID[];
}
export interface ApprovalDecision {
  id: ID; requestId: ID; version: number; stage: number;
  by: ID; decision: DecisionKind; comment: string; at: ISODate;
}
export interface ApprovalRequest {
  id: ID; kind: ApprovalKind; title: string;
  subject: { type: string; id: ID };
  requestedBy: ID; createdAt: ISODate;
  version: number;                // bumped on every resubmission / material change
  stages: ApprovalStage[];        // sequential list; parallel inside a stage
  decisions: ApprovalDecision[];  // append-only
  withdrawn?: boolean;
  attachments: string[];
  comments: { id: ID; by: ID; text: string; at: ISODate }[];
}

/* ───────── tasks ───────── */
export type TaskStatus = 'assigned' | 'acknowledged' | 'in_progress' | 'submitted' | 'changes_requested' | 'done' | 'cancelled';
export type TaskScope = 'individual' | 'group' | 'secretariat' | 'committee';
export interface Task {
  id: ID; title: string; description: string;
  scope: TaskScope; scopeName?: string;
  assigneeIds: ID[]; responsibleId: ID; createdBy: ID;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  dueAt: ISODate; status: TaskStatus; progress: number;
  subtasks: { id: ID; title: string; done: boolean }[];
  checklist: { id: ID; text: string; done: boolean }[];
  comments: { id: ID; by: ID; text: string; at: ISODate }[];
  attachments: string[];
  activity: { at: ISODate; by: ID; text: string }[];
  requiresApprovalId?: ID;        // execution is blocked until this approval is approved
  extension?: { requestedBy: ID; to: ISODate; reason: string; status: 'pending' | 'granted' | 'denied' };
  link?: { type: string; id: ID };
  createdAt: ISODate;
}

/* ───────── plans ───────── */
export type PlanPeriod = 'annual' | 'quarterly' | 'monthly' | 'weekly' | 'coverage' | 'production' | 'podcast' | 'event' | 'training' | 'publishing';
export interface Plan {
  id: ID; title: string; period: PlanPeriod; owner: ID;
  start: ISODate; end: ISODate;
  objectives: string[]; resources: string; cost: number;
  tasks: ID[]; deliverables: string[];
  kpis: { name: string; target: number; actual: number }[];
  risks: string[]; approvalId?: ID; progress: number; finalReport?: string;
  status: 'draft' | 'submitted' | 'approved' | 'rejected' | 'in_execution' | 'closed';
  createdAt: ISODate;
}

/* ───────── decisions (leadership) ───────── */
export interface Decision {
  id: ID; title: string; body: string; issuedBy: ID; issuedAt: ISODate;
  kind: 'decision' | 'directive';
  followUp: { taskId?: ID; status: 'open' | 'in_progress' | 'implemented' };
  /** immutable once issued — corrections are new decisions that reference this one */
  supersedes?: ID;
}

/* ───────── CMS ───────── */
export type ContentType = 'news' | 'article' | 'photo' | 'video' | 'announcement' | 'event' | 'album' | 'press_release' | 'initiative' | 'reel' | 'document';
export type ContentCategory = 'general' | 'events' | 'initiatives' | 'podcast' | 'services' | 'national' | 'training';
export type ContentStatus = 'draft' | 'in_review' | 'approved' | 'scheduled' | 'published' | 'unpublished';
export interface ContentItem {
  id: ID; type: ContentType; title: string; summary: string; body: string;
  media: ParsedLink[]; images: string[];
  category: ContentCategory; tags: string[]; cover?: string; files?: Attachment[]; unit?: string;
  /** Public-site emphasis. Only people with content.publish may change these; breaking is for news-like types only. */
  pinned: boolean; breaking: boolean;
  /** Calendar items (events) this piece relates to; shown publicly only when the event itself is public. */
  relatedEventIds: ID[];
  status: ContentStatus; scheduledAt?: ISODate; publishedAt?: ISODate;
  approvalId?: ID; author: ID; createdAt: ISODate; updatedAt: ISODate;
  demoSample: boolean;                       // clearly labelled synthetic content
  revisions: { at: ISODate; by: ID; note: string; title: string }[];
}

/* ───────── knowledge base ───────── */
export type KbSection =
  | 'structure' | 'secretariats' | 'committees' | 'roles' | 'jobs' | 'powers' | 'hierarchy' | 'procedures'
  | 'regulations' | 'reports' | 'meetings' | 'events' | 'media' | 'training' | 'faq';
export type KbStatus = 'draft' | 'in_review' | 'approved' | 'published';
export interface KbArticle {
  id: ID; section: KbSection; title: string; body: string; tags: string[];
  status: KbStatus; /** approved = internal only; published = public after review cycle */
  source: { doc: string; page: number } | null; // reference to the source document (not its content)
  updatedAt: ISODate; reviewedBy?: ID; demoSample: boolean;
  role?: RoleProfile;
}
export interface RoleProfile {
  roleKey?: RoleKey; title: string; responsibilities: string[]; powers: string[]; approvedPermissions: string;
  reportsTo: string; interactsWith: string[]; requiredReports: string[]; procedures: string[]; relatedTasks: string[];
}

/* ───────── podcast ───────── */
export const PODCAST_STAGE_COUNT = 23;
export interface PodcastStageState {
  index: number; ownerId?: ID; dueAt?: ISODate; status: 'todo' | 'doing' | 'done' | 'skipped';
  cost: number; taskIds: ID[]; note?: string; doneAt?: ISODate;
}
export interface Episode {
  id: ID; unit?: string; number: number; title: string; topic: string; secretariat: string;
  guestId?: ID; guestSheetId?: ID;
  stages: PodcastStageState[];
  approvalIds: Partial<Record<'plan' | 'publish', ID>>;
  releaseUrl?: ParsedLink; shorts: ParsedLink[];
  season?: number;
  finalReport?: string; archived: boolean; shootAt?: ISODate; publishAt?: ISODate;
  demoSample: boolean; createdAt: ISODate;
}
export interface GuestSheet {
  id: ID; episodeId: ID; displayName: string; officialTitle: string; secretariat: string;
  phone: string; topPoints: string[]; consentSigned: boolean; signedAt?: ISODate;
}

/* ───────── calendar ───────── */
export type CalKind = 'meeting' | 'event' | 'shoot' | 'episode' | 'deadline' | 'training';
export interface CalItem {
  id: ID; unit?: string; kind: CalKind; title: string; startAt: ISODate; endAt: ISODate; place: string; agenda: string[];
  organizer: ID; requiresApproval: boolean; approvalId?: ID; status: 'planned' | 'confirmed' | 'cancelled' | 'held';
  attendees: { userId: ID; rsvp: 'invited' | 'confirmed' | 'declined'; attended?: boolean; excuse?: string }[];
  minutes?: string; decisions: { id: ID; text: string; taskId?: ID }[];
  outcomeReport?: string; link?: { type: string; id: ID }; isPublic: boolean; reminders: number[];
  checklist?: ChecklistItem[];
}

/* ───────── correspondence ───────── */
export type MessageKind = 'meeting_invite' | 'event_invite' | 'podcast_invite' | 'assignment' | 'directive' | 'circular' | 'announcement';
export interface Message {
  id: ID; kind: MessageKind; subject: string; body: string; from: ID; to: ID[];
  createdAt: ISODate; status: 'draft' | 'issued';
  /** In-app delivery is real; email/WhatsApp are NOT integrated, so they can never be marked as sent. */
  deliveries: { userId: ID; inApp: boolean; ackAt?: ISODate; attendance?: 'confirmed' | 'declined' }[];
  external: { channel: 'email' | 'whatsapp'; state: 'not_configured' }[];
  link?: { type: string; id: ID };
}
export interface MessageTemplate { id: ID; kind: MessageKind; name: string; subject: string; body: string }

/* ───────── notifications ───────── */
export type NotifCategory = 'task' | 'approval' | 'decision' | 'meeting' | 'event' | 'podcast' | 'deadline' | 'overdue' | 'report' | 'content' | 'message' | 'system';
export interface Notification {
  id: ID; userId: ID; category: NotifCategory; priority: 'low' | 'normal' | 'high';
  title: string; body: string; link?: string; at: ISODate; read: boolean; ackAt?: ISODate; requiresAck: boolean;
}

/* ───────── finance ───────── */
export interface BudgetLine { id: ID; period: string; category: string; planned: number; scope?: string }
export interface Expense {
  id: ID; title: string; category: string; amount: number; source: string; date: ISODate;
  requestedBy: ID; status: 'draft' | 'pending' | 'approved' | 'rejected' | 'paid';
  approvalId?: ID; receipts: string[]; link?: { type: string; id: ID }; history: { at: ISODate; by: ID; text: string }[];
}

/* ───────── gear ───────── */
export interface GearItem {
  id: ID; name: string; category: string; serial: string; condition: 'ready' | 'in_use' | 'maintenance' | 'faulty' | 'retired';
  location: string; custodianId?: ID;
  log: { at: ISODate; by: ID; action: 'checkout' | 'return' | 'fault' | 'maintenance' | 'repair' | 'reserve'; note: string; link?: { type: string; id: ID } }[];
  reservations: { id: ID; by: ID; from: ISODate; to: ISODate; link?: { type: string; id: ID }; status: 'active' | 'cancelled' }[];
}

/* ───────── archive ───────── */
export type ArchiveKind = 'image' | 'video' | 'audio' | 'pdf' | 'document' | 'design' | 'logo' | 'minutes' | 'report' | 'raw' | 'final';
export interface ArchiveItem {
  id: ID; name: string; kind: ArchiveKind; folder: string; tags: string[]; sizeKb: number; mime: string;
  versions: { v: number; at: ISODate; by: ID; note: string }[];
  favoriteBy: ID[]; trashed: boolean; trashedAt?: ISODate; link?: { type: string; id: ID };
  /** Preview stores metadata only; Stable stores the file in Supabase Storage (never in GitHub). */
  storage: 'demo-metadata' | 'supabase-storage'; addedBy: ID; addedAt: ISODate;
}

/* ───────── team & training ───────── */
export interface TrainingProgram { id: ID; title: string; materials: string[]; completed: ID[] }
export interface SkillRequest { id: ID; userId: ID; skill: string; at: ISODate; status: 'open' | 'accepted' | 'declined' }
export interface Evaluation { id: ID; userId: ID; taskId: ID; by: ID; criteria: { name: string; score: number }[]; at: ISODate }

/* ───────── join requests / sessions / audit ───────── */
export interface JoinRequest { id: ID; name: string; email: string; wantedRole: string; note: string; at: ISODate; status: 'pending' | 'accepted' | 'rejected'; reviewedBy?: ID; reason?: string }
export interface AuditEntry { id: ID; at: ISODate; actor: ID | 'system'; action: string; entity: string; entityId: ID; detail: string }
export interface RoleChange { id: ID; at: ISODate; by: ID; target: ID; before: RoleKey[]; after: RoleKey[]; statusBefore: AccountStatus; statusAfter: AccountStatus }
