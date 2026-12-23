/**
 * System status — pure rules. Every line says HOW we know:
 *  - measured   a real probe ran just now on this device (connection, storage read/write, the published version file…)
 *  - synthetic  the Preview simulates it (no server behind it); never shown as "working"
 *  - unlinked   the service is not connected in this build; shown as such, never as healthy
 * `ok` is reachable only from a measured probe. Nothing here guesses.
 */
export type Basis = 'measured' | 'synthetic' | 'unlinked';
export type Level = 'ok' | 'degraded' | 'down' | 'simulated' | 'not_connected';
export interface StatusItem { id: string; label: string; basis: Basis; level: Level; detail: string; measuredAt?: string }

export const BASIS_LABELS: Record<Basis, string> = { measured: 'مقيس الآن', synthetic: 'محاكى في Preview', unlinked: 'غير مربوط' };
export const LEVEL_LABELS: Record<Level, string> = { ok: 'يعمل', degraded: 'يعمل جزئيًا', down: 'لا يعمل', simulated: 'محاكى', not_connected: 'غير مربوط' };

export function measured(id: string, label: string, level: 'ok' | 'degraded' | 'down', detail: string, at: string): StatusItem { return { id, label, basis: 'measured', level, detail, measuredAt: at }; }
export const synthetic = (id: string, label: string, detail: string): StatusItem => ({ id, label, basis: 'synthetic', level: 'simulated', detail });
export const unlinked = (id: string, label: string, detail: string): StatusItem => ({ id, label, basis: 'unlinked', level: 'not_connected', detail });

/** The rules every list of items must satisfy; used by tests and before rendering. */
export function validateStatus(items: StatusItem[]): string[] {
  const out: string[] = [], ids = new Set<string>();
  for (const i of items) {
    if (ids.has(i.id)) out.push(`معرّف مكرر ${i.id}`); ids.add(i.id);
    if (i.basis === 'measured' && !i.measuredAt) out.push(`${i.id}: قياس بلا وقت`);
    if (i.basis === 'measured' && !['ok', 'degraded', 'down'].includes(i.level)) out.push(`${i.id}: مستوى لا يناسب القياس`);
    if (i.basis === 'synthetic' && i.level !== 'simulated') out.push(`${i.id}: خدمة محاكاة لا تُعرض كحالة تشغيل`);
    if (i.basis === 'unlinked' && i.level !== 'not_connected') out.push(`${i.id}: خدمة غير مربوطة لا تُعرض كحالة تشغيل`);
  }
  return out;
}
/** Summary counts by basis, so a reader can see how much of the page is actually measured. */
export const summarize = (items: StatusItem[]) => ({
  measured: items.filter((i) => i.basis === 'measured').length, synthetic: items.filter((i) => i.basis === 'synthetic').length, unlinked: items.filter((i) => i.basis === 'unlinked').length,
  problems: items.filter((i) => i.basis === 'measured' && i.level !== 'ok').length,
});

