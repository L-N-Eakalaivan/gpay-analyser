/**
 * Core domain types for the GPay Analyser engine.
 *
 * All monetary values are stored as integer paise (1 INR = 100 paise) so that
 * aggregation never accumulates floating point error. Parsers convert to paise
 * exactly once, at the edge, using `parseAmountToPaise`.
 */

export type TransactionType = 'expense' | 'income' | 'transfer';

export type StatementFormat = 'pdf' | 'csv' | 'xlsx' | 'manual';

/** A transaction extracted from a statement, before categorisation. */
export interface RawTransaction {
  /** ISO date, `YYYY-MM-DD`. */
  date: string;
  /** Optional `HH:MM` local time when the source provides it. */
  time?: string | null;
  /** Original narration exactly as it appeared in the statement. */
  description: string;
  /** Signed amount in paise. Negative = money out, positive = money in. */
  amount: number;
  /** Bank / wallet account label, e.g. "HDFC Savings". */
  account?: string | null;
  /** Payment rail or source marker, e.g. "UPI", "Card". */
  method?: string | null;
  /** Bank reference / UPI transaction id when present. */
  reference?: string | null;
  /** Whether the statement marked the row as successful. */
  status?: string | null;
}

/** A fully processed transaction ready for storage and analysis. */
export interface Transaction extends RawTransaction {
  id: string;
  /** Uppercased, punctuation-free narration used for matching. */
  normalized: string;
  /** Cleaned, title-cased merchant name. */
  merchant: string;
  category: string;
  subcategory: string;
  type: TransactionType;
  /** Stable content hash used for duplicate detection. */
  fingerprint: string;
  /** How the category was assigned. */
  source: 'rule' | 'merchant' | 'manual' | 'default';
  /** 0..1 confidence of the automatic categorisation. */
  confidence: number;
  statementId?: string | null;
  notes?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

/** Categorisation payload produced by the engine, stored as an override. */
export interface CategoryOverride {
  transactionId: string;
  category: string;
  subcategory: string;
  updatedAt: string;
}

export interface CategoryDef {
  id: string;
  name: string;
  group: string;
  color: string;
  essential: boolean;
  subcategories: string[];
}

export interface CategoryRule {
  keywords: string[];
  category: string;
  subcategory: string;
  priority: number;
}

export interface IncomeRule {
  keywords: string[];
  subcategory: string;
  priority: number;
}

export interface TransferRule {
  keywords: string[];
  subcategory: string;
}

export interface CategoryRuleset {
  version: number;
  defaultCategory: string;
  categories: CategoryDef[];
  noiseTokens: string[];
  merchantAliases: Record<string, string>;
  rules: CategoryRule[];
  incomeRules: IncomeRule[];
  transferRules: TransferRule[];
}

export interface DateRange {
  /** Inclusive ISO date. */
  from?: string | null;
  /** Inclusive ISO date. */
  to?: string | null;
}

export interface TransactionFilter extends DateRange {
  search?: string | null;
  categories?: string[] | null;
  subcategories?: string[] | null;
  types?: TransactionType[] | null;
  merchants?: string[] | null;
  accounts?: string[] | null;
  minAmount?: number | null;
  maxAmount?: number | null;
  /** Only uncategorised (needs review) rows. */
  needsReview?: boolean | null;
  /** Only transactions the engine flagged as recurring. */
  recurringOnly?: boolean | null;
}

export type SortField =
  | 'date'
  | 'amount'
  | 'merchant'
  | 'category'
  | 'description';

export interface SortSpec {
  field: SortField;
  direction: 'asc' | 'desc';
}

export interface CategoryTotal {
  category: string;
  name: string;
  color: string;
  /** Positive magnitude in paise. */
  total: number;
  count: number;
  /** Share of expenses, 0..100 with 2 decimals. */
  share: number;
}

export interface MonthTotal {
  /** `YYYY-MM` */
  month: string;
  income: number;
  expense: number;
  net: number;
  count: number;
}

export interface MerchantTotal {
  merchant: string;
  category: string;
  total: number;
  count: number;
  average: number;
  lastDate: string;
  firstDate: string;
  share: number;
}

export interface Summary {
  income: number;
  expense: number;
  net: number;
  savingsRate: number;
  count: number;
  averageExpense: number;
  largestExpense: number;
  largestExpenseMerchant: string;
  uncategorisedCount: number;
  transfers: number;
}

export interface Budget {
  id: string;
  category: string;
  /** Monthly limit in paise, applied to every month. */
  limit: number;
  createdAt?: string | null;
}

export interface BudgetStatus {
  budgetId: string;
  category: string;
  name: string;
  color: string;
  limit: number;
  spent: number;
  /** Negative when under budget, positive when over. */
  remaining: number;
  percentUsed: number;
  status: 'healthy' | 'watch' | 'over';
  /** Straight-line projection of month-end spend. */
  projected: number;
}

export interface RecurringCandidate {
  merchant: string;
  category: string;
  /** Typical amount in paise (median of occurrences). */
  amount: number;
  cadence: 'weekly' | 'biweekly' | 'monthly' | 'quarterly' | 'yearly' | 'irregular';
  occurrences: number;
  lastDate: string;
  nextExpected: string;
  confidence: number;
}

export interface ParseIssue {
  line: number;
  message: string;
  sample?: string;
}

export interface ParseResult {
  transactions: RawTransaction[];
  issues: ParseIssue[];
  /** Detected statement metadata. */
  meta: {
    format: StatementFormat;
    rowsScanned: number;
    account?: string | null;
    periodFrom?: string | null;
    periodTo?: string | null;
  };
}

export const PAISE = 100;

export function rupees(paise: number): number {
  return Math.round(paise) / PAISE;
}

export function toPaise(rupeesValue: number): number {
  return Math.round(rupeesValue * PAISE);
}
