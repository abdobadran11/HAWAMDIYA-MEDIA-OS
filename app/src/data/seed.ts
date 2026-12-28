import type {
  Account, ApprovalRequest, ArchiveItem, CalItem, ContentItem, Episode, GearItem, KbArticle, Message, Plan, Task,
} from '@/core/types';
import { createRequest, decide } from '@/core/approvals';
import { newStages } from '@/core/podcast';
import { parseMediaLink } from '@/core/links';
import type { RoleKey } from '@/core/roles';
import type { DB } from './db';
import { DB_VERSION } from './db';
import { extendDemoData } from './seedExtra';
import { defaultSiteConfig } from '@/core/site';
import { unitPagesSeed } from './seedUnits';

/**
 * 100% synthetic Preview data. No real people, no real contacts, no real figures.
 * Account names are role placeholders on purpose.
 */
export const DEMO_PASSWORD = 'Demo#2026';
export const DEMO_2FA_CODE = '123456';

const mk = (id: string, name: string, orgTitle: string, roles: RoleKey[], extra: Partial<Account> = {}): Account => ({
  id, name, email: `${id}@demo.invalid`, orgTitle, roles, status: 'active', twoFactor: false, skills: [], createdAt: '2026-01-01T09:00:00.000Z', ...extra,
});

