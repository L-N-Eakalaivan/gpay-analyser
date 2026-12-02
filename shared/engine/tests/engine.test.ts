import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import test from 'node:test';

import {
  buildAnalytics,
  budgetStatus,
  categorize,
  categoryBreakdown,
  dedupeExisting,
  detectRecurring,
  filterFacets,
  filterTransactions,
  findAmountInLine,
  formatPaise,
  matchesFilter,
  monthlyTotals,
  normalizeDescription,
  parseAmount,
  parseCsv,
  parseCsvStatement,
  parseDate,
  parsePdfText,
  parseRows,
  processTransactions,
  recategorise,
  sortTransactions,
  summarize,
  validateRuleset,
} from '../src/index.js';
import type { CategoryRuleset, RawTransaction, Transaction } from '../src/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const ruleset: CategoryRuleset = validateRuleset(
  JSON.parse(readFileSync(resolve(here, '../../categories.json'), 'utf8')),
);

const TODAY = '2026-03-20';

function raw(overrides: Partial<RawTransaction> = {}): RawTransaction {
  return {
    date: '2026-03-05',
    description: 'Paid to Swiggy',
    amount: -34900,
    ...overrides,
  };
}

function processed(list: RawTransaction[]): Transaction[] {
  return processTransactions(list, ruleset, { now: `${TODAY}T00:00:00.000Z` }).transactions;
}

test('ruleset is valid and covers every rule category', () => {
  const ids = new Set(ruleset.categories.map((c) => c.id));
  for (const rule of ruleset.rules) {
    assert.ok(ids.has(rule.category), `unknown category in rule: ${rule.category}`);
    const def = ruleset.categories.find((c) => c.id === rule.category)!;
    assert.ok(
      def.subcategories.includes(rule.subcategory),
      `subcategory "${rule.subcategory}" missing from ${rule.category}`,
    );
  }
  assert.ok(ruleset.categories.length >= 15);
});

test('parseDate handles Indian statement formats', () => {
  assert.equal(parseDate('12 Nov 2025'), '2025-11-12');
  assert.equal(parseDate('12 Nov, 2025'), '2025-11-12');
  assert.equal(parseDate('Nov 12, 2025'), '2025-11-12');
  assert.equal(parseDate('2025-11-12'), '2025-11-12');
  assert.equal(parseDate('12/11/2025'), '2025-11-12');
  assert.equal(parseDate('12-11-25'), '2025-11-12');
  assert.equal(parseDate('12/25/2025', { order: 'mdy' }), '2025-12-25');
  assert.equal(parseDate('31/02/2025'), null, 'invalid calendar date rejected');
  assert.equal(parseDate('not a date'), null);
});

test('parseAmount keeps paise precision and signs', () => {
  assert.equal(parseAmount('₹1,23,456.78'), 12345678);
  assert.equal(parseAmount('-₹349.00'), -34900);
  assert.equal(parseAmount('Rs. 1,000'), 100000);
  assert.equal(parseAmount('(1,234.56)'), -123456);
  assert.equal(parseAmount('1,234.00 Cr'), 123400);
  assert.equal(parseAmount('2,000 Dr'), -200000);
  assert.equal(parseAmount(450.5), 45050);
  assert.equal(parseAmount(''), null);
});

test('findAmountInLine ignores dates and picks the trailing amount', () => {
  const amount = findAmountInLine('12 Nov 2025 Paid to Swiggy ₹349.00');
  assert.ok(amount);
  assert.equal(amount!.paise, 34900);
  assert.equal(amount!.index > 10, true);
});

test('CSV parser honours quotes, commas and embedded newlines', () => {
  const rows = parseCsv('a,"b,1","c""d"\n1,"multi\nline",3\n');
  assert.deepEqual(rows[0], ['a', 'b,1', 'c"d']);
  assert.deepEqual(rows[1], ['1', 'multi\nline', '3']);
});

