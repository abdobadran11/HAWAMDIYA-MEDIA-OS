import type { BackupEnvelope } from '@/core/backup';

/**
 * Where Preview keeps its local backup copies: its own storage key, separate from the data snapshot, so a schema update (which prunes superseded
 * snapshots) can never delete a backup. Never deletes anything by itself: when full it refuses and says so. Every write is read back and compared.
 */
export const VAULT_KEY = 'hmos.preview.backups';
export const MAX_COPIES = 3;
interface Blob { copies: BackupEnvelope[]; safety: BackupEnvelope | null }

export class BackupVault {
  private blob: Blob = { copies: [], safety: null };
  private unreadable = false;
  constructor(private readonly storage: Storage | null) {
    if (!storage) return;
    let text: string | null = null;
    try { text = storage.getItem(VAULT_KEY); } catch { this.unreadable = true; }
    if (text) {
      try {
        const b = JSON.parse(text) as Partial<Blob>;
        if (!b || !Array.isArray(b.copies)) throw new Error('shape');
        this.blob = { copies: b.copies, safety: b.safety ?? null };
      } catch { this.unreadable = true; }
    }
  }
  /** Newest first. */
  list(): BackupEnvelope[] { return [...this.blob.copies].sort((a, b) => b.createdAt.localeCompare(a.createdAt)); }
  get(id: string): BackupEnvelope | null { return this.blob.copies.find((c) => c.id === id) ?? (this.blob.safety?.id === id ? this.blob.safety : null); }
  safety(): BackupEnvelope | null { return this.blob.safety; }
  get damaged() { return this.unreadable; }

  private commit(next: Blob) {
    if (this.unreadable) throw new Error('مخزن النسخ المحلي تالف؛ لن يُكتب فوقه. صدّر ما تحتاجه ثم امسحه يدويًا من إعدادات المتصفح');
    if (this.storage) {
      const text = JSON.stringify(next);
      const before = this.storage.getItem(VAULT_KEY);
      try {
        this.storage.setItem(VAULT_KEY, text);
        if (this.storage.getItem(VAULT_KEY) !== text) throw new Error('القراءة المرتدة لا تطابق ما كُتب');
      } catch (e) {
        try { if (before === null) this.storage.removeItem(VAULT_KEY); else this.storage.setItem(VAULT_KEY, before); } catch { /* the previous value is still there if the write never happened */ }
        throw new Error(`تعذّر حفظ النسخة على هذا الجهاز (${(e as Error).message || 'التخزين ممتلئ'}). لم يُحذف شيء؛ احذف نسخة قديمة أو صدّرها أولًا`, { cause: e });
      }
    }
    this.blob = next;
  }
  put(env: BackupEnvelope) {
    if (this.blob.copies.some((c) => c.id === env.id)) throw new Error('نسخة بالمعرّف نفسه موجودة');
    if (this.blob.copies.length >= MAX_COPIES) throw new Error(`بلغت الحد (${MAX_COPIES} نسخ محلية). احذف نسخة قديمة بعد تصديرها إن لزم`);
    this.commit({ ...this.blob, copies: [...this.blob.copies, env] });
  }
  putSafety(env: BackupEnvelope) { this.commit({ ...this.blob, safety: env }); }
  clearSafety() { if (this.blob.safety) this.commit({ ...this.blob, safety: null }); }
  remove(id: string) {
    if (!this.blob.copies.some((c) => c.id === id)) throw new Error('النسخة غير موجودة');
    this.commit({ ...this.blob, copies: this.blob.copies.filter((c) => c.id !== id) });
  }
}
