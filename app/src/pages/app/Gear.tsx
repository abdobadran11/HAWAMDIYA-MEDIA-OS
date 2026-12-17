import { useState } from 'react';
import { Plus } from 'lucide-react';
import { useApp } from '@/app/context';
import { useActiveUsers, useNames } from '@/app/hooks';
import { Badge, Button, Card, Empty, Field, Input, Modal, PageHeader, Select } from '@/ui/kit';
import { fmtDateTime, fromInputDateTime, toInputDateTime } from '@/ui/format';
import { GEAR_STATUS } from '@/core/gear';
import type { GearItem } from '@/core/types';

const TONE = { ready: 'green', in_use: 'blue', maintenance: 'amber', faulty: 'red', retired: 'gray' } as const;
const ACTION = { checkout: 'تسليم', return: 'استلام', fault: 'عطل', maintenance: 'صيانة', repair: 'إصلاح', reserve: 'حجز' } as const;

export default function Gear() {
  const { db, can, act, run } = useApp(); const name = useNames();
  const [open, setOpen] = useState<string | null>(null); const [neu, setNeu] = useState(false);
  const [f, setF] = useState({ name: '', category: 'كاميرات', serial: '', location: '' });
  const cur = open ? db.gear.find((g) => g.id === open) : null;
  return (
    <>
      <PageHeader title="المعدات والعهد" subtitle="تسجيل وحجز وتسليم واستلام وصيانة، مع سجل استخدام لكل معدة."
        actions={can('gear.manage') && <Button onClick={() => setNeu(true)}><Plus size={16} /> معدة جديدة</Button>} />
      {!db.gear.length ? <Card><Empty title="لا توجد معدات" /></Card> : (
        <Card><div className="overflow-x-auto"><table className="tbl"><thead><tr><th>المعدة</th><th>التصنيف</th><th>الرقم التسلسلي</th><th>الموقع</th><th>العهدة الحالية</th><th>الحالة</th></tr></thead><tbody>{db.gear.map((g) => <tr key={g.id}><td><button className="link" onClick={() => setOpen(g.id)}>{g.name}</button></td><td>{g.category}</td><td dir="ltr" className="text-end">{g.serial}</td><td>{g.location}</td><td>{name(g.custodianId)}</td><td><Badge tone={TONE[g.condition]}>{GEAR_STATUS[g.condition]}</Badge></td></tr>)}</tbody></table></div></Card>)}
      {cur && <GearModal g={cur} onClose={() => setOpen(null)} />}
      <Modal open={neu} onClose={() => setNeu(false)} title="تسجيل معدة">
        <div className="space-y-3"><Field label="الاسم">{(i) => <Input id={i} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />}</Field><Field label="التصنيف">{(i) => <Select id={i} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{['كاميرات', 'ميكروفونات', 'إضاءة', 'حوامل', 'أجهزة كمبيوتر', 'ملحقات'].map((c) => <option key={c}>{c}</option>)}</Select>}</Field><Field label="الرقم التسلسلي">{(i) => <Input id={i} dir="ltr" value={f.serial} onChange={(e) => setF({ ...f, serial: e.target.value })} />}</Field><Field label="الموقع">{(i) => <Input id={i} value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} />}</Field>
          <Button onClick={() => run(() => { act.gear.add(f); setNeu(false); }, 'سُجّلت المعدة')}>تسجيل</Button></div>
      </Modal>
    </>
  );
}

function GearModal({ g, onClose }: { g: GearItem; onClose: () => void }) {
  const { me, can, act, run } = useApp(); const name = useNames(); const users = useActiveUsers();
  const [to, setTo] = useState(''); const [note, setNote] = useState('');
  const [from, setFrom] = useState(toInputDateTime(new Date(Date.now() + 864e5).toISOString())); const [till, setTill] = useState(toInputDateTime(new Date(Date.now() + 2 * 864e5).toISOString()));
  const mgr = can('gear.manage');
  return (
    <Modal open onClose={onClose} title={g.name} wide>
      <div className="flex flex-wrap gap-2 mb-3"><Badge tone={TONE[g.condition]}>{GEAR_STATUS[g.condition]}</Badge><Badge>{g.location}</Badge><Badge>العهدة: {name(g.custodianId)}</Badge></div>
      <div className="grid md:grid-cols-2 gap-3">
        {mgr && <div className="glass p-3"><h3 className="font-bold text-sm mb-2">تسليم / استلام</h3>
          {g.condition === 'ready' && <div className="flex gap-1"><Select aria-label="المستلم" value={to} onChange={(e) => setTo(e.target.value)}><option value="">اختر المستلم</option>{users.map((u) => <option key={u.id} value={u.id}>{name(u.id)}</option>)}</Select><Button onClick={() => run(() => act.gear.checkout(g.id, to, note), 'تم التسليم')}>تسليم</Button></div>}
          {g.condition === 'in_use' && <div className="flex gap-1"><Input aria-label="ملاحظة" placeholder="ملاحظة الاستلام" value={note} onChange={(e) => setNote(e.target.value)} /><Button onClick={() => run(() => act.gear.giveBack(g.id, true, note), 'تم الاستلام سليمة')}>استلام</Button><Button variant="red" onClick={() => run(() => act.gear.giveBack(g.id, false, note || 'تلف'), 'سُجّل العطل')}>استلام معطلة</Button></div>}
          {g.condition === 'faulty' && <Button variant="ghost" onClick={() => run(() => act.gear.maintenance(g.id, note || 'إرسال للصيانة'), 'أُرسلت للصيانة')}>إرسال للصيانة</Button>}
          {g.condition === 'maintenance' && <Button onClick={() => run(() => act.gear.repaired(g.id, note || 'تم الإصلاح'), 'عادت جاهزة')}>تم الإصلاح</Button>}
          {['ready'].includes(g.condition) && <Button className="mt-2" variant="ghost" onClick={() => run(() => act.gear.fault(g.id, note || 'عطل'), 'سُجّل العطل')}>تسجيل عطل</Button>}</div>}
        {can('gear.reserve') && <div className="glass p-3"><h3 className="font-bold text-sm mb-2">حجز</h3><div className="grid grid-cols-2 gap-1"><Input aria-label="من" type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} /><Input aria-label="إلى" type="datetime-local" value={till} onChange={(e) => setTill(e.target.value)} /></div><Button className="mt-2" variant="ghost" onClick={() => run(() => act.gear.reserve(g.id, fromInputDateTime(from), fromInputDateTime(till)), 'تم الحجز')}>حجز</Button></div>}
      </div>
      <h3 className="font-bold text-sm mt-4 mb-1">الحجوزات</h3><ul className="text-sm">{g.reservations.filter((r) => r.status === 'active').map((r) => <li key={r.id}>{name(r.by)}: {fmtDateTime(r.from)} ← {fmtDateTime(r.to)}</li>)}{!g.reservations.some((r) => r.status === 'active') && <li className="text-muted">لا حجوزات</li>}</ul>
      <h3 className="font-bold text-sm mt-4 mb-1">سجل الاستخدام</h3><ul className="text-xs text-muted space-y-0.5">{[...g.log].reverse().map((l, i) => <li key={i}>{fmtDateTime(l.at)} — {ACTION[l.action]} — {name(l.by)} {l.note && `— ${l.note}`}</li>)}{!g.log.length && <li>لا سجل</li>}</ul>
      {me && <p className="sr-only">{me.name}</p>}
    </Modal>
  );
}
