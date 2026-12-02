import { ParseIssue, ParseResult, RawTransaction } from '../types.js';
import { findAmountInLine, parseDate } from './money.js';

/**
 * GPay / bank PDF text parser.
 *
 * PDF text extraction is done by the host (pdf.js in the desktop app, pypdf on
 * the backend) because it is platform specific. This module turns the extracted
 * text into transactions, which is the part that must be identical everywhere.
 */

const OUT_PATTERNS = [
  /\bpaid to\b/i, /\bsent to\b/i, /\bpaid\b/i, /\bdebited\b/i, /\byou paid\b/i,
  /\bto\s*:/i, /\bwithdraw/i, /\bdr\b/i, /\bdebit\b/i, /\bmoney sent\b/i,
  /\bupi to\b/i, /\btransfer to\b/i, /\bpurchase\b/i,
];
const IN_PATTERNS = [
  /\breceived from\b/i, /\bmoney received\b/i, /\byou received\b/i,
  /\brefund/i, /\bcashback\b/i, /\bcredited\b/i, /\bdeposit/i, /\bfrom\s*:/i,
  /\bcr\b/i, /\bcredit\b/i, /\bsalary\b/i, /\breversal\b/i,
];

function direction(text: string): 1 | -1 | 0 {
  const incoming = IN_PATTERNS.some((re) => re.test(text));
  const outgoing = OUT_PATTERNS.some((re) => re.test(text));
  if (incoming && !outgoing) return 1;
  if (outgoing && !incoming) return -1;
  return 0;
}

const NOISE_LINE = /^(page|statement|account|summary|total|generated|this is a computer|google pay|gpay|transaction statement|s\.?no\b)/i;

/**
 * A date at the very start of a line, with optional time. Returns the parsed
 * ISO date plus the remaining text so the amount search can never mistake the
 * year for a transaction amount.
 */
const DATE_PREFIX_PATTERNS: RegExp[] = [
  /^(\d{1,2}[\s\-.]+[A-Za-z]{3,9}\.?,?[\s,\-.]+(?:\d{2,4}))/,
  /^([A-Za-z]{3,9}\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{2,4})/,
  /^(\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})/,
  /^(\d{4}[-/.]\d{1,2}[-/.]\d{1,2})/,
];

export function splitDatePrefix(line: string): { date: string; rest: string } | null {
  for (const pattern of DATE_PREFIX_PATTERNS) {
    const match = line.match(pattern);
    if (!match) continue;
    const date = parseDate(match[1]);
    if (!date) continue;
    return { date, rest: line.slice(match[0].length).trim() };
  }
  return null;
}

interface Pending {
  date: string;
  lines: string[];
  lineNo: number;
}

/* ------------------------------------------------------------------------- */
/* Google Pay statement layout                                               */
/* ------------------------------------------------------------------------- */
/*
 * A GPay statement is a stacked list, not a table:
 *
 *   03May,2026 / 10:49AM / PaidtoSelvaMani / UPITransactionID:612375013035
 *   / PaidbyStateBankofIndia9998 / ₹100
 *
 * Depending on the extractor the spaces survive (pdf.js: "Paid to Selva Mani")
 * or are dropped entirely (pypdf: "PaidtoSelvaMani"). Everything here works on
 * the whitespace-free form so both extractors produce the same transactions.
 */
const GPAY_DATE_LINE = /^(\d{1,2})\s*([A-Za-z]{3,9})\s*,?\s*(\d{2,4})\b/;
const GPAY_ROW_REST = /^(?:paid|received|refund|cashback|upi|₹)/i;
const GPAY_VERBS = /receivedfrom|paidto|paidby|refundfrom|refundto|refund|cashback/i;
const GPAY_AMOUNT_END = /-?\s*₹\s*([\d,]+(?:\.\d{1,2})?)\s*\.?\s*$/;
const GPAY_AMOUNT_ANY = /-?\s*₹\s*([\d,]+(?:\.\d{1,2})?)/;
const GPAY_REF = /UPI\s*Transaction\s*ID\s*:?\s*(\d{6,})/i;
const GPAY_PARTY = /(Paidto|Receivedfrom|Refundfrom|Refundto|Refund|Cashback)(.+?)(?=UPITransactionID|₹|Paidby|Paidto|Receivedfrom|Refund|Cashback|$)/i;
const GPAY_INSTRUMENT = /(?:Paidby|Paidto)([A-Za-z][A-Za-z.]*?)(\d{3,4})(?=UPI|₹|$)/i;
const GPAY_TIME = /(\d{1,2}):(\d{2})(AM|PM)/i;
const GPAY_MAX_BLOCK_LINES = 10;

