import { useSyncExternalStore } from 'react';
import { isUnit, SHARED_UNIT, unitName, UNITS, type UnitId } from '@/core/units';
import { useApp } from './context';

let demoUnit: string = UNITS[0].id;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** The secretariat the signed-in person is working for now, and the ones they may switch to. */
export function useWorkUnit() {
  const { me, team } = useApp();
  const demo = useSyncExternalStore(subscribe, () => demoUnit);
  const units: UnitId[] = UNITS.map((u) => u.id).filter((id) => !team || me?.units?.includes(id));
  const central = units.length > 1;
  const current = team ? team.gateway.workUnit ?? units[0] ?? '' : demo;
  return {
    current, central, units, page: isUnit(current) ? current : units[0],
    options: [...units, ...(central ? [SHARED_UNIT] : [])].map((id) => ({ id, name: unitName(id) })),
    set(unit: string) { if (team) team.setWorkUnit(unit); else { demoUnit = unit; listeners.forEach((l) => l()); } },
  };
}

/** Where a signed-in person starts. Sign-in goes there in one step: a second redirect could land on top of a page opened meanwhile. */
export function useHome() { const { can } = useApp(); const { central } = useWorkUnit(); return central && can('developer.view') ? '/app/control' : '/app/unit'; }
