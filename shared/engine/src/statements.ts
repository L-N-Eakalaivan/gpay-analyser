import { categoryBreakdown, merchantAnalysis, monthlyTotals } from './analytics.js';
import type {
  CategoryRuleset,
  CategoryTotal,
  MerchantTotal,
  MonthTotal,
  Transaction,
} from './types.js';

/**
 * Statement-library analytics.
 *
 * Imported statements overlap: a user may import a March statement and a
 * January–March statement that both contain the same payments. Every number
 * here is computed over *unique* transactions, so selecting more statements can
 * never double-count a payment. The duplicate findings are returned alongside
 * the totals so the UI can explain (and undo) what it excluded.
 */

export interface StatementMeta {
  id: string;
  name: string;
  filename: string;
  format: string;
  importedAt: string;
  periodFrom?: string | null;
  periodTo?: string | null;
  groupId?: string | null;
  labelIds?: string[];
  description?: string | null;
  size?: number;
}

export interface StatementStats {
  id: string;
  count: number;
  income: number;
  expense: number;
  net: number;
  refunds: number;
  from: string | null;
  to: string | null;
}

export interface DuplicateFinding {
  transactionId: string;
  keptId: string;
  reason: 'reference' | 'fingerprint';
  statementId: string;
  matchedStatementId: string;
  date: string;
  amount: number;
  merchant: string;
}

export interface OverlapFinding {
  aId: string;
  bId: string;
  from: string;
  to: string;
  days: number;
}

export interface SelectionSummary {
  income: number;
  sent: number;
  refunds: number;
  expensesAfterRefunds: number;
  net: number;
  count: number;
  average: number;
  median: number;
  highest: { amount: number; merchant: string; date: string; type: string } | null;
  lowest: { amount: number; merchant: string; date: string; type: string } | null;
  incomingCount: number;
  outgoingCount: number;
  transfers: number;
  transferTotal: number;
  refundCount: number;
}

export interface WeekTotal {
  week: string;
  expense: number;
  income: number;
}

export interface SelectionAnalysis {
  summary: SelectionSummary;
  categories: CategoryTotal[];
  incomeCategories: CategoryTotal[];
  merchants: MerchantTotal[];
  daily: Array<{ date: string; expense: number; income: number }>;
  weekly: WeekTotal[];
  monthly: MonthTotal[];
  statements: StatementStats[];
  overlap: OverlapFinding[];
  duplicates: DuplicateFinding[];
  duplicateCount: number;
  from: string | null;
  to: string | null;
}

const REFUND_PATTERN = /REFUND|REVERSAL|REVERSED|CASHBACK|CHARGEBACK|RETURN/;

/** A credit that gives money back rather than earning it. */
export function isRefund(txn: Transaction): boolean {
  if (txn.type !== 'income') return false;
  return REFUND_PATTERN.test(txn.normalized || txn.description.toUpperCase());
}

export function medianPaise(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? Math.round((sorted[mid - 1] + sorted[mid]) / 2) : sorted[mid];
}

/** Monday of the ISO week containing `isoDate`. */
export function weekStart(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const offset = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - offset);
  return date.toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string): number {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  return Math.max(0, Math.round((end - start) / 86_400_000) + 1);
}

export function computeStatementStats(
  meta: Pick<StatementMeta, 'id'>,
  transactions: Transaction[],
): StatementStats {
  let income = 0;
  let expense = 0;
  let refunds = 0;
  let from: string | null = null;
  let to: string | null = null;

  for (const txn of transactions) {
    if (txn.type === 'income') {
      income += txn.amount;
      if (isRefund(txn)) refunds += txn.amount;
    } else if (txn.type === 'expense') {
      expense += Math.abs(txn.amount);
    }
    if (!from || txn.date < from) from = txn.date;
    if (!to || txn.date > to) to = txn.date;
  }

  return {
    id: meta.id,
    count: transactions.length,
    income,
    expense,
    net: income - expense,
    refunds,
    from,
    to,
  };
}

export interface SelectionOptions {
  /** Metadata for the selected statements, used for stats and overlap. */
  statements?: StatementMeta[];
  /** Statement ids whose transactions must be treated as canonical. */
  statementIds?: string[];
}

/**
 * Deduplicate transactions that appear in more than one selected statement.
 * Within a single statement rows are already deduplicated at import time, so
 * only cross-statement matches are reported.
 */
