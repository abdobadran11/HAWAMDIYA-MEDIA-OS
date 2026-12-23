/**
 * RBAC model.
 * Three separate concepts (never conflated):
 *  - orgTitle:   the organisational title shown to people (free text, no authority by itself)
 *  - roles:      technical roles (below) granted explicitly by an authorised person
 *  - permissions: derived from roles through ROLE_PERMISSIONS; checked by `can()`
 *
 * STATUS: the matrix below is a PROPOSED DRAFT. It has not been approved by the owner.
 * Nothing in the source PDFs grants permissions automatically.
 */

export const ROLE_KEYS = [
  'secretary_general',
  'secretary_branch',
  'media_head',
  'deputy_media_head',
  'production_manager',
  'host',
  'content_writer',
  'researcher',
  'photographer',
  'editor',
  'designer',
  'publisher',
  'coverage_officer',
  'archivist',
  'gear_officer',
  'specialized_secretary',
  'member',
  'trainee',
  'technical_support',
] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

export const ROLE_LABELS: Record<RoleKey, string> = {
  secretary_general: 'الأمين العام',
  secretary_branch: 'أمين أمانة الحوامدية',
  media_head: 'أمين الإعلام (مدير النظام)',
  deputy_media_head: 'نائب أمين الإعلام',
  production_manager: 'مدير الإنتاج',
  host: 'مقدم البودكاست',
  content_writer: 'معد المحتوى',
  researcher: 'الباحث',
  photographer: 'المصور',
  editor: 'المونتير',
  designer: 'المصمم',
  publisher: 'مسؤول النشر',
  coverage_officer: 'مسؤول التغطية',
  archivist: 'مسؤول الأرشيف',
  gear_officer: 'مسؤول المعدات',
  specialized_secretary: 'أمين أمانة نوعية',
  member: 'عضو الفريق',
  trainee: 'المتدرب',
  technical_support: 'مسؤول الدعم الفني',
};

export const LEADERSHIP_ROLES: readonly RoleKey[] = ['secretary_general', 'secretary_branch'];
export const isLeadershipRole = (r: RoleKey) => LEADERSHIP_ROLES.includes(r);