export interface StatusInputs {
  nowIso: string; channel: 'preview' | 'stable'; version: string; appCommit: string;
  online: boolean; storage: { ok: boolean; error?: string; usedBytes?: number; quotaBytes?: number };
  localData: { status: string; message: string }; dbVersion: number; expectedDbVersion: number;
  published: { version: string; appCommit: string; channel: string } | null; checkedAt?: string; updatePhase: string; swSupported: boolean; hasSession: boolean;
  /** measured from the local backup store: how many copies, when the newest was made, and whether the newest passed an integrity check just now (null = no copy) */
  localBackup: { count: number; lastAt?: string; newestIntact: boolean | null };
}
export function buildStatus(i: StatusInputs): StatusItem[] {
  const at = i.nowIso, items: StatusItem[] = [];
  items.push(measured('version', 'الإصدار الجاري', 'ok', `${i.version} · التزام الكود ${i.appCommit}`, at));
  items.push(measured('connection', 'الاتصال بالشبكة', i.online ? 'ok' : 'down', i.online ? 'المتصفح متصل' : 'المتصفح غير متصل؛ يعمل Preview من بياناته المحلية', at));
  const q = i.storage.usedBytes !== undefined && i.storage.quotaBytes ? i.storage.usedBytes / i.storage.quotaBytes : null;
  items.push(measured('storage', 'التخزين المحلي', !i.storage.ok ? 'down' : q !== null && q > 0.8 ? 'degraded' : 'ok',
    !i.storage.ok ? `فشلت كتابة اختبارية: ${i.storage.error ?? 'غير معروف'}` : q !== null ? `نجحت كتابة وقراءة اختباريتان · مستخدَم ${Math.round(q * 100)}% من الحصة` : 'نجحت كتابة وقراءة اختباريتان', at));
  const dbOk = i.localData.status === 'ok' || i.localData.status === 'fresh' || i.localData.status === 'migrated';
  items.push(measured('local-db', 'قاعدة بيانات Preview المحلية', dbOk && i.dbVersion === i.expectedDbVersion ? 'ok' : dbOk ? 'degraded' : 'down',
    `مخطط v${i.dbVersion} (المتوقع v${i.expectedDbVersion})${i.localData.message ? ` — ${i.localData.message}` : ''}`, at));
  const upd = i.updatePhase === 'error' ? 'down' : i.updatePhase === 'idle' || !i.checkedAt ? null : 'ok';
  items.push(upd ? measured('updates', 'خدمة التحديثات', upd, upd === 'ok' ? `آخر فحص ${i.checkedAt}${i.published ? ` — المنشور ${i.published.version} (${i.published.appCommit})` : ''}` : 'تعذّر فحص الإصدار المنشور', at)
    : unlinked('updates', 'خدمة التحديثات', 'لم يُجرَ فحص بعد في هذه الجلسة؛ افتح «التحديثات والإصدارات» لإجراء فحص حقيقي'));
  items.push(i.swSupported ? measured('offline', 'العمل دون اتصال (عامل الخدمة)', 'ok', 'عامل الخدمة مدعوم في هذا المتصفح', at) : unlinked('offline', 'العمل دون اتصال (عامل الخدمة)', 'غير متاح في هذا المتصفح أو الوضع'));
  items.push(i.channel === 'preview' ? synthetic('auth', 'المصادقة', 'جلسات محلية بحسابات تجريبية؛ لا يوجد خادم مصادقة خلف Preview') : unlinked('auth', 'المصادقة', 'غير مربوطة في هذا البناء'));
  const age = i.localBackup.lastAt ? (Date.parse(at) - Date.parse(i.localBackup.lastAt)) / 864e5 : null;
  items.push(i.localBackup.count === 0 ? measured('backup-local', 'النسخ الاحتياطي المحلي', 'degraded', 'لا توجد نسخة احتياطية محلية على هذا الجهاز', at)
    : i.localBackup.newestIntact === false ? measured('backup-local', 'النسخ الاحتياطي المحلي', 'down', 'فشل فحص سلامة أحدث نسخة (البصمة أو البنية)', at)
    : age !== null && age > 7 ? measured('backup-local', 'النسخ الاحتياطي المحلي', 'degraded', `أحدث نسخة سليمة لكنها أقدم من 7 أيام (${Math.floor(age)} يومًا)`, at)
    : measured('backup-local', 'النسخ الاحتياطي المحلي', 'ok', `${i.localBackup.count} نسخة محلية؛ أحدثها سليمة بعد فحص البصمة الآن`, at));
  items.push(unlinked('database', 'قاعدة البيانات (Supabase)', 'غير مربوطة بالتطبيق؛ Preview يعمل ببيانات محلية صناعية، ولم تُطبَّق الـ migrations على الإنتاج'));
  items.push(unlinked('backup', 'النسخ الاحتياطي المركزي', 'لا نسخ احتياطي مركزي أو على الخادم؛ النسخ المتاحة محلية على هذا الجهاز فقط (انظر البند السابق)'));
  items.push(unlinked('signing', 'توقيع الإصدارات', 'مفتاح التوقيع الإنتاجي لم يُفعَّل بعد؛ لا يُوصَف أي إصدار بأنه موقَّع'));
  items.push(unlinked('stable', 'البيئة الرسمية (Stable)', 'غير منشورة؛ لا بيانات عامة ولا دخول فيها بعد'));
  return items;
}
