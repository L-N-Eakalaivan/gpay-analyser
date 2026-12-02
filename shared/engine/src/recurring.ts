import { addDays, monthOf } from './analytics.js';
import { RecurringCandidate, Transaction } from './types.js';

/** Median of a numeric list (even lengths average the middle pair). */
export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
    : sorted[mid];
}

function dayDiff(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

export function classifyCadence(medianGapDays: number): RecurringCandidate['cadence'] {
  if (medianGapDays >= 5 && medianGapDays <= 9) return 'weekly';
  if (medianGapDays >= 12 && medianGapDays <= 17) return 'biweekly';
  if (medianGapDays >= 25 && medianGapDays <= 37) return 'monthly';
  if (medianGapDays >= 80 && medianGapDays <= 100) return 'quarterly';
  if (medianGapDays >= 330 && medianGapDays <= 400) return 'yearly';
  return 'irregular';
}

export interface RecurringOptions {
  minOccurrences?: number;
  today?: string;
}

/**
 * Recurring transaction detection.
 *
 * Groups expenses by merchant, requires repeated occurrences with a stable
 * cadence and a stable amount, then predicts the next charge. Transfers and
 * income are excluded: this feeds subscription and commitment views.
 */
export function detectRecurring(
  transactions: Transaction[],
  options: RecurringOptions = {},
): RecurringCandidate[] {
  const minOccurrences = options.minOccurrences ?? 3;
  const buckets = new Map<string, Transaction[]>();

  for (const t of transactions) {
    if (t.type !== 'expense') continue;
    const list = buckets.get(t.merchant) ?? [];
    list.push(t);
    buckets.set(t.merchant, list);
  }

  const candidates: RecurringCandidate[] = [];

  for (const [merchant, list] of buckets) {
    if (list.length < minOccurrences) continue;
    const sorted = [...list].sort((a, b) => a.date.localeCompare(b.date));

    const gaps: number[] = [];
    for (let i = 1; i < sorted.length; i += 1) {
      const gap = dayDiff(sorted[i - 1].date, sorted[i].date);
      if (gap > 0) gaps.push(gap);
    }
    if (gaps.length === 0) continue;

    const gapMedian = median(gaps);
    const cadence = classifyCadence(gapMedian);

    // Distinct months guard against a single day of several similar payments.
    const distinctMonths = new Set(sorted.map((t) => monthOf(t.date))).size;
    if (cadence === 'irregular' && (sorted.length < 5 || distinctMonths < 3)) continue;
    if (cadence !== 'irregular' && distinctMonths < 3) continue;

    const amounts = sorted.map((t) => Math.abs(t.amount));
    const typical = median(amounts);
    if (typical <= 0) continue;

    const deviations = amounts.map((a) => Math.abs(a - typical) / typical);
    const avgDeviation = deviations.reduce((s, d) => s + d, 0) / deviations.length;
    if (avgDeviation > 0.35) continue;

    const gapDeviation =
      gaps.reduce((s, g) => s + Math.abs(g - gapMedian), 0) / gaps.length / Math.max(gapMedian, 1);

    const regularBonus = cadence === 'irregular' ? 0 : 0.15;
    const confidence = Math.max(
      0.35,
      Math.min(
        0.99,
        0.45 +
          regularBonus +
          Math.min(sorted.length, 6) * 0.05 +
          (1 - Math.min(avgDeviation, 1)) * 0.15 +
          (1 - Math.min(gapDeviation, 1)) * 0.1,
      ),
    );

    const last = sorted[sorted.length - 1];
    candidates.push({
      merchant,
      category: last.category,
      amount: typical,
      cadence,
      occurrences: sorted.length,
      lastDate: last.date,
      nextExpected: addDays(last.date, Math.max(1, Math.round(gapMedian))),
      confidence: Number(confidence.toFixed(2)),
    });
  }

  const cadenceOrder: Record<string, number> = {
    monthly: 0, weekly: 1, biweekly: 2, quarterly: 3, yearly: 4, irregular: 5,
  };
  return candidates.sort(
    (a, b) =>
      cadenceOrder[a.cadence] - cadenceOrder[b.cadence] ||
      b.amount * b.occurrences - a.amount * a.occurrences,
  );
}

/** Total committed monthly spend implied by detected recurring items. */
export function recurringMonthlyCommitment(candidates: RecurringCandidate[]): number {
  return candidates.reduce((sum, c) => {
    if (c.cadence === 'weekly') return sum + Math.round((c.amount * 52) / 12);
    if (c.cadence === 'biweekly') return sum + Math.round((c.amount * 26) / 12);
    if (c.cadence === 'monthly') return sum + c.amount;
    if (c.cadence === 'quarterly') return sum + Math.round(c.amount / 3);
    if (c.cadence === 'yearly') return sum + Math.round(c.amount / 12);
    return sum;
  }, 0);
}
