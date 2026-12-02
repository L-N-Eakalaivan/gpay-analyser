import { ParseIssue, ParseResult, RawTransaction } from '../types.js';
import { parseAmount, parseDate, parseTime } from './money.js';

/**
 * RFC 4180 CSV reader: quoted fields, escaped quotes, embedded newlines and
 * CRLF. Implemented locally so the engine has zero runtime dependencies and
 * behaves identically in Node, the desktop webview and Hermes.
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const input = text.replace(/^\uFEFF/, '');

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\r') {
      // handled by the following \n; a lone \r also ends the row
      if (input[i + 1] !== '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      }
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

interface ColumnMap {
  date: number;
  time: number;
  description: number;
  amount: number;
  debit: number;
  credit: number;
  type: number;
  status: number;
  reference: number;
  account: number;
}

const HEADER_ALIASES: Record<keyof ColumnMap, string[]> = {
  date: ['date', 'transaction date', 'txn date', 'value date', 'posted date', 'posted on', 'booking date'],
  time: ['time', 'transaction time', 'txn time'],
  description: ['description', 'transaction details', 'narration', 'details', 'remarks', 'particulars', 'note', 'transaction details description', 'merchant', 'name'],
  amount: ['amount', 'transaction amount', 'amount inr', 'amount (inr)', 'value', 'amount (rs)', 'amount rs'],
  debit: ['debit', 'debit amount', 'withdrawal', 'withdrawal amt', 'money out', 'paid out', 'dr'],
  credit: ['credit', 'credit amount', 'deposit', 'deposit amt', 'money in', 'paid in', 'cr'],
  type: ['type', 'transaction type', 'txn type', 'dr/cr', 'debit/credit', 'direction'],
  status: ['status', 'transaction status', 'state'],
  reference: ['reference', 'transaction id', 'txn id', 'utr', 'ref no', 'reference no', 'upi transaction id', 'transaction reference'],
  account: ['account', 'account name', 'bank', 'account number', 'source'],
};

function headerKey(cell: string): string {
  return cell.trim().toLowerCase().replace(/\s+/g, ' ').replace(/[._]/g, ' ');
}

function detectColumns(header: string[]): ColumnMap | null {
  const keys = header.map(headerKey);
  const map: ColumnMap = {
    date: -1, time: -1, description: -1, amount: -1,
    debit: -1, credit: -1, type: -1, status: -1, reference: -1, account: -1,
  };
  let found = 0;
  (Object.keys(HEADER_ALIASES) as Array<keyof ColumnMap>).forEach((field) => {
    const aliases = HEADER_ALIASES[field];
    for (let i = 0; i < keys.length; i += 1) {
      if (aliases.includes(keys[i]) && map[field] === -1) {
        map[field] = i;
        found += 1;
        break;
      }
    }
  });
  if (map.date === -1 || map.description === -1) return null;
  if (map.amount === -1 && map.debit === -1 && map.credit === -1) return null;
  return found >= 3 ? map : null;
}

const OUT_WORDS = ['debit', 'dr', 'paid', 'payment', 'sent', 'withdrawal', 'out', 'expense'];
const IN_WORDS = ['credit', 'cr', 'received', 'deposit', 'refund', 'in', 'income'];

function signFromType(typeValue: string): -1 | 1 | 0 {
  const t = typeValue.toLowerCase();
  if (IN_WORDS.some((w) => t === w || t.includes(w))) return 1;
  if (OUT_WORDS.some((w) => t === w || t.includes(w))) return -1;
  return 0;
}

export interface TabularParseOptions {
  account?: string | null;
  /** Force a sign for unsigned statements (most bank exports). */
  assumeNegative?: boolean;
}

/**
 * Parse already-tabulated statement rows (CSV or spreadsheet). The same
 * function handles both so GPay CSV exports and Excel exports agree.
 */