test('GPay CSV import extracts, signs and categorises rows', () => {
  const csv = [
    'Date,Time,Transaction Details,Type,Amount,Transaction ID,Status',
    '12/11/2025,10:22:00,Paid to Swiggy,Debit,349.00,UPI9988776655,SUCCESS',
    '13/11/2025,09:00:00,Money received from Rahul, Credit,1500.00,UPI1122334455,SUCCESS',
    '14/11/2025,18:30:00,Paid to Blinkit,Debit,1234.50,UPI5566778899,SUCCESS',
    '15/11/2025,18:30:00,Paid to Zepto,Debit,200.00,UPI0000000001,FAILED',
  ].join('\n');

  const parsed = parseCsvStatement(csv, { account: 'GPay' });
  assert.equal(parsed.transactions.length, 3, 'failed transaction dropped');
  assert.equal(parsed.issues.length, 1);

  const batch = processTransactions(parsed.transactions, ruleset, { now: `${TODAY}T00:00:00.000Z` });
  assert.equal(batch.stats.imported, 3);

  const swiggy = batch.transactions.find((t) => t.merchant === 'Swiggy')!;
  assert.equal(swiggy.amount, -34900);
  assert.equal(swiggy.category, 'food_dining');
  assert.equal(swiggy.subcategory, 'Food Delivery');
  assert.equal(swiggy.type, 'expense');
  assert.equal(swiggy.reference, 'UPI9988776655');

  const income = batch.transactions.find((t) => t.type === 'income')!;
  assert.equal(income.amount, 150000);
  assert.equal(income.category, 'income');

  const blinkit = batch.transactions.find((t) => t.merchant === 'Blinkit')!;
  assert.equal(blinkit.amount, -123450);
  assert.equal(blinkit.category, 'groceries');
});

test('PDF text import handles one-line and stacked layouts', () => {
  const text = [
    'Google Pay Transaction Statement',
    'Account: XX1234',
    '12 Nov 2025  Paid to Swiggy  ₹349.00',
    '13 Nov 2025',
    'Paid to Netflix',
    '₹649.00',
    '14 Nov 2025 Money received from Priya ₹2,000.00',
    '15 Nov 2025 Paid to Amazon ₹1,29,999.00',
    'Closing balance ₹10,000.00',
  ].join('\n');

  const parsed = parsePdfText(text, { account: 'GPay' });
  assert.equal(parsed.transactions.length, 4);

  const amounts = parsed.transactions.map((t) => t.amount);
  assert.deepEqual(amounts, [-34900, -64900, 200000, -12999900]);

  const merchants = processTransactions(parsed.transactions, ruleset).transactions.map((t) => t.merchant);
  assert.deepEqual(merchants, ['Swiggy', 'Netflix', 'Priya', 'Amazon']);
});

test('PDF parser reports an issue for image-only statements', () => {
  const parsed = parsePdfText('   \n  \n');
  assert.equal(parsed.transactions.length, 0);
  assert.ok(parsed.issues.length > 0);
});

test('spreadsheet rows reuse CSV semantics', () => {
  const rows = [
    ['Transaction Date', 'Narration', 'Debit', 'Credit', 'Reference'],
    ['2025-11-12', 'UPI/SWIGGY/123456', '349.00', '', 'UTR123456789'],
    ['2025-11-13', 'SALARY NOVEMBER', '', '85000.00', ''],
  ];
  const parsed = parseRows(rows, { format: 'xlsx' });
  assert.equal(parsed.transactions.length, 2);
  assert.equal(parsed.transactions[0].amount, -34900);
  assert.equal(parsed.transactions[1].amount, 8500000);
});

test('merchant resolution uses the alias table', () => {
  const txn = processed([
    raw({ description: 'UPI/DR/412345678901/BLINKIT/YESB/blinkit@ybl/Payment' }),
  ])[0];
  assert.equal(txn.merchant, 'Blinkit');
  assert.equal(txn.category, 'groceries');
});

