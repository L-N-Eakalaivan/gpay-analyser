import { useMemo } from 'react';
import {
  buildAnalytics,
  budgetStatus,
  detectRecurring,
  daysInMonth,
  monthlyTotals,
  recurringMonthlyCommitment,
  summarize,
  type Budget,
  type Transaction,
} from '@gpay-analyser/engine';
import type { ApiBudget, ApiTransaction } from './types';
import { ruleset } from './ruleset';

/**
 * All financial figures on screen come from the shared engine. The desktop
 * never re-implements a percentage or a total, which is why its numbers match
 * the Android app exactly.
 */

export function asEngineTransactions(rows: ApiTransaction[]): Transaction[] {
  return rows as unknown as Transaction[];
}

export function asEngineBudgets(rows: ApiBudget[]): Budget[] {
  return rows.map((b) => ({ id: b.id, category: b.category, limit: b.limit, createdAt: b.createdAt ?? null }));
}

export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function latestMonth(transactions: ApiTransaction[]): string {
  let latest = '';
  for (const txn of transactions) {
    if (txn.date > latest) latest = txn.date;
  }
  return latest ? latest.slice(0, 7) : todayIso().slice(0, 7);
}

/** A stable "today" for a month: real today for the current month, else month end. */
export function monthAnchor(month: string): string {
  const current = todayIso().slice(0, 7);
  if (month === current) return todayIso();
  return `${month}-${String(daysInMonth(month)).padStart(2, '0')}`;
}

export function useMonthSlice(transactions: ApiTransaction[], month: string) {
  return useMemo(() => transactions.filter((t) => t.date.startsWith(month)), [transactions, month]);
}

export function useMonthlyAnalytics(transactions: ApiTransaction[], month: string) {
  const slice = useMonthSlice(transactions, month);
  const engineRows = useMemo(() => asEngineTransactions(slice), [slice]);
  const analytics = useMemo(
    () => buildAnalytics(engineRows, ruleset, { today: monthAnchor(month) }),
    [engineRows, month],
  );
  return { slice, analytics };
}

export function useOverallAnalytics(transactions: ApiTransaction[]) {
  const engineRows = useMemo(() => asEngineTransactions(transactions), [transactions]);
  return useMemo(() => {
    const totals = monthlyTotals(engineRows);
    return {
      months: totals,
      summary: summarize(engineRows),
      recurring: detectRecurring(engineRows, { today: todayIso() }),
      commitment: recurringMonthlyCommitment(detectRecurring(engineRows, { today: todayIso() })),
    };
  }, [engineRows]);
}

export function useBudgetStatus(
  transactions: ApiTransaction[],
  budgets: ApiBudget[],
  month: string,
) {
  return useMemo(() => {
    const status = budgetStatus(
      asEngineTransactions(transactions),
      asEngineBudgets(budgets),
      month,
      ruleset,
      { today: monthAnchor(month) },
    );
    const limit = status.reduce((sum, s) => sum + s.limit, 0);
    const spent = status.reduce((sum, s) => sum + s.spent, 0);
    return {
      status,
      totalLimit: limit,
      totalSpent: spent,
      overallPercent: limit > 0 ? (spent / limit) * 100 : 0,
    };
  }, [transactions, budgets, month]);
}
