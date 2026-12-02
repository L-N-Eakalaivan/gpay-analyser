import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { ApiError, api } from '../lib/api';
import {
  applyTheme,
  readThemeMode,
  resolveTheme,
  storeThemeMode,
  watchSystemTheme,
  type ResolvedTheme,
  type ThemeMode,
} from '../lib/theme';
import type {
  ApiBudget,
  ApiTransaction,
  CustomCategory,
  Group,
  ImportResponse,
  Label,
  StatementSummary,
} from '../lib/types';

export type AppStatus = 'booting' | 'ready' | 'offline';

export interface Toast {
  id: string;
  tone: 'info' | 'success' | 'error';
  message: string;
}

interface Facets {
  categories: Array<{ value: string; count: number }>;
  merchants: Array<{ value: string; count: number }>;
  accounts: Array<{ value: string; count: number }>;
  subcategories: Array<{ value: string; count: number }>;
  minDate: string | null;
  maxDate: string | null;
  amountRange: { min: number; max: number };
}

export interface ImportOutcome {
  imported: number;
  duplicates: number;
  skipped: number;
  /** Parser notes from the last response, so a failed import can explain itself. */
  issues: string[];
  failed: Array<{ filename: string; message: string }>;
}

interface AppStoreValue {
  status: AppStatus;
  errorMessage: string | null;
  transactions: ApiTransaction[];
  budgets: ApiBudget[];
  statements: StatementSummary[];
  groups: Group[];
  labels: Label[];
  customCategories: CustomCategory[];
  ungrouped: number;
  facets: Facets | null;
  recurringMerchants: string[];
  /** Resolved appearance actually painted on screen. */
  theme: ResolvedTheme;
  /** What the user picked — `system` follows the OS. */
  themeMode: ThemeMode;
  toasts: Toast[];
  loading: boolean;
  /** Statement-library selection, shared by Analytics and Comparisons. */
  selectedStatementIds: string[];
  detailStatementId: string | null;
  /** Set by Groups/Labels so the library opens pre-filtered. */
  libraryGroupId: string | null;
  libraryLabelId: string | null;
  connect: () => Promise<void>;
  refresh: () => Promise<void>;
  setThemeMode: (mode: ThemeMode) => void;
  notify: (message: string, tone?: Toast['tone']) => void;
  dismissToast: (id: string) => void;
  changeCategory: (
    id: string,
    category: string,
    subcategory: string,
    applyToMerchant?: boolean,
  ) => Promise<void>;
  removeTransaction: (id: string) => Promise<void>;
  bulkCategorize: (ids: string[], category: string, subcategory: string) => Promise<number>;
  bulkRemoveTransactions: (ids: string[]) => Promise<number>;
  bulkRenameStatements: (ids: string[], baseName: string) => Promise<number>;
  uploadStatement: (file: File, account?: string) => Promise<ImportResponse>;
  importFiles: (
    files: File[],
    options?: { account?: string; groupId?: string | null; labelIds?: string[] },
  ) => Promise<ImportOutcome>;
  removeStatement: (id: string) => Promise<void>;
  updateStatement: (
    id: string,
    patch: { name?: string; description?: string | null; groupId?: string | null; labelIds?: string[] },
  ) => Promise<StatementSummary>;
  bulkStatements: (payload: {
    ids: string[];
    action: 'delete' | 'move' | 'label' | 'unlabel';
    groupId?: string | null;
    labelId?: string | null;
  }) => Promise<void>;
  upsertBudget: (category: string, limit: number) => Promise<void>;
  removeBudget: (id: string) => Promise<void>;
  recategorizeAll: () => Promise<void>;
  toggleStatement: (id: string) => void;
  setSelectedStatementIds: (ids: string[]) => void;
  clearSelection: () => void;
  openStatement: (id: string) => void;
  closeStatement: () => void;
  setLibraryFilter: (filter: { groupId?: string | null; labelId?: string | null }) => void;
  createGroup: (payload: Partial<Group> & { name: string }) => Promise<Group>;
  updateGroup: (id: string, payload: Partial<Group>) => Promise<Group>;
  deleteGroup: (id: string) => Promise<void>;
  createLabel: (payload: { name: string; color?: string }) => Promise<Label>;
  updateLabel: (id: string, payload: { name?: string; color?: string }) => Promise<Label>;
  deleteLabel: (id: string) => Promise<void>;
  createCustomCategory: (name: string, transactionIds: string[]) => Promise<CustomCategory>;
  renameCustomCategory: (id: string, name: string) => Promise<void>;
  deleteCustomCategory: (id: string) => Promise<void>;
  setCustomCategoryAdjustment: (
    categoryId: string,
    transactionId: string,
    adjustment: number,
  ) => Promise<void>;
  removeCustomCategoryItem: (categoryId: string, transactionId: string) => Promise<void>;
}