test('transfers are detected and excluded from spending', () => {
  const txns = processed([
    raw({ description: 'Paid to self transfer to own account', amount: -500000 }),
    raw({ description: 'Paid to Swiggy', amount: -34900 }),
  ]);
  const transfer = txns.find((t) => t.description.includes('self transfer'))!;
  assert.equal(transfer.type, 'transfer');
  assert.equal(transfer.category, 'transfers');
  assert.equal(summarize(txns).expense, 34900);
});

test('uncategorised transactions fall back and are flagged', () => {
  const txn = processed([raw({ description: 'Paid to XYZ1234' })])[0];
  assert.equal(txn.category, 'uncategorised');
  assert.equal(txn.source, 'default');
  assert.ok(txn.confidence < 0.5);
});

test('manual correction beats rules and survives recategorisation', () => {
  const [txn] = processed([raw()]);
  const corrected = recategorise(
    [{ ...txn, category: 'food_dining', subcategory: 'Food Delivery', source: 'manual', confidence: 1 }],
    ruleset,
  )[0];
  assert.equal(corrected.category, 'food_dining');
  assert.equal(corrected.source, 'manual');
});

test('duplicate detection keeps genuinely repeated payments', () => {
  const rows: RawTransaction[] = [
    raw({ date: '2026-03-05', description: 'Paid to Chai Point', amount: -6000, reference: 'UPI1' }),
    raw({ date: '2026-03-05', description: 'Paid to Chai Point', amount: -6000, reference: 'UPI2' }),
  ];
  const first = processTransactions(rows, ruleset);
  assert.equal(first.transactions.length, 2, 'two identical coffees both kept');

  const reimport = processTransactions(rows, ruleset, {
    existing: first.transactions.map((t) => ({ fingerprint: t.fingerprint, reference: t.reference })),
  });
  assert.equal(reimport.transactions.length, 0);
  assert.equal(reimport.duplicates.length, 2);
});

test('duplicate detection matches across re-exported references', () => {
  const original = processed([raw({ reference: 'UPI/OLD/111' })]);
  const again = processTransactions(
    [raw({ reference: 'UPI/NEW/999' })],
    ruleset,
    { existing: original.map((t) => ({ fingerprint: t.fingerprint, reference: t.reference })) },
  );
  assert.equal(again.transactions.length, 0, 'same date/amount/narration is a duplicate');
  assert.equal(again.duplicates[0].reason, 'fingerprint');
});

test('dedupeExisting removes repeats within one list', () => {
  const txns = processed([
    raw({ date: '2026-03-05', amount: -1000 }),
    raw({ date: '2026-03-05', amount: -1000 }),
    raw({ date: '2026-03-06', amount: -1000 }),
  ]);
  const { kept, removed } = dedupeExisting(txns);
  assert.equal(kept.length, 2);
  assert.equal(removed.length, 1);
});

test('summary maths are exact and use integer paise', () => {
  const txns = processed([
    raw({ date: '2026-03-01', description: 'Paid to Swiggy', amount: -33333 }),
    raw({ date: '2026-03-02', description: 'Paid to Uber', amount: -16667 }),
    raw({ date: '2026-03-03', description: 'Salary credit', amount: 10000000 }),
  ]);
  const summary = summarize(txns);
  assert.equal(summary.expense, 50000);
  assert.equal(summary.income, 10000000);
  assert.equal(summary.net, 9950000);
  assert.equal(summary.savingsRate, 99.5);
  assert.equal(summary.averageExpense, 25000);
  assert.equal(summary.largestExpense, 33333);
});

test('monthly totals and category breakdown agree with the summary', () => {
  const txns = processed([
    raw({ date: '2026-02-10', description: 'Paid to Swiggy', amount: -100000 }),
    raw({ date: '2026-03-10', description: 'Paid to Zomato', amount: -200000 }),
    raw({ date: '2026-03-11', description: 'Salary', amount: 5000000 }),
  ]);
  const months = monthlyTotals(txns);
  assert.deepEqual(months.map((m) => m.month), ['2026-02', '2026-03']);
  assert.equal(months[1].expense, 200000);
  assert.equal(months[1].income, 5000000);
  assert.equal(months[1].net, 4800000);

  const categories = categoryBreakdown(txns, ruleset);
  assert.equal(categories[0].category, 'food_dining');
  assert.equal(categories[0].total, 300000);
  assert.equal(categories[0].share, 100);
});

