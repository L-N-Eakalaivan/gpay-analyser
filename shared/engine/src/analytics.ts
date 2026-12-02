import { detectRecurring } from './recurring.js';
import {
  CategoryRuleset,
  CategoryTotal,
  MerchantTotal,
  MonthTotal,
  RecurringCandidate,
  Summary,
  Transaction,
} from './types.js';

/** Date helpers; all dates are ISO `YYYY-MM-DD` strings and compared lexically. */
export function monthOf(isoDate: string): string {
  return isoDate.slice(0, 7);
}

export function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function addDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function startOfMonth(month: string): string {
  return `${month}-01`;
}

export function endOfMonth(month: string): string {
  return `${month}-${String(daysInMonth(month)).padStart(2, '0')}`;
}

export function monthRange(from: string, to: string): string[] {
  const out: string[] = [];
  let [y, m] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  let guard = 0;
  while ((y < ty || (y === ty && m <= tm)) && guard < 240) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    guard += 1;
  }
  return out;
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Money that actually leaves the wallet — transfers are excluded. */
export function spendingTransactions(transactions: Transaction[]): Transaction[] {
  return transactions.filter((t) => t.type === 'expense');
}

export function incomeTransactions(transactions: Transaction[]): Transaction[] {
  return transactions.filter((t) => t.type === 'income');
}

export function summarize(transactions: Transaction[]): Summary {
  const expenses = spendingTransactions(transactions);
  const incomes = incomeTransactions(transactions);

  const expense = expenses.reduce((sum, t) => sum + Math.abs(t.amount), 0);
  const income = incomes.reduce((sum, t) => sum + t.amount, 0);
  const net = income - expense;

  let largest = 0;
  let largestMerchant = '';
  for (const t of expenses) {
    const value = Math.abs(t.amount);
    if (value > largest) {
      largest = value;
      largestMerchant = t.merchant;
    }
  }

  return {
    income,
    expense,
    net,
    savingsRate: income > 0 ? Number(((net / income) * 100).toFixed(2)) : 0,
    count: expenses.length + incomes.length,
    averageExpense: expenses.length ? Math.round(expense / expenses.length) : 0,
    largestExpense: largest,
    largestExpenseMerchant: largestMerchant,
    uncategorisedCount: transactions.filter((t) => t.category === 'uncategorised').length,
    transfers: transactions.filter((t) => t.type === 'transfer').length,
  };
}

export function categoryBreakdown(
  transactions: Transaction[],
  ruleset: CategoryRuleset,
  kind: 'expense' | 'income' = 'expense',
): CategoryTotal[] {
  const pool = kind === 'expense' ? spendingTransactions(transactions) : incomeTransactions(transactions);
  const totals = new Map<string, { total: number; count: number }>();
  let grand = 0;

  for (const t of pool) {
    const value = Math.abs(t.amount);
    const bucket = totals.get(t.category) ?? { total: 0, count: 0 };
    bucket.total += value;
    bucket.count += 1;
    totals.set(t.category, bucket);
    grand += value;
  }

  return [...totals.entries()]
    .map(([id, agg]) => {
      const def = ruleset.categories.find((c) => c.id === id);
      return {
        category: id,
        name: def?.name ?? id,
        color: def?.color ?? '#6B7280',
        total: agg.total,
        count: agg.count,
        share: grand > 0 ? Number(((agg.total / grand) * 100).toFixed(2)) : 0,
      };
    })
    .sort((a, b) => b.total - a.total);
}

export function monthlyTotals(transactions: Transaction[]): MonthTotal[] {
  const buckets = new Map<string, MonthTotal>();
  for (const t of transactions) {
    if (t.type === 'transfer') continue;
    const month = monthOf(t.date);
    const bucket = buckets.get(month) ?? { month, income: 0, expense: 0, net: 0, count: 0 };
    if (t.type === 'income') bucket.income += t.amount;
    else bucket.expense += Math.abs(t.amount);
    bucket.count += 1;
    bucket.net = bucket.income - bucket.expense;
    buckets.set(month, bucket);
  }
  return [...buckets.values()].sort((a, b) => a.month.localeCompare(b.month));
}

export function merchantAnalysis(
  transactions: Transaction[],
  limit = 20,
): MerchantTotal[] {
  const expenses = spendingTransactions(transactions);
  const grand = expenses.reduce((s, t) => s + Math.abs(t.amount), 0);
  const buckets = new Map<string, { total: number; count: number; first: string; last: string; category: string }>();

  for (const t of expenses) {
    const key = t.merchant;
    const bucket = buckets.get(key) ?? {
      total: 0,
      count: 0,
      first: t.date,
      last: t.date,
      category: t.category,
    };
    bucket.total += Math.abs(t.amount);
    bucket.count += 1;
    if (t.date < bucket.first) bucket.first = t.date;
    if (t.date > bucket.last) bucket.last = t.date;
    if (t.category !== 'uncategorised') bucket.category = t.category;
    buckets.set(key, bucket);
  }

  return [...buckets.entries()]
    .map(([merchant, b]) => ({
      merchant,
      category: b.category,
      total: b.total,
      count: b.count,
      average: Math.round(b.total / b.count),
      firstDate: b.first,
      lastDate: b.last,
      share: grand > 0 ? Number(((b.total / grand) * 100).toFixed(2)) : 0,
    }))
    .sort((a, b) => b.total - a.total)
    .slice(0, limit);
}

