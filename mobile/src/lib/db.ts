/**
 * On-device SQLite. Android storage is app-private; sensitive free text is
 * additionally encrypted by `crypto.ts` before it is written.
 */
import * as SQLite from 'expo-sqlite';
import { normalizeDescription, type Transaction } from '@gpay-analyser/engine';
import { decryptText, encryptText } from './crypto';

export const db = SQLite.openDatabaseSync('gpay-analyser.db');

let keyHex = '';

export function setFieldKey(hex: string): void {
  keyHex = hex;
}

export function initDatabase(): void {
  db.execSync(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY NOT NULL,
      statement_id TEXT,
      date TEXT NOT NULL,
      time TEXT,
      amount INTEGER NOT NULL,
      type TEXT NOT NULL,
      category TEXT NOT NULL,
      subcategory TEXT NOT NULL,
      merchant TEXT NOT NULL,
      account TEXT,
      method TEXT,
      reference TEXT,
      fingerprint TEXT NOT NULL,
      source TEXT NOT NULL,
      confidence REAL NOT NULL DEFAULT 1,
      description_enc TEXT NOT NULL,
      notes_enc TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_txn_date ON transactions(date DESC);

    CREATE TABLE IF NOT EXISTS budgets (
      id TEXT PRIMARY KEY NOT NULL,
      category TEXT NOT NULL UNIQUE,
      limit_paise INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS corrections (
      merchant_key TEXT PRIMARY KEY NOT NULL,
      category TEXT NOT NULL,
      subcategory TEXT NOT NULL,
      hits INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS statements (
      id TEXT PRIMARY KEY NOT NULL,
      filename TEXT NOT NULL,
      name TEXT,
      description TEXT,
      format TEXT NOT NULL,
      account TEXT,
      imported INTEGER NOT NULL,
      duplicates INTEGER NOT NULL,
      skipped INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT,
      period_from TEXT,
      period_to TEXT,
      group_id TEXT,
      file_path TEXT,
      file_size INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_txn_statement ON transactions(statement_id);

    CREATE TABLE IF NOT EXISTS groups (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      parent_id TEXT,
      color TEXT NOT NULL DEFAULT '#71717A',
      icon TEXT NOT NULL DEFAULT 'folder',
      description TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS labels (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '#71717A',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS statement_labels (
      statement_id TEXT NOT NULL,
      label_id TEXT NOT NULL,
      PRIMARY KEY (statement_id, label_id)
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT NOT NULL
    );
  `);

  // Additive migrations for databases created by earlier versions.
  ensureColumn('statements', 'name', 'name TEXT');
  ensureColumn('statements', 'description', 'description TEXT');
  ensureColumn('statements', 'updated_at', 'updated_at TEXT');
  ensureColumn('statements', 'period_from', 'period_from TEXT');
  ensureColumn('statements', 'period_to', 'period_to TEXT');
  ensureColumn('statements', 'group_id', 'group_id TEXT');
  ensureColumn('statements', 'file_path', 'file_path TEXT');
  ensureColumn('statements', 'file_size', 'file_size INTEGER NOT NULL DEFAULT 0');
  db.execSync("UPDATE statements SET name = filename WHERE name IS NULL");
  db.execSync("UPDATE statements SET updated_at = created_at WHERE updated_at IS NULL");
}

function ensureColumn(table: string, column: string, ddl: string): void {
  const columns = db.getAllSync<{ name: string }>(`PRAGMA table_info(${table})`);
  if (!columns.some((entry) => entry.name === column)) {
    db.execSync(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
  }
}

interface TxnRow {
  id: string;
  statement_id: string | null;
  date: string;
  time: string | null;
  amount: number;
  type: string;
  category: string;
  subcategory: string;
  merchant: string;
  account: string | null;
  method: string | null;
  reference: string | null;
  fingerprint: string;
  source: string;
  confidence: number;
  description_enc: string;
  notes_enc: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

function toTransaction(row: TxnRow): Transaction {
  const description = decryptText(keyHex, row.description_enc);
  return {
    id: row.id,
    date: row.date,
    time: row.time,
    description,
    normalized: normalizeDescription(description),
    amount: row.amount,
    type: row.type as Transaction['type'],
    category: row.category,
    subcategory: row.subcategory,
    merchant: row.merchant,
    account: row.account,
    method: row.method,
    reference: row.reference,
    fingerprint: row.fingerprint,
    source: row.source as Transaction['source'],
    confidence: row.confidence,
    notes: row.notes_enc ? decryptText(keyHex, row.notes_enc) : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    statementId: row.statement_id,
  };
}

export function readTransactions(): Transaction[] {
  const rows = db.getAllSync<TxnRow>(
    'SELECT * FROM transactions WHERE deleted_at IS NULL ORDER BY date DESC, id ASC',
  );
  return rows.map(toTransaction);
}

export function insertTransactions(rows: Transaction[], statementId: string | null = null): void {
  db.withTransactionSync(() => {
    for (const txn of rows) {
      db.runSync(
        `INSERT OR REPLACE INTO transactions (
          id, statement_id, date, time, amount, type, category, subcategory, merchant, account,
          method, reference, fingerprint, source, confidence, description_enc,
          notes_enc, created_at, updated_at, deleted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
        [
          txn.id,
          statementId,
          txn.date,
          txn.time ?? null,
          Math.round(txn.amount),
          txn.type,
          txn.category,
          txn.subcategory,
          txn.merchant,
          txn.account ?? null,
          txn.method ?? null,
          txn.reference ?? null,
          txn.fingerprint,
          txn.source,
          txn.confidence,
          encryptText(keyHex, txn.description) ?? '',
          encryptText(keyHex, txn.notes ?? null),
          txn.createdAt ?? new Date().toISOString(),
          txn.updatedAt ?? new Date().toISOString(),
        ],
      );
    }
  });
}

export function fingerprints(): Array<{ fingerprint: string; reference?: string | null }> {
  return db.getAllSync<{ fingerprint: string; reference: string | null }>(
    'SELECT fingerprint, reference FROM transactions WHERE deleted_at IS NULL',
  );
}

export function updateCategory(
  id: string,
  category: string,
  subcategory: string,
  updatedAt: string,
): void {
  db.runSync(
    "UPDATE transactions SET category = ?, subcategory = ?, source = 'manual', confidence = 1, updated_at = ? WHERE id = ?",
    [category, subcategory, updatedAt, id],
  );
}

export function softDeleteTransaction(id: string, updatedAt: string): void {
  db.runSync('UPDATE transactions SET deleted_at = ?, updated_at = ? WHERE id = ?', [updatedAt, updatedAt, id]);
}

export function readCorrections(): Array<{ merchant: string; category: string; subcategory: string }> {
  return db
    .getAllSync<{ merchant_key: string; category: string; subcategory: string }>(
      'SELECT merchant_key, category, subcategory FROM corrections',
    )
    .map((row) => ({ merchant: row.merchant_key, category: row.category, subcategory: row.subcategory }));
}

export function recordCorrection(
  merchant: string,
  category: string,
  subcategory: string,
  updatedAt: string,
): void {
  db.runSync(
    `INSERT INTO corrections (merchant_key, category, subcategory, hits, updated_at)
     VALUES (?, ?, ?, 1, ?)
     ON CONFLICT(merchant_key) DO UPDATE SET
       category = excluded.category,
       subcategory = excluded.subcategory,
       hits = corrections.hits + 1,
       updated_at = excluded.updated_at`,
    [merchant.toLowerCase(), category, subcategory, updatedAt],
  );
}

export function readBudgets(): Array<{ id: string; category: string; limit: number; createdAt: string }> {
  return db
    .getAllSync<{ id: string; category: string; limit_paise: number; created_at: string }>(
      'SELECT id, category, limit_paise, created_at FROM budgets WHERE deleted_at IS NULL ORDER BY created_at',
    )
    .map((row) => ({ id: row.id, category: row.category, limit: row.limit_paise, createdAt: row.created_at }));
}

export function upsertBudget(id: string, category: string, limit: number, now: string): void {
  db.runSync(
    `INSERT INTO budgets (id, category, limit_paise, created_at, updated_at, deleted_at)
     VALUES (?, ?, ?, ?, ?, NULL)
     ON CONFLICT(category) DO UPDATE SET
       limit_paise = excluded.limit_paise,
       updated_at = excluded.updated_at,
       deleted_at = NULL`,
    [id, category, Math.round(limit), now, now],
  );
}

export function deleteBudget(id: string, now: string): void {
  db.runSync('UPDATE budgets SET deleted_at = ?, updated_at = ? WHERE id = ?', [now, now, id]);
}

export interface StatementRecord {
  id: string;
  name: string;
  filename: string;
  description: string | null;
  format: string;
  account: string | null;
  imported: number;
  duplicates: number;
  skipped: number;
  createdAt: string;
  updatedAt: string;
  periodFrom: string | null;
  periodTo: string | null;
  groupId: string | null;
  filePath: string | null;
  fileSize: number;
  labelIds: string[];
  transactionCount: number;
  income: number;
  expense: number;
  net: number;
  firstDate: string | null;
  lastDate: string | null;
}

interface StatementRow {
  id: string;
  name: string | null;
  filename: string;
  description: string | null;
  format: string;
  account: string | null;
  imported: number;
  duplicates: number;
  skipped: number;
  created_at: string;
  updated_at: string | null;
  period_from: string | null;
  period_to: string | null;
  group_id: string | null;
  file_path: string | null;
  file_size: number | null;
  transaction_count: number;
  income: number;
  expense: number;
  first_date: string | null;
  last_date: string | null;
}

let labelsByStatementCache = new Map<string, string[]>();

function labelMap(): Map<string, string[]> {
  const rows = db.getAllSync<{ statement_id: string; label_id: string }>(
    'SELECT statement_id, label_id FROM statement_labels',
  );
  const map = new Map<string, string[]>();
  for (const row of rows) {
    map.set(row.statement_id, [...(map.get(row.statement_id) ?? []), row.label_id]);
  }
  return map;
}

export function readStatements(): StatementRecord[] {
  const labels = labelMap();
  labelsByStatementCache = labels;
  return db
    .getAllSync<StatementRow>(`
      SELECT s.*,
        (SELECT COUNT(*) FROM transactions t WHERE t.statement_id = s.id AND t.deleted_at IS NULL) AS transaction_count,
        (SELECT COALESCE(SUM(amount), 0) FROM transactions t WHERE t.statement_id = s.id AND t.deleted_at IS NULL AND t.type = 'income') AS income,
        (SELECT COALESCE(SUM(ABS(amount)), 0) FROM transactions t WHERE t.statement_id = s.id AND t.deleted_at IS NULL AND t.type = 'expense') AS expense,
        (SELECT MIN(date) FROM transactions t WHERE t.statement_id = s.id AND t.deleted_at IS NULL) AS first_date,
        (SELECT MAX(date) FROM transactions t WHERE t.statement_id = s.id AND t.deleted_at IS NULL) AS last_date
      FROM statements s ORDER BY s.created_at DESC
    `)
    .map((row) => ({
      id: row.id,
      name: row.name || row.filename,
      filename: row.filename,
      description: row.description,
      format: row.format,
      account: row.account,
      imported: row.imported,
      duplicates: row.duplicates,
      skipped: row.skipped,
      createdAt: row.created_at,
      updatedAt: row.updated_at ?? row.created_at,
      periodFrom: row.period_from,
      periodTo: row.period_to,
      groupId: row.group_id,
      filePath: row.file_path,
      fileSize: row.file_size ?? 0,
      labelIds: labels.get(row.id) ?? [],
      transactionCount: Number(row.transaction_count ?? 0),
      income: Number(row.income ?? 0),
      expense: Number(row.expense ?? 0),
      net: Number(row.income ?? 0) - Number(row.expense ?? 0),
      firstDate: row.first_date,
      lastDate: row.last_date,
    }));
}

export function insertStatement(record: {
  id: string;
  filename: string;
  name?: string;
  format: string;
  account: string | null;
  imported: number;
  duplicates: number;
  skipped: number;
  periodFrom?: string | null;
  periodTo?: string | null;
  groupId?: string | null;
  filePath?: string | null;
  fileSize?: number;
  labelIds?: string[];
}): void {
  const now = new Date().toISOString();
  db.runSync(
    `INSERT INTO statements (id, filename, name, format, account, imported, duplicates, skipped,
      created_at, updated_at, period_from, period_to, group_id, file_path, file_size)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      record.id,
      record.filename,
      record.name || record.filename.replace(/\.[^.]+$/, ''),
      record.format,
      record.account,
      record.imported,
      record.duplicates,
      record.skipped,
      now,
      now,
      record.periodFrom ?? null,
      record.periodTo ?? null,
      record.groupId ?? null,
      record.filePath ?? null,
      record.fileSize ?? 0,
    ],
  );
  for (const labelId of record.labelIds ?? []) {
    db.runSync(
      'INSERT OR IGNORE INTO statement_labels (statement_id, label_id) VALUES (?, ?)',
      [record.id, labelId],
    );
  }
}

export function updateStatementMeta(
  id: string,
  patch: { name?: string; description?: string | null; groupId?: string | null },
): void {
  const fields: string[] = [];
  const values: Array<string | null> = [];
  if (patch.name !== undefined) { fields.push('name = ?'); values.push(patch.name); }
  if (patch.description !== undefined) { fields.push('description = ?'); values.push(patch.description); }
  if (patch.groupId !== undefined) { fields.push('group_id = ?'); values.push(patch.groupId); }
  if (fields.length === 0) return;
  fields.push('updated_at = ?');
  values.push(new Date().toISOString());
  db.runSync(`UPDATE statements SET ${fields.join(', ')} WHERE id = ?`, [...values, id]);
}

export function setStatementLabels(statementId: string, labelIds: string[]): void {
  db.withTransactionSync(() => {
    db.runSync('DELETE FROM statement_labels WHERE statement_id = ?', [statementId]);
    for (const labelId of labelIds) {
      db.runSync(
        'INSERT OR IGNORE INTO statement_labels (statement_id, label_id) VALUES (?, ?)',
        [statementId, labelId],
      );
    }
  });
}

export function deleteStatements(ids: string[]): void {
  const now = new Date().toISOString();
  db.withTransactionSync(() => {
    for (const id of ids) {
      db.runSync('DELETE FROM statement_labels WHERE statement_id = ?', [id]);
      db.runSync('UPDATE transactions SET deleted_at = ?, updated_at = ? WHERE statement_id = ?', [now, now, id]);
      db.runSync('DELETE FROM statements WHERE id = ?', [id]);
    }
  });
}

export interface GroupRecord {
  id: string;
  name: string;
  parentId: string | null;
  color: string;
  icon: string;
  description: string | null;
  createdAt: string;
  count: number;
}

export function readGroups(): GroupRecord[] {
  const counts = new Map<string, number>();
  for (const row of db.getAllSync<{ group_id: string | null; c: number }>(
    'SELECT group_id, COUNT(*) AS c FROM statements GROUP BY group_id',
  )) {
    if (row.group_id) counts.set(row.group_id, Number(row.c));
  }
  return db
    .getAllSync<{
      id: string; name: string; parent_id: string | null; color: string; icon: string;
      description: string | null; created_at: string;
    }>('SELECT * FROM groups ORDER BY name COLLATE NOCASE')
    .map((row) => ({
      id: row.id,
      name: row.name,
      parentId: row.parent_id,
      color: row.color,
      icon: row.icon,
      description: row.description,
      createdAt: row.created_at,
      count: counts.get(row.id) ?? 0,
    }));
}

export function insertGroup(record: {
  id: string;
  name: string;
  parentId: string | null;
  color: string;
  icon: string;
  description: string | null;
}): void {
  db.runSync(
    'INSERT INTO groups (id, name, parent_id, color, icon, description, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [record.id, record.name, record.parentId, record.color, record.icon, record.description, new Date().toISOString()],
  );
}

export function updateGroupRow(
  id: string,
  patch: { name?: string; parentId?: string | null; color?: string; icon?: string; description?: string | null },
): void {
  const fields: string[] = [];
  const values: Array<string | null> = [];
  if (patch.name !== undefined) { fields.push('name = ?'); values.push(patch.name); }
  if (patch.parentId !== undefined) { fields.push('parent_id = ?'); values.push(patch.parentId); }
  if (patch.color !== undefined) { fields.push('color = ?'); values.push(patch.color); }
  if (patch.icon !== undefined) { fields.push('icon = ?'); values.push(patch.icon); }
  if (patch.description !== undefined) { fields.push('description = ?'); values.push(patch.description); }
  if (fields.length === 0) return;
  db.runSync(`UPDATE groups SET ${fields.join(', ')} WHERE id = ?`, [...values, id]);
}

export function deleteGroupRow(id: string): void {
  db.withTransactionSync(() => {
    const row = db.getFirstSync<{ parent_id: string | null }>('SELECT parent_id FROM groups WHERE id = ?', [id]);
    db.runSync('UPDATE groups SET parent_id = ? WHERE parent_id = ?', [row?.parent_id ?? null, id]);
    db.runSync('UPDATE statements SET group_id = NULL WHERE group_id = ?', [id]);
    db.runSync('DELETE FROM groups WHERE id = ?', [id]);
  });
}

export interface LabelRecord {
  id: string;
  name: string;
  color: string;
  createdAt: string;
  count: number;
}

export function readLabels(): LabelRecord[] {
  const counts = new Map<string, number>();
  for (const row of db.getAllSync<{ label_id: string; c: number }>(
    'SELECT label_id, COUNT(*) AS c FROM statement_labels GROUP BY label_id',
  )) {
    counts.set(row.label_id, Number(row.c));
  }
  return db
    .getAllSync<{ id: string; name: string; color: string; created_at: string }>(
      'SELECT * FROM labels ORDER BY name COLLATE NOCASE',
    )
    .map((row) => ({
      id: row.id,
      name: row.name,
      color: row.color,
      createdAt: row.created_at,
      count: counts.get(row.id) ?? 0,
    }));
}

export function insertLabel(record: { id: string; name: string; color: string }): void {
  db.runSync('INSERT INTO labels (id, name, color, created_at) VALUES (?, ?, ?, ?)', [
    record.id, record.name, record.color, new Date().toISOString(),
  ]);
}

export function updateLabelRow(id: string, patch: { name?: string; color?: string }): void {
  const fields: string[] = [];
  const values: string[] = [];
  if (patch.name !== undefined) { fields.push('name = ?'); values.push(patch.name); }
  if (patch.color !== undefined) { fields.push('color = ?'); values.push(patch.color); }
  if (fields.length === 0) return;
  db.runSync(`UPDATE labels SET ${fields.join(', ')} WHERE id = ?`, [...values, id]);
}

export function deleteLabelRow(id: string): void {
  db.withTransactionSync(() => {
    db.runSync('DELETE FROM statement_labels WHERE label_id = ?', [id]);
    db.runSync('DELETE FROM labels WHERE id = ?', [id]);
  });
}

export function readStatementTransactions(statementIds: string[]): Transaction[] {
  if (statementIds.length === 0) return [];
  const placeholders = statementIds.map(() => '?').join(',');
  const rows = db.getAllSync<TxnRow>(
    `SELECT * FROM transactions WHERE deleted_at IS NULL AND statement_id IN (${placeholders})`,
    statementIds,
  );
  return rows.map(toTransaction);
}

export { labelsByStatementCache };

export function deleteStatementEverywhere(id: string, now: string): void {
  db.withTransactionSync(() => {
    db.runSync('DELETE FROM statements WHERE id = ?', [id]);
    db.runSync('UPDATE transactions SET deleted_at = ?, updated_at = ? WHERE statement_id = ?', [now, now, id]);
  });
}

export function getSetting(key: string): string | null {
  const row = db.getFirstSync<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key]);
  return row?.value ?? null;
}

export function setSetting(key: string, value: string): void {
  db.runSync(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [key, value],
  );
}

export function wipeEverything(): void {
  db.withTransactionSync(() => {
    for (const table of [
      'statement_labels', 'transactions', 'budgets', 'corrections', 'statements', 'groups', 'labels',
    ]) {
      db.runSync(`DELETE FROM ${table}`);
    }
  });
}

export function allTransactionRowsForBackup(): Array<Record<string, unknown>> {
  return readTransactions().map((txn) => ({ ...txn }));
}
