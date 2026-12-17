import type { Account, GearItem } from './types';
import { can } from './roles';

export const GEAR_STATUS: Record<GearItem['condition'], string> = { ready: 'جاهزة', in_use: 'قيد الاستخدام', maintenance: 'صيانة', faulty: 'عطل', retired: 'مستبعدة' };

export function reservationConflict(g: GearItem, from: string, to: string): boolean {
  return g.reservations.some((r) => r.status === 'active' && new Date(from) < new Date(r.to) && new Date(r.from) < new Date(to));
}
export function reserve(g: GearItem, actor: Account, from: string, to: string, link?: { type: string; id: string }): GearItem {
  if (!can(actor, 'gear.reserve')) throw new Error('غير مصرح بالحجز');
  if (new Date(to) <= new Date(from)) throw new Error('فترة الحجز غير صحيحة');
  if (['faulty', 'maintenance', 'retired'].includes(g.condition)) throw new Error('المعدة غير متاحة للحجز');
  if (reservationConflict(g, from, to)) throw new Error('يوجد حجز متعارض في نفس الفترة');
  const id = `rs_${Math.random().toString(36).slice(2, 9)}`;
  return { ...g, reservations: [...g.reservations, { id, by: actor.id, from, to, link, status: 'active' }], log: [...g.log, { at: new Date().toISOString(), by: actor.id, action: 'reserve', note: 'حجز', link }] };
}
export function checkout(g: GearItem, actor: Account, toUserId: string, note = ''): GearItem {
  if (!can(actor, 'gear.manage')) throw new Error('التسليم لمسؤول المعدات');
  if (g.condition !== 'ready') throw new Error('المعدة غير جاهزة للتسليم');
  if (g.custodianId) throw new Error('المعدة في عهدة شخص آخر');
  return { ...g, custodianId: toUserId, condition: 'in_use', log: [...g.log, { at: new Date().toISOString(), by: actor.id, action: 'checkout', note }] };
}
export function giveBack(g: GearItem, actor: Account, ok: boolean, note = ''): GearItem {
  if (!can(actor, 'gear.manage')) throw new Error('الاستلام لمسؤول المعدات');
  if (!g.custodianId) throw new Error('المعدة ليست في عهدة أحد');
  return { ...g, custodianId: undefined, condition: ok ? 'ready' : 'faulty', log: [...g.log, { at: new Date().toISOString(), by: actor.id, action: ok ? 'return' : 'fault', note }] };
}
export function reportFault(g: GearItem, actor: Account, note: string): GearItem {
  if (!note.trim()) throw new Error('اذكر وصف العطل');
  return { ...g, condition: 'faulty', log: [...g.log, { at: new Date().toISOString(), by: actor.id, action: 'fault', note }] };
}
export function sendToMaintenance(g: GearItem, actor: Account, note: string): GearItem {
  if (!can(actor, 'gear.manage')) throw new Error('غير مصرح');
  return { ...g, condition: 'maintenance', log: [...g.log, { at: new Date().toISOString(), by: actor.id, action: 'maintenance', note }] };
}
export function markRepaired(g: GearItem, actor: Account, note: string): GearItem {
  if (!can(actor, 'gear.manage')) throw new Error('غير مصرح');
  return { ...g, condition: 'ready', log: [...g.log, { at: new Date().toISOString(), by: actor.id, action: 'repair', note }] };
}
