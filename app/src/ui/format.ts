const TZ = 'Africa/Cairo';
const d = (iso: string) => new Date(iso);
export const fmtDate = (iso?: string) => (iso ? new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium', timeZone: TZ }).format(d(iso)) : '—');
export const fmtDateTime = (iso?: string) => (iso ? new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium', timeStyle: 'short', timeZone: TZ }).format(d(iso)) : '—');
export const fmtTime = (iso?: string) => (iso ? new Intl.DateTimeFormat('ar-EG', { timeStyle: 'short', timeZone: TZ }).format(d(iso)) : '—');
export const toInputDateTime = (iso?: string) => {
  const x = iso ? d(iso) : new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}T${p(x.getHours())}:${p(x.getMinutes())}`;
};
export const fromInputDateTime = (v: string) => new Date(v).toISOString();
export const relDays = (iso: string, now = new Date()) => Math.round((d(iso).getTime() - now.getTime()) / 864e5);
export const num = (n: number) => new Intl.NumberFormat('ar-EG').format(n);
