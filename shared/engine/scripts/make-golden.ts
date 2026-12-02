/**
 * Generates shared/fixtures/golden.json from the TypeScript engine.
 *
 * The Python backend asserts against this file, which is what guarantees that
 * desktop, mobile and server calculations are identical rather than merely
 * similar.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  categoryBreakdown,
  detectRecurring,
  monthlyTotals,
  parseCsvStatement,
  processTransactions,
  summarize,
  validateRuleset,
} from '../src/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const ruleset = validateRuleset(
  JSON.parse(readFileSync(resolve(here, '../../categories.json'), 'utf8')),
);

const CSV = [
  'Date,Time,Transaction Details,Type,Amount,Transaction ID,Status',
  '01/01/2026,09:12:00,Paid to Swiggy,Debit,349.00,UPI100000000001,SUCCESS',
  '01/01/2026,20:45:00,Paid to Netflix,Debit,649.00,UPI100000000002,SUCCESS',
  '02/01/2026,08:00:00,Paid to Uber,Debit,215.50,UPI100000000003,SUCCESS',
  '03/01/2026,11:30:00,Salary credit, Credit,85000.00,UPI100000000004,SUCCESS',
  '05/01/2026,19:00:00,Paid to BigBasket,Debit,2140.75,UPI100000000005,SUCCESS',
  '07/01/2026,10:00:00,Paid to Airtel,Debit,799.00,UPI100000000006,SUCCESS',
  '09/01/2026,22:10:00,Paid to XYZ1234,Debit,150.00,UPI100000000007,SUCCESS',
  '10/01/2026,13:00:00,Paid to self transfer to own account,Debit,5000.00,UPI100000000008,SUCCESS',
  '12/01/2026,14:20:00,Money received from Rahul, Credit,1500.00,UPI100000000009,SUCCESS',
  '15/01/2026,16:00:00,Paid to Netflix,Debit,649.00,UPI100000000010,SUCCESS',
  '20/01/2026,12:00:00,Paid to Apollo Pharmacy,Debit,320.00,UPI100000000011,SUCCESS',
  '25/01/2026,09:00:00,Paid to IRCTC,Debit,1245.00,UPI100000000012,SUCCESS',
  '01/02/2026,19:30:00,Paid to Swiggy,Debit,410.00,UPI100000000013,SUCCESS',
  '01/02/2026,20:46:00,Paid to Netflix,Debit,649.00,UPI100000000014,SUCCESS',
  '04/02/2026,10:00:00,Paid to Airtel,Debit,799.00,UPI100000000015,SUCCESS',
  '26/02/2026,18:00:00,Paid to Myntra,Debit,2799.00,UPI100000000016,SUCCESS',
  '01/03/2026,20:50:00,Paid to Netflix,Debit,649.00,UPI100000000017,SUCCESS',
  '03/03/2026,09:00:00,Paid to Swiggy,Debit,520.00,UPI100000000018,SUCCESS',
  '04/03/2026,10:05:00,Paid to Airtel,Debit,799.00,UPI100000000019,SUCCESS',
  '10/03/2026,12:00:00,Paid to Zepto,Debit,880.00,UPI100000000020,SUCCESS',
].join('\n');

const NOW = '2026-03-20T00:00:00.000Z';
const parsed = parseCsvStatement(CSV, { account: 'GPay' });
const batch = processTransactions(parsed.transactions, ruleset, { now: NOW });

const golden = {
  description:
    'Canonical engine output. shared/engine (TypeScript) and backend (Python) must both reproduce these values.',
  generatedAt: NOW,
  input: { format: 'csv', csv: CSV },
  expected: {
    transactionCount: batch.transactions.length,
    transactions: batch.transactions.map((t) => ({
      id: t.id,
      date: t.date,
      amount: t.amount,
      normalized: t.normalized,
      merchant: t.merchant,
      category: t.category,
      subcategory: t.subcategory,
      type: t.type,
      fingerprint: t.fingerprint,
      source: t.source,
      confidence: t.confidence,
    })),
    summary: summarize(batch.transactions),
    categories: categoryBreakdown(batch.transactions, ruleset, 'expense').map((c) => ({
      category: c.category,
      total: c.total,
      count: c.count,
      share: c.share,
    })),
    months: monthlyTotals(batch.transactions),
    recurring: detectRecurring(batch.transactions, { today: '2026-03-20' }).map((r) => ({
      merchant: r.merchant,
      amount: r.amount,
      cadence: r.cadence,
      occurrences: r.occurrences,
      nextExpected: r.nextExpected,
    })),
  },
};

const outDir = resolve(here, '../../fixtures');
mkdirSync(outDir, { recursive: true });
const outPath = resolve(outDir, 'golden.json');
writeFileSync(outPath, `${JSON.stringify(golden, null, 2)}\n`, 'utf8');
console.log(`Wrote ${outPath} (${golden.expected.transactionCount} transactions)`);
