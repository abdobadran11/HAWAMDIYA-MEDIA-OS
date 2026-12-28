import type { SiteConfig } from '@/core/site';
import type { Invitation } from '@/core/invitations';
import type { Consent, LegalDoc } from '@/core/legal';
import type { DesignState, DesignTheme } from '@/core/design';
import type { Ticket } from '@/core/support';
import type { BackupLogEntry } from '@/core/backup';
import type {
  Account, ApprovalRequest, ArchiveItem, AuditEntry, BudgetLine, CalItem, ContentItem, Decision, Episode, Evaluation, Expense, GearItem,
  GuestSheet, JoinRequest, KbArticle, Message, MessageTemplate, Notification, Plan, RoleChange, SkillRequest, Task, TrainingProgram,
} from '@/core/types';
import type { UnitPage } from '@/core/unitPages';

export interface SessionInfo { id: string; userId: string; device: string; at: string; current: boolean }

export interface DB {
  version: number;
  seededAt: string;
  accounts: Account[];
  passwords: Record<string, string>; // synthetic demo passwords only (Preview). Stable uses Supabase Auth.
  joinRequests: JoinRequest[];
  invitations: Invitation[];
  sessions: SessionInfo[];
  roleChanges: RoleChange[];
  approvals: ApprovalRequest[];
  plans: Plan[];
  decisions: Decision[];
  tasks: Task[];
  content: ContentItem[];
  kb: KbArticle[];
  episodes: Episode[];
  guests: GuestSheet[];
  calendar: CalItem[];
  messages: Message[];
  templates: MessageTemplate[];
  notifications: Notification[];
  budget: BudgetLine[];
  expenses: Expense[];
  gear: GearItem[];
  archive: ArchiveItem[];
  training: TrainingProgram[];
  skillRequests: SkillRequest[];
  evaluations: Evaluation[];
  site: SiteConfig;
  unitPages: UnitPage[];
  legalDocs: LegalDoc[];
  consents: Consent[];   // append-only
  tickets: Ticket[];     // synthetic support tickets (Preview only; never sent to real people)
  designThemes: DesignTheme[];
  designState: DesignState;
  audit: AuditEntry[];
  /** log of backup actions (who/when/why/result); never holds content, kept across a restore */
  backups: BackupLogEntry[];
}
export const DB_VERSION = 13;
