/** Real probes used by the status page. They touch only a throw-away key and clean it up; nothing else on the device is read or changed. */
export const PROBE_KEY = 'hmos.status.probe';
export function probeStorage(storage: Pick<Storage, 'setItem' | 'getItem' | 'removeItem'>, token = String(Date.now())): { ok: boolean; error?: string } {
  try {
    storage.setItem(PROBE_KEY, token);
    const back = storage.getItem(PROBE_KEY);
    storage.removeItem(PROBE_KEY);
    return back === token ? { ok: true } : { ok: false, error: 'القيمة المقروءة لا تطابق المكتوبة' };
  } catch (e) {
    try { storage.removeItem(PROBE_KEY); } catch { /* nothing to clean */ }
    return { ok: false, error: (e as Error).message || 'التخزين ممتلئ أو غير متاح' };
  }
}
export async function storageEstimate(): Promise<{ usedBytes?: number; quotaBytes?: number }> {
  try {
    const e = await navigator.storage?.estimate?.();
    return e ? { usedBytes: e.usage, quotaBytes: e.quota } : {};
  } catch { return {}; }
}
