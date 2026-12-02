export {
  formatPaise,
  formatCompact,
  formatDate,
  formatMonth,
  formatPercent,
  formatNumber,
} from '@gpay-analyser/engine';

/** `2026-03` for a Date, used by month pickers. */
export function currentMonth(): string {
  return new Date().toISOString().slice(0, 7);
}

export function monthOptions(count = 24): string[] {
  const options: string[] = [];
  const now = new Date();
  for (let i = 0; i < count; i += 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    options.push(d.toISOString().slice(0, 7));
  }
  return options;
}

export function yearOptions(count = 6): string[] {
  const year = new Date().getFullYear();
  return Array.from({ length: count }, (_, i) => String(year - i));
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('');
}

/** Convert rupees typed by the user into paise. */
export function rupeesToPaise(value: string | number): number {
  const numeric = typeof value === 'number' ? value : Number(value.replace(/[^0-9.-]/g, ''));
  if (!Number.isFinite(numeric)) return 0;
  return Math.round(numeric * 100);
}

export function paiseToRupeesInput(paise: number): string {
  return (paise / 100).toFixed(0);
}
