/**
 * Money and date parsing shared by every statement format.
 *
 * Amounts are returned in integer paise. Indian grouping (`1,23,456.78`) is
 * handled by simply discarding separators, which also accepts Western grouping.
 */

// `\d[\d,]*` accepts both Western (1,234.56) and Indian (1,23,456.78) grouping
// without truncating the integer part, which a `\d{1,3}` prefix would do.
const AMOUNT_RE = /(-|\+)?\s*(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d{1,2})?)/gi;
/** Same pattern without the `g` flag, so `.match()` returns capture groups. */
const AMOUNT_SINGLE_RE = /-?\s*(?:₹|rs\.?|inr)?\s*(\d[\d,]*(?:\.\d{1,2})?)/i;

export interface ParsedAmount {
  /** Signed value in paise. */
  paise: number;
  /** Whatever currency marker was seen (₹, Rs, INR) — informational only. */
  currency: string | null;
  /** True when the source carried an explicit +/- or Dr/Cr marker. */
  explicitSign: boolean;
  /** Character offset of the match within the line. */
  index: number;
  /** Length of the match. */
  length: number;
}

/**
 * Find the last currency-like amount in a line. Statement layouts put the
 * amount at the end of a row, so "last" is the reliable heuristic; lines with
 * only one amount behave identically either way.
 */
export function findAmountInLine(line: string): ParsedAmount | null {
  if (!line) return null;
  const matches: ParsedAmount[] = [];
  AMOUNT_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = AMOUNT_RE.exec(line)) !== null) {
    const numeric = match[2];
    if (!/\d/.test(numeric)) continue;
    // Guard against dates being read as amounts (e.g. "12/11/2025").
    const before = line.slice(Math.max(0, match.index - 1), match.index);
    const after = line.slice(match.index + match[0].length, match.index + match[0].length + 1);
    if (before === '/' || after === '/' || after === '-') continue;
    const value = Math.round(Number(numeric.replace(/,/g, '')) * 100);
    if (!Number.isFinite(value)) continue;
    const signMatch = (match[1] ?? '').trim();
    matches.push({
      paise: value,
      currency: /₹/.test(match[0]) ? 'INR' : /inr/i.test(match[0]) ? 'INR' : /rs/i.test(match[0]) ? 'INR' : null,
      explicitSign: signMatch === '-' || signMatch === '+',
      index: match.index,
      length: match[0].length,
    });
    if (signMatch === '-') {
      matches[matches.length - 1].paise = -value;
    }
  }
  if (matches.length === 0) return null;
  return matches[matches.length - 1];
}

/** Parse a standalone amount cell (debit/credit columns, Excel cells). */
export function parseAmount(input: unknown): number | null {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number') {
    return Number.isFinite(input) ? Math.round(input * 100) : null;
  }
  const text = String(input).trim();
  if (!text || /^[-–—]$/.test(text)) return null;

  const negativeParens = /^\(.*\)$/.test(text);
  const dr = /\bdr\.?$/i.test(text) || /^dr\b/i.test(text);
  const cr = /\bcr\.?$/i.test(text) || /^cr\b/i.test(text);
  const cleaned = text.replace(/[()]/g, '').replace(/\b(dr|cr)\.?/gi, '');
  const match = cleaned.match(AMOUNT_SINGLE_RE);
  if (!match) return null;
  const numeric = match[1];
  const value = Math.round(Number(numeric.replace(/,/g, '')) * 100);
  if (!Number.isFinite(value)) return null;
  const explicitNegative = negativeParens || dr || /^\s*-/.test(cleaned) || /-\s*(?:₹|rs|inr)?\s*\d/i.test(cleaned);
  if (cr) return Math.abs(value);
  return explicitNegative ? -Math.abs(value) : value;
}

/** Parse a numeric Excel cell that may already be rupees as a float. */
export function parseAmountCell(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value * 100) : null;
  return parseAmount(value);
}

const TWO_DIGIT_CUTOFF = 70;

function makeIso(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) {
    return null;
  }
  return `${year.toString().padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function expandYear(raw: number): number {
  if (raw >= 100) return raw;
  return raw <= TWO_DIGIT_CUTOFF ? 2000 + raw : 1900 + raw;
}

const MONTH_LOOKUP: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9,
  september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

export interface DateParseOptions {
  /** Assume year for `12 Nov` style dates with no year. */
  defaultYear?: number;
  /** `dmy` (Indian statements) or `mdy`. */
  order?: 'dmy' | 'mdy';
}

/**
 * Parse the many date shapes found in GPay, bank and card statements.
 * Returns `YYYY-MM-DD` or null.
 */
export function parseDate(input: unknown, options: DateParseOptions = {}): string | null {
  if (input === null || input === undefined) return null;

  if (input instanceof Date && !Number.isNaN(input.getTime())) {
    return makeIso(input.getUTCFullYear(), input.getUTCMonth() + 1, input.getUTCDate());
  }

  const text = String(input).trim();
  if (!text) return null;

  // ISO / year-first: 2025-11-12, 2025/11/12, 2025.11.12
  let m = text.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) return makeIso(Number(m[1]), Number(m[2]), Number(m[3]));

  // ISO with time: 2025-11-12T10:22:33
  m = text.match(/(\d{4})-(\d{2})-(\d{2})T/);
  if (m) return makeIso(Number(m[1]), Number(m[2]), Number(m[3]));

  // 12 Nov 2025 | 12-Nov-25 | 12 November, 2025
  m = text.match(/(\d{1,2})[\s\-.]+([A-Za-z]{3,9})\.?[\s,\-.]+(\d{2,4})/);
  if (m) {
    const month = MONTH_LOOKUP[m[2].toLowerCase()];
    if (month) return makeIso(expandYear(Number(m[3])), month, Number(m[1]));
  }

  // Nov 12, 2025 | Nov 12 2025
  m = text.match(/([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{2,4})/);
  if (m) {
    const month = MONTH_LOOKUP[m[1].toLowerCase()];
    if (month) return makeIso(expandYear(Number(m[3])), month, Number(m[2]));
  }

  // 12/11/2025 | 12-11-25 | 12.11.2025
  m = text.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const year = expandYear(Number(m[3]));
    const order = options.order ?? 'dmy';
    if (order === 'mdy' && a <= 12) return makeIso(year, a, b);
    return makeIso(year, b, a);
  }

  // 12 Nov (no year)
  m = text.match(/(\d{1,2})[\s\-.]+([A-Za-z]{3,9})\.?$/);
  if (m) {
    const month = MONTH_LOOKUP[m[2].toLowerCase()];
    const year = options.defaultYear ?? new Date().getUTCFullYear();
    if (month) return makeIso(year, month, Number(m[1]));
  }

  // Nov 12 (no year)
  m = text.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2})$/);
  if (m) {
    const month = MONTH_LOOKUP[m[1].toLowerCase()];
    const year = options.defaultYear ?? new Date().getUTCFullYear();
    if (month) return makeIso(year, month, Number(m[2]));
  }

  return null;
}

/** Extract an `HH:MM` 24h time from a row, if present. */
export function parseTime(input: unknown): string | null {
  if (input === null || input === undefined) return null;
  const text = String(input).trim();
  const m = text.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = Number(m[2]);
  const suffix = (m[4] ?? '').toLowerCase();
  if (suffix === 'pm' && hour < 12) hour += 12;
  if (suffix === 'am' && hour === 12) hour = 0;
  if (hour > 23 || minute > 59) return null;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}
