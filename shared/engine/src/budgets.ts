import { daysInMonth, monthOf, spendingTransactions, endOfMonth, startOfMonth } from './analytics.js';
import { Budget, BudgetStatus, CategoryRuleset, Transaction } from './types.js';

/**
 * Budget evaluation for one month. `budgets` carry a monthly limit that applies
 * to every month; `month` is `YYYY-MM`.
 */
export function budgetStatus(
  transactions: Transaction[],
  budgets: Budget[],
  month: string,
  ruleset: CategoryRuleset,
  options: { today?: string } = {},
): BudgetStatus[] {
  const from = startOfMonth(month);
  const to = endOfMonth(month);
  const inMonth = spendingTransactions(transactions).filter((t) => t.date >= from && t.date <= to);

  const today = options.today ?? new Date().toISOString().slice(0, 10);
  const totalDays = daysInMonth(month);
  const isCurrentMonth = monthOf(today) === month;
  const elapsedDays = isCurrentMonth ? Number(today.slice(8, 10)) : totalDays;
  const progress = Math.max(1, Math.min(totalDays, elapsedDays)) / totalDays;

  return budgets
    .map((budget) => {
      const spent = inMonth
        .filter((t) => t.category === budget.category)
        .reduce((sum, t) => sum + Math.abs(t.amount), 0);
      const def = ruleset.categories.find((c) => c.id === budget.category);
      const remaining = budget.limit - spent;
      const percentUsed = budget.limit > 0 ? Number(((spent / budget.limit) * 100).toFixed(1)) : 0;
      const projected = isCurrentMonth ? Math.round(spent / Math.max(progress, 0.01)) : spent;

      let status: BudgetStatus['status'] = 'healthy';
      if (percentUsed >= 100) status = 'over';
      else if (percentUsed >= 80 || projected > budget.limit) status = 'watch';

      return {
        budgetId: budget.id,
        category: budget.category,
        name: def?.name ?? budget.category,
        color: def?.color ?? '#6B7280',
        limit: budget.limit,
        spent,
        remaining,
        percentUsed,
        status,
        projected,
      };
    })
    .sort((a, b) => b.percentUsed - a.percentUsed);
}

/** Average monthly spend per category over the last `months` months. */
export function suggestBudgets(
  transactions: Transaction[],
  ruleset: CategoryRuleset,
  options: { months?: number; today?: string; roundTo?: number } = {},
): Array<{ category: string; name: string; suggested: number; average: number }> {
  const monthsBack = options.months ?? 3;
  const today = options.today ?? new Date().toISOString().slice(0, 10);
  const roundTo = options.roundTo ?? 10000; // nearest ₹100

  const cutoffMonth = (() => {
    const [y, m] = monthOf(today).split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 - monthsBack, 1));
    return d.toISOString().slice(0, 7);
  })();

  const pool = spendingTransactions(transactions).filter((t) => monthOf(t.date) > cutoffMonth);
  const monthsSeen = new Set(pool.map((t) => monthOf(t.date))).size || 1;
  const byCategory = new Map<string, number>();
  for (const t of pool) {
    byCategory.set(t.category, (byCategory.get(t.category) ?? 0) + Math.abs(t.amount));
  }

  return [...byCategory.entries()]
    .map(([category, total]) => {
      const average = Math.round(total / monthsSeen);
      return {
        category,
        name: ruleset.categories.find((c) => c.id === category)?.name ?? category,
        average,
        suggested: Math.max(roundTo, Math.ceil(average / roundTo) * roundTo),
      };
    })
    .sort((a, b) => b.average - a.average);
}
