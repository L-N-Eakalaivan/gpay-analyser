/**
 * @gpay-analyser/engine
 *
 * The deterministic finance engine shared by the Windows desktop app and the
 * Android app. The Python backend implements the same rules from the same
 * `shared/categories.json`, and `shared/fixtures/golden.json` is asserted by
 * both test suites so the two never drift.
 */

export * from './types.js';
export * from './text.js';
export * from './categorize.js';
export * from './ruleset.js';
export * from './dedupe.js';
export * from './pipeline.js';
export * from './filters.js';
export * from './analytics.js';
export * from './statements.js';
export * from './recurring.js';
export * from './budgets.js';
export * from './format.js';
export * from './parse/money.js';
export { parseCsv } from './parse/tabular.js';
export { parseCsvStatement, parseRows } from './parse/tabular.js';
export { parsePdfText } from './parse/pdf.js';
export { parseSpreadsheetRows, pickTransactionSheet } from './parse/spreadsheet.js';
export {
  detectFormat,
  parseStatement,
  parseSummaryText,
} from './parse/index.js';
export type { ParseStatementInput } from './parse/index.js';
