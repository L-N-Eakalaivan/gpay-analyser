/**
 * Generates shared/fixtures/statements-golden.json — the cross-language
 * contract for statement-library analytics (dedupe, refunds, comparison).
 *
 * Run with: npx tsx scripts/make-statements-golden.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  analyzeSelection,
  compareSelections,
  parseCsvStatement,
  processTransactions,
  validateRuleset,
  type StatementMeta,
} from '../src/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const ruleset = validateRuleset(
  JSON.parse(readFileSync(resolve(here, '../../categories.json'), 'utf8')),
);

const HEADER = 'Date,Time,Transaction Details,Type,Amount,Transaction ID,Status';

const CSV_A = [
  HEADER,
  '01/01/2026,09:12:00,Paid to Swiggy,Debit,349.00,UPI100000000001,SUCCESS',
  '02/01/2026,20:45:00,Paid to Netflix,Debit,649.00,UPI100000000002,SUCCESS',
  '05/01/2026,11:30:00,Salary credit, Credit,85000.00,UPI100000000003,SUCCESS',
  '10/01/2026,15:00:00,Refund from Amazon, Credit,500.00,UPI100000000004,SUCCESS',
  '12/01/2026,13:00:00,Paid to self transfer to own account,Debit,5000.00,UPI100000000005,SUCCESS',
  '20/01/2026,12:00:00,Paid to Apollo Pharmacy,Debit,320.00,UPI100000000006,SUCCESS',
  '01/02/2026,19:30:00,Paid to Swiggy,Debit,410.00,UPI100000000007,SUCCESS',
  '15/02/2026,08:00:00,Paid to Uber,Debit,215.50,UPI100000000008,SUCCESS',
  '01/03/2026,20:50:00,Paid to Netflix,Debit,649.00,UPI100000000009,SUCCESS',
].join('\n');

const CSV_B = [
  HEADER,
  '02/01/2026,20:45:00,Paid to Netflix,Debit,649.00,UPI100000000002,SUCCESS',
  '01/02/2026,19:30:00,Paid to Swiggy,Debit,410.00,UPI100000000007,SUCCESS',
  '03/03/2026,21:10:00,Paid to Zomato,Debit,720.00,UPI200000000001,SUCCESS',
].join('\n');

const NOW = '2026-03-20T00:00:00.000Z';

function build(csv: string, statementId: string) {
  const parsed = parseCsvStatement(csv, { account: 'GPay' });
  return processTransactions(parsed.transactions, ruleset, { now: NOW, statementId }).transactions;
}

const a = build(CSV_A, 'stmt_a');
const b = build(CSV_B, 'stmt_b');

const statements: StatementMeta[] = [
  {
    id: 'stmt_a',
    name: 'January to March',
    filename: 'gpay-jan-mar.csv',
    format: 'csv',
    importedAt: '2026-03-20T10:00:00Z',
    periodFrom: '2026-01-01',
    periodTo: '2026-03-01',
    groupId: null,
    labelIds: ['monthly'],
  },
  {
    id: 'stmt_b',
    name: 'Overlapping export',
    filename: 'gpay-overlap.csv',
    format: 'csv',
    importedAt: '2026-03-21T10:00:00Z',
    periodFrom: '2026-01-02',
    periodTo: '2026-03-03',
    groupId: null,
    labelIds: [],
  },
];

const analysis = analyzeSelection([...a, ...b], ruleset, {
  statements,
  statementIds: ['stmt_a', 'stmt_b'],
});

const comparison = compareSelections(
  [
    { id: 'stmt_a', name: 'January to March', transactions: a },
    { id: 'stmt_b', name: 'Overlapping export', transactions: b },
  ],
  ruleset,
);

const golden = {
  description:
    'Statement-library analytics contract. Python (backend) must reproduce every value from the same CSVs.',
  generatedAt: NOW,
  input: { csvA: CSV_A, csvB: CSV_B, statements },
  expected: { analysis, comparison },
};

const outDir = resolve(here, '../../fixtures');
mkdirSync(outDir, { recursive: true });
const outPath = resolve(outDir, 'statements-golden.json');
writeFileSync(outPath, `${JSON.stringify(golden, null, 2)}\n`, 'utf8');
console.log(
  `Wrote ${outPath}: ${analysis.duplicateCount} duplicate(s), ${analysis.weekly.length} week(s)`,
);
