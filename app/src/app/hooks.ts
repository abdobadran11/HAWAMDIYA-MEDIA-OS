import { useApp } from './context';

export function useNames() {
  const { db } = useApp();
  const map = new Map(db.accounts.map((a) => [a.id, a.name.replace('حساب تجريبي — ', '')]));
  return (id?: string) => (id ? map.get(id) ?? '—' : '—');
}
export function useActiveUsers() {
  const { db } = useApp();
  return db.accounts.filter((a) => a.status === 'active');
}
