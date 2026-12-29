/** Some browsers refuse storage altogether (cookies blocked). The site then opens with storage that lasts as long as the page. */
class PageStorage implements Storage {
  private items = new Map<string, string>();
  get length() { return this.items.size; }
  key(i: number) { return [...this.items.keys()][i] ?? null; }
  getItem(k: string) { return this.items.get(k) ?? null; }
  setItem(k: string, v: string) { this.items.set(k, String(v)); }
  removeItem(k: string) { this.items.delete(k); }
  clear() { this.items.clear(); }
}
export function ensureStorage(target: Window = window) {
  for (const name of ['localStorage', 'sessionStorage'] as const) {
    try { void target[name].length; } catch { Object.defineProperty(target, name, { value: new PageStorage(), configurable: true }); }
  }
}
ensureStorage();