const AppStoreContext = createContext<AppStoreValue | null>(null);

const SELECTION_KEY = 'gpay-analyser.selection';

function storedSelection(): string[] {
  try {
    const raw = localStorage.getItem(SELECTION_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AppStatus>('booting');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [transactions, setTransactions] = useState<ApiTransaction[]>([]);
  const [budgets, setBudgets] = useState<ApiBudget[]>([]);
  const [statements, setStatements] = useState<StatementSummary[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [labels, setLabels] = useState<Label[]>([]);
  const [customCategories, setCustomCategories] = useState<CustomCategory[]>([]);
  const [ungrouped, setUngrouped] = useState(0);
  const [facets, setFacets] = useState<Facets | null>(null);
  const [recurringMerchants, setRecurringMerchants] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [selectedStatementIds, setSelectedState] = useState<string[]>(storedSelection);
  const [detailStatementId, setDetailStatementId] = useState<string | null>(null);
  const [libraryGroupId, setLibraryGroupId] = useState<string | null>(null);
  const [libraryLabelId, setLibraryLabelId] = useState<string | null>(null);
  const [themeMode, setThemeModeState] = useState<ThemeMode>(readThemeMode);
  const [theme, setThemeState] = useState<ResolvedTheme>(() => resolveTheme(readThemeMode()));
  const bootedRef = useRef(false);

  useEffect(() => {
    storeThemeMode(themeMode);
    setThemeState(applyTheme(themeMode));
    if (themeMode !== 'system') return;
    return watchSystemTheme((resolved) => setThemeState(applyTheme(resolved)));
  }, [themeMode]);

  useEffect(() => {
    localStorage.setItem(SELECTION_KEY, JSON.stringify(selectedStatementIds));
  }, [selectedStatementIds]);

  const notify = useCallback((message: string, tone: Toast['tone'] = 'info') => {
    const id = Math.random().toString(36).slice(2);
    setToasts((current) => [...current, { id, tone, message }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((t) => t.id !== id));
    }, 5200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((current) => current.filter((t) => t.id !== id));
  }, []);

  const describe = useCallback((error: unknown): string => {
    if (error instanceof ApiError) return error.message;
    if (error instanceof Error) return error.message;
    return 'Something went wrong.';
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const listing = await api.transactions({ limit: 10000, sort: 'date', direction: 'desc' });
      setTransactions(listing.items);
      setFacets(listing.facets);
      setRecurringMerchants(listing.recurringMerchants);

      const [budgetBody, library, customBody] = await Promise.all([
        api.budgets(),
        api.statements(),
        api.customCategories(),
      ]);
      setBudgets(budgetBody.budgets);
      setStatements(library.items);
      setGroups(library.groups);
      setLabels(library.labels);
      setCustomCategories(customBody.categories);
      setUngrouped(library.items.filter((s) => !s.groupId).length);

      // Drop selections whose statement no longer exists.
      const alive = new Set(library.items.map((s) => s.id));
      setSelectedState((current) => current.filter((id) => alive.has(id)));

      setStatus('ready');
      setErrorMessage(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const connect = useCallback(async () => {
    setStatus('booting');
    setErrorMessage(null);
    try {
      await api.connect();
      await loadAll();
    } catch (error) {
      setStatus('offline');
      setErrorMessage(describe(error));
    }
  }, [describe, loadAll]);

  // The packaged build launches its bundled service itself, and a one-file
  // Python sidecar needs a few seconds before it accepts connections. Retry
  // quietly while it boots instead of flashing the offline screen at the first
  // refused fetch; only a genuinely dead service reaches "offline".
  useEffect(() => {
    if (bootedRef.current) return;
    bootedRef.current = true;
    let cancelled = false;
    const boot = async () => {
      for (let attempt = 0; attempt < 20 && !cancelled; attempt += 1) {
        if (attempt > 0) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
        }
        if (cancelled) return;
        try {
          await api.connect();
          await loadAll();
          if (cancelled) return;
          setStatus('ready');
          setErrorMessage(null);
          return;
        } catch (error) {
          if (attempt === 19 && !cancelled) {
            setStatus('offline');
            setErrorMessage(describe(error));
          }
        }
      }
    };
    void boot();
    return () => {
      cancelled = true;
    };
  }, [describe, loadAll]);

  const refresh = useCallback(async () => {
    try {
      await loadAll();
    } catch (error) {
      notify(describe(error), 'error');
    }
  }, [describe, loadAll, notify]);

  const refreshLibrary = useCallback(async () => {
    const library = await api.statements();
    setStatements(library.items);
    setGroups(library.groups);
    setLabels(library.labels);
    setUngrouped(library.items.filter((s) => !s.groupId).length);
    return library;
  }, []);

  const refreshCustomCategories = useCallback(async () => {
    const body = await api.customCategories();
    setCustomCategories(body.categories);
    return body.categories;
  }, []);

  const changeCategory = useCallback(
    async (id: string, category: string, subcategory: string, applyToMerchant = true) => {
      await api.updateCategory(id, category, subcategory, applyToMerchant);
      await refresh();
      notify('Category updated', 'success');
    },
    [notify, refresh],
  );

  const removeTransaction = useCallback(
    async (id: string) => {
      await api.deleteTransaction(id);
      await refresh();
      notify('Transaction deleted', 'success');
    },
    [notify, refresh],
  );

  const bulkCategorize = useCallback(
    async (ids: string[], category: string, subcategory: string) => {
      for (const id of ids) {
        await api.updateCategory(id, category, subcategory, false);
      }
      await refresh();
      notify(`Category updated for ${ids.length} transaction${ids.length === 1 ? '' : 's'}`, 'success');
      return ids.length;
    },
    [notify, refresh],
  );

  const bulkRemoveTransactions = useCallback(
    async (ids: string[]) => {
      for (const id of ids) {
        await api.deleteTransaction(id);
      }
      await refresh();
      notify(`${ids.length} transaction${ids.length === 1 ? '' : 's'} deleted`, 'success');
      return ids.length;
    },
    [notify, refresh],
  );

  const bulkRenameStatements = useCallback(
    async (ids: string[], baseName: string) => {
      const base = baseName.trim();
      if (!base) return 0;
      for (const [index, id] of ids.entries()) {
        await api.updateStatement(id, { name: ids.length === 1 ? base : `${base} ${index + 1}` });
      }
      await loadAll();
      notify(`${ids.length} statement${ids.length === 1 ? '' : 's'} renamed`, 'success');
      return ids.length;
    },
    [loadAll, notify],
  );

  const uploadStatement = useCallback(
    async (file: File, account?: string) => {
      const result = await api.importStatement(file, account);
      await loadAll();
      return result;
    },
    [loadAll],
  );

  const importFiles = useCallback(
    async (files: File[], options: { account?: string; groupId?: string | null; labelIds?: string[] } = {}) => {
      const outcome: ImportOutcome = { imported: 0, duplicates: 0, skipped: 0, issues: [], failed: [] };

      for (const file of files) {
        try {
          const result = await api.importStatement(file, options.account, {
            name: file.name.replace(/\.[^.]+$/, ''),
            groupId: options.groupId ?? null,
            labelIds: options.labelIds ?? [],
          });
          outcome.imported += result.imported;
          outcome.duplicates += result.duplicates;
          outcome.skipped += result.skipped;
          outcome.issues = result.issues.map((issue) => issue.message);
        } catch (error) {
          outcome.failed.push({ filename: file.name, message: describe(error) });
        }
      }
      await loadAll();
      return outcome;
    },
    [describe, loadAll],
  );

  const removeStatement = useCallback(
    async (id: string) => {
      await api.deleteStatement(id);
      setSelectedState((current) => current.filter((sid) => sid !== id));
      if (detailStatementId === id) setDetailStatementId(null);
      await loadAll();
      notify('Statement removed. Its original file was archived.', 'success');
    },
    [detailStatementId, loadAll, notify],
  );

  const updateStatement = useCallback(
    async (
      id: string,
      patch: { name?: string; description?: string | null; groupId?: string | null; labelIds?: string[] },
    ) => {
      const updated = await api.updateStatement(id, patch);
      await loadAll();
      return updated;
    },
    [loadAll],
  );

  const bulkStatements = useCallback(
    async (payload: {
      ids: string[];
      action: 'delete' | 'move' | 'label' | 'unlabel';
      groupId?: string | null;
      labelId?: string | null;
    }) => {
      await api.bulkStatements(payload);
      if (payload.action === 'delete') {
        setSelectedState((current) => current.filter((id) => !payload.ids.includes(id)));
      }
      await loadAll();
    },
    [loadAll],
  );

  const upsertBudget = useCallback(
    async (category: string, limit: number) => {
      await api.saveBudget(category, limit);
      const body = await api.budgets();
      setBudgets(body.budgets);
      notify('Budget saved', 'success');
    },
    [notify],
  );

  const removeBudget = useCallback(
    async (id: string) => {
      await api.deleteBudget(id);
      setBudgets((current) => current.filter((b) => b.id !== id));
      notify('Budget removed', 'success');
    },
    [notify],
  );

  const recategorizeAll = useCallback(async () => {
    const result = await api.recategorize();
    await loadAll();
    notify(`Re-categorised ${result.updated} of ${result.checked} transactions`, 'success');
  }, [loadAll, notify]);

  const value = useMemo<AppStoreValue>(
    () => ({
      status,
      errorMessage,
      transactions,
      budgets,
      statements,
      groups,
      labels,
      customCategories,
      ungrouped,
      facets,
      recurringMerchants,
      theme,
      themeMode,
      toasts,
      loading,
      selectedStatementIds,
      detailStatementId,
      libraryGroupId,
      libraryLabelId,
      connect,
      refresh,
      setThemeMode: setThemeModeState,
      notify,
      dismissToast,
      changeCategory,
      removeTransaction,
      bulkCategorize,
      bulkRemoveTransactions,
      bulkRenameStatements,
      uploadStatement,
      importFiles,
      removeStatement,
      updateStatement,
      bulkStatements,
      upsertBudget,
      removeBudget,
      recategorizeAll,
      toggleStatement: (id) =>
        setSelectedState((current) =>
          current.includes(id) ? current.filter((sid) => sid !== id) : [...current, id],
        ),
      setSelectedStatementIds: (ids) => setSelectedState([...new Set(ids)]),
      clearSelection: () => setSelectedState([]),
      openStatement: (id) => setDetailStatementId(id),
      closeStatement: () => setDetailStatementId(null),
      setLibraryFilter: ({ groupId = null, labelId = null }) => {
        void refreshLibrary().catch(() => undefined);
        setLibraryGroupId(groupId);
        setLibraryLabelId(labelId);
      },
      createGroup: async (payload) => {
        const group = await api.createGroup(payload);
        await refreshLibrary();
        return group;
      },
      updateGroup: async (id, payload) => {
        const group = await api.updateGroup(id, payload);
        await refreshLibrary();
        return group;
      },
      deleteGroup: async (id) => {
        await api.deleteGroup(id);
        await loadAll();
        notify('Group removed — statements and subgroups were kept.', 'success');
      },
      createLabel: async (payload) => {
        const label = await api.createLabel(payload);
        await refreshLibrary();
        return label;
      },
      updateLabel: async (id, payload) => {
        const label = await api.updateLabel(id, payload);
        await refreshLibrary();
        return label;
      },
      deleteLabel: async (id) => {
        await api.deleteLabel(id);
        await refreshLibrary();
        notify('Label deleted — statements were kept.', 'success');
      },
      createCustomCategory: async (name, transactionIds) => {
        const category = await api.createCustomCategory(name, transactionIds);
        await refreshCustomCategories();
        return category;
      },
      renameCustomCategory: async (id, name) => {
        await api.renameCustomCategory(id, name);
        await refreshCustomCategories();
      },
      deleteCustomCategory: async (id) => {
        await api.deleteCustomCategory(id);
        await refreshCustomCategories();
        notify('Custom category removed — the transactions were kept.', 'success');
      },
      setCustomCategoryAdjustment: async (categoryId, transactionId, adjustment) => {
        await api.updateCustomCategoryItem(categoryId, transactionId, adjustment);
        await refreshCustomCategories();
      },
      removeCustomCategoryItem: async (categoryId, transactionId) => {
        await api.removeCustomCategoryItem(categoryId, transactionId);
        await refreshCustomCategories();
      },
    }),
    [
      status, errorMessage, transactions, budgets, statements, groups, labels,
      customCategories,
      facets, recurringMerchants, theme, themeMode, toasts, loading, selectedStatementIds,
      detailStatementId, libraryGroupId, libraryLabelId, connect, refresh, notify,
      dismissToast, changeCategory, removeTransaction, bulkCategorize,
      bulkRemoveTransactions, bulkRenameStatements, uploadStatement, importFiles,
      removeStatement, updateStatement, bulkStatements, upsertBudget, removeBudget,
      recategorizeAll, refreshLibrary, refreshCustomCategories,
    ],
  );

  return <AppStoreContext.Provider value={value}>{children}</AppStoreContext.Provider>;
}

export function useApp(): AppStoreValue {
  const context = useContext(AppStoreContext);
  if (!context) throw new Error('useApp must be used inside AppProvider');
  return context;
}