export function dedupeSelection(
  transactions: Transaction[],
  statementIds: string[],
): { unique: Transaction[]; duplicates: DuplicateFinding[] } {
  const allowed = new Set(statementIds);
  const pool = transactions
    .filter((t) => t.statementId && allowed.has(t.statementId))
    .sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      const sid = (a.statementId ?? '').localeCompare(b.statementId ?? '');
      if (sid !== 0) return sid;
      return a.id < b.id ? -1 : 1;
    });

  const unique: Transaction[] = [];
  const duplicates: DuplicateFinding[] = [];
  const byRef = new Map<string, Transaction[]>();
  const byFingerprint = new Map<string, Transaction[]>();

  const register = (txn: Transaction) => {
    const ref = (txn.reference ?? '').trim();
    if (ref.length >= 6) {
      const list = byRef.get(ref) ?? [];
      list.push(txn);
      byRef.set(ref, list);
    }
    const list = byFingerprint.get(txn.fingerprint) ?? [];
    list.push(txn);
    byFingerprint.set(txn.fingerprint, list);
  };

  for (const txn of pool) {
    const ref = (txn.reference ?? '').trim();
    let match: Transaction | undefined;
    let reason: 'reference' | 'fingerprint' = 'fingerprint';

    if (ref.length >= 6) {
      match = (byRef.get(ref) ?? []).find((t) => t.statementId !== txn.statementId);
      if (match) reason = 'reference';
    }
    if (!match) {
      match = (byFingerprint.get(txn.fingerprint) ?? []).find(
        (t) => t.statementId !== txn.statementId,
      );
      reason = 'fingerprint';
    }

    if (match) {
      duplicates.push({
        transactionId: txn.id,
        keptId: match.id,
        reason,
        statementId: txn.statementId ?? '',
        matchedStatementId: match.statementId ?? '',
        date: txn.date,
        amount: txn.amount,
        merchant: txn.merchant,
      });
      continue;
    }

    unique.push(txn);
    register(txn);
  }

  return { unique, duplicates };
}

function overlaps(statements: StatementMeta[], stats: Map<string, StatementStats>): OverlapFinding[] {
  const out: OverlapFinding[] = [];
  for (let i = 0; i < statements.length; i += 1) {
    for (let j = i + 1; j < statements.length; j += 1) {
      const a = stats.get(statements[i].id);
      const b = stats.get(statements[j].id);
      if (!a?.from || !a.to || !b?.from || !b.to) continue;
      const from = a.from > b.from ? a.from : b.from;
      const to = a.to < b.to ? a.to : b.to;
      if (from > to) continue;
      out.push({
        aId: a.id,
        bId: b.id,
        from,
        to,
        days: daysBetween(from, to),
      });
    }
  }
  return out.sort((x, y) => x.from.localeCompare(y.from) || x.aId.localeCompare(y.aId));
}

export function summariseSelection(transactions: Transaction[]): SelectionSummary {
  const expenses = transactions.filter((t) => t.type === 'expense');
  const incomes = transactions.filter((t) => t.type === 'income');
  const transfers = transactions.filter((t) => t.type === 'transfer');
  const refundTxns = transactions.filter(isRefund);

  const sent = expenses.reduce((sum, t) => sum + Math.abs(t.amount), 0);
  const income = incomes.reduce((sum, t) => sum + t.amount, 0);
  const refunds = refundTxns.reduce((sum, t) => sum + t.amount, 0);
  const transferTotal = transfers.reduce((sum, t) => sum + Math.abs(t.amount), 0);

  const magnitudes = transactions
    .filter((t) => t.type !== 'transfer')
    .map((t) => ({
      amount: Math.abs(t.amount),
      merchant: t.merchant,
      date: t.date,
      type: t.type,
    }));

  const sorted = [...magnitudes].sort((a, b) => a.amount - b.amount);
  const average = magnitudes.length
    ? Math.round(magnitudes.reduce((sum, t) => sum + t.amount, 0) / magnitudes.length)
    : 0;

  return {
    income,
    sent,
    refunds,
    expensesAfterRefunds: sent - refunds,
    net: income - sent,
    count: transactions.length,
    average,
    median: medianPaise(magnitudes.map((t) => t.amount)),
    highest: sorted.length ? sorted[sorted.length - 1] : null,
    lowest: sorted.length ? sorted[0] : null,
    incomingCount: incomes.length,
    outgoingCount: expenses.length,
    transfers: transfers.length,
    transferTotal,
    refundCount: refundTxns.length,
  };
}

