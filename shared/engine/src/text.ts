/**
 * Text normalisation, merchant clean-up and fingerprinting.
 *
 * Every function here is deterministic and dependency-free so that the Python
 * backend can implement the exact same transform (see backend/app/engine/text.py)
 * and both produce byte-identical normalised descriptions and fingerprints.
 */

export const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** Lowercase, strip punctuation, collapse whitespace. */
export function normalizeText(input: string): string {
  return (input ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Uppercase, punctuation-free narration used for keyword matching. */
export function normalizeDescription(input: string): string {
  return (input ?? '')
    .toUpperCase()
    .normalize('NFKD')
    .replace(/[^A-Z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Strip payment-rail noise, references and long digit runs so the remaining
 * tokens describe the counterparty. Mirrors backend/app/engine/text.py.
 */
export function cleanForMerchant(description: string, noiseTokens: string[]): string {
  const noise = new Set(noiseTokens.map((t) => t.toLowerCase()));
  const upiHandle = /\b[a-z0-9._-]{2,}@[a-z]{2,}\b/gi;
  let text = (description ?? '').replace(upiHandle, ' ');

  const rawTokens = text
    .replace(/[^A-Za-z0-9&'. ]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  const kept: string[] = [];
  for (const token of rawTokens) {
    const bare = token.replace(/[^A-Za-z0-9]/g, '');
    const lower = bare.toLowerCase();
    if (!bare) continue;
    if (/^\d+$/.test(bare)) continue;               // pure numbers / refs
    if (/^[0-9a-f]{8,}$/i.test(bare) && /\d/.test(bare)) continue; // hashes
    if (bare.length === 1) continue;
    if (noise.has(lower)) continue;
    kept.push(token);
  }
  return kept.join(' ').replace(/\s+/g, ' ').trim();
}

/** Title case that keeps acronyms and existing apostrophes sane. */
export function titleCase(input: string): string {
  return input
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 5)
    .map((word) => {
      if (word.length <= 3 && /^(hdfc|icici|sbi|lic|irctc|kfc|pvr|oyo|bsnl|tneb|mseb|atm|upi|h&m|act)$/i.test(word)) {
        return word.replace(/^h&m$/i, 'H&M').toUpperCase();
      }
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

/**
 * Two independent 32-bit FNV-1a passes combined into 16 hex chars.
 * Synchronous and available in every JS runtime (including Hermes).
 */
export function hash64(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
    h2 = (h2 ^ (h2 >>> 13)) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

/**
 * Content fingerprint used for duplicate detection. Deliberately excludes the
 * random UPI reference so the same payment re-imported with a different
 * reference id is still recognised as a duplicate.
 */
export function fingerprint(date: string, amountPaise: number, normalized: string): string {
  return hash64(`${date}|${amountPaise}|${normalized}`);
}

/** `2025-11-12` → `Nov 2025`. */
export function monthLabel(month: string): string {
  const [year, m] = month.split('-');
  const idx = Number(m) - 1;
  if (!year || Number.isNaN(idx) || !MONTH_NAMES[idx]) return month;
  return `${MONTH_NAMES[idx].slice(0, 3)} ${year}`;
}
