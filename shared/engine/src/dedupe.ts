import { RawTransaction } from './types.js';
import { fingerprint, normalizeDescription } from './text.js';

export interface FingerprintTarget {
  fingerprint: string;
  reference?: string | null;
}

export interface DuplicateMatch<T> {
  transaction: T;
  reason: 'reference' | 'fingerprint';
  /** Index of the matched existing row, when applicable. */
  matchedIndex?: number;
}

/**
 * Duplicate detection.
 *
 * Two rows are duplicates when either:
 *  - both carry the same bank/UPI reference (strongest signal), or
 *  - date + signed amount + normalised narration agree, counted as a multiset
 *    so that two genuine identical payments on one day are both kept.
 *
 * The reference is deliberately excluded from the fingerprint because banks
 * re-issue references on re-exported statements.
 */
export function splitDuplicates<T extends RawTransaction>(
  incoming: T[],
  existing: FingerprintTarget[] = [],
  existingReferences: Set<string> = new Set(),
): { unique: T[]; duplicates: DuplicateMatch<T>[] } {
  const seenRefs = new Set<string>(existingReferences);
  const seen: Array<{ fingerprint: string; count: number }> = [];

  for (const target of existing) {
    const bucket = seen.find((b) => b.fingerprint === target.fingerprint);
    if (bucket) bucket.count += 1;
    else seen.push({ fingerprint: target.fingerprint, count: 1 });
    if (target.reference) seenRefs.add(target.reference.trim());
  }

  const unique: T[] = [];
  const duplicates: DuplicateMatch<T>[] = [];

  for (const txn of incoming) {
    const normalized = normalizeDescription(txn.description);
    const fp = fingerprint(txn.date, txn.amount, normalized);
    const ref = (txn.reference ?? '').trim();

    if (ref && ref.length >= 6 && seenRefs.has(ref)) {
      duplicates.push({ transaction: txn, reason: 'reference' });
      continue;
    }

    const bucket = seen.find((b) => b.fingerprint === fp);
    if (bucket && bucket.count > 0) {
      bucket.count -= 1;
      duplicates.push({ transaction: txn, reason: 'fingerprint' });
      continue;
    }

    if (!bucket) seen.push({ fingerprint: fp, count: 0 });
    unique.push(txn);
  }

  return { unique, duplicates };
}

/** Convenience helper used by the "clean up my imports" action. */
export function dedupeExisting<T extends RawTransaction>(transactions: T[]): {
  kept: T[];
  removed: T[];
} {
  const kept: T[] = [];
  const removed: T[] = [];
  const targets: FingerprintTarget[] = [];
  for (const txn of transactions) {
    const { unique, duplicates } = splitDuplicates([txn], targets);
    if (duplicates.length > 0) {
      removed.push(txn);
    } else {
      kept.push(txn);
      targets.push({
        fingerprint: fingerprint(txn.date, txn.amount, normalizeDescription(txn.description)),
        reference: txn.reference,
      });
    }
  }
  return { kept, removed };
}
