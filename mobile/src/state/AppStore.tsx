import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { Transaction } from '@gpay-analyser/engine';
import {
  deleteBudget,
  deleteGroupRow,
  deleteLabelRow,
  deleteStatements,
  fingerprints,
  getSetting,
  initDatabase,
  insertGroup,
  insertLabel,
  insertStatement,
  insertTransactions,
  readBudgets,
  readGroups,
  readLabels,
  readStatements,
  readTransactions,
  recordCorrection,
  setFieldKey,
  setSetting,
  setStatementLabels,
  softDeleteTransaction,
  updateCategory,
  updateGroupRow,
  updateLabelRow,
  updateStatementMeta,
  upsertBudget,
  wipeEverything,
  type GroupRecord,
  type LabelRecord,
  type StatementRecord,
} from '../lib/db';
import { generateKeyHex, toHex } from '../lib/crypto';
import { prepareImport, pickDocument, type PreparedImport } from '../lib/importers';
import * as syncApi from '../lib/sync';
import { darkPalette, lightPalette, type Palette } from '../theme';

const KEY_NAME = 'gpay.analyser.fieldKey';
const SYNC_URL_KEY = 'sync.url';
const SYNC_TOKEN_KEY = 'sync.token';
const SYNC_SINCE_KEY = 'sync.since';
const THEME_KEY = 'ui.theme';

export interface Notice {
  id: string;
  tone: 'success' | 'error' | 'info';
  message: string;
}

interface AppStoreValue {
  ready: boolean;
  palette: Palette;
  toggleTheme: () => void;
  transactions: Transaction[];
  budgets: Array<{ id: string; category: string; limit: number; createdAt: string }>;
  statements: StatementRecord[];
  groups: GroupRecord[];
  labels: LabelRecord[];
  selectedStatementIds: string[];
  toggleStatement: (id: string) => void;
  setSelectedStatementIds: (ids: string[]) => void;
  clearSelection: () => void;
  updateStatement: (
    id: string,
    patch: { name?: string; description?: string | null; groupId?: string | null },
    labelIds?: string[],
  ) => void;
  removeStatements: (ids: string[]) => void;
  createGroup: (input: { name: string; parentId?: string | null; color?: string; icon?: string; description?: string | null }) => void;
  editGroup: (id: string, patch: { name?: string; parentId?: string | null; color?: string; icon?: string; description?: string | null }) => void;
  removeGroup: (id: string) => void;
  createLabel: (input: { name: string; color?: string }) => void;
  editLabel: (id: string, patch: { name?: string; color?: string }) => void;
  removeLabel: (id: string) => void;
  notice: Notice | null;
  notify: (message: string, tone?: Notice['tone']) => void;
  clearNotice: () => void;
  refresh: () => void;
  pickAndPrepare: (account?: string) => Promise<PreparedImport | null>;
  commitImport: (
    prepared: PreparedImport,
    options?: { name?: string; groupId?: string | null; labelIds?: string[] },
  ) => Promise<void>;
  setCategory: (id: string, category: string, subcategory: string, applyToMerchant: boolean) => void;
  setCategoryMany: (ids: string[], category: string, subcategory: string) => void;
  removeTransaction: (id: string) => void;
  removeTransactions: (ids: string[]) => void;
  saveBudget: (category: string, limitPaise: number) => void;
  removeBudget: (id: string) => void;
  removeStatement: (id: string) => void;
  exportBackup: () => Promise<void>;
  eraseAll: () => void;
  syncUrl: string;
  syncConnected: boolean;
  lastSyncAt: string | null;
  connectSync: (url: string, email: string, password: string, mode: 'login' | 'register') => Promise<void>;
  disconnectSync: () => void;
  syncNow: () => Promise<void>;
}

