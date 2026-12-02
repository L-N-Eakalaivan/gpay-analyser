import {
  CategoryDef,
  CategoryRuleset,
  RawTransaction,
  TransactionType,
} from './types.js';
import { cleanForMerchant, normalizeDescription, titleCase } from './text.js';

export interface CategorizeOptions {
  /** Manual overrides keyed by fingerprint — always win. */
  learnedMerchantRules?: Record<string, { category: string; subcategory: string }>;
}

export interface CategorizationResult {
  category: string;
  subcategory: string;
  merchant: string;
  type: TransactionType;
  source: 'rule' | 'merchant' | 'manual' | 'default';
  confidence: number;
}

const INCOME_HINTS = [
  'received from', 'money received', 'credit', 'cr ', 'refund', 'cashback',
  'salary', 'reversal', 'interest credit', 'you received',
];
const TRANSFER_HINTS = [
  'self transfer', 'to self', 'from self', 'own account', 'credit card bill',
  'card bill payment', 'wallet top up', 'add money', 'load wallet',
];

function containsAny(haystack: string, needles: string[]): boolean {
  return needles.some((n) => haystack.includes(n));
}

/**
 * Keyword matching against narrations.
 *
 * Banks write the same merchant with wildly different spacing — "Sri Murugan
 * Super Market", "SRIMURUGANSUPERMARKET", "Tamilnadu State Transport
 * Corporation Ltd" — so a keyword matches when either
 *   1. it appears as whole words, or
 *   2. its punctuation-free form appears inside the punctuation-free narration.
 *
 * (2) only applies to keywords of 5+ characters, so short words like "cab",
 * "gas" or "bus" can never match inside "cable", "gaseous" or "business".
 */
const MIN_SQUEEZED_KEYWORD_LENGTH = 4;

/** Keywords this long also tolerate one dropped character (see below). */
const MIN_TYPO_TOLERANT_LENGTH = 7;

const NEEDLE_CACHE = new Map<string, { words: string; squeezed: string }>();
const TYPO_CACHE = new Map<string, string[]>();

function prepareKeyword(keyword: string): { words: string; squeezed: string } {
  const cached = NEEDLE_CACHE.get(keyword);
  if (cached) return cached;
  const words = normalizeDescription(keyword ?? '').toLowerCase();
  const prepared = { words, squeezed: words.replace(/[^a-z0-9]+/g, '') };
  NEEDLE_CACHE.set(keyword, prepared);
  return prepared;
}

/**
 * Narrations drop characters ("MAHARAJAASTFOOD" for "maharaja fastfood" is a
 * real Google Pay row), so long keywords also match with any one character
 * missing. Built once per keyword and cached.
 */
function typoVariants(squeezed: string): string[] {
  const cached = TYPO_CACHE.get(squeezed);
  if (cached) return cached;
  const variants = new Set<string>();
  for (let i = 0; i < squeezed.length; i += 1) {
    variants.add(squeezed.slice(0, i) + squeezed.slice(i + 1));
  }
  const list = [...variants];
  TYPO_CACHE.set(squeezed, list);
  return list;
}

export type KeywordMatcher = (keyword: string) => boolean;

export function createKeywordMatcher(text: string): KeywordMatcher {
  const words = ` ${normalizeDescription(text).toLowerCase()} `;
  const squeezed = words.replace(/[^a-z0-9]+/g, '');
  return (keyword: string): boolean => {
    const needle = prepareKeyword(keyword);
    if (!needle.words) return false;
    if (words.includes(` ${needle.words} `)) return true;
    if (needle.squeezed.length < MIN_SQUEEZED_KEYWORD_LENGTH) return false;
    if (squeezed.includes(needle.squeezed)) return true;
    if (needle.squeezed.length < MIN_TYPO_TOLERANT_LENGTH) return false;
    return typoVariants(needle.squeezed).some((variant) => squeezed.includes(variant));
  };
}

function sortAliasesLongestFirst(aliases: string[]): string[] {
  return [...aliases].sort((a, b) => {
    const ac = prepareKeyword(a).squeezed.length;
    const bc = prepareKeyword(b).squeezed.length;
    return bc - ac;
  });
}

export function findCategory(ruleset: CategoryRuleset, id: string): CategoryDef {
  return (
    ruleset.categories.find((c) => c.id === id) ??
    ruleset.categories.find((c) => c.id === ruleset.defaultCategory) ??
    ruleset.categories[ruleset.categories.length - 1]
  );
}