export function parseRows(
  rows: unknown[][],
  options: TabularParseOptions & { format?: 'csv' | 'xlsx' } = {},
): ParseResult {
  const issues: ParseIssue[] = [];
  const transactions: RawTransaction[] = [];
  const format = options.format ?? 'csv';

  let headerIndex = -1;
  let columns: ColumnMap | null = null;
  for (let i = 0; i < Math.min(rows.length, 40); i += 1) {
    const candidate = detectColumns((rows[i] ?? []).map((c) => String(c ?? '')));
    if (candidate) {
      headerIndex = i;
      columns = candidate;
      break;
    }
  }

  let fallbackYear: number | undefined;
  const periodFrom: string[] = [];
  const periodTo: string[] = [];

  if (!columns) {
    issues.push({
      line: 1,
      message: 'Could not find a header row with date, description and amount columns.',
    });
    return {
      transactions,
      issues,
      meta: {
        format,
        rowsScanned: rows.length,
        account: options.account ?? null,
        periodFrom: null,
        periodTo: null,
      },
    };
  }

  const accountColumn = columns.account >= 0;
  let inferredAccount = options.account ?? null;

  for (let r = headerIndex + 1; r < rows.length; r += 1) {
    const row = rows[r] ?? [];
    const cell = (idx: number): string => (idx >= 0 ? String(row[idx] ?? '').trim() : '');

    const date = parseDate(cell(columns.date), { defaultYear: fallbackYear });
    if (!date) {
      const keywordLine = row.map((c) => String(c ?? '')).join(' ');
      const periodMatch = keywordLine.match(/(?:from|period)\D*(\d{1,2}[-/ ][A-Za-z0-9]{2,9}[-/ ]\d{2,4})/i);
      if (periodMatch) {
        const parsed = parseDate(periodMatch[1]);
        if (parsed) periodFrom.push(parsed);
      }
      continue;
    }
    fallbackYear = Number(date.slice(0, 4));
    periodFrom.push(date);
    periodTo.push(date);

    const description = cell(columns.description).replace(/\s+/g, ' ').trim();
    if (!description) {
      issues.push({ line: r + 1, message: 'Row has a date but no description; skipped.' });
      continue;
    }

    let amount: number | null = null;
    const debit = parseAmount(cell(columns.debit));
    const credit = parseAmount(cell(columns.credit));
    if (debit !== null && debit !== 0) amount = -Math.abs(debit);
    else if (credit !== null && credit !== 0) amount = Math.abs(credit);

    if (amount === null && columns.amount >= 0) {
      const parsed = parseAmount(cell(columns.amount));
      if (parsed !== null) {
        const typeSign = signFromType(cell(columns.type));
        if (parsed < 0) amount = parsed;
        else if (typeSign !== 0) amount = typeSign * Math.abs(parsed);
        else if (options.assumeNegative === false) amount = parsed;
        else {
          // Unsigned amount: infer from the narration.
          const t = description.toLowerCase();
          const incoming = /received|credit|refund|cashback|salary|deposit/.test(t);
          amount = incoming ? Math.abs(parsed) : -Math.abs(parsed);
        }
      }
    }

    if (amount === null) {
      issues.push({ line: r + 1, message: 'Could not read an amount; row skipped.', sample: description.slice(0, 80) });
      continue;
    }

    const status = cell(columns.status);
    if (status && /fail|cancel|declin|revers|pending/i.test(status)) {
      issues.push({ line: r + 1, message: `Skipped ${status.toLowerCase()} transaction.`, sample: description.slice(0, 80) });
      continue;
    }

    if (accountColumn && !inferredAccount) {
      inferredAccount = cell(columns.account) || null;
    }

    transactions.push({
      date,
      time: columns.time >= 0 ? parseTime(cell(columns.time)) : null,
      description,
      amount,
      account: accountColumn ? cell(columns.account) || inferredAccount : inferredAccount,
      method: /upi/i.test(description) ? 'UPI' : null,
      reference: columns.reference >= 0 ? cell(columns.reference) || null : null,
      status: status || null,
    });
  }

  if (transactions.length === 0) {
    issues.push({ line: headerIndex + 1, message: 'No usable transaction rows were found in this file.' });
  }

  periodFrom.sort();
  periodTo.sort();

  return {
    transactions,
    issues,
    meta: {
      format,
      rowsScanned: rows.length,
      account: inferredAccount,
      periodFrom: periodFrom[0] ?? null,
      periodTo: periodTo[periodTo.length - 1] ?? null,
    },
  };
}

export function parseCsvStatement(text: string, options: TabularParseOptions = {}): ParseResult {
  return parseRows(parseCsv(text), { ...options, format: 'csv' });
}
