import type { CalItem, ID, ISODate } from './types';

/**
 * Standard checklists for media work. Wording is the project's own paraphrase of the team guides (see
 * docs/DOCUMENTS-STUDY.md: CORE-03/SUB-03 event coverage, COMP-18 gear pre-check, COMP-26 handover); the originals are not published.
 * They are TEMPLATES: owners may edit them after approval.
 */
export type ChecklistTemplateKey = 'event_coverage' | 'gear_precheck' | 'handover';
export type ChecklistPhase = 'before' | 'during' | 'after' | 'general';

export interface ChecklistItem { id: ID; phase: ChecklistPhase; text: string; dueAt?: ISODate; done: boolean; doneBy?: ID; doneAt?: ISODate }

export const CHECKLIST_LABELS: Record<ChecklistTemplateKey, string> = {
  event_coverage: 'قائمة تغطية الفعالية (قبل 48 ساعة / أثناء / بعد 24 ساعة)',
  gear_precheck: 'قائمة فحص المعدات قبل التصوير',
  handover: 'بروتوكول تسليم واستلام العهدة الإعلامية',
};
export const PHASE_LABELS: Record<ChecklistPhase, string> = { before: 'قبل الفعالية بـ 48 ساعة', during: 'أثناء التغطية الميدانية', after: 'بعد الفعالية (خلال 24 ساعة)', general: 'عام' };

const T: Record<ChecklistTemplateKey, { phase: ChecklistPhase; text: string }[]> = {
  event_coverage: [
    { phase: 'before', text: 'تأكيد مكان وموعد الفعالية وأسماء الضيوف والمنظمين' },
    { phase: 'before', text: 'تجهيز البانر الرسمي وأعلام الحزب' },
    { phase: 'before', text: 'شحن بطاريات الكاميرات والميكروفونات وتفريغ كروت الذاكرة' },
    { phase: 'before', text: 'توزيع المهام بين المصورين (فيديو / فوتوغرافيا / ريلز)' },
    { phase: 'during', text: 'تصوير لقطات تأسيسية للمكان والحضور' },
    { phase: 'during', text: 'تسجيل مقتطفات سريعة مع الأمناء والمواطنين' },
    { phase: 'during', text: 'التأكد من وضوح شعار الحزب في خلفية اللقطات الرئيسية' },
    { phase: 'after', text: 'تفريغ الملفات الخام وأرشفتها في المجلد المخصص باسم الفعالية والتاريخ' },
    { phase: 'after', text: 'إصدار خبر مختصر وألبوم صور منتقاة للنشر السريع في نفس اليوم' },
    { phase: 'after', text: 'إعداد فيديو ملخص (Recap) مدته 45–60 ثانية' },
  ],
  gear_precheck: [
    { phase: 'general', text: 'كاميرا أو موبايل بدقة عالية وحامل ثلاثي ثابت' },
    { phase: 'general', text: 'بطاريات مشحونة بالكامل وباور بانك للطوارئ' },
    { phase: 'general', text: 'كروت ميموري مفرغة ومساحة تخزين كافية' },
    { phase: 'general', text: 'مايكات لافاليير وبطاريات احتياطية وكابلات التوصيل' },
    { phase: 'general', text: 'وحدة إضاءة (سوفت بوكس أو رينج لايت) ومشترك كهربائي طويل' },
    { phase: 'general', text: 'خطة الطوارئ: عند تعطل الكاميرا يُستخدم هاتف ذكي بدقة عالية؛ وعند انقطاع الإضاءة يُنقل التصوير لأقرب نافذة بإضاءة طبيعية' },
  ],
  handover: [
    { phase: 'general', text: 'جميع صلاحيات الإدارة الكاملة للصفحات والحسابات الرسمية' },
    { phase: 'general', text: 'كافة الملفات الخام والتصميمات المفتوحة على الهارد / السحابة' },
    { phase: 'general', text: 'معدات التصوير والصوت والإضاءة (إن وجدت) بحالتها الفنية' },
    { phase: 'general', text: 'الحقيبة الإعلامية الكاملة وسجل العلاقات والجهات المحلية' },
    { phase: 'general', text: 'توقيع المُسلِّم والمُستلِم واعتماد أمين القسم على المحضر' },
  ],
};

