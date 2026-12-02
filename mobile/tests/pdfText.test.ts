/**
 * Verifies the on-device PDF extractor against a real text-layer PDF produced
 * by reportlab, then feeds the text through the shared GPay parser.
 *
 * Run: npx tsx tests/pdfText.test.ts
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parsePdfText, processTransactions, validateRuleset } from '@gpay-analyser/engine';
import { extractPdfText } from '../src/lib/pdfText';

const here = dirname(fileURLToPath(import.meta.url));

function test(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (error) {
    console.error(`not ok - ${name}`);
    throw error;
  }
}

const bytes = new Uint8Array(readFileSync(resolve(here, 'fixtures/statement.pdf')));
const ruleset = validateRuleset(
  JSON.parse(readFileSync(resolve(here, '../../shared/categories.json'), 'utf8')),
);

test('extracts readable text from a text-layer PDF', () => {
  const text = extractPdfText(bytes);
  assert.match(text, /Paid to Swiggy/i, `unexpected text:\n${text}`);
  assert.match(text, /Netflix/i);
  assert.match(text, /Salary/i);
});

test('shared parser turns extracted text into signed transactions', () => {
  const text = extractPdfText(bytes);
  const parsed = parsePdfText(text, { account: 'PDF import' });
  assert.equal(parsed.transactions.length, 4, JSON.stringify(parsed.transactions, null, 2));

  const amounts = parsed.transactions.map((t) => t.amount);
  assert.deepEqual(amounts, [-34900, -64900, 8500000, -12999900]);

  const batch = processTransactions(parsed.transactions, ruleset);
  const merchants = batch.transactions.map((t) => t.merchant);
  assert.deepEqual(merchants, ['Swiggy', 'Netflix', 'Salary', 'Amazon']);
  assert.equal(batch.transactions[0].category, 'food_dining');
  assert.equal(batch.transactions[2].type, 'income');
});

test('rejects files that are not PDFs', () => {
  const bogus = new TextEncoder().encode('Date,Amount\n01/01/2026,100');
  assert.throws(() => extractPdfText(bogus), /not a PDF/);
});

console.log('\nPDF extractor tests passed.');