export const PERMISSIONS = [
  // knowledge base
  'kb.read_internal', 'kb.manage', 'kb.review', 'kb.publish',
  // CMS
  'content.read_drafts', 'content.write', 'content.review', 'content.approve', 'content.publish', 'content.unpublish',
  // public site management (home sections, banners, counters)
  'site.manage',
  // plans
  'plans.view', 'plans.write', 'plans.submit',
  // approvals
  'approvals.view_all', 'approvals.view_own', 'approvals.request',
  // decisions (leadership)
  'decisions.view', 'decisions.issue',
  // tasks
  'tasks.view_all', 'tasks.view_own', 'tasks.create', 'tasks.assign', 'tasks.review',
  // podcast
  'podcast.view', 'podcast.manage',
  // calendar / meetings / events
  'calendar.view', 'calendar.manage',
  // correspondence
  'messages.view', 'messages.write', 'messages.issue',
  // finance
  'finance.view', 'finance.view_own', 'finance.request', 'finance.manage',
  // gear
  'gear.view', 'gear.manage', 'gear.reserve',
  // archive
  'archive.view', 'archive.write', 'archive.delete',
  // reports
  'reports.view', 'reports.leadership', 'reports.export',
  // team / training
  'team.view', 'team.manage', 'training.view', 'training.manage',
  // accounts
  'accounts.review', 'accounts.manage', 'roles.grant', 'roles.grant_leadership',
  // audit
  'audit.view',
  // developer centre (build/release/IP-protection status; read-only, never shows secrets)
  'developer.view',
  // legal documents: everyone reads and records their own consent; editing drafts is the media head's; approval is held by NO role by default (the owner decides, in a reviewed change)
  'legal.view', 'legal.manage', 'legal.approve',
  // visual identity: viewing the design system, drafting themes, and approving/activating them (approval is never by the person who submitted)
  'design.view', 'design.manage', 'design.approve',
  // an EXTRA institutional approval, required before an official-identity change (logo, organisation name, party tagline/colours) can go live; held by the Secretary General ONLY (Preview decision; Stable is subject to the final organisational decision). It grants no right to create, edit or activate designs
  'design.approve_official',
  // help and support: everyone opens and follows their own tickets and reads the guides/status; handling all tickets and reading aggregate reports are separate permissions
  'support.view', 'support.manage', 'support.report',
  // backup & restore (Preview data): viewing the log and copies' metadata; integrity checks and inspecting a file (counts only); creating/exporting copies (carries the work content); restoring (media head only, with a reason)
  'backup.view', 'backup.verify', 'backup.manage', 'backup.restore',
  // search over people
  'users.search',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const OPS_VIEW: Permission[] = [
  'kb.read_internal', 'content.read_drafts', 'plans.view', 'approvals.view_own', 'decisions.view',
  'tasks.view_own', 'podcast.view', 'calendar.view', 'messages.view', 'archive.view', 'team.view', 'training.view', 'gear.view',
  'finance.view_own',
];

const ROLE_PERMISSIONS_BASE: Record<RoleKey, readonly Permission[]> = {
  // Leadership: oversight, approvals, decisions. Read-mostly, no operational editing.
  secretary_general: [
    'kb.read_internal', 'kb.review', 'kb.publish', 'content.read_drafts', 'content.approve',
    'plans.view', 'approvals.view_all', 'approvals.view_own', 'decisions.view', 'decisions.issue',
    'tasks.view_all', 'tasks.view_own', 'podcast.view', 'calendar.view', 'messages.view', 'messages.write', 'messages.issue',
    'finance.view', 'gear.view', 'archive.view', 'reports.view', 'reports.leadership', 'reports.export',
    'team.view', 'training.view', 'audit.view', 'users.search', 'accounts.review', 'roles.grant_leadership', 'design.view', 'design.approve_official', 'support.report',
  ],
  secretary_branch: [
    'kb.read_internal', 'kb.review', 'kb.publish', 'content.read_drafts', 'content.approve',
    'plans.view', 'approvals.view_all', 'approvals.view_own', 'decisions.view', 'decisions.issue',
    'tasks.view_all', 'tasks.view_own', 'tasks.assign', 'podcast.view', 'calendar.view', 'messages.view', 'messages.write', 'messages.issue',
    'finance.view', 'gear.view', 'archive.view', 'reports.view', 'reports.leadership', 'reports.export',
    'team.view', 'training.view', 'audit.view', 'users.search', 'accounts.review', 'design.view', 'support.report',
  ],
  // Media head: executive owner of all media work and system administrator.
  // Deliberately has NO decisions.issue, NO roles.grant_leadership and NO approval authority over leadership items.
  media_head: [
    ...OPS_VIEW, 'kb.manage', 'kb.review', 'content.write', 'content.review', 'content.approve', 'content.publish', 'content.unpublish',
    'plans.write', 'plans.submit', 'approvals.view_all', 'approvals.request',
    'tasks.view_all', 'tasks.create', 'tasks.assign', 'tasks.review', 'podcast.manage', 'calendar.manage',
    'messages.write', 'messages.issue', 'finance.view', 'finance.request', 'finance.manage', 'gear.manage', 'gear.reserve',
    'archive.write', 'archive.delete', 'reports.view', 'reports.export', 'team.manage', 'training.manage', 'site.manage',
    'accounts.review', 'accounts.manage', 'roles.grant', 'audit.view', 'users.search', 'developer.view', 'legal.manage',
    'design.view', 'design.manage', 'design.approve', 'support.manage', 'support.report', 'backup.view', 'backup.verify', 'backup.manage', 'backup.restore',
  ],
  deputy_media_head: [
    ...OPS_VIEW, 'kb.manage', 'content.write', 'content.review', 'plans.write', 'plans.submit', 'approvals.request',
    'tasks.view_all', 'tasks.create', 'tasks.assign', 'tasks.review', 'podcast.manage', 'calendar.manage', 'messages.write',
    'finance.view', 'finance.request', 'gear.reserve', 'archive.write', 'reports.view', 'reports.export', 'team.manage', 'users.search', 'site.manage', 'design.view', 'design.manage', 'design.approve', 'support.manage', 'support.report', 'backup.view', 'backup.verify', 'backup.manage',
  ],
  production_manager: [
    ...OPS_VIEW, 'content.write', 'content.review', 'plans.write', 'plans.submit', 'approvals.request', 'tasks.create', 'tasks.assign', 'tasks.review',
    'podcast.manage', 'calendar.manage', 'messages.write', 'finance.request', 'gear.reserve', 'archive.write', 'reports.view', 'users.search',
  ],
  host: [...OPS_VIEW, 'content.write', 'approvals.request', 'gear.reserve'],
  content_writer: [...OPS_VIEW, 'content.write', 'approvals.request', 'messages.write'],
  researcher: [...OPS_VIEW, 'content.write', 'archive.write'],
  photographer: [...OPS_VIEW, 'gear.reserve', 'archive.write', 'approvals.request'],
  editor: [...OPS_VIEW, 'archive.write', 'gear.reserve', 'approvals.request'],
  designer: [...OPS_VIEW, 'content.write', 'archive.write', 'approvals.request', 'design.view', 'design.manage'],
  publisher: [...OPS_VIEW, 'content.write', 'content.review', 'content.publish', 'content.unpublish', 'approvals.request'],
  coverage_officer: [...OPS_VIEW, 'content.write', 'calendar.manage', 'approvals.request', 'gear.reserve', 'archive.write'],
  archivist: [...OPS_VIEW, 'archive.write', 'archive.delete'],
  gear_officer: [...OPS_VIEW, 'gear.manage', 'gear.reserve', 'finance.request'],
  specialized_secretary: ['kb.read_internal', 'calendar.view', 'podcast.view', 'tasks.view_own', 'approvals.view_own', 'messages.view'],
  member: [...OPS_VIEW, 'content.write', 'gear.reserve'],
  trainee: ['kb.read_internal', 'tasks.view_own', 'calendar.view', 'training.view', 'podcast.view'],
  // Independent technical role: handles tickets and sees technical status only. NO institutional content (kb, content drafts, finance, archive, audit), NO account/role administration, NO design or legal approval, and no keys: deployment keys, database keys and repository secrets are never held through this application.
  technical_support: ['tasks.view_own', 'developer.view', 'support.manage', 'support.report', 'backup.view', 'backup.verify'],
};

/** Every role may read the legal documents, record its own consent and open/follow its own support tickets (an active account is still required by `can`). */
export const ROLE_PERMISSIONS: Record<RoleKey, readonly Permission[]> = Object.fromEntries(
  Object.entries(ROLE_PERMISSIONS_BASE).map(([k, v]) => [k, [...v, 'legal.view' as Permission, 'support.view' as Permission]]),
) as unknown as Record<RoleKey, readonly Permission[]>;

export type AccountStatus = 'pending' | 'active' | 'suspended' | 'banned' | 'rejected';

export interface AccountLike {
  id: string;
  status: AccountStatus;
  roles: readonly RoleKey[];
}

/** Permissions of an account. Only `active` accounts hold any permission. */
export function permissionsOf(a: AccountLike | null | undefined): Set<Permission> {
  const out = new Set<Permission>();
  if (!a || a.status !== 'active') return out;
  for (const r of a.roles) for (const p of ROLE_PERMISSIONS[r] ?? []) out.add(p);
  return out;
}

export function can(a: AccountLike | null | undefined, p: Permission): boolean {
  return permissionsOf(a).has(p);
}

export const hasRole = (a: AccountLike | null | undefined, ...r: RoleKey[]) =>
  !!a && a.status === 'active' && a.roles.some((x) => r.includes(x));

export const isLeadership = (a: AccountLike | null | undefined) => hasRole(a, ...LEADERSHIP_ROLES);

/**
 * Role-grant rules (anti privilege-escalation):
 *  - a user can never change their own roles or status
 *  - granting leadership roles needs `roles.grant_leadership` (the media head does not have it)
 *  - granting any other role needs `roles.grant`
 *  - nobody can grant a role that carries a permission the granter does not hold themselves (except leadership grants by leadership)
 */
export function canGrantRole(granter: AccountLike, target: AccountLike, role: RoleKey): { ok: boolean; reason?: string } {
  if (granter.status !== 'active') return { ok: false, reason: 'حساب المانح غير نشط' };
  if (granter.id === target.id) return { ok: false, reason: 'لا يجوز تعديل صلاحيات الحساب الذاتي' };
  if (isLeadershipRole(role)) {
    return can(granter, 'roles.grant_leadership') ? { ok: true } : { ok: false, reason: 'منح الأدوار القيادية يحتاج صلاحية قيادية' };
  }
  if (!can(granter, 'roles.grant')) return { ok: false, reason: 'لا تملك صلاحية منح الأدوار' };
  const mine = permissionsOf(granter);
  const missing = (ROLE_PERMISSIONS[role] ?? []).filter((p) => !mine.has(p));
  if (missing.length) return { ok: false, reason: 'الدور يتضمن صلاحيات لا تملكها' };
  return { ok: true };
}

export const PERMISSION_LABELS: Record<Permission, string> = {
  'developer.view': 'مركز المطوّر (حالة الإصدار والحماية، قراءة فقط)',
  'kb.read_internal': 'قراءة الدليل الداخلي', 'kb.manage': 'إدارة محتوى الدليل', 'kb.review': 'مراجعة محتوى الدليل', 'kb.publish': 'اعتماد نشر الدليل للعموم',
  'content.read_drafts': 'الاطلاع على المسودات', 'content.write': 'كتابة المحتوى', 'content.review': 'مراجعة المحتوى', 'content.approve': 'اعتماد المحتوى',
  'content.publish': 'نشر وجدولة المحتوى', 'content.unpublish': 'إلغاء النشر',
  'site.manage': 'إدارة الصفحة الرئيسية والبنرات والعدادات',
  'plans.view': 'عرض الخطط', 'plans.write': 'إعداد الخطط', 'plans.submit': 'رفع الخطط للاعتماد',
  'approvals.view_all': 'عرض كل الموافقات', 'approvals.view_own': 'عرض موافقاتي', 'approvals.request': 'رفع طلب اعتماد',
  'decisions.view': 'عرض القرارات', 'decisions.issue': 'إصدار القرارات والتوجيهات',
  'tasks.view_all': 'عرض كل التكليفات', 'tasks.view_own': 'عرض تكليفاتي', 'tasks.create': 'إنشاء تكليف', 'tasks.assign': 'إسناد وإعادة إسناد', 'tasks.review': 'مراجعة الإنجاز',
  'podcast.view': 'عرض البودكاست', 'podcast.manage': 'إدارة إنتاج البودكاست',
  'calendar.view': 'عرض التقويم', 'calendar.manage': 'إدارة الاجتماعات والفعاليات',
  'messages.view': 'عرض المراسلات', 'messages.write': 'تحرير المراسلات', 'messages.issue': 'إصدار المراسلات الرسمية',
  'finance.view': 'عرض كل المصروفات', 'finance.view_own': 'عرض طلباتي المالية', 'finance.request': 'رفع طلب صرف', 'finance.manage': 'إدارة الميزانية',
  'gear.view': 'عرض المعدات', 'gear.manage': 'إدارة المعدات والعهد', 'gear.reserve': 'حجز المعدات',
  'archive.view': 'عرض الأرشيف', 'archive.write': 'الإضافة للأرشيف', 'archive.delete': 'حذف من الأرشيف',
  'reports.view': 'عرض التقارير', 'reports.leadership': 'لوحات القيادة العليا', 'reports.export': 'تصدير التقارير',
  'team.view': 'دليل الفريق', 'team.manage': 'إدارة الفريق', 'training.view': 'عرض التدريب', 'training.manage': 'إدارة التدريب',
  'accounts.review': 'مراجعة طلبات الانضمام', 'accounts.manage': 'إدارة الحسابات', 'roles.grant': 'منح الأدوار التشغيلية', 'roles.grant_leadership': 'منح الأدوار القيادية',
  'support.view': 'فتح تذاكر الدعم ومتابعة تذاكري وقراءة المساعدة والحالة', 'support.manage': 'معالجة كل تذاكر الدعم (إسناد وتصنيف وردّ وملاحظات داخلية)', 'support.report': 'تقارير أداء الدعم (أرقام مجمّعة دون نصوص أو أسماء)',
  'backup.view': 'عرض سجل النسخ الاحتياطي وحالة النسخ المحلية', 'backup.verify': 'فحص سلامة النسخ وفحص ملف مستورد (أعداد فقط، دون محتوى)', 'backup.manage': 'إنشاء نسخ محلية وتصديرها وحذفها (تحمل محتوى العمل)', 'backup.restore': 'استعادة نسخة (بسبب مسجَّل؛ أمين الإعلام فقط)',
  'audit.view': 'عرض سجل التدقيق', 'users.search': 'البحث عن المستخدمين',
  'legal.view': 'عرض الوثائق القانونية وتسجيل موافقتي', 'legal.manage': 'تحرير مسودات الوثائق القانونية', 'legal.approve': 'اعتماد الوثائق القانونية (لا يملكه أي دور افتراضيًا)',
  'design.view': 'عرض نظام التصميم والهوية', 'design.manage': 'إعداد مسودات الهوية البصرية ورفعها', 'design.approve': 'اعتماد الهوية البصرية وتفعيلها واستعادتها',
  'design.approve_official': 'الاعتماد المؤسسي الإضافي لتغيير الهوية الرسمية (الأمين العام وحده؛ لا يمنح إنشاءً ولا تعديلًا ولا تفعيلًا)',
};