export interface DailyPoint {
  date: string;
  expense: number;
  income: number;
}

/** Zero-filled daily series so charts do not have misleading gaps. */
export function dailySeries(transactions: Transaction[], from?: string, to?: string): DailyPoint[] {
  if (transactions.length === 0) return [];
  const dates = transactions.map((t) => t.date).sort();
  const start = from ?? dates[0];
  const end = to ?? dates[dates.length - 1];

  const map = new Map<string, DailyPoint>();
  for (const t of transactions) {
    if (t.type === 'transfer') continue;
    const point = map.get(t.date) ?? { date: t.date, expense: 0, income: 0 };
    if (t.type === 'expense') point.expense += Math.abs(t.amount);
    else point.income += t.amount;
    map.set(t.date, point);
  }

  const out: DailyPoint[] = [];
  let cursor = start;
  let guard = 0;
  while (cursor <= end && guard < 4000) {
    out.push(map.get(cursor) ?? { date: cursor, expense: 0, income: 0 });
    cursor = addDays(cursor, 1);
    guard += 1;
  }
  return out;
}

export function weekdayPattern(transactions: Transaction[]): Array<{ label: string; total: number; count: number }> {
  const labels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const buckets = labels.map((label) => ({ label, total: 0, count: 0 }));
  for (const t of spendingTransactions(transactions)) {
    const [y, m, d] = t.date.split('-').map(Number);
    const idx = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    buckets[idx].total += Math.abs(t.amount);
    buckets[idx].count += 1;
  }
  return buckets;
}

export function categoryTrend(
  transactions: Transaction[],
  ruleset: CategoryRuleset,
  maxSeries = 6,
): { months: string[]; series: Array<{ category: string; name: string; color: string; values: number[] }> } {
  const months = monthlyTotals(transactions).map((m) => m.month);
  if (months.length === 0) return { months: [], series: [] };

  const totals = categoryBreakdown(transactions, ruleset, 'expense');
  const chosen = totals.slice(0, maxSeries);
  const rest = totals.slice(maxSeries);

  const series = chosen.map((cat) => ({
    category: cat.category,
    name: cat.name,
    color: cat.color,
    values: months.map((month) =>
      spendingTransactions(transactions)
        .filter((t) => monthOf(t.date) === month && t.category === cat.category)
        .reduce((s, t) => s + Math.abs(t.amount), 0),
    ),
  }));

  if (rest.length > 0) {
    series.push({
      category: 'other',
      name: 'Other',
      color: '#64748B',
      values: months.map((month) =>
        spendingTransactions(transactions)
          .filter((t) => monthOf(t.date) === month && rest.some((r) => r.category === t.category))
          .reduce((s, t) => s + Math.abs(t.amount), 0),
      ),
    });
  }

  return { months, series };
}

export interface Analytics {
  summary: Summary;
  expenses: CategoryTotal[];
  income: CategoryTotal[];
  months: MonthTotal[];
  merchants: MerchantTotal[];
  daily: DailyPoint[];
  weekday: Array<{ label: string; total: number; count: number }>;
  trend: { months: string[]; series: Array<{ category: string; name: string; color: string; values: number[] }> };
  recurring: RecurringCandidate[];
  topExpenses: Transaction[];
  currentMonth: string;
  previousMonth: MonthTotal | null;
}

/**
 * One call that returns everything a dashboard needs. Both clients render from
 * this object, which is why desktop and mobile numbers always agree.
 */
export function buildAnalytics(
  transactions: Transaction[],
  ruleset: CategoryRuleset,
  options: { today?: string; topMerchants?: number } = {},
): Analytics {
  const today = options.today ?? todayIso();
  const currentMonth = monthOf(today);
  const months = monthlyTotals(transactions);
  const idx = months.findIndex((m) => m.month === currentMonth);
  const previousMonth = idx > 0 ? months[idx - 1] : null;

  const topExpenses = [...spendingTransactions(transactions)]
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
    .slice(0, 10);

  return {
    summary: summarize(transactions),
    expenses: categoryBreakdown(transactions, ruleset, 'expense'),
    income: categoryBreakdown(transactions, ruleset, 'income'),
    months,
    merchants: merchantAnalysis(transactions, options.topMerchants ?? 20),
    daily: dailySeries(transactions),
    weekday: weekdayPattern(transactions),
    trend: categoryTrend(transactions, ruleset),
    recurring: detectRecurring(transactions, { today }),
    topExpenses,
    currentMonth,
    previousMonth,
  };
}