export function weeklySeries(transactions: Transaction[]): WeekTotal[] {
  const buckets = new Map<string, WeekTotal>();
  for (const txn of transactions) {
    if (txn.type === 'transfer') continue;
    const week = weekStart(txn.date);
    const bucket = buckets.get(week) ?? { week, expense: 0, income: 0 };
    if (txn.type === 'expense') bucket.expense += Math.abs(txn.amount);
    else bucket.income += txn.amount;
    buckets.set(week, bucket);
  }
  return [...buckets.values()].sort((a, b) => a.week.localeCompare(b.week));
}

function dailySeriesSafe(transactions: Transaction[]) {
  const dates = transactions.map((t) => t.date).sort();
  if (dates.length === 0) return [];
  const start = dates[0];
  const end = dates[dates.length - 1];
  const points = new Map<string, { date: string; expense: number; income: number }>();
  for (const txn of transactions) {
    if (txn.type === 'transfer') continue;
    const point = points.get(txn.date) ?? { date: txn.date, expense: 0, income: 0 };
    if (txn.type === 'expense') point.expense += Math.abs(txn.amount);
    else point.income += txn.amount;
    points.set(txn.date, point);
  }
  const out: Array<{ date: string; expense: number; income: number }> = [];
  let [y, m, d] = start.split('-').map(Number);
  const limit = new Date(Date.UTC(Number(end.slice(0, 4)), Number(end.slice(5, 7)) - 1, Number(end.slice(8, 10))));
  let guard = 0;
  for (;;) {
    const current = new Date(Date.UTC(y, m - 1, d));
    if (current > limit || guard > 4000) break;
    const iso = current.toISOString().slice(0, 10);
    out.push(points.get(iso) ?? { date: iso, expense: 0, income: 0 });
    current.setUTCDate(current.getUTCDate() + 1);
    y = current.getUTCFullYear();
    m = current.getUTCMonth() + 1;
    d = current.getUTCDate();
    guard += 1;
  }
  return out;
}

/** Everything the Statement Library analytics screen needs, deduplicated. */
export function analyzeSelection(
  transactions: Transaction[],
  ruleset: CategoryRuleset,
  options: SelectionOptions = {},
): SelectionAnalysis {
  const ids = options.statementIds ?? options.statements?.map((s) => s.id) ?? [];
  const { unique, duplicates } = dedupeSelection(transactions, ids);

  const statements = (options.statements ?? []).map((meta) =>
    computeStatementStats(meta, unique.filter((t) => t.statementId === meta.id)),
  );
  const statsById = new Map(statements.map((s) => [s.id, s]));

  const dates = unique.map((t) => t.date).sort();
  return {
    summary: summariseSelection(unique),
    categories: categoryBreakdown(unique, ruleset, 'expense'),
    incomeCategories: categoryBreakdown(unique, ruleset, 'income'),
    merchants: merchantAnalysis(unique, 50),
    daily: dailySeriesSafe(unique),
    weekly: weeklySeries(unique),
    monthly: monthlyTotals(unique),
    statements,
    overlap: overlaps(options.statements ?? [], statsById),
    duplicates,
    duplicateCount: duplicates.length,
    from: dates[0] ?? null,
    to: dates[dates.length - 1] ?? null,
  };
}

export interface ComparisonInput {
  id: string;
  name: string;
  transactions: Transaction[];
}

export interface ComparisonMetric {
  key: string;
  label: string;
  unit: 'paise' | 'count';
  values: number[];
  /** Percentage change from the first selection; null when undefined. */
  changePct: Array<number | null>;
}

export interface ComparisonResult {
  entries: Array<{
    id: string;
    name: string;
    summary: ReturnType<typeof summariseSelection>;
    count: number;
    months: MonthTotal[];
  }>;
  metrics: ComparisonMetric[];
  categories: Array<{
    category: string;
    name: string;
    color: string;
    values: Array<{ total: number; share: number; count: number }>;
  }>;
  merchants: Array<{ merchant: string; values: Array<{ total: number; count: number }> }>;
  months: {
    months: string[];
    series: Array<{ id: string; name: string; values: number[] }>;
  };
  allMonths: string[];
}

function percentChange(base: number, value: number): number | null {
  if (base === 0) return value === 0 ? 0 : null;
  return Number((((value - base) / Math.abs(base)) * 100).toFixed(2));
}

/**
 * Compare two or more statements / groups. Each entry is deduplicated on its
 * own (so comparing a group with itself is never double-counted) and month
 * series are aligned on the union of months.
 */