export function squash(value: string): string {
  return (value ?? '').replace(/\s+/g, '');
}

/** Re-insert word breaks into run-together PDF text ("SelvaMani"). */
export function splitWords(value: string): string {
  return (value ?? '')
    .replace(/(?<=[a-z])(of|and|the)(?=[A-Z])/gi, ' $1 ')
    .replace(/(?<=[a-z0-9])(?=[A-Z])/g, ' ')
    .replace(/(?<=[A-Za-z])(?=\d)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function gpayTime(compacted: string): string | null {
  const match = compacted.match(GPAY_TIME);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const suffix = match[3].toUpperCase();
  if (suffix === 'PM' && hour < 12) hour += 12;
  if (suffix === 'AM' && hour === 12) hour = 0;
  if (hour > 23 || minute > 59) return null;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function gpayRecordStart(line: string): string | null {
  const match = line.match(GPAY_DATE_LINE);
  if (!match) return null;
  const date = parseDate(`${match[1]} ${match[2]} ${match[3]}`);
  if (!date) return null;
  const rest = squash(line.slice(match[0].length));
  if (rest && !GPAY_ROW_REST.test(rest)) return null;
  return date;
}

export function looksLikeGpayStatement(text: string): boolean {
  const squashed = squash(text).toLowerCase();
  return squashed.includes('upitransactionid') || squashed.includes('transactionstatementperiod');
}

/** Parse the stacked Google Pay statement layout. */
export function parseGpayText(text: string, options: { account?: string | null } = {}): ParseResult {
  const issues: ParseIssue[] = [];
  const transactions: RawTransaction[] = [];
  const period: string[] = [];
  const lines = (text ?? '')
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim());

  const records: Array<{ date: string; block: string[]; lineNo: number }> = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) continue;
    const date = gpayRecordStart(line);
    if (date) {
      records.push({ date, block: [line], lineNo: i + 1 });
    } else if (records.length > 0 && records[records.length - 1].block.length < GPAY_MAX_BLOCK_LINES) {
      records[records.length - 1].block.push(line);
    }
  }

  let account = options.account ?? null;
  for (const { date, block, lineNo } of records) {
    const joined = block.join(' ');
    const compacted = squash(joined);

    let amount: number | null = null;
    for (let i = block.length - 1; i >= 0; i -= 1) {
      const match = block[i].match(GPAY_AMOUNT_END);
      if (!match) continue;
      const parsed = Math.round(Number(match[1].replace(/,/g, '')) * 100);
      if (Number.isFinite(parsed)) {
        amount = parsed;
        break;
      }
    }
    if (amount === null) {
      const match = joined.match(GPAY_AMOUNT_ANY);
      if (match) {
        const parsed = Math.round(Number(match[1].replace(/,/g, '')) * 100);
        if (Number.isFinite(parsed)) amount = parsed;
      }
    }
    if (!amount) {
      issues.push({ line: lineNo, message: 'Could not find an amount for this row; skipped.' });
      continue;
    }

    const firstVerb = compacted.match(GPAY_VERBS);
    if (!firstVerb) {
      issues.push({ line: lineNo, message: 'Could not tell if this row was paid or received; skipped.' });
      continue;
    }
    const verb = firstVerb[0].toLowerCase();
    const incoming = verb !== 'paidto' && verb !== 'paidby';
    const signed = incoming ? Math.abs(amount) : -Math.abs(amount);

    const partyMatch = compacted.match(GPAY_PARTY);
    const party = partyMatch ? splitWords(partyMatch[2]) : '';
    if (!party) {
      issues.push({ line: lineNo, message: 'Transaction row had no description; skipped.' });
      continue;
    }

    let instrument: string | null = null;
    const instrumentMatch = compacted.match(GPAY_INSTRUMENT);
    if (instrumentMatch) instrument = `${splitWords(instrumentMatch[1])} ${instrumentMatch[2]}`;
    if (instrument && !account) account = instrument;

    period.push(date);
    transactions.push({
      date,
      time: gpayTime(compacted),
      description: `${incoming ? 'Received from' : 'Paid to'} ${party}`,
      amount: signed,
      account: instrument ?? account,
      method: compacted.toLowerCase().includes('upi') ? 'UPI' : null,
      reference: (compacted.match(GPAY_REF) ?? [])[1] ?? null,
      status: null,
    });
  }

  if (transactions.length === 0) {
    issues.push({
      line: 1,
      message: 'This looks like a Google Pay statement but no transaction rows could be read.',
    });
  }

  period.sort();
  return {
    transactions,
    issues,
    meta: {
      format: 'pdf',
      rowsScanned: lines.length,
      account,
      periodFrom: period[0] ?? null,
      periodTo: period[period.length - 1] ?? null,
    },
  };
}