test('filters cover dates, amounts, categories, search and review flags', () => {
  const txns = processed([
    raw({ date: '2026-03-01', description: 'Paid to Swiggy', amount: -34900 }),
    raw({ date: '2026-03-15', description: 'Paid to Amazon', amount: -129999 }),
    raw({ date: '2026-03-18', description: 'Paid to XYZ1234', amount: -5000 }),
    raw({ date: '2026-03-19', description: 'Salary credit', amount: 5000000 }),
  ]);

  assert.equal(filterTransactions(txns, { from: '2026-03-10' }).length, 3);
  assert.equal(filterTransactions(txns, { categories: ['food_dining'] }).length, 1);
  assert.equal(filterTransactions(txns, { minAmount: 50000, types: ['expense'] }).length, 1);
  assert.equal(filterTransactions(txns, { maxAmount: 10000 }).length, 1);
  assert.equal(filterTransactions(txns, { search: 'amazon' }).length, 1);
  assert.equal(filterTransactions(txns, { search: 'zing' }).length, 0);
  assert.equal(filterTransactions(txns, { types: ['income'] }).length, 1);
  assert.equal(filterTransactions(txns, { needsReview: true }).length, 1);
  assert.equal(
    filterTransactions(txns, { from: '2026-03-01', to: '2026-03-15', categories: ['shopping', 'food_dining'] }).length,
    2,
  );

  const facets = filterFacets(txns);
  assert.equal(facets.minDate, '2026-03-01');
  assert.equal(facets.maxDate, '2026-03-19');
  assert.equal(facets.amountRange.max, 5000000);
});

test('sorting is stable across amount, merchant and date', () => {
  const txns = processed([
    raw({ date: '2026-03-02', description: 'Paid to Zomato', amount: -100 }),
    raw({ date: '2026-03-01', description: 'Paid to Amazon', amount: -900 }),
    raw({ date: '2026-03-03', description: 'Paid to Netflix', amount: -500 }),
  ]);
  assert.deepEqual(
    sortTransactions(txns, { field: 'amount', direction: 'desc' }).map((t) => Math.abs(t.amount)),
    [900, 500, 100],
  );
  assert.deepEqual(
    sortTransactions(txns, { field: 'date', direction: 'asc' }).map((t) => t.date),
    ['2026-03-01', '2026-03-02', '2026-03-03'],
  );
  assert.equal(sortTransactions(txns, { field: 'merchant', direction: 'asc' })[0].merchant, 'Amazon');
});

test('recurring detection finds monthly subscriptions only', () => {
  const rows: RawTransaction[] = [];
  for (const month of ['01', '02', '03', '04']) {
    rows.push(raw({ date: `2026-${month}-05`, description: 'Paid to Netflix', amount: -64900 }));
    rows.push(raw({ date: `2026-${month}-07`, description: 'Paid to Swiggy', amount: -1000 * Number(month) - 30000 }));
  }
  const txns = processed(rows);
  const recurring = detectRecurring(txns, { today: TODAY });
  const netflix = recurring.find((r) => r.merchant === 'Netflix')!;
  assert.ok(netflix, 'Netflix detected');
  assert.equal(netflix.cadence, 'monthly');
  assert.equal(netflix.amount, 64900);
  assert.equal(netflix.occurrences, 4);
  assert.equal(netflix.nextExpected, '2026-05-06', 'last charge + median 31-day gap');
  assert.ok(netflix.confidence > 0.7);
  assert.equal(
    detectRecurring(txns, { today: TODAY }).filter((r) => r.cadence === 'weekly').length,
    0,
  );
});

test('recurring detection ignores one-off and irregular spend', () => {
  const txns = processed([
    raw({ date: '2026-01-10', description: 'Paid to Croma', amount: -5000000 }),
    raw({ date: '2026-03-10', description: 'Paid to Croma', amount: -100000 }),
  ]);
  assert.equal(detectRecurring(txns).length, 0);
});

