/** The two secretariats served by the system. Adding a third is a database decision (org_units), not a UI one. */
export const UNITS = [
  { id: 'hawamdiya', name: 'أمانة الحوامدية' },
  { id: 'abu_nomros', name: 'أمانة أبو النمرس' },
] as const;
export type UnitId = (typeof UNITS)[number]['id'];
export const SHARED_UNIT = 'shared';
export const isUnit = (x: unknown): x is UnitId => UNITS.some((u) => u.id === x);
export const unitOf = (x: { unit?: string }): string => x.unit ?? UNITS[0].id;
export const inUnit = (x: { unit?: string }, unit: string): boolean => !unit || unitOf(x) === unit || unitOf(x) === SHARED_UNIT;
export const unitName = (id?: string | null): string => (id === SHARED_UNIT ? 'مشترك بين الأمانتين' : UNITS.find((u) => u.id === id)?.name ?? 'غير محددة');
