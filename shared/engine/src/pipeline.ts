import { categorize, learnMerchantRules, resolveMerchant } from './categorize.js';
import { splitDuplicates } from './dedupe.js';
import { fingerprint, hash64, normalizeDescription } from './text.js';
import {
  CategoryRuleset,
  ParseResult,
  RawTransaction,
  Transaction,
} from './types.js';

export interface ProcessOptions {
  existing?: Array<{ fingerprint: string; reference?: string | null }>;
  /** Corrections the user previously made, merchant → category. */
  corrections?: Array<{ merchant: string; category: string; subcategory: string }>;
  statementId?: string | null;
  /** Fixed timestamp for reproducible tests. */
  now?: string;
}

export interface ProcessedBatch {
  transactions: Transaction[];
  duplicates: Array<{ transaction: RawTransaction; reason: 'reference' | 'fingerprint' }>;
  stats: {
    parsed: number;
    imported: number;
    duplicates: number;
    uncategorised: number;
    totalExpense: number;
    totalIncome: number;
  };
}

/**
 * The single transaction-processing pipeline used by desktop, mobile and the
 * backend: raw rows → normalise → categorise → fingerprint → dedupe.
 */
export function processTransactions(
  raw: RawTransaction[],
  ruleset: CategoryRuleset,
  options: ProcessOptions = {},
): ProcessedBatch {
  const now = options.now ?? new Date().toISOString();
  const learned = learnMerchantRules(options.corrections ?? []);

  const sorted = [...raw]
    .filter((t) => !!t.date && Number.isFinite(t.amount))
    .sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? -1 : 1));

  const { unique, duplicates } = splitDuplicates(
    sorted,
    options.existing ?? [],
    new Set((options.existing ?? []).map((e) => (e.reference ?? '').trim()).filter(Boolean)),
  );

  const counters = new Map<string, number>();
  const transactions: Transaction[] = unique.map((item) => {
    const normalized = normalizeDescription(item.description);
    const fp = fingerprint(item.date, item.amount, normalized);
    const ordinal = counters.get(fp) ?? 0;
    counters.set(fp, ordinal + 1);

    const result = categorize(item, ruleset, { learnedMerchantRules: learned });
    return {
      ...item,
      id: `txn_${hash64(`${fp}#${ordinal}`)}`,
      normalized,
      merchant: result.merchant,
      category: result.category,
      subcategory: result.subcategory,
      type: result.type,
      fingerprint: fp,
      source: result.source,
      confidence: Number(result.confidence.toFixed(2)),
      statementId: options.statementId ?? null,
      notes: null,
      createdAt: now,
      updatedAt: now,
    };
  });

  const totalExpense = transactions
    .filter((t) => t.type === 'expense')
    .reduce((sum, t) => sum + Math.abs(t.amount), 0);
  const totalIncome = transactions
    .filter((t) => t.type === 'income')
    .reduce((sum, t) => sum + t.amount, 0);

  return {
    transactions,
    duplicates: duplicates.map((d) => ({ transaction: d.transaction, reason: d.reason })),
    stats: {
      parsed: raw.length,
      imported: transactions.length,
      duplicates: duplicates.length,
      uncategorised: transactions.filter((t) => t.category === ruleset.defaultCategory).length,
      totalExpense,
      totalIncome,
    },
  };
}

/** Full statement import: parse → process, with the parse issues preserved. */
export function importStatement(
  parsed: ParseResult,
  ruleset: CategoryRuleset,
  options: ProcessOptions = {},
): ProcessedBatch & { issues: ParseResult['issues']; meta: ParseResult['meta'] } {
  return {
    ...processTransactions(parsed.transactions, ruleset, options),
    issues: parsed.issues,
    meta: parsed.meta,
  };
}

export interface CategoryChange {
  category: string;
  subcategory: string;
}

/**
 * Apply a manual correction. This is the only place a category becomes
 * "manual" — every downstream calculation reads the same field, so the
 * dashboards update consistently.
 */
export function applyCategoryChange(
  transaction: Transaction,
  change: CategoryChange,
  now: string = new Date().toISOString(),
): Transaction {
  return {
    ...transaction,
    category: change.category,
    subcategory: change.subcategory,
    source: 'manual',
    confidence: 1,
    updatedAt: now,
  };
}

/** Re-run automatic categorisation, keeping manual corrections intact. */
export function recategorise(
  transactions: Transaction[],
  ruleset: CategoryRuleset,
  corrections: Array<{ merchant: string; category: string; subcategory: string }> = [],
): Transaction[] {
  const learned = learnMerchantRules(corrections);
  return transactions.map((txn) => {
    if (txn.source === 'manual') return txn;
    const result = categorize(txn, ruleset, { learnedMerchantRules: learned });
    return {
      ...txn,
      category: result.category,
      subcategory: result.subcategory,
      merchant: result.merchant,
      type: result.type,
      source: result.source,
      confidence: Number(result.confidence.toFixed(2)),
    };
  });
}

export { resolveMerchant };
