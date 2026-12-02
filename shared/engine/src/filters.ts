import { normalizeText } from './text.js';
import { SortSpec, Transaction, TransactionFilter } from './types.js';

export interface FilterContext {
  /** Merchants the recurring detector flagged, for the recurringOnly filter. */
  recurringMerchants?: Set<string>;
}

/**
 * Advanced filtering shared by every screen. All amount bounds are in paise and
 * compared as magnitudes, so a user filtering "above ₹500" meaning outflows gets
 * what they expect.
 */
export function matchesFilter(
  txn: Transaction,
  filter: TransactionFilter,
  context: FilterContext = {},
): boolean {
  if (filter.from && txn.date < filter.from) return false;
  if (filter.to && txn.date > filter.to) return false;

  if (filter.types && filter.types.length > 0 && !filter.types.includes(txn.type)) return false;
  if (filter.categories && filter.categories.length > 0 && !filter.categories.includes(txn.category)) return false;
  if (filter.subcategories && filter.subcategories.length > 0 && !filter.subcategories.includes(txn.subcategory)) return false;
  if (filter.merchants && filter.merchants.length > 0 && !filter.merchants.includes(txn.merchant)) return false;
  if (filter.accounts && filter.accounts.length > 0 && !filter.accounts.includes(txn.account ?? '')) return false;
  if (filter.needsReview && txn.category !== 'uncategorised') return false;
  if (filter.recurringOnly && !context.recurringMerchants?.has(txn.merchant)) return false;

  const magnitude = Math.abs(txn.amount);
  if (typeof filter.minAmount === 'number' && filter.minAmount !== null && magnitude < filter.minAmount) return false;
  if (typeof filter.maxAmount === 'number' && filter.maxAmount !== null && magnitude > filter.maxAmount) return false;

  if (filter.search && filter.search.trim()) {
    const needle = normalizeText(filter.search);
    if (needle) {
      const haystack = normalizeText(
        [
          txn.description,
          txn.merchant,
          txn.category,
          txn.subcategory,
          txn.notes ?? '',
          txn.account ?? '',
          (magnitude / 100).toFixed(2),
        ].join(' '),
      );
      if (!haystack.includes(needle)) return false;
    }
  }

  return true;
}

export function filterTransactions(
  transactions: Transaction[],
  filter: TransactionFilter = {},
  context: FilterContext = {},
): Transaction[] {
  return transactions.filter((t) => matchesFilter(t, filter, context));
}

export function sortTransactions(
  transactions: Transaction[],
  sort: SortSpec = { field: 'date', direction: 'desc' },
): Transaction[] {
  const factor = sort.direction === 'asc' ? 1 : -1;
  return [...transactions].sort((a, b) => {
    switch (sort.field) {
      case 'amount':
        // Compare magnitudes: in a spend table "amount descending" means the
        // biggest outflow first, regardless of the stored sign.
        return (Math.abs(a.amount) - Math.abs(b.amount)) * factor;
      case 'merchant': {
        const cmp = a.merchant.localeCompare(b.merchant);
        return (cmp !== 0 ? cmp : a.date.localeCompare(b.date)) * factor;
      }
      case 'category': {
        const cmp = a.category.localeCompare(b.category);
        return (cmp !== 0 ? cmp : a.date.localeCompare(b.date)) * factor;
      }
      case 'description':
        return a.description.localeCompare(b.description) * factor;
      case 'date':
      default:
        if (a.date === b.date) {
          return ((a.time ?? '') < (b.time ?? '') ? 1 : -1) * factor;
        }
        return (a.date < b.date ? -1 : 1) * factor;
    }
  });
}

/** Distinct values with counts, used to build filter dropdowns. */
export function filterFacets(transactions: Transaction[]): {
  categories: Array<{ value: string; count: number }>;
  merchants: Array<{ value: string; count: number }>;
  accounts: Array<{ value: string; count: number }>;
  subcategories: Array<{ value: string; count: number }>;
  minDate: string | null;
  maxDate: string | null;
  amountRange: { min: number; max: number };
} {
  const count = (values: string[]): Array<{ value: string; count: number }> => {
    const map = new Map<string, number>();
    for (const v of values) map.set(v, (map.get(v) ?? 0) + 1);
    return [...map.entries()]
      .map(([value, c]) => ({ value, count: c }))
      .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
  };

  const dates = transactions.map((t) => t.date).sort();
  const amounts = transactions.map((t) => Math.abs(t.amount));
  return {
    categories: count(transactions.map((t) => t.category)),
    merchants: count(transactions.map((t) => t.merchant)),
    accounts: count(transactions.map((t) => t.account ?? '')).filter((a) => a.value !== ''),
    subcategories: count(transactions.map((t) => t.subcategory)),
    minDate: dates[0] ?? null,
    maxDate: dates[dates.length - 1] ?? null,
    amountRange: {
      min: amounts.length ? Math.min(...amounts) : 0,
      max: amounts.length ? Math.max(...amounts) : 0,
    },
  };
}
