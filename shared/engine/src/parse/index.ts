import {
  ParseIssue,
  ParseResult,
  RawTransaction,
  StatementFormat,
} from '../types.js';
import { parseCsv } from './tabular.js';
import { parseCsvStatement } from './tabular.js';
import { parsePdfText } from './pdf.js';
import { parseSpreadsheetRows } from './spreadsheet.js';

export interface DetectResult {
  format: StatementFormat;
  encodingHint?: string;
}

/** Guess the statement format from a filename and/or a content signature. */
export function detectFormat(fileName: string, signature?: string): StatementFormat {
  const name = (fileName ?? '').toLowerCase();
  if (name.endsWith('.pdf')) return 'pdf';
  if (name.endsWith('.xlsx') || name.endsWith('.xls') || name.endsWith('.xlsm')) return 'xlsx';
  if (name.endsWith('.csv') || name.endsWith('.txt')) return 'csv';
  if (signature) {
    if (signature.startsWith('%PDF')) return 'pdf';
    if (signature.startsWith('PK')) return 'xlsx';
  }
  return 'csv';
}

export interface ParseStatementInput {
  fileName: string;
  /** Raw text for CSV/PDF-text inputs. */
  text?: string;
  /** Row matrix for spreadsheet inputs (host already decoded the workbook). */
  rows?: unknown[][];
  account?: string | null;
  format?: StatementFormat;
}

/**
 * Single entry point used by both the desktop and mobile apps: detect the
 * format, parse it and return raw transactions plus any issues worth showing
 * the user.
 */
export function parseStatement(input: ParseStatementInput): ParseResult {
  const format = input.format ?? detectFormat(input.fileName, input.text?.slice(0, 4));
  const issues: ParseIssue[] = [];

  try {
    if (format === 'xlsx') {
      if (!input.rows) {
        return {
          transactions: [],
          issues: [{ line: 0, message: 'Spreadsheet rows were not supplied to the parser.' }],
          meta: { format, rowsScanned: 0, account: input.account ?? null },
        };
      }
      return parseSpreadsheetRows(input.rows, { account: input.account });
    }
    if (format === 'pdf') {
      if (!input.text) {
        return {
          transactions: [],
          issues: [{ line: 0, message: 'No text layer was found in this PDF. Scanned PDFs need OCR first.' }],
          meta: { format, rowsScanned: 0, account: input.account ?? null },
        };
      }
      return parsePdfText(input.text, { account: input.account });
    }
    if (!input.text) {
      return {
        transactions: [],
        issues: [{ line: 0, message: 'The file is empty.' }],
        meta: { format, rowsScanned: 0, account: input.account ?? null },
      };
    }
    return parseCsvStatement(input.text, { account: input.account });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    issues.push({ line: 0, message: `Parser failed: ${message}` });
    return {
      transactions: [],
      issues,
      meta: { format, rowsScanned: 0, account: input.account ?? null },
    };
  }
}

/** Count salvaged rows for a UI summary. */
export function parseSummaryText(result: ParseResult): string {
  const n = result.transactions.length;
  const skipped = result.issues.filter((i) => i.line > 0).length;
  if (n === 0) return 'No transactions found.';
  return `${n} transaction${n === 1 ? '' : 's'} extracted${skipped ? `, ${skipped} row(s) skipped` : ''}.`;
}

export { parseCsv };
export type { RawTransaction };