/** Resolve a merchant display name from the alias table, else title-case it. */
export function resolveMerchant(description: string, ruleset: CategoryRuleset): string {
  const cleaned = cleanForMerchant(description, ruleset.noiseTokens);
  const matches = createKeywordMatcher(cleaned);

  // Longest alias first so "amazon pay" beats "amazon".
  for (const alias of sortAliasesLongestFirst(Object.keys(ruleset.merchantAliases))) {
    if (matches(alias)) return ruleset.merchantAliases[alias];
  }
  if (!cleaned) return 'Unknown';
  return titleCase(cleaned);
}

/** Decide expense / income / transfer from narration + amount sign. */
export function inferType(raw: RawTransaction): TransactionType {
  const text = normalizeDescription(raw.description);
  const lower = text.toLowerCase();
  const signed = raw.amount >= 0;

  if (containsAny(lower, TRANSFER_HINTS)) return 'transfer';
  if (containsAny(lower, INCOME_HINTS) && signed) return 'income';
  if (signed && containsAny(lower, ['received', 'deposit', 'credit'])) return 'income';
  if (signed) return 'income';
  return 'expense';
}

/**
 * Categorise one transaction. Precedence:
 *   1. caller-supplied merchant override (user corrected this merchant before)
 *   2. transfer heuristics
 *   3. income heuristics
 *   4. highest-priority keyword rule
 *   5. fallback category
 */
export function categorize(
  raw: RawTransaction,
  ruleset: CategoryRuleset,
  options: CategorizeOptions = {},
): CategorizationResult {
  const normalized = normalizeDescription(raw.description);
  const matches = createKeywordMatcher(normalized);
  const merchant = resolveMerchant(raw.description, ruleset);
  const type = inferType(raw);

  const learned = options.learnedMerchantRules?.[merchant.toLowerCase()];
  if (learned) {
    return {
      ...learned,
      merchant,
      type,
      source: 'merchant',
      confidence: 0.98,
    };
  }

  if (type === 'transfer') {
    const rule = ruleset.transferRules.find((r) => r.keywords.some(matches));
    return {
      category: 'transfers',
      subcategory: rule?.subcategory ?? 'Sent to Person',
      merchant,
      type,
      source: 'rule',
      confidence: 0.9,
    };
  }

  if (type === 'income') {
    const rule = [...ruleset.incomeRules]
      .sort((a, b) => b.priority - a.priority)
      .find((r) => r.keywords.some(matches));
    return {
      category: 'income',
      subcategory: rule?.subcategory ?? 'Other Income',
      merchant,
      type,
      source: 'rule',
      confidence: rule ? 0.95 : 0.7,
    };
  }

  const hits = ruleset.rules
    .filter((r) => r.keywords.some(matches))
    .sort((a, b) => b.priority - a.priority);

  if (hits.length > 0) {
    const best = hits[0];
    return {
      category: best.category,
      subcategory: best.subcategory,
      merchant,
      type,
      source: 'rule',
      confidence: Math.min(0.95, 0.5 + best.priority / 200),
    };
  }

  return {
    category: ruleset.defaultCategory,
    subcategory: 'Needs Review',
    merchant,
    type,
    source: 'default',
    confidence: 0.3,
  };
}

/**
 * Learn a merchant → category mapping from user corrections. Only merchants
 * with at least `minSupport` agreeing corrections are emitted, which keeps a
 * single misfiled transaction from re-labelling a merchant.
 */
export function learnMerchantRules(
  corrections: Array<{ merchant: string; category: string; subcategory: string }>,
  minSupport = 1,
): Record<string, { category: string; subcategory: string }> {
  const buckets = new Map<string, Map<string, number>>();
  for (const c of corrections) {
    const key = c.merchant.toLowerCase();
    const inner = buckets.get(key) ?? new Map<string, number>();
    const sig = `${c.category}|${c.subcategory}`;
    inner.set(sig, (inner.get(sig) ?? 0) + 1);
    buckets.set(key, inner);
  }
  const out: Record<string, { category: string; subcategory: string }> = {};
  for (const [merchant, inner] of buckets) {
    const sorted = [...inner.entries()].sort((a, b) => b[1] - a[1]);
    const [sig, count] = sorted[0];
    if (count < minSupport) continue;
    const [category, subcategory] = sig.split('|');
    out[merchant] = { category, subcategory };
  }
  return out;
}
