/** Rules for the update log and the release-trust line. Pure: no storage, no network, no clock. */
export type UpdateResult = 'applied' | 'failed' | 'postponed' | 'check_failed';
export interface UpdateHistoryItem { at: string; from: string; to: string; result: UpdateResult; note?: string }

export const RESULT_LABELS: Record<UpdateResult, string> = { applied: 'طُبِّق', failed: 'فشل', postponed: 'أُجِّل', check_failed: 'تعذّر الفحص' };
export const HISTORY_LIMIT = 20;
export const NOTE_LIMIT = 200;
/** the same failure text is not logged again inside this window (a 30-minute check would otherwise fill the log with one outage) */
export const DEDUPE_MS = 6 * 3600_000;

const RESULTS: UpdateResult[] = ['applied', 'failed', 'postponed', 'check_failed'];
const REF = /^[0-9A-Za-z._-]{1,40}$/;

/** Text from an error is clipped and stripped of anything that could carry a secret-looking URL query or markup before it is stored. */
export const cleanNote = (s: string): string => s.replace(/<[^>]*>/g, '').replace(/\?[^\s]*/g, '?…').replace(/\s+/g, ' ').trim().slice(0, NOTE_LIMIT);

/** Whatever was stored on the device is untrusted: keep only well-formed entries, newest first, capped. */
export function parseHistory(raw: unknown): UpdateHistoryItem[] {
  if (!Array.isArray(raw)) return [];
  const out: UpdateHistoryItem[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const x = r as Record<string, unknown>;
    if (typeof x.at !== 'string' || Number.isNaN(Date.parse(x.at))) continue;
    if (typeof x.from !== 'string' || !REF.test(x.from) || typeof x.to !== 'string' || !(x.to === '' || REF.test(x.to))) continue;
    if (!RESULTS.includes(x.result as UpdateResult)) continue;
    const item: UpdateHistoryItem = { at: x.at, from: x.from, to: x.to, result: x.result as UpdateResult };
    if (typeof x.note === 'string' && x.note.trim()) item.note = cleanNote(x.note);
    out.push(item);
  }
  return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, HISTORY_LIMIT);
}

/** False when an identical failure (same result and text) was already logged within the window. Applied/postponed are always recorded. */
export function shouldRecord(history: UpdateHistoryItem[], item: UpdateHistoryItem, windowMs = DEDUPE_MS): boolean {
  if (item.result === 'applied' || item.result === 'postponed') return true;
  const t = Date.parse(item.at);
  return !history.some((h) => h.result === item.result && h.note === item.note && h.to === item.to && t - Date.parse(h.at) < windowMs && t - Date.parse(h.at) >= 0);
}

export interface HistorySummary { applied: number; failed: number; postponed: number; checkFailed: number; lastFailure?: UpdateHistoryItem }
export function summarize(history: UpdateHistoryItem[]): HistorySummary {
  const s: HistorySummary = { applied: 0, failed: 0, postponed: 0, checkFailed: 0 };
  for (const h of history) { if (h.result === 'applied') s.applied++; else if (h.result === 'failed') s.failed++; else if (h.result === 'postponed') s.postponed++; else s.checkFailed++; }
  s.lastFailure = history.find((h) => h.result === 'failed' || h.result === 'check_failed');
  return s;
}

/** What a person can do about a failed entry. Never blames the person and never promises it fixes itself. */
export function nextStep(item: UpdateHistoryItem): string {
  if (item.result === 'check_failed') return 'تحقق من الاتصال بالإنترنت ثم اضغط «تحقق الآن». لا يتأثر عملك الحالي ولا بياناتك المحفوظة.';
  if (item.result === 'failed') return 'أعد المحاولة من «تحقق الآن». إن تكرر الفشل افتح تذكرة دعم فني وأرفق التزام الكود المذكور هنا. نسختك الحالية تعمل ولا بيانات فُقدت.';
  return '';
}

/** What the published build says about its own signature. The browser never verifies a signature: verification happens in CI before publishing. So the strongest answer here is "declared". */
export type TrustLevel = 'unsigned' | 'declared';
export interface Trust { level: TrustLevel; label: string; detail: string; keyId?: string }
export function trustStatus(published: { signature?: { keyId: string } } | null): Trust {
  if (!published) return { level: 'unsigned', label: 'غير معروف', detail: 'لم يُقرأ الإصدار المنشور بعد، فلا يُقال شيء عن توقيعه.' };
  if (!published.signature) return { level: 'unsigned', label: 'غير موقَّع', detail: 'هذا الإصدار لا يحمل توقيعًا. لم يُولِّد المالك مفتاح التوقيع بعد، ولا يُعدّ أي إصدار موقَّعًا قبل ذلك.' };
  return { level: 'declared', label: 'توقيع مُعلَن', detail: 'يذكر الإصدار توقيعًا بمعرّف المفتاح المبيَّن، لكن المتصفح لا يتحقق منه؛ التحقق يتم في CI بمفتاح مثبَّت قبل النشر، ولا يُعدّ هذا السطر إثباتًا.', keyId: published.signature.keyId };
}