test('budget status classifies healthy, watch and over', () => {
  const txns = processed([
    raw({ date: '2026-03-02', description: 'Paid to Swiggy', amount: -300000 }),
    raw({ date: '2026-03-03', description: 'Paid to Uber', amount: -900000 }),
    raw({ date: '2026-03-04', description: 'Paid to Blinkit', amount: -80000 }),
  ]);
  const budgets = [
    { id: 'b1', category: 'food_dining', limit: 400000 },
    { id: 'b2', category: 'transport', limit: 1000000 },
    { id: 'b3', category: 'groceries', limit: 50000 },
  ];
  const statuses = budgetStatus(txns, budgets, '2026-03', ruleset, { today: TODAY });
  const byCategory = Object.fromEntries(statuses.map((s) => [s.category, s]));

  assert.equal(byCategory.food_dining.spent, 300000);
  assert.equal(byCategory.food_dining.status, 'watch', '75% used and projected over budget');
  assert.equal(byCategory.food_dining.percentUsed, 75);
  assert.equal(byCategory.transport.status, 'watch', '90% of the limit is used');
  assert.equal(byCategory.groceries.status, 'over');
  assert.equal(byCategory.groceries.remaining, -30000);
});

test('analytics bundle is internally consistent', () => {
  const txns = processed([
    raw({ date: '2026-02-10', description: 'Paid to Swiggy', amount: -100000 }),
    raw({ date: '2026-03-10', description: 'Paid to Zomato', amount: -200000 }),
    raw({ date: '2026-03-11', description: 'Salary', amount: 5000000 }),
  ]);
  const analytics = buildAnalytics(txns, ruleset, { today: TODAY });
  const expenseFromCategories = analytics.expenses.reduce((s, c) => s + c.total, 0);
  const expenseFromMonths = analytics.months.reduce((s, m) => s + m.expense, 0);
  assert.equal(expenseFromCategories, analytics.summary.expense);
  assert.equal(expenseFromMonths, analytics.summary.expense);
  assert.equal(analytics.daily.length, 30, 'Feb 10 -> Mar 11 zero-filled');
  assert.equal(analytics.currentMonth, '2026-03');
  assert.equal(analytics.previousMonth?.month, '2026-02');
  assert.equal(analytics.trend.months.length, 2);
  assert.equal(analytics.topExpenses[0].merchant, 'Zomato');
});

test('formatPaise renders Indian currency', () => {
  const formatted = formatPaise(12345600).replace(/\u00a0/g, ' ');
  assert.match(formatted, /1,23,456/);
  assert.match(formatPaise(-500).replace(/\u00a0/g, ' '), /-.*5/);
});

test('categorisation is deterministic for the same input', () => {
  const a = categorize(raw({ description: 'UPI/Zomato/Order 123' }), ruleset);
  const b = categorize(raw({ description: 'UPI/Zomato/Order 123' }), ruleset);
  assert.deepEqual(a, b);
  assert.equal(normalizeDescription('  UPI/Zomato--Order  '), 'UPI ZOMATO ORDER');
  assert.equal(matchesFilter(processed([raw()])[0], { categories: ['food_dining'] }), true);
});

// Statements space merchant names unpredictably, so matching must tolerate
// "Super Market" vs "SUPERMARKET" and route intercity travel to Travel.
test('categorisation tolerates statement spacing and covers travel and groceries', () => {
  const cases: Array<[string, string, string]> = [
    ['Paid to Sri Murugan Super Market', 'groceries', 'Supermarket'],
    ['Paid to SRIMURUGANSUPERMARKET', 'groceries', 'Supermarket'],
    ['Paid to MAHARAJAASTFOOD', 'food_dining', 'Quick Bites'],
    ['Paid to Tamilnadu State Transport Corporation Ltd Kumbakonam', 'travel', 'Trains & Buses'],
    ['Paid to TNSTC', 'travel', 'Trains & Buses'],
    ['Paid to IRCTC', 'travel', 'Trains & Buses'],
    ['Paid to SKSTORES', 'groceries', 'Supermarket'],
    // Local merchant names carry their kind in the name itself; "transport" and
    // "foods" are enough to file them without a hand-written alias.
    ['Paid to RHEMATRANSPORT', 'transport', 'Public Transport'],
    ['Paid to SRIFOODS', 'food_dining', 'Quick Bites'],
  ];
  for (const [description, category, subcategory] of cases) {
    const result = categorize(raw({ description, amount: -36700 }), ruleset);
    assert.equal(result.category, category, description);
    assert.equal(result.subcategory, subcategory, description);
  }
});

