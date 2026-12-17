import type { Account, BudgetLine, Expense } from './types';
import { can } from './roles';

export const EXPENSE_CATEGORIES = ['الإنتاج', 'الفعاليات', 'المعدات', 'الانتقالات', 'الطباعة', 'الإعلانات', 'الإنترنت والتغطية', 'الصيانة', 'أخرى'] as const;

export function visibleExpenses(all: Expense[], u: Account): Expense[] {
  if (can(u, 'finance.view')) return all;
  if (can(u, 'finance.view_own')) return all.filter((e) => e.requestedBy === u.id);
  return [];
}
export function visibleBudget(all: BudgetLine[], u: Account): BudgetLine[] {
  return can(u, 'finance.view') ? all : [];
}

export interface BudgetRow { category: string; planned: number; actual: number; variance: number; pct: number }
/** Actual = approved or paid expenses only; drafts, pending and rejected never count. */
export function planVsActual(budget: BudgetLine[], expenses: Expense[], period: string): BudgetRow[] {
  const cats = new Set([...budget.filter((b) => b.period === period).map((b) => b.category), ...expenses.map((e) => e.category)]);
  return [...cats].map((category) => {
    const planned = budget.filter((b) => b.period === period && b.category === category).reduce((a, b) => a + b.planned, 0);
    const actual = expenses.filter((e) => e.category === category && e.date.startsWith(period) && ['approved', 'paid'].includes(e.status)).reduce((a, e) => a + e.amount, 0);
    return { category, planned, actual, variance: planned - actual, pct: planned ? Math.round((actual / planned) * 100) : actual ? 100 : 0 };
  }).sort((a, b) => b.planned - a.planned);
}

export function validateExpense(e: Pick<Expense, 'title' | 'amount' | 'category' | 'source'>): string | null {
  if (!e.title.trim()) return 'اكتب بند المصروف';
  if (!Number.isFinite(e.amount) || e.amount <= 0) return 'المبلغ يجب أن يكون رقمًا موجبًا';
  if (e.amount > 10_000_000) return 'المبلغ غير منطقي';
  if (!(EXPENSE_CATEGORIES as readonly string[]).includes(e.category)) return 'تصنيف غير معروف';
  if (!e.source.trim()) return 'حدد مصدر التمويل';
  return null;
}
export const money = (n: number) => `${new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 0 }).format(n)} ج.م`;