const Ctx = createContext<AppStoreValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [palette, setPalette] = useState<Palette>(darkPalette);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [budgets, setBudgets] = useState<AppStoreValue['budgets']>([]);
  const [statements, setStatements] = useState<StatementRecord[]>([]);
  const [groups, setGroups] = useState<GroupRecord[]>([]);
  const [labels, setLabels] = useState<LabelRecord[]>([]);
  const [selectedStatementIds, setSelected] = useState<string[]>([]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [syncUrl, setSyncUrl] = useState('');
  const [syncToken, setSyncToken] = useState<string | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);

  const notify = useCallback((message: string, tone: Notice['tone'] = 'info') => {
    setNotice({ id: Math.random().toString(36).slice(2), tone, message });
  }, []);

  const refresh = useCallback(() => {
    const nextStatements = readStatements();
    setTransactions(readTransactions());
    setBudgets(readBudgets());
    setStatements(nextStatements);
    setGroups(readGroups());
    setLabels(readLabels());
    const alive = new Set(nextStatements.map((statement) => statement.id));
    setSelected((current) => current.filter((id) => alive.has(id)));
  }, []);

  useEffect(() => {
    (async () => {
      try {
        let keyHex = await SecureStore.getItemAsync(KEY_NAME);
        if (!keyHex) {
          keyHex = toHex(Crypto.getRandomBytes(32)) || generateKeyHex();
          await SecureStore.setItemAsync(KEY_NAME, keyHex);
        }
        setFieldKey(keyHex);
        initDatabase();

        const storedTheme = getSetting(THEME_KEY);
        setPalette(storedTheme === 'light' ? lightPalette : darkPalette);

        setSyncUrl(getSetting(SYNC_URL_KEY) ?? '');
        setSyncToken(await SecureStore.getItemAsync(SYNC_TOKEN_KEY));
        setLastSyncAt(getSetting(SYNC_SINCE_KEY));

        refresh();
        setReady(true);
      } catch (error) {
        notify(error instanceof Error ? error.message : 'Could not open the local database', 'error');
        setReady(true);
      }
    })();
  }, [notify, refresh]);

  const toggleTheme = useCallback(() => {
    setPalette((current) => {
      const next = current.mode === 'dark' ? lightPalette : darkPalette;
      setSetting(THEME_KEY, next.mode);
      return next;
    });
  }, []);

  const pickAndPrepare = useCallback(
    async (account?: string) => {
      const file = await pickDocument();
      if (!file) return null;
      const prepared = await prepareImport(file, account);
      if (prepared.batch.transactions.length === 0) {
        notify(
          prepared.parsed.issues[0]?.message ??
            'No transactions found. Scanned PDFs need OCR — import them on the desktop app.',
          'error',
        );
      }
      return prepared;
    },
    [notify],
  );

  const commitImport = useCallback(
    async (
      prepared: PreparedImport,
      options: { name?: string; groupId?: string | null; labelIds?: string[] } = {},
    ) => {
      const statementId = `stmt_${Date.now().toString(36)}`;
      insertTransactions(prepared.batch.transactions, statementId);

      // Preserve the original file beside the database (app-private storage).
      let filePath: string | null = null;
      let fileSize = 0;
      try {
        const directory = `${FileSystem.documentDirectory}statements/`;
        await FileSystem.makeDirectoryAsync(directory, { intermediates: true }).catch(() => undefined);
        const extension = prepared.file.name.match(/\.[^.]+$/)?.[0] ?? '';
        filePath = `${directory}${statementId}${extension}`;
        await FileSystem.copyAsync({ from: prepared.file.uri, to: filePath });
        fileSize = prepared.file.size ?? 0;
      } catch {
        filePath = null;
      }

      insertStatement({
        id: statementId,
        filename: prepared.file.name,
        name: options.name,
        format: prepared.format,
        account: prepared.parsed.meta.account ?? null,
        imported: prepared.batch.transactions.length,
        duplicates: prepared.batch.duplicates.length,
        skipped: prepared.parsed.issues.length,
        periodFrom: prepared.parsed.meta.periodFrom ?? null,
        periodTo: prepared.parsed.meta.periodTo ?? null,
        groupId: options.groupId ?? null,
        labelIds: options.labelIds ?? [],
        filePath,
        fileSize,
      });
      refresh();
      notify(
        `${prepared.batch.transactions.length} transactions imported${
          prepared.batch.duplicates.length ? `, ${prepared.batch.duplicates.length} duplicate(s) skipped` : ''
        }`,
        'success',
      );
    },
    [notify, refresh],
  );

  const updateStatement = useCallback(
    (id: string, patch: { name?: string; description?: string | null; groupId?: string | null }, labelIds?: string[]) => {
      updateStatementMeta(id, patch);
      if (labelIds) setStatementLabels(id, labelIds);
      refresh();
      notify('Statement updated', 'success');
    },
    [notify, refresh],
  );

  const removeStatements = useCallback(
    (ids: string[]) => {
      deleteStatements(ids);
      setSelected([]);
      refresh();
      notify(`${ids.length} statement(s) removed`, 'success');
    },
    [notify, refresh],
  );

  const createGroup = useCallback(
    (input: { name: string; parentId?: string | null; color?: string; icon?: string; description?: string | null }) => {
      insertGroup({
        id: `grp_${Date.now().toString(36)}`,
        name: input.name,
        parentId: input.parentId ?? null,
        color: input.color ?? '#71717A',
        icon: input.icon ?? 'folder',
        description: input.description ?? null,
      });
      refresh();
      notify('Group created', 'success');
    },
    [notify, refresh],
  );

  const editGroup = useCallback(
    (id: string, patch: { name?: string; parentId?: string | null; color?: string; icon?: string; description?: string | null }) => {
      updateGroupRow(id, patch);
      refresh();
      notify('Group updated', 'success');
    },
    [notify, refresh],
  );

  const removeGroup = useCallback(
    (id: string) => {
      deleteGroupRow(id);
      refresh();
      notify('Group removed — statements kept', 'success');
    },
    [notify, refresh],
  );

  const createLabel = useCallback(
    (input: { name: string; color?: string }) => {
      insertLabel({ id: `lbl_${Date.now().toString(36)}`, name: input.name, color: input.color ?? '#71717A' });
      refresh();
      notify('Label created', 'success');
    },
    [notify, refresh],
  );

  const editLabel = useCallback(
    (id: string, patch: { name?: string; color?: string }) => {
      updateLabelRow(id, patch);
      refresh();
      notify('Label updated', 'success');
    },
    [notify, refresh],
  );

  const removeLabel = useCallback(
    (id: string) => {
      deleteLabelRow(id);
      refresh();
      notify('Label deleted — statements kept', 'success');
    },
    [notify, refresh],
  );

  const setCategory = useCallback(
    (id: string, category: string, subcategory: string, applyToMerchant: boolean) => {
      const now = new Date().toISOString();
      updateCategory(id, category, subcategory, now);
      const txn = transactions.find((t) => t.id === id);
      if (applyToMerchant && txn) recordCorrection(txn.merchant, category, subcategory, now);
      refresh();
      notify('Category updated', 'success');
    },
    [notify, refresh, transactions],
  );

  const setCategoryMany = useCallback(
    (ids: string[], category: string, subcategory: string) => {
      const now = new Date().toISOString();
      for (const id of ids) updateCategory(id, category, subcategory, now);
      refresh();
      notify(`Category updated for ${ids.length} transaction${ids.length === 1 ? '' : 's'}`, 'success');
    },
    [notify, refresh],
  );

  const removeTransaction = useCallback(
    (id: string) => {
      softDeleteTransaction(id, new Date().toISOString());
      refresh();
      notify('Transaction deleted', 'success');
    },
    [notify, refresh],
  );

  const removeTransactions = useCallback(
    (ids: string[]) => {
      const now = new Date().toISOString();
      for (const id of ids) softDeleteTransaction(id, now);
      refresh();
      notify(`${ids.length} transaction${ids.length === 1 ? '' : 's'} deleted`, 'success');
    },
    [notify, refresh],
  );

  const saveBudget = useCallback(
    (category: string, limitPaise: number) => {
      const now = new Date().toISOString();
      upsertBudget(`budget_${category}`, category, limitPaise, now);
      refresh();
      notify('Budget saved', 'success');
    },
    [notify, refresh],
  );

  const removeBudget = useCallback(
    (id: string) => {
      deleteBudget(id, new Date().toISOString());
      refresh();
      notify('Budget removed', 'success');
    },
    [notify, refresh],
  );

  const removeStatement = useCallback(
    (id: string) => {
      deleteStatements([id]);
      setSelected((current) => current.filter((value) => value !== id));
      refresh();
      notify('Statement removed', 'success');
    },
    [notify, refresh],
  );

  const exportBackup = useCallback(async () => {
    const payload = {
      version: 1,
      app: 'GPay Analyser',
      exportedAt: new Date().toISOString(),
      source: 'android',
      transactions,
      budgets,
    };
    const path = `${FileSystem.cacheDirectory}gpay-analyser-backup.json`;
    await FileSystem.writeAsStringAsync(path, JSON.stringify(payload, null, 2));
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(path, {
        mimeType: 'application/json',
        dialogTitle: 'Save your GPay Analyser backup',
      });
    }
    notify('Backup ready to share', 'success');
  }, [budgets, notify, transactions]);

  const eraseAll = useCallback(() => {
    wipeEverything();
    refresh();
    notify('All financial data erased from this device', 'success');
  }, [notify, refresh]);

  const connectSync = useCallback(
    async (url: string, email: string, password: string, mode: 'login' | 'register') => {
      const trimmed = url.trim().replace(/\/$/, '');
      if (!/^https?:\/\//.test(trimmed)) {
        throw new Error('Enter the full server URL, for example http://192.168.1.5:8765');
      }
      const config = { url: trimmed, token: null, lastSyncAt: null };
      const result = mode === 'login'
        ? await syncApi.login(config, email, password)
        : await syncApi.register(config, email, password);

      await SecureStore.setItemAsync(SYNC_TOKEN_KEY, result.token);
      setSetting(SYNC_URL_KEY, trimmed);
      setSyncToken(result.token);
      setSyncUrl(trimmed);
      notify('Connected to your sync server', 'success');
    },
    [notify],
  );

  const disconnectSync = useCallback(() => {
    setSyncToken(null);
    setSyncUrl('');
    setSetting(SYNC_URL_KEY, '');
    void SecureStore.deleteItemAsync(SYNC_TOKEN_KEY);
    notify('Sync disconnected. Data stays on this device.', 'info');
  }, [notify]);

  const syncNow = useCallback(async () => {
    if (!syncUrl || !syncToken) throw new Error('Connect to a sync server first.');
    const config = { url: syncUrl, token: syncToken, lastSyncAt };
    const pushed = await syncApi.push(config, transactions, budgets);
    const cursor = getSetting(SYNC_SINCE_KEY);
    const pulled = await syncApi.pull(config, cursor);

    const incoming = pulled.transactions
      .filter((row) => !row.deletedAt)
      .map((row) => ({
        id: String(row.id),
        date: String(row.date),
        time: (row.time as string | null) ?? null,
        description: String(row.description ?? ''),
        amount: Number(row.amount),
        type: (row.type as Transaction['type']) ?? 'expense',
        category: String(row.category ?? 'uncategorised'),
        subcategory: String(row.subcategory ?? 'Needs Review'),
        merchant: String(row.merchant ?? 'Unknown'),
        account: (row.account as string | null) ?? null,
        method: (row.method as string | null) ?? null,
        reference: (row.reference as string | null) ?? null,
        fingerprint: String(row.fingerprint ?? ''),
        source: (row.source as Transaction['source']) ?? 'rule',
        confidence: Number(row.confidence ?? 1),
        notes: (row.notes as string | null) ?? null,
        createdAt: (row.createdAt as string | null) ?? null,
        updatedAt: (row.updatedAt as string | null) ?? null,
        statementId: null,
      })) as Transaction[];

    if (incoming.length > 0) insertTransactions(incoming);

    const now = new Date().toISOString();
    for (const budget of pulled.budgets) {
      upsertBudget(budget.id, budget.category, budget.limit, now);
    }

    setSetting(SYNC_SINCE_KEY, pulled.serverTime);
    setLastSyncAt(pulled.serverTime);
    refresh();
    notify(`Synced: sent ${pushed.applied}, received ${incoming.length}`, 'success');
  }, [budgets, lastSyncAt, notify, refresh, syncToken, syncUrl, transactions]);

  const value = useMemo<AppStoreValue>(
    () => ({
      ready,
      palette,
      toggleTheme,
      transactions,
      budgets,
      statements,
      groups,
      labels,
      selectedStatementIds,
      toggleStatement: (id) =>
        setSelected((current) =>
          current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
        ),
      setSelectedStatementIds: (ids) => setSelected([...new Set(ids)]),
      clearSelection: () => setSelected([]),
      updateStatement,
      removeStatements,
      createGroup,
      editGroup,
      removeGroup,
      createLabel,
      editLabel,
      removeLabel,
      notice,
      notify,
      clearNotice: () => setNotice(null),
      refresh,
      pickAndPrepare,
      commitImport,
      setCategory,
      setCategoryMany,
      removeTransaction,
      removeTransactions,
      saveBudget,
      removeBudget,
      removeStatement,
      exportBackup,
      eraseAll,
      syncUrl,
      syncConnected: Boolean(syncToken),
      lastSyncAt,
      connectSync,
      disconnectSync,
      syncNow,
    }),
    [
      ready, palette, toggleTheme, transactions, budgets, statements, groups, labels,
      selectedStatementIds, notice, notify, refresh, pickAndPrepare, commitImport,
      setCategory, setCategoryMany, removeTransaction, removeTransactions,
      saveBudget, removeBudget, removeStatement,
      updateStatement, removeStatements, createGroup, editGroup, removeGroup,
      createLabel, editLabel, removeLabel, exportBackup, eraseAll, syncUrl, syncToken,
      lastSyncAt, connectSync, disconnectSync, syncNow,
    ],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppStoreValue {
  const context = useContext(Ctx);
  if (!context) throw new Error('useApp must be used inside AppProvider');
  return context;
}

export { fingerprints };