import { legalSeed } from './seedLegal';
import { designSeed } from './seedDesign';
import { supportSeed } from './seedSupport';
export function buildSeed(now: Date): DB {
  const day = (n: number, h = 10) => { const d = new Date(now); d.setDate(d.getDate() + n); d.setHours(h, 0, 0, 0); return d.toISOString(); };
  const iso = now.toISOString();

  const accounts: Account[] = [
    mk('u_sg', 'حساب تجريبي — الأمين العام', 'الأمين العام', ['secretary_general'], { twoFactor: true }),
    mk('u_sb', 'حساب تجريبي — أمين أمانة الحوامدية', 'أمين أمانة الحوامدية', ['secretary_branch'], { twoFactor: true }),
    mk('u_mh', 'حساب تجريبي — أمين الإعلام', 'أمين الإعلام', ['media_head'], { skills: ['إدارة', 'تحرير'] }),
    mk('u_dp', 'حساب تجريبي — نائب أمين الإعلام', 'نائب أمين الإعلام', ['deputy_media_head']),
    mk('u_pm', 'حساب تجريبي — مدير الإنتاج', 'مدير الإنتاج', ['production_manager'], { skills: ['إنتاج', 'جدولة'] }),
    mk('u_host', 'حساب تجريبي — مقدم البودكاست', 'مقدم البودكاست', ['host']),
    mk('u_cw', 'حساب تجريبي — معد المحتوى', 'معد المحتوى', ['content_writer'], { skills: ['كتابة'] }),
    mk('u_rs', 'حساب تجريبي — الباحث', 'الباحث', ['researcher']),
    mk('u_ph', 'حساب تجريبي — المصور', 'المصور', ['photographer'], { skills: ['تصوير'] }),
    mk('u_ed', 'حساب تجريبي — المونتير', 'المونتير', ['editor'], { skills: ['مونتاج'] }),
    mk('u_ds', 'حساب تجريبي — المصمم', 'المصمم', ['designer'], { skills: ['تصميم'] }),
    mk('u_pb', 'حساب تجريبي — مسؤول النشر', 'مسؤول النشر', ['publisher']),
    mk('u_co', 'حساب تجريبي — مسؤول التغطية', 'مسؤول التغطية', ['coverage_officer']),
    mk('u_ar', 'حساب تجريبي — مسؤول الأرشيف', 'مسؤول الأرشيف', ['archivist']),
    mk('u_gr', 'حساب تجريبي — مسؤول المعدات', 'مسؤول المعدات', ['gear_officer']),
    mk('u_ss', 'حساب تجريبي — أمين أمانة نوعية', 'أمين أمانة نوعية', ['specialized_secretary']),
    mk('u_m1', 'حساب تجريبي — عضو فريق', 'عضو الفريق', ['member']),
    mk('u_tr', 'حساب تجريبي — متدرب', 'متدرب', ['trainee']),
    mk('u_ts', 'حساب تجريبي — مسؤول الدعم الفني', 'مسؤول الدعم الفني', ['technical_support']),
    mk('u_pending', 'حساب تجريبي — بانتظار التفعيل', 'طالب انضمام', [], { status: 'pending' }),
    mk('u_susp', 'حساب تجريبي — موقوف', 'عضو موقوف', ['member'], { status: 'suspended' }),
  ];
  const passwords = Object.fromEntries(accounts.map((a) => [a.email, DEMO_PASSWORD]));

  /* ── approvals ── */
  const accs = accounts;
  const planReq = createRequest({ kind: 'plan', title: 'خطة المرحلة الأولى (تجريبية)', subject: { type: 'plan', id: 'pl_1' }, requestedBy: 'u_mh', now: new Date(day(-6)) });
  const eventReq = createRequest({ kind: 'event', title: 'فعالية تجريبية: لقاء الأمانات', subject: { type: 'calendar', id: 'cal_event' }, requestedBy: 'u_co', now: new Date(day(-3)) });
  const epReq = createRequest({ kind: 'episode', title: 'اعتماد حلقة تجريبية رقم 1', subject: { type: 'episode', id: 'ep_1' }, requestedBy: 'u_pm', now: new Date(day(-10)) });
  const expReq = createRequest({ kind: 'expense', title: 'طلب صرف تجريبي — طباعة', subject: { type: 'expense', id: 'ex_3' }, requestedBy: 'u_pm', now: new Date(day(-2)) });
  const pubReq = createRequest({ kind: 'publish', title: 'اعتماد نشر خبر تجريبي', subject: { type: 'content', id: 'ct_2' }, requestedBy: 'u_cw', now: new Date(day(-1)) });
  const publishedReq = createRequest({ kind: 'publish', title: 'اعتماد نشر (مكتمل)', subject: { type: 'content', id: 'ct_1' }, requestedBy: 'u_cw', now: new Date(day(-12)) });
  let planApproved = decide(planReq, accs[1], 'approve', 'معتمدة (بيانات تجريبية)', accs, new Date(day(-5)));
  const epApproved = decide(epReq, accs[1], 'approve', 'معتمدة (بيانات تجريبية)', accs, new Date(day(-9)));
  const pubApproved = decide(publishedReq, accs[2], 'approve', 'مطابق للهوية (تجريبي)', accs, new Date(day(-11)));
  const eventChanges = decide(eventReq, accs[1], 'request_changes', 'حدد جدول الأعمال والمكان (تجريبي)', accs, new Date(day(-2)));
  const expPartial = decide(expReq, accs[2], 'approve', 'مرحلة أولى (تجريبي)', accs, new Date(day(-1)));
  planApproved = { ...planApproved };
  const approvals: ApprovalRequest[] = [planApproved, eventChanges, epApproved, expPartial, pubReq, pubApproved];
  const epPubReq = createRequest({ kind: 'publish', title: 'اعتماد نشر الحلقة التجريبية رقم 1', subject: { type: 'episode', id: 'ep_1' }, requestedBy: 'u_pm', now: new Date(day(-1)) });
  approvals.push(epPubReq);

  /* ── plans ── */
  const plans: Plan[] = [
    { id: 'pl_1', title: 'خطة المرحلة الأولى (6 أشهر) — نموذج تجريبي', period: 'annual', owner: 'u_mh', start: day(-6), end: day(170), objectives: ['تأسيس منصة البودكاست', 'توحيد الهوية البصرية', 'بناء أرشيف منظم'], resources: 'فريق الإعلام + معدات الأمانة (تجريبي)', cost: 60000,
      tasks: ['tk_1', 'tk_2'], deliverables: ['فيديو تشويقي', 'حلقات شهرية'], kpis: [{ name: 'حلقات مصورة', target: 4, actual: 1 }, { name: 'ريلز منشورة', target: 12, actual: 3 }], risks: ['تأخر مواعيد الضيوف', 'عطل معدات'], approvalId: planApproved.id, progress: 18, status: 'in_execution', createdAt: day(-7) },
    { id: 'pl_2', title: 'خطة تغطية فعالية لقاء الأمانات — نموذج', period: 'coverage', owner: 'u_co', start: day(5), end: day(6), objectives: ['تغطية ميدانية كاملة', 'ملخص مرئي خلال 24 ساعة'], resources: 'مصوران + معدات إضاءة', cost: 3500, tasks: [], deliverables: ['ألبوم صور', 'فيديو ملخص'], kpis: [{ name: 'صور منشورة', target: 40, actual: 0 }], risks: ['طقس'], approvalId: eventChanges.id, progress: 0, status: 'submitted', createdAt: day(-3) },
    { id: 'pl_3', title: 'خطة نشر أسبوعية — مسودة', period: 'weekly', owner: 'u_pb', start: day(1), end: day(7), objectives: ['جدولة 4 منشورات'], resources: '—', cost: 0, tasks: [], deliverables: ['جدول نشر'], kpis: [], risks: [], progress: 0, status: 'draft', createdAt: day(-1) },
  ];

  /* ── tasks ── */
  const tk = (id: string, title: string, assignee: string[], by: string, status: Task['status'], dueDays: number, extra: Partial<Task> = {}): Task => ({
    id, title, description: 'تكليف تجريبي لأغراض العرض.', scope: 'individual', assigneeIds: assignee, responsibleId: assignee[0], createdBy: by, priority: 'normal', dueAt: day(dueDays, 17), status,
    progress: status === 'in_progress' ? 45 : status === 'submitted' || status === 'done' ? 100 : 0, subtasks: [], checklist: [], comments: [], attachments: [], activity: [{ at: iso, by, text: 'إنشاء التكليف' }], createdAt: day(-5), ...extra,
  });
  const tasks: Task[] = [
    tk('tk_1', 'إعداد أسئلة الحلقة التجريبية', ['u_cw'], 'u_pm', 'in_progress', 2, { priority: 'high', checklist: [{ id: 'c1', text: 'جمع المحاور', done: true }, { id: 'c2', text: 'صياغة الأسئلة', done: false }], link: { type: 'episode', id: 'ep_1' } }),
    tk('tk_2', 'تصميم غلاف الحلقة', ['u_ds'], 'u_pm', 'assigned', 4, { link: { type: 'episode', id: 'ep_1' } }),
    tk('tk_3', 'مونتاج الفيديو التشويقي', ['u_ed'], 'u_mh', 'submitted', -1, { priority: 'urgent' }),
    tk('tk_4', 'تغطية فعالية تجريبية', ['u_ph', 'u_co'], 'u_mh', 'assigned', 6, { scope: 'group', requiresApprovalId: eventChanges.id }),
    tk('tk_5', 'جرد المعدات الشهري', ['u_gr'], 'u_mh', 'assigned', -3, { priority: 'high' }),
    tk('tk_6', 'تقرير الأسبوع (تجريبي)', ['u_dp'], 'u_mh', 'done', -2),
    tk('tk_7', 'مراجعة هوية بصرية للمنشورات', ['u_m1'], 'u_dp', 'in_progress', 3, { scope: 'secretariat', scopeName: 'أمانة نوعية (تجريبي)' }),
    tk('tk_8', 'مهمة تدريبية: تصميم بسيط', ['u_tr'], 'u_ds', 'assigned', 5),
  ];

  /* ── content (all sample) ── */
  const yt = parseMediaLink('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  const ytShort = parseMediaLink('https://www.youtube.com/shorts/aqz-KE-bpKQ');
  const drive = parseMediaLink('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view');
  const ct = (id: string, type: ContentItem['type'], title: string, status: ContentItem['status'], extra: Partial<ContentItem> = {}): ContentItem => ({
    id, type, title, summary: 'محتوى نموذجي لأغراض العرض — ليس خبرًا حقيقيًا.', body: 'هذا نص تجريبي يوضح شكل الصفحة، ولا يمثل أي خبر أو فعالية حقيقية.', media: [], images: [], status,
    category: 'general', tags: [], pinned: false, breaking: false, relatedEventIds: [],
    author: 'u_cw', createdAt: day(-14), updatedAt: day(-1), demoSample: true, revisions: [{ at: day(-14), by: 'u_cw', note: 'إنشاء', title }], ...extra,
  });
  const content: ContentItem[] = [
    ct('ct_1', 'news', 'نموذج خبر منشور (تجريبي)', 'published', { publishedAt: day(-10), approvalId: pubApproved.id, images: ['brand/cover.jpg'], cover: 'brand/cover.jpg', pinned: true, tags: ['تجريبي', 'الحوامدية'] }),
    ct('ct_2', 'news', 'نموذج خبر قيد المراجعة (تجريبي)', 'in_review', { approvalId: pubReq.id }),
    ct('ct_3', 'announcement', 'نموذج إعلان مجدول (تجريبي)', 'scheduled', { scheduledAt: day(2), approvalId: pubApproved.id }),
    ct('ct_4', 'article', 'نموذج مقال — مسودة', 'draft'),
    ct('ct_5', 'video', 'نموذج فيديو منشور (تجريبي)', 'published', { publishedAt: day(-4), approvalId: pubApproved.id, media: yt.ok ? [yt] : [] }),
    ct('ct_6', 'event', 'نموذج فعالية عامة (تجريبي)', 'published', { publishedAt: day(-2), approvalId: pubApproved.id }),
    ct('ct_7', 'album', 'نموذج ألبوم صور (تجريبي)', 'published', { publishedAt: day(-6), approvalId: pubApproved.id, images: ['brand/logo.jpg', 'brand/cover.jpg'], tags: ['صور'] }),
    ct('ct_8', 'press_release', 'نموذج بيان صحفي عاجل (تجريبي)', 'published', { publishedAt: day(-1), approvalId: pubApproved.id, breaking: true, category: 'national', tags: ['بيان', 'تجريبي'] }),
    ct('ct_9', 'initiative', 'نموذج مبادرة مجتمعية (تجريبي)', 'published', { publishedAt: day(-3), approvalId: pubApproved.id, category: 'initiatives', tags: ['مبادرة', 'خدمة المجتمع'], relatedEventIds: ['cal_ep'], cover: 'brand/logo.jpg' }),
    ct('ct_10', 'reel', 'نموذج ريل قصير (تجريبي)', 'published', { publishedAt: day(-2), approvalId: pubApproved.id, media: ytShort.ok ? [ytShort] : [], category: 'podcast', tags: ['ريل'] }),
    ct('ct_11', 'document', 'نموذج مستند للتحميل من Drive (تجريبي)', 'published', { publishedAt: day(-5), approvalId: pubApproved.id, media: drive.ok ? [drive] : [], category: 'services', tags: ['مستند'] }),
    ct('ct_12', 'news', 'نموذج خبر معتمد بانتظار النشر (تجريبي)', 'approved', { approvalId: pubApproved.id, tags: ['تجريبي'] }),
  ];

  /* ── knowledge base (generic, non-sensitive; source = document number + page only) ── */
  const kb = (id: string, section: KbArticle['section'], title: string, body: string, doc: string | null, page = 2, status: KbArticle['status'] = 'in_review', tags: string[] = [], role?: KbArticle['role']): KbArticle => ({
    id, section, title, body, tags, status, source: doc ? { doc, page } : null, updatedAt: day(-2), demoSample: true, role,
  });
  const na = 'لم يرد في المستندات المرجعية — يلزم تعريفه من المالك.';
  const kbs: KbArticle[] = [
    kb('kb_structure', 'structure', 'نظرة عامة على الهيكل التنظيمي', 'صفحة هيكلية قيد الاستكمال. تُستخرج الأعداد والمسميات من المستندات المعتمدة بعد مراجعتها واعتمادها.', 'الملف الأساسي 07', 2, 'draft', ['هيكل', 'تنظيم']),
    kb('kb_secs', 'secretariats', 'دليل الأمانات النوعية', 'قائمة الأمانات النوعية المستهدفة في حلقات البودكاست تُدار هنا بعد اعتمادها. (محتوى تجريبي)', 'الملف الأساسي 06', 2, 'draft', ['أمانات']),
    kb('kb_cmts', 'committees', 'دليل اللجان النوعية', 'تُوثَّق اللجان ورؤساؤها بعد مراجعة المصدر. (محتوى تجريبي)', 'الملف الأساسي 07', 2, 'draft', ['لجان']),
    kb('kb_hier', 'hierarchy', 'التسلسل الإداري لأمانة الإعلام', 'يبدأ التسلسل من أمين الإعلام ثم منسق المحتوى ثم فرق التصوير والمونتاج والتصميم ثم المودريتور. (ملخص قيد المراجعة)', 'الملف الأساسي 02', 2, 'in_review', ['تسلسل', 'أدوار']),
    kb('kb_weekly', 'procedures', 'مسار العمل الأسبوعي', 'تكليف السبت، تجهيز الأحد والاثنين، تصوير وتغطية الثلاثاء والأربعاء، مونتاج ومراجعة الخميس، نشر ومتابعة الجمعة والسبت. (ملخص بصياغتنا — قيد المراجعة)', 'الدليل التنفيذي 02', 2, 'in_review', ['مسار', 'أسبوعي']),
    kb('kb_podcast', 'media', 'تنفيذ التصوير بأقل مجهود وأعلى جودة', 'تجهيز المكان قبل وصول الضيف، اختبار الصوت، إدارة الحوار بطبيعية، ثم خاتمة صامتة قصيرة لتسهيل المونتاج. (ملخص قيد المراجعة)', 'الدليل التنفيذي 01', 2, 'in_review', ['بودكاست', 'تصوير']),
    kb('kb_event_check', 'events', 'قائمة تحقق الفعاليات (قبل / أثناء / بعد)', 'قبل 48 ساعة: تأكيد المكان والمعدات وتوزيع المهام. أثناء التغطية: لقطات تأسيسية وشهادات سريعة. خلال 24 ساعة بعد الفعالية: أرشفة المواد وخبر مختصر وفيديو ملخص. (ملخص قيد المراجعة)', 'الملف الأساسي 03', 2, 'in_review', ['فعالية', 'تغطية', 'قائمة']),
    kb('kb_coverage', 'events', 'قواعد التغطية الميدانية', 'ثلاث لقطات لكل مشهد (واسعة ومتوسطة وقريبة)، والنشر السريع في أول ساعتين من انتهاء الفعالية، وتجنب التصوير ضد الإضاءة. (ملخص قيد المراجعة)', 'الدليل التنفيذي 03', 2, 'in_review', ['تغطية']),
    kb('kb_report', 'reports', 'هيكل التقرير الإعلامي الشهري', 'ملخص الإنجازات، الأرقام والإحصائيات، أبرز التحديات والمقترحات للشهر القادم، ثم اعتماد أمين الإعلام وأمين القسم. (ملخص قيد المراجعة)', 'الملف المكمل 16', 2, 'in_review', ['تقرير', 'شهري']),
    kb('kb_kpi', 'reports', 'مؤشرات الأداء الشهرية', 'مؤشرات تُتابَع شهريًا: عدد الحلقات، عدد الريلز، الوصول والمشاهدات، وعدد التغطيات الميدانية. قيم المستهدف تُراجع مع المالك. (ملخص قيد المراجعة)', 'الملف المكمل 13', 2, 'in_review', ['مؤشرات', 'kpi']),
    kb('kb_brand', 'media', 'الهوية البصرية للمحتوى', 'الألوان المعتمدة: ذهبي #D4AF37، أحمر #C8102E، أبيض، وخلفية داكنة. يوضع الشعار في الزاوية العليا اليمنى مع شريط سفلي لاسم الضيف. (تعارض مسجل: المستند يذكر الأسود، والتطبيق يعتمد الكحلي من الأصول الرسمية)', 'الملف المكمل 14', 2, 'in_review', ['هوية', 'ألوان']),
    kb('kb_archive', 'media', 'هيكل مجلدات الأرشيف', 'أربعة مجلدات رئيسية: الحلقات، تغطية الفعاليات، التصاميم والشعارات الرسمية، التقارير والمستندات. (ملخص قيد المراجعة)', 'الملف المكمل 15', 2, 'in_review', ['أرشيف']),
    kb('kb_onboard', 'training', 'دمج العضو الجديد خلال أسبوع', 'اليوم الأول: التعريف بالهوية وقراءة دليل الأدوار. اليوم الثالث: حضور تصوير كمراقب. اليوم الخامس: مهمة صغيرة تحت إشراف عضو قديم. (ملخص قيد المراجعة)', 'الملف المكمل 24', 2, 'in_review', ['تدريب', 'انضمام']),
    kb('kb_guard', 'regulations', 'ضوابط التصريح الإعلامي', 'يرد في المستند التزام بسياسات الحزب، وتجنب الوعود غير القابلة للتنفيذ، ومنع التشهير أو نشر بيانات خاصة دون موافقة. (ملخص قيد المراجعة — يحتاج اعتماد النص الأصلي)', 'الملف المكمل 19', 2, 'draft', ['ضوابط', 'نشر']),
    kb('kb_comments', 'media', 'مصفوفة التعامل مع التعليقات', 'الاستفسار عن خدمة أو موعد: رد مباشر ودود بالتفاصيل خلال 30 دقيقة كحد أقصى. التعليق الذي يتضمن طلبًا أو بلاغًا من مواطن: رد رسمي يشكره على التواصل ويفيد بتحويل رسالته إلى الأمانة المختصة مع طلب إرسال التفاصيل على الخاص. النقد البنّاء أو الاقتراح: شكر صاحبه على رأيه والتأكيد على نقل المقترح لهيئة المكتب. التجاوز الأخلاقي أو السباب أو الإشاعات: حذف التعليق فورًا وحظر الحساب عند التكرار دون الدخول في جدال. (ملخص قيد المراجعة؛ لا واجهة شكاوى في هذا الإصدار)', 'الملف المكمل 12', 2, 'in_review', ['تعليقات', 'مودريشن', 'رد']),
    kb('kb_caption', 'media', 'قالب الكابشن وأوقات النشر', 'قالب موحد لكل حلقة: عنوان جذاب في سطر واحد، ثم فقرة تعرّف بالضيف والأمانة ودورها في خدمة الأهالي، ثم دعوة لكتابة الاستفسارات في التعليقات، ثم وسوم الحزب والأمانة والبودكاست. أفضل وقت للنشر مساءً في ذروة التفاعل (من 7:30 إلى 9:30). قاعدة الريلز الثلاثة: تُستخرج من كل حلقة ثلاثة مقاطع قصيرة (30–45 ثانية) وتُنشر على مدار الأسبوع التالي. (ملخص قيد المراجعة)', 'الملف المكمل 11', 2, 'in_review', ['كابشن', 'نشر', 'ريلز']),
    kb('kb_gear_check', 'media', 'قائمة فحص المعدات قبل التصوير', 'كاميرا أو موبايل عالي الدقة مع حامل ثابت؛ بطاريات مشحونة وباور بانك؛ كروت ذاكرة مفرغة؛ مايكات لافاليير وبطاريات احتياطية؛ وحدة إضاءة ومشترك طويل. خطة الطوارئ: عند تعطل الكاميرا يُستخدم هاتف ذكي عالي الدقة، وعند انقطاع الإضاءة يُنقل التصوير لأقرب نافذة بإضاءة طبيعية. تتوفر القائمة كقالب جاهز داخل التقويم. (ملخص قيد المراجعة)', 'الملف المكمل 18', 2, 'in_review', ['معدات', 'تصوير', 'قائمة']),
    kb('kb_handover', 'procedures', 'بروتوكول تسليم واستلام العهدة الإعلامية', 'يُوثَّق التسليم بمحضر يتضمن: صلاحيات الإدارة الكاملة للصفحات والحسابات الرسمية، والملفات الخام والتصميمات المفتوحة، ومعدات التصوير والصوت والإضاءة بحالتها الفنية، والحقيبة الإعلامية وسجل العلاقات والجهات المحلية. يوقّع المُسلِّم والمُستلِم ويعتمد أمين القسم. يتوفر القالب داخل التقويم. (ملخص قيد المراجعة)', 'الملف المكمل 26', 2, 'in_review', ['تسليم', 'عهدة']),
    kb('kb_occasions', 'media', 'المناسبات الوطنية والتخطيط للمحتوى', 'مناسبات ثابتة التواريخ (عيد الشرطة، عيد الأم، تحرير سيناء، عيد العمال، 30 يونيو، 23 يوليو، 6 أكتوبر) لكل منها نوع محتوى مقترح، والمناسبات الدينية متغيرة التاريخ ويُجهَّز محتواها قبل موعدها بأسبوع. يمكن إضافتها للتقويم من صفحة التقويم. (ملخص قيد المراجعة)', 'الملف المكمل 20', 2, 'in_review', ['مناسبات', 'تقويم تحريري']),
    kb('kb_access', 'regulations', 'مصفوفة صلاحيات المنصات (دون كلمات مرور)', 'لكل منصة (فيسبوك، إنستجرام/تيك توك، يوتيوب، Google Drive) مالك أساسي هو أمين الإعلام ومحرر محدد، مع تفعيل التحقق بخطوتين إلزاميًا. لا تُكتب كلمات المرور في أي مستند أو في هذا النظام. (ملخص قيد المراجعة)', 'الملف المكمل 25', 2, 'in_review', ['أمن', 'منصات', '2fa']),
    kb('kb_bank', 'media', 'بنك أفكار النشر الفوري', 'أفكار جاهزة وقت الحاجة: إنفوجرافيك تعريفي بأرقام وخدمات الأمانة، معلومة قانونية أو صحية سريعة قابلة للمشاركة، اقتباس وطني أو رسالة شكر للمتطوعين، إعادة نشر مقطع من حلقة سابقة مع سؤال تفاعلي، استطلاع رأي حول أهم ملف خدمي، وتغطية أرشيفية لفعالية ناجحة سابقة. (ملخص قيد المراجعة)', 'الملف المكمل 17', 2, 'in_review', ['أفكار', 'طوارئ']),
    kb('kb_survey', 'media', 'أسئلة استبيان الجمهور', 'خمسة أسئلة: تقييم الحلقات حتى الآن، أكثر مشكلة خدمية يتمنى الجمهور مناقشتها، الأمانة أو المسؤول المطلوب استضافته، تفضيل الفيديوهات القصيرة أم الحلقات الكاملة، ومقترحات التطوير. تُجمع الإجابات دون بيانات شخصية. (ملخص قيد المراجعة)', 'الملف المكمل 22', 2, 'in_review', ['استبيان', 'جمهور']),
    kb('kb_pr', 'media', 'سجل التواصل الإعلامي المحلي', 'جدول بالجهات والصفحات والصحفيين وبيان نطاق تغطية كل منها (الحوامدية، أبو النمرس، محافظة الجيزة، الصحافة الإلكترونية) ووسيلة التواصل وملاحظات. لا تُدرج أرقام أو بيانات اتصال في النسخة التجريبية. (ملخص قيد المراجعة)', 'الملف المكمل 21', 2, 'in_review', ['علاقات', 'صحافة']),
    kb('kb_meet', 'meetings', 'تنظيم الاجتماعات', 'قالب تجريبي: دعوة، جدول أعمال، محضر، قرارات تتحول إلى تكليفات. لا يوجد نص منظِّم للاجتماعات في المستندات المرجعية المدروسة.', null, 0, 'draft', ['اجتماع']),
    kb('kb_faq1', 'faq', 'كيف أطلب اعتمادًا؟', 'من «مركز الموافقات» اختر «طلب جديد»، حدد النوع والعنصر المرتبط، وأرفق ما يلزم. لا يبدأ التنفيذ قبل اكتمال الاعتماد.', null, 0, 'approved', ['اعتماد']),
    kb('kb_faq2', 'faq', 'ما الفرق بين الدور والمسمى والصلاحية؟', 'المسمى وصف تنظيمي للعرض فقط. الدور يمنحه شخص مخوّل. الصلاحية تُشتق من الأدوار وتُفحص في كل عملية.', null, 0, 'published', ['صلاحيات']),
  ];
  const roleKb = (id: string, key: RoleKey, title: string, resp: string[], reports: string, interacts: string[], src: string | null): KbArticle =>
    kb(id, 'roles', title, resp.length ? resp.join('، ') : na, src, 2, 'in_review', ['دور', title], {
      roleKey: key, title, responsibilities: resp.length ? resp : [na], powers: [na], approvedPermissions: 'تُحدَّد وفق مصفوفة الصلاحيات بعد اعتمادها من المالك.', reportsTo: reports,
      interactsWith: interacts, requiredReports: [na], procedures: [], relatedTasks: [],
    });
  kbs.push(
    roleKb('kb_r_mh', 'media_head', 'أمين الإعلام', ['الإشراف العام', 'اعتماد المحتوى قبل النشر', 'إدارة التوجيه السياسي والإعلامي', 'رفع التقارير للقيادة'], 'قيادة الأمانة', ['منسق المحتوى', 'فريق التصوير', 'المونتاج والتصميم', 'المودريتور'], 'الملف الأساسي 02'),
    roleKb('kb_r_pm', 'production_manager', 'منسق المحتوى (Producer)', ['إعداد سكريبتات الحلقات', 'تنسيق مواعيد الضيوف', 'مراجعة دقة المعلومات والأسماء'], 'أمين الإعلام', ['الضيوف', 'المقدم'], 'الملف الأساسي 02'),
    roleKb('kb_r_ph', 'photographer', 'فريق التصوير', ['تجهيز الكاميرات والإضاءة والصوت', 'تسليم الملفات الخام للأرشفة'], 'منسق المحتوى', [], 'الملف الأساسي 02'),
    roleKb('kb_r_ed', 'editor', 'مسؤول المونتاج والتصميم', ['تحرير الحلقات واستخراج الريلزات', 'تصميم البوسترات والأغلفة وفق الهوية'], 'أمين الإعلام', ['منسق المحتوى'], 'الملف الأساسي 02'),
    roleKb('kb_r_pb', 'publisher', 'المودريتور (إدارة الصفحات)', ['نشر المحتوى في المواعيد المحددة', 'الرد على التعليقات وفق البروتوكول'], 'أمين الإعلام', [], 'الملف الأساسي 02'),
    roleKb('kb_r_dp', 'deputy_media_head', 'نائب أمين الإعلام', [], 'أمين الإعلام', [], null),
    roleKb('kb_r_host', 'host', 'مقدم البودكاست', [], 'منسق المحتوى', [], null),
    roleKb('kb_r_ar', 'archivist', 'مسؤول الأرشيف', [], 'أمين الإعلام', [], null),
  );

  /* ── podcast ── */
  const ep1stages = newStages().map((s, i) => (i < 6 ? { ...s, status: 'done' as const, doneAt: day(-9 + i) } : i === 6 ? { ...s, status: 'done' as const, doneAt: day(-8) } : s));
  ep1stages[7] = { ...ep1stages[7], status: 'doing', ownerId: 'u_pm', dueAt: day(1), cost: 0, taskIds: [] };
  ep1stages[4] = { ...ep1stages[4], ownerId: 'u_cw', taskIds: ['tk_1'] };
  ep1stages[15] = { ...ep1stages[15], ownerId: 'u_ds', dueAt: day(8), taskIds: ['tk_2'] };
  const ep0stages = newStages();
  const episodes: Episode[] = [
    { id: 'ep_1', number: 1, title: 'حلقة تجريبية: تعريف بأمانة نوعية', topic: 'موضوع تجريبي', secretariat: 'أمانة نوعية (تجريبي)', guestId: 'u_ss', guestSheetId: 'gs_1', stages: ep1stages, approvalIds: { plan: epApproved.id, publish: epPubReq.id }, shorts: [], archived: false, shootAt: day(5, 12), demoSample: true, createdAt: day(-12) },
    { id: 'ep_2', number: 2, title: 'حلقة تجريبية: فكرة مقترحة', topic: 'اقتراح', secretariat: 'أمانة نوعية (تجريبي)', stages: ep0stages, approvalIds: {}, shorts: [], archived: false, demoSample: true, createdAt: day(-1) },
  ];
  const guests = [{ id: 'gs_1', episodeId: 'ep_1', displayName: 'ضيف تجريبي', officialTitle: 'صفة تجريبية', secretariat: 'أمانة نوعية (تجريبي)', phone: '0000000000 (وهمي)', topPoints: ['محور تجريبي 1', 'محور تجريبي 2', 'محور تجريبي 3'], consentSigned: false }];

  /* ── calendar ── */
  const att = (...ids: string[]) => ids.map((userId) => ({ userId, rsvp: 'invited' as const }));
  const calendar: CalItem[] = [
    { id: 'cal_meet', kind: 'meeting', title: 'اجتماع الفريق الأسبوعي (تجريبي)', startAt: day(1, 11), endAt: day(1, 12), place: 'مقر الأمانة (تجريبي)', agenda: ['مراجعة الأسبوع', 'تكليفات الأسبوع القادم'], organizer: 'u_mh', requiresApproval: false, status: 'confirmed', attendees: att('u_dp', 'u_pm', 'u_cw', 'u_ed'), decisions: [], isPublic: false, reminders: [60] },
    { id: 'cal_event', kind: 'event', title: 'فعالية تجريبية: لقاء الأمانات', startAt: day(6, 18), endAt: day(6, 21), place: 'قاعة تجريبية', agenda: [], organizer: 'u_co', requiresApproval: true, approvalId: eventChanges.id, status: 'planned', attendees: att('u_ph', 'u_co', 'u_ds'), decisions: [], isPublic: true, reminders: [1440, 60] },
    { id: 'cal_shoot', kind: 'shoot', title: 'تصوير الحلقة التجريبية رقم 1', startAt: day(5, 12), endAt: day(5, 14), place: 'ركن البودكاست', agenda: ['اختبار الصوت', 'تصوير', 'لقطات B-Roll'], organizer: 'u_pm', requiresApproval: false, status: 'planned', attendees: att('u_ph', 'u_host', 'u_ed'), decisions: [], link: { type: 'episode', id: 'ep_1' }, isPublic: false, reminders: [1440, 180] },
    { id: 'cal_ep', kind: 'episode', title: 'نشر الحلقة التجريبية رقم 1', startAt: day(14, 20), endAt: day(14, 21), place: 'الصفحة الرسمية', agenda: [], organizer: 'u_pb', requiresApproval: false, status: 'planned', attendees: att('u_pb'), decisions: [], link: { type: 'episode', id: 'ep_1' }, isPublic: true, reminders: [60] },
    { id: 'cal_dl', kind: 'deadline', title: 'تسليم التقرير الشهري (تجريبي)', startAt: day(9, 15), endAt: day(9, 16), place: '—', agenda: [], organizer: 'u_mh', requiresApproval: false, status: 'planned', attendees: att('u_mh'), decisions: [], isPublic: false, reminders: [1440] },
    { id: 'cal_tr', kind: 'training', title: 'ورشة تدريبية تجريبية', startAt: day(3, 13), endAt: day(3, 15), place: 'قاعة التدريب (تجريبي)', agenda: ['مدخل للهوية البصرية'], organizer: 'u_dp', requiresApproval: false, status: 'confirmed', attendees: att('u_tr', 'u_m1', 'u_ds'), decisions: [], isPublic: false, reminders: [60] },
    { id: 'cal_past', kind: 'meeting', title: 'اجتماع سابق (تجريبي)', startAt: day(-4, 11), endAt: day(-4, 12), place: 'مقر الأمانة (تجريبي)', agenda: ['متابعة'], organizer: 'u_mh', requiresApproval: false, status: 'held', attendees: [{ userId: 'u_dp', rsvp: 'confirmed', attended: true }, { userId: 'u_pm', rsvp: 'confirmed', attended: true }], minutes: 'محضر تجريبي لأغراض العرض.', decisions: [{ id: 'dc1', text: 'تجهيز دليل الضيف قبل التصوير' }], isPublic: false, reminders: [] },
  ];

  /* ── messages ── */
  const templates = [
    { id: 'tpl_meet', kind: 'meeting_invite' as const, name: 'دعوة اجتماع', subject: 'دعوة لحضور اجتماع: [العنوان]', body: 'تحية طيبة وبعد،\nنتشرف بدعوتكم لحضور اجتماع بتاريخ [التاريخ] في [المكان].\nجدول الأعمال: [البنود].\nيرجى تأكيد الحضور.\nأمانة الإعلام — أمانة الحوامدية' },
    { id: 'tpl_event', kind: 'event_invite' as const, name: 'دعوة فعالية', subject: 'دعوة لفعالية: [العنوان]', body: 'تحية طيبة وبعد،\nيسعدنا دعوتكم لفعالية [العنوان] بتاريخ [التاريخ] في [المكان].\nأمانة الإعلام — أمانة الحوامدية' },
    { id: 'tpl_pod', kind: 'podcast_invite' as const, name: 'دعوة ضيف بودكاست', subject: 'دعوة لتسجيل حلقة «صوت الأمانات»', body: 'الأستاذ الفاضل / [الاسم]،\nيشرفنا دعوتكم لتسجيل حلقة ضمن بودكاست «صوت الأمانات».\nالمدة: [المدة]. المكان: [المكان].\nبرجاء إبلاغنا بالموعد المناسب.' },
    { id: 'tpl_assign', kind: 'assignment' as const, name: 'تكليف رسمي', subject: 'تكليف: [العنوان]', body: 'يُكلَّف [الاسم] بتنفيذ [المهمة] حتى [الموعد].\nيُرجى تأكيد الاستلام.' },
    { id: 'tpl_circ', kind: 'circular' as const, name: 'تعميم', subject: 'تعميم: [الموضوع]', body: 'يُعمَّم على السادة أعضاء الأمانة ما يلي:\n[النص]' },
  ];
  const messages: Message[] = [
    { id: 'ms_1', kind: 'circular', subject: 'تعميم تجريبي: موعد الاجتماع الأسبوعي', body: 'نص تعميم تجريبي لأغراض العرض.', from: 'u_mh', to: ['u_dp', 'u_pm', 'u_cw'], createdAt: day(-2), status: 'issued',
      deliveries: [{ userId: 'u_dp', inApp: true, ackAt: day(-2) }, { userId: 'u_pm', inApp: true }, { userId: 'u_cw', inApp: true }], external: [{ channel: 'email', state: 'not_configured' }, { channel: 'whatsapp', state: 'not_configured' }] },
  ];

  /* ── finance / gear / archive ── */
  const period = day(0).slice(0, 7);
  const budget = [
    { id: 'b1', period, category: 'الإنتاج', planned: 8000 }, { id: 'b2', period, category: 'الفعاليات', planned: 6000 }, { id: 'b3', period, category: 'المعدات', planned: 5000 },
    { id: 'b4', period, category: 'الطباعة', planned: 1500 }, { id: 'b5', period, category: 'الانتقالات', planned: 1200 }, { id: 'b6', period, category: 'الإنترنت والتغطية', planned: 900 },
  ];
  const expenses = [
    { id: 'ex_1', title: 'إيجار إضاءة (تجريبي)', category: 'الإنتاج', amount: 1800, source: 'تمويل تجريبي أ', date: day(-6), requestedBy: 'u_pm', status: 'paid' as const, receipts: ['إيصال-001'], history: [{ at: day(-6), by: 'u_pm', text: 'إنشاء' }] },
    { id: 'ex_2', title: 'انتقالات تغطية (تجريبي)', category: 'الانتقالات', amount: 350, source: 'تمويل تجريبي أ', date: day(-4), requestedBy: 'u_co', status: 'approved' as const, receipts: [], history: [{ at: day(-4), by: 'u_co', text: 'إنشاء' }] },
    { id: 'ex_3', title: 'طباعة بانرات (تجريبي)', category: 'الطباعة', amount: 900, source: 'تمويل تجريبي ب', date: day(-2), requestedBy: 'u_pm', status: 'pending' as const, approvalId: expPartial.id, receipts: [], history: [{ at: day(-2), by: 'u_pm', text: 'رفع طلب صرف' }] },
    { id: 'ex_4', title: 'مسودة مصروف (تجريبي)', category: 'المعدات', amount: 2400, source: 'تمويل تجريبي ب', date: day(0), requestedBy: 'u_gr', status: 'draft' as const, receipts: [], history: [{ at: day(0), by: 'u_gr', text: 'مسودة' }] },
  ];
  const gl = (by: string) => [{ at: day(-20), by, action: 'return' as const, note: 'استلام أولي' }];
  const gear: GearItem[] = [
    { id: 'g1', name: 'كاميرا رئيسية (تجريبي)', category: 'كاميرات', serial: 'DEMO-CAM-01', condition: 'ready', location: 'خزانة المعدات', log: gl('u_gr'), reservations: [{ id: 'rv1', by: 'u_ph', from: day(5, 9), to: day(5, 15), link: { type: 'episode', id: 'ep_1' }, status: 'active' }] },
    { id: 'g2', name: 'كاميرا ثانوية (تجريبي)', category: 'كاميرات', serial: 'DEMO-CAM-02', condition: 'in_use', location: 'مع المصور', custodianId: 'u_ph', log: [...gl('u_gr'), { at: day(-1), by: 'u_gr', action: 'checkout', note: 'تغطية' }], reservations: [] },
    { id: 'g3', name: 'ميكروفون لافاليير (تجريبي)', category: 'ميكروفونات', serial: 'DEMO-MIC-01', condition: 'ready', location: 'خزانة المعدات', log: gl('u_gr'), reservations: [] },
    { id: 'g4', name: 'ميكروفون لافاليير 2 (تجريبي)', category: 'ميكروفونات', serial: 'DEMO-MIC-02', condition: 'faulty', location: 'خزانة المعدات', log: [...gl('u_gr'), { at: day(-3), by: 'u_ph', action: 'fault', note: 'تشويش في الصوت' }], reservations: [] },
    { id: 'g5', name: 'وحدة إضاءة Softbox (تجريبي)', category: 'إضاءة', serial: 'DEMO-LGT-01', condition: 'ready', location: 'ركن البودكاست', log: gl('u_gr'), reservations: [] },
    { id: 'g6', name: 'حامل ثلاثي (تجريبي)', category: 'حوامل', serial: 'DEMO-TRI-01', condition: 'ready', location: 'خزانة المعدات', log: gl('u_gr'), reservations: [] },
    { id: 'g7', name: 'لابتوب مونتاج (تجريبي)', category: 'أجهزة كمبيوتر', serial: 'DEMO-PC-01', condition: 'maintenance', location: 'الصيانة', log: [...gl('u_gr'), { at: day(-2), by: 'u_gr', action: 'maintenance', note: 'تنظيف وتحديث' }], reservations: [] },
    { id: 'g8', name: 'باور بانك (تجريبي)', category: 'ملحقات', serial: 'DEMO-PB-01', condition: 'ready', location: 'خزانة المعدات', log: gl('u_gr'), reservations: [] },
  ];
  const ar = (id: string, name: string, kind: ArchiveItem['kind'], folder: string, mime: string, tags: string[], extra: Partial<ArchiveItem> = {}): ArchiveItem => ({
    id, name, kind, folder, tags, sizeKb: 1200, mime, versions: [{ v: 1, at: day(-9), by: 'u_ar', note: 'إضافة' }], favoriteBy: [], trashed: false, storage: 'demo-metadata', addedBy: 'u_ar', addedAt: day(-9), ...extra,
  });
  const archive: ArchiveItem[] = [
    ar('a1', 'EP01_raw_cam1 (نموذج بيانات وصفية).mp4', 'raw', '01_Podcast_Episodes', 'video/mp4', ['خام', 'حلقة 1'], { link: { type: 'episode', id: 'ep_1' } }),
    ar('a2', 'EP01_cover_draft.png', 'design', '01_Podcast_Episodes', 'image/png', ['غلاف'], { link: { type: 'episode', id: 'ep_1' } }),
    ar('a3', 'محضر اجتماع تجريبي.pdf', 'minutes', '04_Reports_And_Documents', 'application/pdf', ['محضر'], { link: { type: 'calendar', id: 'cal_past' } }),
    ar('a4', 'شعار الأمانة — النسخة الرسمية.jpg', 'logo', '03_Official_Designs_Logos', 'image/jpeg', ['شعار', 'هوية'], { favoriteBy: ['u_ds'] }),
    ar('a5', 'تقرير شهري تجريبي.pdf', 'report', '04_Reports_And_Documents', 'application/pdf', ['تقرير']),
    ar('a6', 'لقطات تغطية تجريبية.mp4', 'final', '02_Events_Coverage', 'video/mp4', ['تغطية']),
    ar('a7', 'ملف محذوف تجريبي.pdf', 'document', '04_Reports_And_Documents', 'application/pdf', ['قديم'], { trashed: true, trashedAt: day(-1) }),
  ];

  const training = [
    { id: 'tp_1', title: 'التعريف بالهوية البصرية (تجريبي)', materials: ['شرائح تجريبية'], completed: ['u_m1'] },
    { id: 'tp_2', title: 'أساسيات التصوير بالهاتف (تجريبي)', materials: ['فيديو تجريبي'], completed: [] },
    { id: 'tp_3', title: 'كتابة الخبر المختصر (تجريبي)', materials: ['نموذج'], completed: ['u_cw'] },
  ];

  const decisions = [
    { id: 'dc_1', title: 'توجيه تجريبي: مراجعة المحتوى قبل النشر', body: 'نص توجيه تجريبي لأغراض العرض فقط.', issuedBy: 'u_sb', issuedAt: day(-8), kind: 'directive' as const, followUp: { status: 'in_progress' as const } },
  ];

  const notifications = [
    { id: 'n_seed1', userId: 'u_mh', category: 'approval' as const, priority: 'high' as const, title: 'طلب تعديل على فعالية', body: 'أمين أمانة الحوامدية طلب تعديلاً على «لقاء الأمانات».', link: '/app/approvals', at: day(-2), read: false, requiresAck: false },
    { id: 'n_seed2', userId: 'u_cw', category: 'task' as const, priority: 'normal' as const, title: 'تكليف جديد', body: 'إعداد أسئلة الحلقة التجريبية', link: '/app/tasks', at: day(-5), read: false, requiresAck: true },
  ];

  return extendDemoData({
    version: DB_VERSION, seededAt: iso, accounts, passwords, invitations: [], joinRequests: [{ id: 'jr_1', name: 'متقدم تجريبي', email: 'applicant@demo.invalid', wantedRole: 'عضو فريق', note: 'طلب انضمام تجريبي', at: day(-1), status: 'pending' }],
    sessions: [], roleChanges: [], approvals, plans, decisions, tasks, content, kb: kbs, episodes, guests, calendar, messages, templates, notifications, budget, expenses, gear, archive,
    site: defaultSiteConfig(iso), unitPages: unitPagesSeed(), legalDocs: legalSeed(iso), consents: [], tickets: supportSeed(iso), backups: [], ...designSeed(iso), training, skillRequests: [], evaluations: [], audit: [{ id: 'au0', at: iso, actor: 'system', action: 'seed', entity: 'db', entityId: 'demo', detail: 'تهيئة بيانات Preview الصناعية' }],
  }, now);
}