const HOUR = 36e5;
/** Builds checklist items; deadlines for event coverage are derived from the item's own start/end. */
export function buildChecklist(key: ChecklistTemplateKey, item: Pick<CalItem, 'startAt' | 'endAt'>, newId: (p: string) => ID): ChecklistItem[] {
  const start = new Date(item.startAt).getTime(); const end = new Date(item.endAt).getTime();
  return T[key].map((t) => {
    let dueAt: ISODate | undefined;
    if (key === 'event_coverage') {
      if (t.phase === 'before') dueAt = new Date(start - 48 * HOUR + 0).toISOString();
      else if (t.phase === 'during') dueAt = item.endAt;
      else dueAt = new Date(end + 24 * HOUR).toISOString();
    }
    return { id: newId('chk'), phase: t.phase, text: t.text, dueAt, done: false };
  });
}

export function checklistProgress(list: ChecklistItem[] | undefined): { done: number; total: number; pct: number } {
  const total = list?.length ?? 0; const done = list?.filter((i) => i.done).length ?? 0;
  return { done, total, pct: total ? Math.round((done / total) * 100) : 0 };
}
export const overdueChecklist = (list: ChecklistItem[] | undefined, now = new Date()) => (list ?? []).filter((i) => !i.done && i.dueAt && new Date(i.dueAt).getTime() < now.getTime());

/**
 * Fixed national occasions (public-knowledge dates) and the content type suggested for each (COMP-20).
 * Religious occasions follow the lunar calendar, so they carry no fixed date and must be entered manually.
 */
export interface Occasion { key: string; name: string; month?: number; day?: number; suggestion: string }
export const OCCASIONS: Occasion[] = [
  { key: 'police_day', name: 'عيد الشرطة', month: 1, day: 25, suggestion: 'تصميم تهنئة رسمية وفيديو قصير' },
  { key: 'mothers_day', name: 'عيد الأم', month: 3, day: 21, suggestion: 'تكريم الأمهات المثاليات وتهنئة وطنية' },
  { key: 'sinai', name: 'عيد تحرير سيناء', month: 4, day: 25, suggestion: 'محتوى وطني وتهنئة' },
  { key: 'labor_day', name: 'عيد العمال', month: 5, day: 1, suggestion: 'إبراز دور أمانة العمال في الحوامدية' },
  { key: 'june30', name: 'ثورة 30 يونيو', month: 6, day: 30, suggestion: 'فيديو وطني وحصاد مشاركة الحزب' },
  { key: 'july23', name: 'ثورة 23 يوليو', month: 7, day: 23, suggestion: 'فيديو وطني وحصاد مشاركة الحزب' },
  { key: 'october6', name: 'نصر 6 أكتوبر المجيد', month: 10, day: 6, suggestion: 'محتوى وطني مميز وتغطية الفعاليات' },
  { key: 'religious', name: 'المناسبات الدينية (رمضان، عيد الفطر، عيد الأضحى، المولد النبوي)', suggestion: 'مبادرات مجتمعية وتصاميم تهنئة مجهزة قبلها بأسبوع (التاريخ متغير: يُدخل يدويًا)' },
];
/** Date for a fixed occasion in a year, at 10:00 Cairo-time-agnostic noon UTC; null for movable occasions. */
export function occasionDate(o: Occasion, year: number): Date | null {
  return o.month && o.day ? new Date(Date.UTC(year, o.month - 1, o.day, 9, 0, 0)) : null;
}
export function upcomingOccasions(now: Date, horizonDays = 366): { occasion: Occasion; date: Date }[] {
  const out: { occasion: Occasion; date: Date }[] = [];
  for (const y of [now.getUTCFullYear(), now.getUTCFullYear() + 1]) for (const o of OCCASIONS) {
    const d = occasionDate(o, y);
    if (d && d.getTime() >= now.getTime() - 864e5 && d.getTime() <= now.getTime() + horizonDays * 864e5) out.push({ occasion: o, date: d });
  }
  return out.sort((a, b) => a.date.getTime() - b.date.getTime());
}
