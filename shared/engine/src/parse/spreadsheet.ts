import { ParseResult } from '../types.js';
import { parseRows, TabularParseOptions } from './tabular.js';

/**
 * Spreadsheet parsing.
 *
 * The workbook itself is decoded by the host (SheetJS in the apps, openpyxl /
 * pandas in the backend). This entry point takes the first sheet's rows as a
 * matrix so the row semantics stay identical to CSV.
 */
export function parseSpreadsheetRows(
  rows: unknown[][],
  options: TabularParseOptions = {},
): ParseResult {
  return parseRows(rows, { ...options, format: 'xlsx' });
}

/**
 * Pick the most likely transaction sheet from a workbook-shaped object.
 * Structural typing keeps the engine free of a SheetJS dependency.
 */
export function pickTransactionSheet(
  workbook: { SheetNames?: string[] },
): string | null {
  const names = workbook?.SheetNames ?? [];
  if (names.length === 0) return null;
  const preferred = names.find((n) => /transact|statement|payment|history/i.test(n));
  return preferred ?? names[0];
}
