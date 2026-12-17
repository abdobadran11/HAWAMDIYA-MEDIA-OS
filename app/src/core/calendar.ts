import type { Account, ApprovalRequest, CalItem } from './types';
import { canExecute } from './approvals';

const pad = (n: number) => String(n).padStart(2, '0');
const icsDate = (iso: string) => {
  const d = new Date(iso);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
};
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
/** RFC 5545 line folding (75 octets). */
function fold(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = []; let cur = '';
  for (const ch of line) {
    if (enc.encode(cur + ch).length > (out.length ? 74 : 75)) { out.push(cur); cur = ch; } else cur += ch;
  }
  out.push(cur);
  return out.join('\r\n ');
}

export function toICS(items: CalItem[], opts: { prodId?: string; now?: Date } = {}): string {
  const now = (opts.now ?? new Date()).toISOString();
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:${opts.prodId ?? '-//Hawamdiya Media OS//AR//'}`, 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-TIMEZONE:Africa/Cairo'];
  for (const it of items) {
    lines.push('BEGIN:VEVENT', `UID:${it.id}@hawamdiya-media-os`, `DTSTAMP:${icsDate(now)}`, `DTSTART:${icsDate(it.startAt)}`, `DTEND:${icsDate(it.endAt)}`,
      `SUMMARY:${esc(it.title)}`, `LOCATION:${esc(it.place)}`);
    if (it.agenda.length) lines.push(`DESCRIPTION:${esc(it.agenda.map((a, i) => `${i + 1}. ${a}`).join('\n'))}`);
    if (it.status === 'cancelled') lines.push('STATUS:CANCELLED'); else if (it.status === 'confirmed' || it.status === 'held') lines.push('STATUS:CONFIRMED'); else lines.push('STATUS:TENTATIVE');
    for (const m of it.reminders) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(it.title)}`, `TRIGGER:-PT${m}M`, 'END:VALARM');
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

/** "Add to Google Calendar" template link (no OAuth, no sync claim). */
export function googleCalendarUrl(it: CalItem): string {
  const f = (iso: string) => icsDate(iso).replace(/[-:]/g, '');
  const p = new URLSearchParams({ action: 'TEMPLATE', text: it.title, dates: `${f(it.startAt)}/${f(it.endAt)}`, location: it.place, details: it.agenda.join('\n') });
  return `https://calendar.google.com/calendar/render?${p.toString()}`;
}

export function canConfirm(it: CalItem, approvals: ApprovalRequest[]): { ok: boolean; reason?: string } {
  if (!it.requiresApproval) return { ok: true };
  return canExecute(approvals.find((a) => a.id === it.approvalId)) ? { ok: true } : { ok: false, reason: 'يلزم اعتماد قبل التأكيد' };
}

export function rsvp(it: CalItem, userId: string, answer: 'confirmed' | 'declined', excuse?: string): CalItem {
  if (!it.attendees.some((a) => a.userId === userId)) throw new Error('لست مدعوًا');
  if (answer === 'declined' && !(excuse ?? '').trim()) throw new Error('اذكر سبب الاعتذار');
  return { ...it, attendees: it.attendees.map((a) => (a.userId === userId ? { ...a, rsvp: answer, excuse: answer === 'declined' ? excuse : undefined } : a)) };
}

export function recordAttendance(it: CalItem, actor: Account, userId: string, attended: boolean): CalItem {
  if (actor.status !== 'active') throw new Error('الحساب غير نشط');
  return { ...it, attendees: it.attendees.map((a) => (a.userId === userId ? { ...a, attended } : a)) };
}

export function overlaps(a: CalItem, b: CalItem): boolean {
  return new Date(a.startAt) < new Date(b.endAt) && new Date(b.startAt) < new Date(a.endAt);
}

export function upcoming(items: CalItem[], now = new Date(), days = 14): CalItem[] {
  const end = now.getTime() + days * 864e5;
  return items.filter((i) => i.status !== 'cancelled' && new Date(i.startAt).getTime() >= now.getTime() && new Date(i.startAt).getTime() <= end)
    .sort((a, b) => a.startAt.localeCompare(b.startAt));
}
