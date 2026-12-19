import type { Ticket, TicketKind, TicketPriority, TicketStatus } from '@/core/support';

/**
 * Synthetic support tickets for Preview. They exist only to show the flow (every status, a reopen, a rating, an internal note);
 * none is a real person's request and nothing here is ever sent anywhere.
 */
export function supportSeed(iso: string): Ticket[] {
  const base = Date.parse(iso);
  const at = (hoursAgo: number) => new Date(base - hoursAgo * 36e5).toISOString();
  const mk = (n: number, kind: TicketKind, priority: TicketPriority, status: TicketStatus, title: string, description: string, requesterId: string, ageH: number, extra: Partial<Ticket> = {}): Ticket => ({
    id: `tk_demo_${n}`, number: n, kind, priority, status, title, description, area: 'other', requesterId, createdAt: at(ageH), updatedAt: at(Math.max(ageH - 1, 0)),
    reopenCount: 0, messages: [], demo: true, log: [{ id: `tl_demo_${n}_0`, at: at(ageH), actorId: requesterId, action: 'created', to: 'new', reason: 'فتح التذكرة' }], ...extra,
  });
  const lg = (n: number, i: number, ago: number, actorId: string, action: Ticket['log'][number]['action'], from: string | undefined, to: string, reason: string) =>
    ({ id: `tl_demo_${n}_${i}`, at: at(ago), actorId, action, from, to, reason });
  return [
    mk(1, 'technical', 'normal', 'new', 'تعذّر تحميل صفحة الخطة على الهاتف', 'عند فتح خطة المرحلة الأولى من الهاتف تظهر الصفحة فارغة حتى أحدّثها. (تذكرة تجريبية)', 'u_cw', 3, { area: 'plans_tasks' }),
    mk(2, 'administrative', 'high', 'reviewing', 'لا أرى زر اعتماد الخبر', 'أحتاج مراجعة صلاحياتي على الأخبار. (تذكرة تجريبية)', 'u_pb', 20, {
      area: 'permissions', assigneeId: 'u_ts', firstResponseAt: at(18),
      messages: [{ id: 'tm_demo_2_1', authorId: 'u_ts', at: at(18), body: 'استلمنا طلبك ونراجع أدوارك الحالية.', internal: false }, { id: 'tm_demo_2_2', authorId: 'u_ts', at: at(17), body: 'ملاحظة داخلية: الاعتماد من صلاحيات أمين الإعلام، لا تُمنح هنا.', internal: true }],
      log: [{ id: 'tl_demo_2_0', at: at(20), actorId: 'u_pb', action: 'created', to: 'new', reason: 'فتح التذكرة' }, lg(2, 1, 19, 'u_ts', 'assigned', undefined, 'u_ts', 'إسناد للمسؤول المختص'), lg(2, 2, 18, 'u_ts', 'status', 'new', 'reviewing', 'بدء مراجعة الصلاحيات')],
    }),
    mk(3, 'bug', 'urgent', 'in_progress', 'خطأ عند حفظ مسودة بعنوان طويل', 'يظهر خطأ عند حفظ مسودة عنوانها أطول من المعتاد. (تذكرة تجريبية)', 'u_ph', 30, {
      area: 'content', assigneeId: 'u_ts', firstResponseAt: at(29),
      messages: [{ id: 'tm_demo_3_1', authorId: 'u_ts', at: at(29), body: 'تم تسجيل البلاغ وجارٍ إعادة إنتاج المشكلة.', internal: false }],
      log: [{ id: 'tl_demo_3_0', at: at(30), actorId: 'u_ph', action: 'created', to: 'new', reason: 'فتح التذكرة' }, lg(3, 1, 29, 'u_ts', 'status', 'new', 'reviewing', 'استلام البلاغ'), lg(3, 2, 26, 'u_ts', 'status', 'reviewing', 'in_progress', 'تمت إعادة إنتاج الخطأ')],
    }),
    mk(4, 'technical', 'normal', 'awaiting_user', 'الإشعارات لا تصل في الصباح', 'لا أتلقى تنبيهات المهام قبل التاسعة. (تذكرة تجريبية)', 'u_ed', 50, {
      area: 'account', assigneeId: 'u_ts', firstResponseAt: at(48),
      messages: [{ id: 'tm_demo_4_1', authorId: 'u_ts', at: at(10), body: 'ما المتصفح الذي تستخدمه وهل جرّبت إعادة تحميل الصفحة؟', internal: false }],
      log: [{ id: 'tl_demo_4_0', at: at(50), actorId: 'u_ed', action: 'created', to: 'new', reason: 'فتح التذكرة' }, lg(4, 1, 10, 'u_ts', 'status', 'new', 'awaiting_user', 'طلب معلومات إضافية من صاحب التذكرة')],
    }),
    mk(5, 'suggestion', 'low', 'resolved', 'اقتراح: عرض عدد الإشعارات غير المقروءة', 'سيفيد إظهار عدد الإشعارات على الجرس. (تذكرة تجريبية)', 'u_host', 120, {
      area: 'other', assigneeId: 'u_ts', firstResponseAt: at(100), resolvedAt: at(60),
      messages: [{ id: 'tm_demo_5_1', authorId: 'u_ts', at: at(60), body: 'العدد ظاهر فعلًا على الجرس؛ راجع أعلى الصفحة.', internal: false }],
      log: [{ id: 'tl_demo_5_0', at: at(120), actorId: 'u_host', action: 'created', to: 'new', reason: 'فتح التذكرة' }, lg(5, 1, 60, 'u_ts', 'status', 'new', 'resolved', 'الميزة موجودة وتم إرشاد صاحب الاقتراح')],
    }),
    mk(6, 'bug', 'high', 'closed', 'اختفاء تبويب الأرشيف', 'لا يظهر الأرشيف في القائمة. (تذكرة تجريبية)', 'u_m1', 400, {
      area: 'permissions', assigneeId: 'u_ts', firstResponseAt: at(396), resolvedAt: at(380), closedAt: at(370), rating: { stars: 5, comment: 'تمت المعالجة بسرعة (تقييم تجريبي)', at: at(372) },
      messages: [{ id: 'tm_demo_6_1', authorId: 'u_ts', at: at(396), body: 'الأرشيف يتطلب صلاحية لا يملكها دور العضو؛ رُفع الطلب لأمين الإعلام.', internal: false }],
      log: [{ id: 'tl_demo_6_0', at: at(400), actorId: 'u_m1', action: 'created', to: 'new', reason: 'فتح التذكرة' }, lg(6, 1, 380, 'u_ts', 'status', 'new', 'resolved', 'سبب الظهور مرتبط بالصلاحيات وليس خللًا'), lg(6, 2, 372, 'u_m1', 'rated', undefined, '5', 'تقييم الحل'), lg(6, 3, 370, 'u_m1', 'status', 'resolved', 'closed', 'تأكيد الحل')],
    }),
    mk(7, 'technical', 'normal', 'in_progress', 'ملف مرفوع لا يفتح (أُعيد فتحها بعد حلها)', 'عاد الخلل نفسه بعد الحل السابق. (تذكرة تجريبية)', 'u_ar', 200, {
      area: 'other', assigneeId: 'u_ts', reopenCount: 1, firstResponseAt: at(190), resolvedAt: at(150),
      messages: [{ id: 'tm_demo_7_1', authorId: 'u_ar', at: at(30), body: 'عاد الخلل بعد يومين، أرجو إعادة الفحص.', internal: false }],
      log: [{ id: 'tl_demo_7_0', at: at(200), actorId: 'u_ar', action: 'created', to: 'new', reason: 'فتح التذكرة' }, lg(7, 1, 150, 'u_ts', 'status', 'new', 'resolved', 'تم إصلاح الملف'), lg(7, 2, 30, 'u_ar', 'reopened', 'resolved', 'reviewing', 'عاد الخلل نفسه'), lg(7, 3, 28, 'u_ts', 'status', 'reviewing', 'in_progress', 'بدء فحص جديد')],
    }),
  ];
}
