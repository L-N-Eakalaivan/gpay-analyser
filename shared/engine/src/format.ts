/** Presentation helpers. Paise in, display string out. */

const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

const inrDecimal = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const plain = new Intl.NumberFormat('en-IN');

export function formatPaise(paise: number, opts: { decimals?: boolean; sign?: boolean } = {}): string {
  const value = paise / 100;
  const base = opts.decimals ? inrDecimal.format(value) : inr.format(value);
  if (opts.sign && value > 0) return `+${base}`;
  return base;
}

export function formatCompact(paise: number): string {
  const value = Math.abs(paise) / 100;
  const sign = paise < 0 ? '-' : '';
  if (value >= 1_00_00_000) return `${sign}₹${(value / 1_00_00_000).toFixed(2)}Cr`;
  if (value >= 1_00_000) return `${sign}₹${(value / 1_00_000).toFixed(2)}L`;
  if (value >= 1_000) return `${sign}₹${(value / 1_000).toFixed(1)}k`;
  return `${sign}₹${Math.round(value)}`;
}

export function formatNumber(value: number, decimals = 0): string {
  return new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function formatPercent(value: number, decimals = 1): string {
  return `${value.toFixed(decimals)}%`;
}

/** `2025-11-12` → `12 Nov 2025`. */
export function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d} ${months[m - 1]} ${y}`;
}

export function formatMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  if (!y || !m) return month;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[m - 1]} ${y}`;
}

export function formatPlain(paise: number): string {
  return plain.format(Math.round(paise) / 100);
}