// A Google Pay statement PDF reaches the parser either space-free (pypdf) or
// with its spaces intact (pdf.js). Both must produce the same transactions.
const GPAY_COMPACT = [
  'Transactionstatement',
  '8838485484,kal.dems.rest@gmail.com',
  'Transactionstatementperiod',
  '01May2026-31October2026',
  'Sent',
  '₹2,68,038.33',
  'Date&time Transactiondetails Amount',
  '03May,2026',
  '10:49AM',
  'PaidtoSelvaMani',
  'UPITransactionID:612375013035',
  'PaidbyStateBankofIndia9998',
  '₹100',
  '12May,2026',
  '03:44PM',
  'ReceivedfromVelmuruganP',
  'UPITransactionID:123011101569',
  'PaidtoStateBankofIndia9998',
  '₹50,000',
  '13May,2026',
  '12:21AM',
  'PaidtoAMIGOSBROADBANDPRIVATELIMITED',
  'UPITransactionID:613378763289',
  'PaidbyStateBankofIndia9998',
  '₹471',
].join('\n');

const GPAY_SPACED = [
  'Transaction statement',
  '8838485484, kal.dems.rest@gmail.com',
  'Transaction statement period  Sent  Received',
  '01 May 2026 - 31 October 2026  ₹2,68,038.33  ₹91,511',
  'Date & time  Transaction details  Amount',
  '03 May, 2026  Paid to Selva Mani  ₹100',
  '10:49 AM  UPI Transaction ID: 612375013035',
  'Paid by State Bank of India 9998',
  '12 May, 2026  Received from Velmurugan P  ₹50,000',
  '03:44 PM  UPI Transaction ID: 123011101569',
  'Paid to State Bank of India 9998',
  '13 May, 2026  Paid to AMIGOS BROADBAND PRIVATE LIMITED  ₹471',
  '12:21 AM  UPI Transaction ID: 613378763289',
  'Paid by State Bank of India 9998',
].join('\n');

test('gpay statement layout parses without spaces', () => {
  const parsed = parsePdfText(GPAY_COMPACT);
  assert.equal(parsed.transactions.length, 3);
  assert.deepEqual(parsed.transactions.map((t) => t.date), ['2026-05-03', '2026-05-12', '2026-05-13']);
  assert.deepEqual(parsed.transactions.map((t) => t.time), ['10:49', '15:44', '00:21']);
  assert.deepEqual(parsed.transactions.map((t) => t.amount), [-10000, 5000000, -47100]);
  assert.equal(parsed.transactions[0].description, 'Paid to Selva Mani');
  assert.equal(parsed.transactions[1].description, 'Received from Velmurugan P');
  assert.equal(parsed.transactions[0].account, 'State Bank of India 9998');
  assert.equal(parsed.transactions[0].reference, '612375013035');
  assert.equal(parsed.issues.length, 0);
});

test('gpay statement layout parses with spaces', () => {
  const parsed = parsePdfText(GPAY_SPACED);
  assert.equal(parsed.transactions.length, 3);
  assert.deepEqual(parsed.transactions.map((t) => t.amount), [-10000, 5000000, -47100]);
  assert.deepEqual(parsed.transactions.map((t) => t.time), ['10:49', '15:44', '00:21']);
  assert.equal(parsed.transactions[0].description, 'Paid to Selva Mani');
  assert.equal(parsed.transactions[0].account, 'State Bank of India 9998');
});