/**
 * Parse raw PDF text into transactions.
 *
 * Handles the two layouts seen in GPay exports:
 *   "12 Nov 2025  Paid to Swiggy  ₹349.00"        (single row)
 *   "12 Nov 2025\nPaid to Swiggy\n₹349.00"        (stacked cells)
 */
export function parsePdfText(text: string, options: { account?: string | null } = {}): ParseResult {
  if (looksLikeGpayStatement(text)) {
    const gpay = parseGpayText(text, options);
    if (gpay.transactions.length > 0) return gpay;
  }

  const issues: ParseIssue[] = [];
  const transactions: RawTransaction[] = [];
  const period: string[] = [];
  const lines = (text ?? '')
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim());

  let pending: Pending | null = null;

  const flush = (): void => {
    if (!pending) return;
    const { date, lines: block, lineNo } = pending;
    pending = null;
    if (block.length === 0) return;

    const joined = block.join(' ');
    if (NOISE_LINE.test(joined)) return;

    const amountInfo = findAmountInLine(joined);
    if (!amountInfo) {
      issues.push({ line: lineNo, message: 'Could not find an amount for this row; skipped.' });
      return;
    }

    const description = `${joined.slice(0, amountInfo.index)} ${joined.slice(amountInfo.index + amountInfo.length)}`
      .replace(/\b(?:₹|rs\.?|inr)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[\s\-–—|.,:]+|[\s\-–—|.,:]+$/g, '')
      .trim();

    if (!description || description.length < 2) {
      issues.push({ line: lineNo, message: 'Transaction row had no description; skipped.' });
      return;
    }
    if (/^(opening|closing)\s+balance/i.test(description)) return;
    if (/^\d{1,2}[\s\-./][A-Za-z0-9]{2,9}[\s\-./]+\d{2,4}$/.test(description)) return;

    const dir = direction(joined);
    let amount = amountInfo.paise;
    if (amountInfo.explicitSign) {
      // keep the explicit sign as written
    } else if (dir === 1) {
      amount = Math.abs(amount);
    } else {
      amount = -Math.abs(amount);
    }
    if (amount === 0) {
      issues.push({ line: lineNo, message: 'Zero-amount row skipped.' });
      return;
    }

    period.push(date);
    transactions.push({
      date,
      time: null,
      description,
      amount,
      account: options.account ?? null,
      method: /upi/i.test(joined) ? 'UPI' : null,
      reference: (joined.match(/\b(?:utr|ref|transaction id)[:\s]*([A-Za-z0-9]{6,})/i) ?? [])[1] ?? null,
      status: null,
    });
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) continue;

    const split = splitDatePrefix(line);
    if (split) {
      flush();
      const { rest } = split;
      if (rest && findAmountInLine(rest)) {
        pending = { date: split.date, lines: [rest], lineNo: i + 1 };
        flush();
      } else {
        pending = { date: split.date, lines: rest ? [rest] : [], lineNo: i + 1 };
      }
      continue;
    }

    if (!pending) continue;

    pending.lines.push(line);
    if (findAmountInLine(line)) {
      flush();
    } else if (pending.lines.length > 8) {
      issues.push({ line: pending.lineNo, message: 'Row exceeded the expected number of lines; skipped.' });
      pending = null;
    }
  }
  flush();

  if (transactions.length === 0) {
    issues.push({
      line: 1,
      message:
        'No transactions recognised. The PDF may be a scanned image (needs OCR) or a layout this parser does not support.',
    });
  }

  period.sort();
  let account = options.account ?? null;
  if (!account) {
    const match = text.match(/(?:account|a\/c)\s*(?:no\.?|number)?[:\s]*([Xx*]{2,}\d{3,6}|\d{6,})/);
    if (match) account = `A/C ${match[1]}`;
  }

  return {
    transactions,
    issues,
    meta: {
      format: 'pdf',
      rowsScanned: lines.length,
      account,
      periodFrom: period[0] ?? null,
      periodTo: period[period.length - 1] ?? null,
    },
  };
}