export function compareSelections(
  entries: ComparisonInput[],
  ruleset: CategoryRuleset,
): ComparisonResult {
  const analysed = entries.map((entry) => {
    const { unique } = dedupeSelection(
      entry.transactions,
      [...new Set(entry.transactions.map((t) => t.statementId ?? ''))],
    );
    return {
      entry,
      txns: unique,
      summary: summariseSelection(unique),
      categories: categoryBreakdown(unique, ruleset, 'expense'),
      merchants: merchantAnalysis(unique, 12),
      months: monthlyTotals(unique),
    };
  });

  const base = analysed[0]?.summary;

  const metric = (
    key: string,
    label: string,
    unit: 'paise' | 'count',
    pick: (item: (typeof analysed)[number]) => number,
  ): ComparisonMetric => {
    const values = analysed.map(pick);
    const baseValue = base ? pick(analysed[0]) : 0;
    return {
      key,
      label,
      unit,
      values,
      changePct: values.map((value) => percentChange(baseValue, value)),
    };
  };

  const metrics: ComparisonMetric[] = [
    metric('income', 'Money received', 'paise', (a) => a.summary.income),
    metric('sent', 'Money sent', 'paise', (a) => a.summary.sent),
    metric('net', 'Net cash flow', 'paise', (a) => a.summary.net),
    metric('count', 'Transactions', 'count', (a) => a.summary.count),
    metric('average', 'Average transaction', 'paise', (a) => a.summary.average),
    metric('refunds', 'Refunds', 'paise', (a) => a.summary.refunds),
    metric('merchants', 'Distinct merchants', 'count', (a) => a.merchants.length),
  ];

  const categoryMap = new Map<string, { name: string; color: string; totals: number[]; counts: number[] }>();
  for (const item of analysed) {
    for (const cat of item.categories) {
      const row = categoryMap.get(cat.category) ?? {
        name: cat.name,
        color: cat.color,
        totals: analysed.map(() => 0),
        counts: analysed.map(() => 0),
      };
      const index = analysed.indexOf(item);
      row.totals[index] += cat.total;
      row.counts[index] += cat.count;
      categoryMap.set(cat.category, row);
    }
  }

  const categories = [...categoryMap.entries()]
    .map(([category, row]) => ({
      category,
      name: row.name,
      color: row.color,
      values: row.totals.map((total, i) => ({
        total,
        count: row.counts[i],
        share: row.totals.reduce((s, v) => s + v, 0) > 0
          ? Number(((total / row.totals.reduce((s, v) => s + v, 0)) * 100).toFixed(2))
          : 0,
      })),
    }))
    .sort((a, b) => {
      const at = a.values.reduce((s, v) => s + v.total, 0);
      const bt = b.values.reduce((s, v) => s + v.total, 0);
      return bt - at || a.category.localeCompare(b.category);
    });

  const merchantNames: string[] = [];
  for (const item of analysed) {
    for (const m of item.merchants) {
      if (!merchantNames.includes(m.merchant)) merchantNames.push(m.merchant);
    }
  }
  const merchants = merchantNames.slice(0, 25).map((merchant) => ({
    merchant,
    values: analysed.map((item) => {
      const found = item.merchants.find((m) => m.merchant === merchant);
      return { total: found?.total ?? 0, count: found?.count ?? 0 };
    }),
  }));

  const allMonths = [...new Set(analysed.flatMap((item) => item.months.map((m) => m.month)))].sort();

  return {
    entries: analysed.map((item) => ({
      id: item.entry.id,
      name: item.entry.name,
      summary: item.summary,
      count: item.summary.count,
      months: item.months,
    })),
    metrics,
    categories,
    merchants,
    months: {
      months: allMonths,
      series: analysed.map((item) => ({
        id: item.entry.id,
        name: item.entry.name,
        values: allMonths.map((month) => {
          const found = item.months.find((m) => m.month === month);
          return found ? found.expense : 0;
        }),
      })),
    },
    allMonths,
  };
}

/** Group labels for a statement list, using the group tree order. */
export function groupPath(
  groupId: string | null | undefined,
  groups: Array<{ id: string; name: string; parentId: string | null }>,
): string {
  if (!groupId) return 'Ungrouped';
  const names: string[] = [];
  let cursor = groups.find((g) => g.id === groupId);
  let guard = 0;
  while (cursor && guard < 20) {
    names.unshift(cursor.name);
    cursor = cursor.parentId ? groups.find((g) => g.id === cursor!.parentId) : undefined;
    guard += 1;
  }
  return names.join(' / ') || 'Ungrouped';
}

export function statementSearchText(
  statement: StatementMeta,
  groupName: string,
  labels: string[],
): string {
  return [statement.name, statement.filename, statement.description ?? '', groupName, ...labels]
    .join(' ')
    .toLowerCase();
}

