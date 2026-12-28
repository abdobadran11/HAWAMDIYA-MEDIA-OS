import { UNITS } from '@/core/units';
import { CONTENT_TYPE_LABELS } from '@/core/content';
import type { Account, ApprovalRequest, ArchiveItem, CalItem, ContentItem, Decision, Episode, Expense, GearItem, Message, Notification, Plan, Task } from '@/core/types';
import { activeStage, canDecide, createRequest, decide, statusOf } from '@/core/approvals';
import { newStages } from '@/core/podcast';
import type { RoleKey } from '@/core/roles';
import type { DB } from './db';
import type { Banner } from '@/core/site';
import type { Invitation } from '@/core/invitations';

/**
 * Enriches the base Preview seed to the demo targets (about 30 members, 50 tasks, 12 plans, 10 events, 10 meetings,
 * 6 episodes in 3 seasons, 40 media items, 20 approvals, 15 decisions, 20 gear items, 30 finance entries, 50 notifications,
 * 30 messages, 20 documents). 100% synthetic and deterministic: no real people, figures or events.
 * Everything is linked (tasks → plans/episodes/events, expenses → events/episodes, notifications → their subject) so indicators move when state changes.
 */
export function extendDemoData(db: DB, now: Date): DB {
  const day = (n: number, h = 10) => { const d = new Date(now); d.setDate(d.getDate() + n); d.setHours(h, 0, 0, 0); return d.toISOString(); };
  const pick = <T,>(arr: T[], i: number): T => arr[i % arr.length];

  /* ── members (10 more → 30) ── */
  const roster: [string, RoleKey[], string[]][] = [
    ['عضو إنتاج', ['member'], ['إنتاج']], ['مصور ميداني', ['photographer'], ['تصوير']], ['مونتير مساعد', ['editor'], ['مونتاج']], ['مصمم جرافيك', ['designer'], ['تصميم']],
    ['معد محتوى', ['content_writer'], ['كتابة']], ['باحث مساعد', ['researcher'], ['بحث']], ['عضو تغطية', ['coverage_officer'], ['تغطية']], ['عضو أرشيف', ['member', 'archivist'], ['أرشفة']],
    ['متدرب تصوير', ['trainee'], ['تصوير']], ['عضو نشر', ['publisher'], ['نشر']],
  ];
  const extraAccounts: Account[] = roster.map(([title, roles, skills], i) => ({
    id: `u_x${i + 1}`, name: `حساب تجريبي — ${title} ${i + 1}`, email: `u_x${i + 1}@demo.invalid`, orgTitle: title, roles, status: 'active', twoFactor: false, skills, createdAt: '2026-01-02T09:00:00.000Z',
  }));
  const accounts = [...db.accounts, ...extraAccounts];
  const passwords = { ...db.passwords, ...Object.fromEntries(extraAccounts.map((a) => [a.email, 'Demo#2026'])) };
  const staff = accounts.filter((a) => a.status === 'active' && !['u_sg', 'u_sb'].includes(a.id)).map((a) => a.id);

  /* ── approvals: helper that walks a request through its real stages using eligible approvers ── */
  const approvals: ApprovalRequest[] = [...db.approvals];
  const settle = (req: ApprovalRequest, outcome: 'approved' | 'changes' | 'rejected' | 'pending', at: number): ApprovalRequest => {
    let r = req; let n = 0;
    while (outcome !== 'pending' && statusOf(r) === 'pending' && activeStage(r) < r.stages.length && n++ < 6) {
      const actor = accounts.find((a) => canDecide(r, a, accounts).ok);
      if (!actor) break;
      r = decide(r, actor, outcome === 'approved' ? 'approve' : outcome === 'changes' ? 'request_changes' : 'reject', outcome === 'approved' ? 'معتمد (بيانات تجريبية)' : 'ملاحظات تجريبية للعرض', accounts, new Date(day(at + n)));
      if (outcome !== 'approved') break;
    }
    return r;
  };
  const mkReq = (kind: ApprovalRequest['kind'], title: string, subject: { type: string; id: string }, by: string, outcome: Parameters<typeof settle>[1], ago: number) => {
    const r = settle(createRequest({ kind, title: `${title} (تجريبي)`, subject, requestedBy: by, now: new Date(day(-ago)) }), outcome, -ago);
    approvals.push(r); return r;
  };

  /* ── plans (9 more → 12) ── */
  const planDefs: [string, Plan['period'], Plan['status'], string, number][] = [
    ['خطة المحتوى الشهرية', 'monthly', 'in_execution', 'u_cw', 70], ['خطة تغطية اليوم الوطني', 'coverage', 'approved', 'u_co', 30], ['خطة الموسم الثاني للبودكاست', 'podcast', 'submitted', 'u_pm', 0],
    ['خطة التدريب الربع سنوية', 'training', 'in_execution', 'u_dp', 45], ['خطة النشر على المنصات', 'publishing', 'in_execution', 'u_pb', 60], ['خطة إنتاج الريلز', 'production', 'approved', 'u_ed', 20],
    ['خطة جرد وصيانة المعدات', 'quarterly', 'draft', 'u_gr', 0], ['خطة فعالية المبادرة المجتمعية', 'event', 'rejected', 'u_co', 0], ['خطة المرحلة الأولى — تقرير ختامي', 'annual', 'closed', 'u_mh', 100],
  ];
  const plans: Plan[] = [...db.plans];
  const xPlanIds: string[] = [];
  planDefs.forEach(([title, period, status, owner, progress], i) => {
    const id = `pl_x${i + 1}`; xPlanIds.push(id);
    const req = status === 'draft' ? undefined : mkReq('plan', title, { type: 'plan', id }, owner, status === 'submitted' ? 'pending' : status === 'rejected' ? 'rejected' : 'approved', 12 + i);
    plans.push({
      id, title: `${title} — نموذج`, period, owner, start: day(-30 + i * 3), end: day(30 + i * 7), objectives: ['هدف تجريبي أول', 'هدف تجريبي ثانٍ'], resources: 'موارد تجريبية', cost: 500 * (i + 1),
      tasks: [], deliverables: ['مخرج تجريبي'], kpis: [{ name: 'مؤشر تجريبي', target: 10, actual: Math.round(progress / 10) }], risks: ['مخاطرة تجريبية'], approvalId: req?.id, progress, status, createdAt: day(-35 + i),
    });
  });

  /* ── episodes: 4 more → 6 in 3 seasons ── */
  const episodes: Episode[] = db.episodes.map((e, i) => ({ ...e, season: 1, topic: e.topic, title: e.title, number: e.number ?? i + 1 }));
  const epDefs: [string, number, number, number][] = [['حلقة تجريبية: تجربة أمانة خدمية', 3, 1, 0], ['حلقة تجريبية: الشباب والعمل العام', 4, 2, 5], ['حلقة تجريبية: المرأة والتمكين', 5, 2, 3], ['حلقة تجريبية: حصاد الموسم', 6, 3, 2]];
  epDefs.forEach(([title, number, season, done], i) => {
    const st = newStages().map((s, k) => (k < done * 4 ? { ...s, status: 'done' as const, doneAt: day(-40 + k) } : s));
    episodes.push({ id: `ep_x${i + 1}`, number, title, topic: 'موضوع تجريبي', secretariat: 'أمانة نوعية (تجريبي)', stages: st, approvalIds: {}, shorts: [], archived: season === 1, season, demoSample: true, createdAt: day(-45 + i), shootAt: day(10 + i * 7), publishAt: day(20 + i * 7) });
  });
  episodes.forEach((e) => { e.season ??= 1; });

  /* ── calendar: 9 more events + 8 more meetings (10 / 10 in total) ── */
  const calendar: CalItem[] = [...db.calendar];
  const att = (ids: string[], attended = false) => ids.map((userId) => ({ userId, rsvp: 'confirmed' as const, attended }));
  const place = ['مقر الأمانة (تجريبي)', 'قاعة تجريبية', 'ركن البودكاست', 'مكان تجريبي'];
  for (let i = 0; i < 9; i++) {
    const past = i < 4; const id = `cal_xe${i + 1}`;
    const req = past || i === 4 ? mkReq('event', `فعالية ${i + 1}`, { type: 'calendar', id }, 'u_co', 'approved', 20 + i) : undefined;
    calendar.push({ id, unit: UNITS[i % 2].id, kind: 'event', title: `فعالية تجريبية ${i + 2}: ${pick(['زيارة ميدانية', 'ندوة', 'مبادرة مجتمعية', 'يوم إعلامي', 'ورشة'], i)}`, startAt: day(past ? -25 + i * 5 : 4 + i * 6, 18), endAt: day(past ? -25 + i * 5 : 4 + i * 6, 21), place: pick(place, i), agenda: ['افتتاح', 'فقرة رئيسية', 'ختام'],
      organizer: 'u_co', requiresApproval: true, approvalId: req?.id, status: past ? 'held' : 'planned', attendees: att(['u_ph', 'u_co', 'u_ed'], past), decisions: [], isPublic: i % 2 === 0, reminders: [1440, 60], outcomeReport: past ? 'ملخص نتائج تجريبي: تمت التغطية وتسليم المواد للأرشفة.' : undefined, link: { type: 'plan', id: pick(xPlanIds, i) } });
  }
  for (let i = 0; i < 8; i++) {
    const past = i < 5; const id = `cal_xm${i + 1}`;
    calendar.push({ id, kind: 'meeting', title: `اجتماع تجريبي ${i + 3}: ${pick(['متابعة الخطة', 'مراجعة المحتوى', 'تنسيق الإنتاج', 'تقييم الأسبوع'], i)}`, startAt: day(past ? -28 + i * 5 : 2 + i * 4, 11), endAt: day(past ? -28 + i * 5 : 2 + i * 4, 12), place: 'مقر الأمانة (تجريبي)', agenda: ['متابعة المهام', 'المعوقات'],
      organizer: pick(['u_mh', 'u_dp'], i), requiresApproval: false, status: past ? 'held' : 'planned', attendees: att(['u_mh', 'u_dp', 'u_pm', 'u_cw'], past), isPublic: false, reminders: [60],
      minutes: past ? 'محضر تجريبي: نوقشت البنود وصدرت قرارات المتابعة.' : undefined, decisions: past ? [{ id: `md_${i}`, text: 'قرار اجتماع تجريبي: مراجعة المتأخرات' }] : [] });
  }

  /* ── tasks: 42 more → 50, linked to plans / episodes / events ── */
  const tasks: Task[] = [...db.tasks];
  const statuses: Task['status'][] = ['assigned', 'acknowledged', 'in_progress', 'in_progress', 'submitted', 'done', 'done', 'done', 'changes_requested', 'assigned'];
  const taskTitles = ['إعداد تقرير الأسبوع', 'تصميم بوستر', 'مونتاج ريل', 'كتابة خبر', 'تغطية ميدانية', 'جدولة منشورات', 'مراجعة محتوى', 'تجهيز المعدات', 'أرشفة مواد', 'إعداد أسئلة حلقة', 'تحديث سجل الضيوف'];
  const pool = staff.filter((id) => id !== 'u_mh');
  for (let i = 0; i < 42; i++) {
    const status = pick(statuses, i); const dueDays = i % 7 === 0 ? -(i % 5) - 1 : (i % 14) + 1;
    const assignee = pick(pool, i * 3 + 1); const planId = pick([...xPlanIds, 'pl_1', 'pl_2'], i);
    const link: Task['link'] = i % 5 === 0 ? { type: 'episode', id: pick(episodes, i).id } : i % 5 === 1 ? { type: 'calendar', id: pick(calendar.filter((c) => c.kind === 'event'), i).id } : { type: 'plan', id: planId };
    tasks.push({
      id: `tk_x${i + 1}`, title: `${pick(taskTitles, i)} — ${i + 1} (تجريبي)`, description: 'تكليف تجريبي لأغراض العرض.', scope: 'individual', assigneeIds: [assignee], responsibleId: assignee, createdBy: pick(['u_mh', 'u_pm', 'u_dp'], i),
      priority: pick(['normal', 'high', 'low', 'urgent'] as const, i), dueAt: day(dueDays, 17), status, progress: status === 'in_progress' ? 20 + (i % 5) * 15 : ['submitted', 'done'].includes(status) ? 100 : 0,
      subtasks: [], checklist: [], comments: [], attachments: [], activity: [{ at: day(-20 + (i % 15)), by: 'u_mh', text: 'إنشاء التكليف' }, ...(status === 'assigned' ? [] : [{ at: day(-((i * 5) % 50)), by: assignee, text: 'تحديث الحالة' }])], link, createdAt: day(-20 + (i % 15)),
    });
    const pl = plans.find((p) => p.id === planId); if (pl) pl.tasks = [...pl.tasks, `tk_x${i + 1}`];
  }

  /* ── content: 33 more → 40 ── */
  const content: ContentItem[] = [...db.content];
  const types: ContentItem['type'][] = ['news', 'news', 'announcement', 'video', 'photo', 'article', 'event', 'album'];
  const cst: ContentItem['status'][] = ['published', 'published', 'published', 'approved', 'in_review', 'draft', 'scheduled', 'unpublished'];
  for (let i = 0; i < 33; i++) {
    const status = pick(cst, i); const type = pick(types, i); const id = `ct_x${i + 1}`;
    const req = ['published', 'scheduled', 'approved'].includes(status) ? mkReq('publish', `نشر مادة ${i + 1}`, { type: 'content', id }, 'u_cw', 'approved', 14 + (i % 10)) : undefined;
    content.push({ unit: UNITS[i % 2].id,
      id, type, category: pick(['general', 'events', 'initiatives', 'national'] as const, i), tags: i % 3 === 0 ? ['تجريبي'] : [], pinned: false, breaking: false, relatedEventIds: [], title: `${CONTENT_TYPE_LABELS[type]} نموذجي ${i + 8} (تجريبي)`,
      summary: 'محتوى نموذجي لأغراض العرض — ليس خبرًا حقيقيًا.', body: 'نص تجريبي يوضح شكل الصفحة، ولا يمثل أي خبر أو فعالية حقيقية.', media: [], images: type === 'album' ? ['brand/logo.jpg', 'brand/emblem.jpg'] : i % 6 === 0 ? ['brand/cover.jpg'] : i % 3 === 0 ? ['brand/logo.jpg'] : [], status,
      publishedAt: status === 'published' || status === 'unpublished' ? day(-(i % 30) - 1) : undefined, scheduledAt: status === 'scheduled' ? day(1 + (i % 6)) : undefined, approvalId: req?.id, author: pick(['u_cw', 'u_x5', 'u_pb'], i),
      createdAt: day(-30 + (i % 25)), updatedAt: day(-(i % 8)), demoSample: true, revisions: [{ at: day(-30 + (i % 25)), by: 'u_cw', note: 'إنشاء', title: `نموذج ${i + 8}` }],
    });
  }

  /* ── remaining approvals to reach 20 (episode, expense, gear purchase, report, meeting) ── */
  const extraKinds: [ApprovalRequest['kind'], string, string, string, Parameters<typeof settle>[1]][] = [
    ['episode', 'اعتماد حلقة', 'episode', 'u_pm', 'approved'], ['expense', 'اعتماد مصروف', 'expense', 'u_gr', 'changes'], ['gear_purchase', 'شراء ميكروفون', 'gear', 'u_gr', 'pending'],
    ['report', 'اعتماد التقرير الشهري', 'report', 'u_dp', 'approved'], ['meeting', 'اعتماد اجتماع تنسيقي', 'calendar', 'u_dp', 'pending'], ['report', 'تقرير فعالية', 'report', 'u_co', 'rejected'],
  ];
  extraKinds.forEach(([kind, title, type, by, outcome], i) => { if (approvals.length < 20) mkReq(kind, `${title} ${i + 1}`, { type, id: `x_${type}_${i}` }, by, outcome, 3 + i); });
  while (approvals.length < 20) mkReq('report', `طلب اعتماد إضافي ${approvals.length}`, { type: 'report', id: `x_rep_${approvals.length}` }, 'u_dp', 'pending', 2);

  /* ── decisions: 14 more → 15, each with follow-up status ── */
  const decisions: Decision[] = [...db.decisions];
  for (let i = 0; i < 14; i++) {
    const fu = (['implemented', 'in_progress', 'open'] as const)[i % 3];
    decisions.push({ id: `dc_x${i + 1}`, title: `${i % 2 ? 'قرار' : 'توجيه'} تجريبي ${i + 2}: ${pick(['جدولة النشر', 'ضبط الجودة', 'التنسيق بين الفرق', 'التدريب', 'الأرشفة'], i)}`, body: 'نص تجريبي لأغراض العرض فقط.', issuedBy: pick(['u_sb', 'u_sg', 'u_mh'], i), issuedAt: day(-40 + i * 2), kind: i % 2 ? 'decision' : 'directive', followUp: { status: fu, taskId: fu === 'open' ? undefined : tasks[10 + i].id } });
  }

  /* ── gear: 12 more → 20 ── */
  const gear: GearItem[] = [...db.gear];
  const gearCats = ['كاميرات', 'عدسات', 'ميكروفونات', 'إضاءة', 'حوامل', 'وحدات تخزين', 'ملحقات'];
  const conds: GearItem['condition'][] = ['ready', 'ready', 'in_use', 'ready', 'maintenance', 'faulty', 'ready', 'in_use', 'ready', 'ready', 'retired', 'ready'];
  for (let i = 0; i < 12; i++) {
    const condition = conds[i]; const cat = pick(gearCats, i + 1);
    gear.push({ id: `g_x${i + 1}`, name: `${cat} (تجريبي) ${i + 9}`, category: cat, serial: `DEMO-X-${String(i + 9).padStart(2, '0')}`, condition, location: condition === 'in_use' ? 'مع المصور' : 'خزانة المعدات', custodianId: condition === 'in_use' ? pick(['u_ph', 'u_x2'], i) : undefined,
      log: [{ at: day(-30), by: 'u_gr', action: 'return', note: 'استلام أولي' }], reservations: i % 4 === 0 ? [{ id: `rv_x${i}`, by: 'u_ph', from: day(3 + i), to: day(4 + i), status: 'active', link: { type: 'calendar', id: 'cal_event' } }] : [] });
  }

  /* ── finance: 26 more expenses → 30 entries, linked to events/episodes and approvals ── */
  const expenses: Expense[] = [...db.expenses];
  const cats = ['الإنتاج', 'الفعاليات', 'المعدات', 'الطباعة', 'الانتقالات', 'الإنترنت والتغطية'];
  const exStatus: Expense['status'][] = ['paid', 'paid', 'approved', 'pending', 'draft', 'paid', 'rejected'];
  for (let i = 0; i < 26; i++) {
    const status = pick(exStatus, i); const id = `ex_x${i + 1}`;
    const req = ['paid', 'approved', 'pending', 'rejected'].includes(status) ? mkReq('expense', `صرف ${i + 1}`, { type: 'expense', id }, pick(['u_pm', 'u_co', 'u_gr'], i), status === 'pending' ? 'pending' : status === 'rejected' ? 'rejected' : 'approved', 5 + (i % 20)) : undefined;
    expenses.push({ id, title: `${pick(['إيجار إضاءة', 'انتقالات تغطية', 'طباعة بانر', 'ضيافة', 'إنترنت', 'اكسسوارات'], i)} (تجريبي) ${i + 5}`, category: pick(cats, i), amount: 150 + ((i * 137) % 1900), source: pick(['تمويل تجريبي أ', 'تمويل تجريبي ب'], i), date: day(-(i % 28)), requestedBy: pick(['u_pm', 'u_co', 'u_gr'], i), status, approvalId: req?.id, receipts: status === 'draft' ? [] : [`إيصال-تجريبي-${i + 5}`],
      link: i % 3 === 0 ? { type: 'calendar', id: pick(calendar.filter((c) => c.kind === 'event'), i).id } : i % 3 === 1 ? { type: 'episode', id: pick(episodes, i).id } : undefined, history: [{ at: day(-(i % 28)), by: 'u_pm', text: 'إنشاء' }] });
  }

  /* ── documents (archive): 13 more → 20 ── */
  const archive: ArchiveItem[] = [...db.archive];
  const arDefs: [string, ArchiveItem['kind'], string, string][] = [
    ['محضر اجتماع (تجريبي)', 'minutes', '04_Reports_And_Documents', 'application/pdf'], ['تقرير فعالية (تجريبي)', 'report', '04_Reports_And_Documents', 'application/pdf'], ['بوستر فعالية (تجريبي)', 'design', '03_Official_Designs_Logos', 'image/png'],
    ['صور تغطية (تجريبي)', 'image', '02_Events_Coverage', 'image/jpeg'], ['تسجيل صوتي حلقة (تجريبي)', 'audio', '01_Podcast_Episodes', 'audio/mpeg'], ['مونتاج نهائي حلقة (تجريبي)', 'final', '01_Podcast_Episodes', 'video/mp4'],
    ['خطاب رسمي (تجريبي)', 'document', '04_Reports_And_Documents', 'application/pdf'],
  ];
  for (let i = 0; i < 13; i++) {
    const [name, kind, folder, mime] = pick(arDefs, i);
    archive.push({ id: `a_x${i + 1}`, name: `${name} ${i + 1}`, kind, folder, tags: ['تجريبي'], sizeKb: 400 + i * 90, mime, versions: [{ v: 1, at: day(-20 + i), by: 'u_ar', note: 'إضافة' }], favoriteBy: i % 4 === 0 ? ['u_mh'] : [], trashed: false, storage: 'demo-metadata', addedBy: 'u_ar', addedAt: day(-20 + i), link: i % 2 ? { type: 'calendar', id: pick(calendar, i).id } : { type: 'episode', id: pick(episodes, i).id } });
  }

  /* ── messages: 29 more → 30; notifications: 48 more → 50 ── */
  const messages: Message[] = [...db.messages];
  const mkinds: Message['kind'][] = ['circular', 'assignment', 'meeting_invite', 'announcement', 'directive'];
  for (let i = 0; i < 29; i++) {
    const to = [pick(pool, i), pick(pool, i + 4)];
    messages.push({ id: `ms_x${i + 1}`, kind: pick(mkinds, i), subject: `${pick(['تعميم', 'تكليف', 'دعوة', 'إعلان داخلي', 'توجيه'], i)} تجريبي ${i + 2}`, body: 'نص رسالة تجريبية لأغراض العرض.', from: pick(['u_mh', 'u_dp', 'u_sb'], i), to, createdAt: day(-(i % 20)), status: 'issued',
      deliveries: to.map((userId, k) => ({ userId, inApp: true, ackAt: (i + k) % 3 === 0 ? day(-(i % 20) + 1) : undefined })), external: [{ channel: 'email', state: 'not_configured' }, { channel: 'whatsapp', state: 'not_configured' }] });
  }
  const notifications: Notification[] = [...db.notifications];
  const ncat: Notification['category'][] = ['task', 'approval', 'meeting', 'event', 'content', 'deadline', 'message', 'podcast', 'system', 'decision'];
  for (let i = 0; i < 48; i++) {
    const category = pick(ncat, i);
    notifications.push({ id: `n_x${i + 1}`, userId: pick(['u_mh', 'u_sg', 'u_sb', ...pool.slice(0, 6)], i), category, priority: i % 7 === 0 ? 'high' : 'normal', title: `إشعار تجريبي ${i + 3}`, body: 'محتوى إشعار تجريبي مرتبط ببيانات العرض.', link: pick(['/app/tasks', '/app/approvals', '/app/calendar', '/app/cms', '/app/podcast'], i), at: day(-(i % 14)), read: i % 3 === 0, requiresAck: i % 11 === 0 });
  }

  /* ── invitations (every state) + one rejected account, for the invitations/accounts demo ── */
  const inv = (id: string, email: string, roles: RoleKey[], status: Invitation['status'], dAt: number, dExp: number, extra: Partial<Invitation> = {}): Invitation =>
    ({ id, email, roles, invitedBy: 'u_mh', at: day(dAt), expiresAt: day(dExp), status, ...extra });
  const awaiting: Account = { id: 'u_await', name: 'حساب تجريبي — مدعو بانتظار تأكيد القيادة', email: 'u_await@demo.invalid', orgTitle: 'مدعو', roles: [], status: 'pending', twoFactor: false, skills: [], createdAt: day(-2) };
  const rejected: Account = { id: 'u_rej', name: 'حساب تجريبي — طلب مرفوض', email: 'u_rej@demo.invalid', orgTitle: 'طالب انضمام', roles: [], status: 'rejected', statusReason: 'بيانات الطلب غير مكتملة (سبب تجريبي).', twoFactor: false, skills: [], createdAt: day(-9) };
  accounts.push(awaiting, rejected);
  passwords[awaiting.email] = 'Demo#2026'; passwords[rejected.email] = 'Demo#2026';
  const invitations: Invitation[] = [
    inv('inv_1', 'invitee1@demo.invalid', ['member'], 'pending', -1, 6),
    inv('inv_2', 'invitee2@demo.invalid', ['trainee'], 'pending', -9, -2),
    inv('inv_3', 'u_await@demo.invalid', ['production_manager'], 'awaiting_review', -2, 5, { acceptedBy: 'u_await' }),
    inv('inv_4', 'invitee4@demo.invalid', ['member'], 'revoked', -5, 2, { resolvedBy: 'u_mh', resolvedAt: day(-4) }),
    inv('inv_5', 'invitee5@demo.invalid', ['member'], 'declined', -6, 1, { resolvedAt: day(-5) }),
    inv('inv_6', 'u_m1@demo.invalid', ['member'], 'accepted', -30, -23, { acceptedBy: 'u_m1', resolvedAt: day(-29) }),
  ];

  /* ── site: demo banners (one of every kind and review state) + the demo counters switched on ── */
  const rev = (by: string, note: string) => [{ at: day(-3), by, note }];
  const banner = (b: Partial<Banner> & Pick<Banner, 'id' | 'kind' | 'title'>): Banner => ({ text: '', active: true, durationMs: 6000, transition: 'fade', showOn: 'all', status: 'approved', revisions: rev('u_mh', 'إنشاء (تجريبي)'), ...b });
  const site = {
    ...db.site,
    banners: [
      banner({ id: 'bn_1', kind: 'image', title: 'أهلًا بكم في منظومة الأمانتين (بنر تجريبي)', text: 'بنر صورة معتمد يظهر للعموم في العرض التجريبي.', image: 'brand/cover.jpg', approvedBy: 'u_sb', submittedBy: 'u_mh' }),
      banner({ id: 'bn_2', kind: 'text', title: 'بودكاست صوت الأمانات — حلقات جديدة قريبًا (تجريبي)', text: 'نص متحرك معتمد.', link: { type: 'episode', id: 'ep_1' }, durationMs: 5000, transition: 'slide', approvedBy: 'u_sb', submittedBy: 'u_mh' }),
      banner({ id: 'bn_t1', kind: 'ticker', title: 'شريط عاجل تجريبي: هذا النص لأغراض العرض فقط', approvedBy: 'u_sg', submittedBy: 'u_mh' }),
      banner({ id: 'bn_3', kind: 'image', title: 'بنر قيد المراجعة (تجريبي)', image: 'brand/logo.jpg', status: 'in_review', submittedBy: 'u_mh' }),
      banner({ id: 'bn_4', kind: 'text', title: 'بنر مسودة (تجريبي)', status: 'draft' }),
      banner({ id: 'bn_5', kind: 'text', title: 'بنر معتمد منتهي المدة (تجريبي)', endAt: day(-2), approvedBy: 'u_sb', submittedBy: 'u_mh' }),
    ],
    counters: db.site.counters.map((c) => ({ ...c, visible: ['news', 'episodes', 'events', 'visits'].includes(c.key) })),
    sections: db.site.sections.map((s) => ({ ...s, visible: s.visible || ['counters', 'gallery', 'videos'].includes(s.id) })),
  };
  return { ...db, site, invitations, accounts, passwords, approvals, plans, tasks, episodes, calendar, content, decisions, gear, expenses, archive, messages, notifications };
}
