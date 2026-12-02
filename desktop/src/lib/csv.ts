import type { ApiTransaction } from './types';

function escapeCell(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

/** Client-side CSV export so the active filters are respected exactly. */
export function downloadTransactionsCsv(rows: ApiTransaction[], name = 'gpay-transactions.csv'): void {
  const header = ['Date', 'Merchant', 'Description', 'Category', 'Subcategory', 'Type', 'Amount (INR)', 'Account', 'Reference'];
  const lines = [header.join(',')];
  for (const txn of rows) {
    lines.push([
      txn.date,
      txn.merchant,
      txn.description,
      txn.category,
      txn.subcategory,
      txn.type,
      (txn.amount / 100).toFixed(2),
      txn.account ?? '',
      txn.reference ?? '',
    ].map((cell) => escapeCell(String(cell))).join(','));
  }

  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

/** JSON backup download used by Settings. */
export function downloadJson(data: unknown, name: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
