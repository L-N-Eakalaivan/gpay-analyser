import { useMemo, useState } from 'react';
import type { ColumnDef, OnChangeFn, SortingState } from '@tanstack/react-table';
import { AnimatePresence } from 'framer-motion';
import {
  Download,
  FolderPlus,
  Pencil,
  RefreshCcw,
  Repeat2,
  Search,
  SlidersHorizontal,
  Tag,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react';
import {
  filterTransactions,
  sortTransactions,
  summarize,
  type SortField,
  type SortSpec,
  type TransactionFilter,
} from '@gpay-analyser/engine';
import { useApp } from '../state/AppStore';
import { api } from '../lib/api';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { EmptyState } from '../components/ui/empty-state';
import { DataTable } from '../components/DataTable';
import { SelectionBar, SelectionCheckbox } from '../components/Selection';
import { Combobox } from '../components/Combobox';
import { PopIn } from '../components/motion';
import { useSelection } from '../lib/useSelection';
import { formatDate, formatPaise, initials, rupeesToPaise } from '../lib/format';
import {
  categoryColor,
  categoryName,
  resolveCategory,
  ruleset,
  subcategories,
} from '../lib/ruleset';
import { asEngineTransactions } from '../lib/useFinance';
import { downloadTransactionsCsv } from '../lib/csv';
import type { ApiTransaction } from '../lib/types';

interface UiFilters {
  search: string;
  from: string;
  to: string;
  categories: string[];
  statementId: string;
  type: string;
  minRupees: string;
  maxRupees: string;
  needsReview: boolean;
  recurringOnly: boolean;
}

const EMPTY_FILTERS: UiFilters = {
  search: '',
  from: '',
  to: '',
  categories: [],
  statementId: '',
  type: '',
  minRupees: '',
  maxRupees: '',
  needsReview: false,
  recurringOnly: false,
};

const CATEGORY_OPTIONS = ruleset.categories.map((category) => category.name);
const KNOWN_SUBCATEGORIES = new Set(ruleset.categories.flatMap((category) => category.subcategories));

/** Keep the built-in subcategory in step with the category field. */
function nextSubcategory(categoryText: string, current: string): string {
  const resolved = resolveCategory(categoryText);
  const first = subcategories(resolved)[0];
  if (first) return first;
  return KNOWN_SUBCATEGORIES.has(current) ? '' : current;
}

export function Transactions() {
  const {
    transactions,
    statements,
    recurringMerchants,
    changeCategory,
    removeTransaction,
    bulkCategorize,
    bulkRemoveTransactions,
    createCustomCategory,
    notify,
  } = useApp();

  const [filters, setFilters] = useState<UiFilters>(EMPTY_FILTERS);
  const [sort, setSort] = useState<SortSpec>({ field: 'date', direction: 'desc' });
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(50);
  const [editing, setEditing] = useState<ApiTransaction | null>(null);
  const [editCategory, setEditCategory] = useState(categoryName('food_dining'));
  const [editSub, setEditSub] = useState('Food Delivery');
  const [applyMerchant, setApplyMerchant] = useState(true);
  const [saving, setSaving] = useState(false);

  const selection = useSelection();
  const [bulkCategoryOpen, setBulkCategoryOpen] = useState(false);
  const [bulkCategory, setBulkCategory] = useState(categoryName('food_dining'));
  const [bulkSub, setBulkSub] = useState(subcategories('food_dining')[0] ?? 'Food Delivery');
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);

  const recurringSet = useMemo(() => new Set(recurringMerchants), [recurringMerchants]);

  const engineFilter: TransactionFilter = useMemo(
    () => ({
      search: filters.search || null,
      from: filters.from || null,
      to: filters.to || null,
      categories: filters.categories.length ? filters.categories : null,
      types: filters.type ? [filters.type as 'expense' | 'income' | 'transfer'] : null,
      minAmount: filters.minRupees ? rupeesToPaise(filters.minRupees) : null,
      maxAmount: filters.maxRupees ? rupeesToPaise(filters.maxRupees) : null,
      needsReview: filters.needsReview,
      recurringOnly: filters.recurringOnly,
    }),
    [filters],
  );

  // One statement at a time is often what you want to check; everything else is unchanged.
  const scoped = useMemo(
    () => (filters.statementId ? transactions.filter((txn) => txn.statementId === filters.statementId) : transactions),
    [transactions, filters.statementId],
  );

  const filtered = useMemo(() => {
    const rows = filterTransactions(asEngineTransactions(scoped), engineFilter, {
      recurringMerchants: recurringSet,
    });
    return sortTransactions(rows, sort) as unknown as ApiTransaction[];
  }, [scoped, engineFilter, recurringSet, sort]);

  const totals = useMemo(() => summarize(filtered as never), [filtered]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const visible = filtered.slice(safePage * pageSize, safePage * pageSize + pageSize);

  // Selection is keyed by id, so it survives sorting, filtering and paging.
  const filteredIds = useMemo(() => filtered.map((txn) => txn.id), [filtered]);
  const selectedTransactions = useMemo(
    () => transactions.filter((txn) => selection.has(txn.id)),
    [transactions, selection],
  );
  const selectedTotals = useMemo(() => summarize(selectedTransactions as never), [selectedTransactions]);
  const selectedVisibleCount = filtered.reduce(
    (count, txn) => (selection.has(txn.id) ? count + 1 : count),
    0,
  );
  const activeFilterCount =
    (filters.search ? 1 : 0) +
    (filters.from || filters.to ? 1 : 0) +
    filters.categories.length +
    (filters.statementId ? 1 : 0) +
    (filters.type ? 1 : 0) +
    (filters.minRupees || filters.maxRupees ? 1 : 0) +
    (filters.needsReview ? 1 : 0) +
    (filters.recurringOnly ? 1 : 0);

  // Facet counts follow every filter except the category selection itself.
  const facetRows = useMemo(
    () =>
      filterTransactions(
        asEngineTransactions(scoped),
        { ...engineFilter, categories: null },
        { recurringMerchants: recurringSet },
      ),
    [scoped, engineFilter, recurringSet],
  );

  const topCategories = useMemo(() => {
    const tally = new Map<string, number>();
    for (const row of facetRows) tally.set(row.category, (tally.get(row.category) ?? 0) + 1);
    const ranked = [...tally.entries()]
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value))
      .slice(0, 8);
    for (const selected of filters.categories) {
      if (!ranked.some((chip) => chip.value === selected)) {
        ranked.push({ value: selected, count: tally.get(selected) ?? 0 });
      }
    }
    return ranked;
  }, [facetRows, filters.categories]);

  const patchFilters = (patch: Partial<UiFilters>) => {
    setFilters((current) => ({ ...current, ...patch }));
    setPage(0);
  };

  const sortingState = useMemo<SortingState>(
    () => [{ id: sort.field, desc: sort.direction === 'desc' }],
    [sort],
  );

  const handleSorting: OnChangeFn<SortingState> = (updater) => {
    const next = typeof updater === 'function' ? updater(sortingState) : updater;
    const first = next[0];
    if (!first) return;
    setSort({ field: first.id as SortField, direction: first.desc ? 'desc' : 'asc' });
    setPage(0);
  };

  const openEditor = (txn: ApiTransaction) => {
    setEditing(txn);
    setEditCategory(categoryName(txn.category));
    setEditSub(txn.subcategory);
    setApplyMerchant(true);
  };

  const saveCategory = async () => {
    if (!editing) return;
    const category = resolveCategory(editCategory);
    if (!category) {
      notify('Enter a category name first.', 'error');
      return;
    }
    const sub = editSub.trim() || subcategories(category)[0] || 'Needs Review';
    setSaving(true);
    try {
      await changeCategory(editing.id, category, sub, applyMerchant);
      setEditing(null);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not update the category', 'error');
    } finally {
      setSaving(false);
    }
  };

  const runBulkCategory = async () => {
    if (selection.count === 0) return;
    const category = resolveCategory(bulkCategory);
    if (!category) {
      notify('Enter a category name first.', 'error');
      return;
    }
    const sub = bulkSub.trim() || subcategories(category)[0] || 'Needs Review';
    setBulkBusy(true);
    try {
      await bulkCategorize(selection.ids, category, sub);
      setBulkCategoryOpen(false);
      selection.clear();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not update the categories', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  // A custom category is a named group of rows that may come from any category.
  const runGroup = async () => {
    if (selection.count === 0) return;
    const name = groupName.trim();
    if (!name) {
      notify('Name the new category first.', 'error');
      return;
    }
    setBulkBusy(true);
    try {
      await createCustomCategory(name, selection.ids);
      notify(
        `“${name}” created with ${selection.count} transaction${selection.count === 1 ? '' : 's'}`,
        'success',
      );
      setGroupOpen(false);
      setGroupName('');
      selection.clear();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not create the category', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  const runBulkDelete = async () => {
    if (selection.count === 0) return;
    setBulkBusy(true);
    try {
      await bulkRemoveTransactions(selection.ids);
      setBulkDeleteOpen(false);
      selection.clear();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not delete the transactions', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleDelete = async (txn: ApiTransaction) => {
    if (
      !window.confirm(
        `Delete "${txn.merchant}" ${formatPaise(txn.amount)}? This cannot be undone.`,
      )
    )
      return;
    try {
      await removeTransaction(txn.id);
      setEditing(null);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not delete the transaction', 'error');
    }
  };

  const exportExcel = async () => {
    try {
      const params = new URLSearchParams();
      if (filters.from) params.set('from', filters.from);
      if (filters.to) params.set('to', filters.to);
      await api.download(
        `/api/export/transactions.xlsx?${params.toString()}`,
        'gpay-transactions.xlsx',
      );
      notify('Excel export downloaded', 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Export failed', 'error');
    }
  };

  const columns = useMemo<ColumnDef<ApiTransaction, any>[]>(() => {
    const allSelected = filtered.length > 0 && selectedVisibleCount === filtered.length;
    return [
      {
        id: 'select',
        header: () => (
          <SelectionCheckbox
            checked={allSelected}
            indeterminate={selectedVisibleCount > 0}
            label="Select all transactions matching these filters"
            onChange={() =>
              allSelected
                ? selection.setSelection(selection.ids.filter((id) => !filteredIds.includes(id)))
                : selection.selectAll(filteredIds)
            }
          />
        ),
        cell: ({ row }) => (
          <SelectionCheckbox
            checked={selection.has(row.original.id)}
            label={`Select ${row.original.merchant}`}
            onChange={(event) => selection.toggle(row.original.id, filteredIds, event)}
          />
        ),
        size: 40,
        enableSorting: false,
      },
      {
        id: 'date',
        accessorKey: 'date',
        header: 'Date',
        size: 108,
        cell: ({ row }) => (
          <div className="whitespace-nowrap tabular-nums">
            <div className="text-[12.5px]">{formatDate(row.original.date)}</div>
            {row.original.time && <div className="text-[11px] text-muted-foreground">{row.original.time}</div>}
          </div>
        ),
      },
      {
        id: 'merchant',
        accessorKey: 'merchant',
        header: 'Merchant',
        cell: ({ row }) => (
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="avatar">{initials(row.original.merchant)}</span>
            <div className="min-w-0">
              <div className="truncate text-[12.5px] font-medium">{row.original.merchant}</div>
              <div className="max-w-[280px] truncate text-[11px] text-muted-foreground" title={row.original.description}>
                {row.original.description}
              </div>
            </div>
          </div>
        ),
      },
      {
        id: 'category',
        accessorKey: 'category',
        header: 'Category',
        cell: ({ row }) => (
          <div className="min-w-0">
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                openEditor(row.original);
              }}
              title="Change category"
              className="inline-flex max-w-[190px] items-center gap-1.5 rounded-full border border-transparent px-1.5 py-0.5 text-[12px] transition-colors hover:border-border hover:bg-surface-2"
            >
              <span
                className="size-1.5 shrink-0 rounded-full"
                style={{ background: categoryColor(row.original.category) }}
                aria-hidden
              />
              <span className="truncate" style={{ color: categoryColor(row.original.category) }}>
                {categoryName(row.original.category)}
              </span>
            </button>
            <div className="truncate pl-1.5 text-[11px] text-muted-foreground">{row.original.subcategory}</div>
          </div>
        ),
      },
      {
        id: 'account',
        accessorKey: 'account',
        header: 'Account',
        enableSorting: false,
        meta: { className: 'hidden lg:table-cell' },
        cell: ({ row }) => (
          <span className="text-[11.5px] text-muted-foreground">{row.original.account ?? '—'}</span>
        ),
      },
      {
        id: 'amount',
        accessorKey: 'amount',
        header: 'Amount',
        size: 140,
        meta: { align: 'right' },
        cell: ({ row }) => (
          <div className="tabular-nums">
            <div
              className={`text-[12.5px] font-medium ${row.original.amount > 0 ? 'text-success' : 'text-foreground'}`}
            >
              {formatPaise(row.original.amount, { sign: row.original.amount > 0 })}
            </div>
            {row.original.type === 'transfer' && (
              <div className="text-[10.5px] text-muted-foreground">transfer</div>
            )}
          </div>
        ),
      },
      {
        id: 'actions',
        header: '',
        enableSorting: false,
        size: 84,
        meta: { align: 'right' },
        cell: ({ row }) => (
          <div className="flex items-center justify-end gap-0.5">
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={(event) => {
                event.stopPropagation();
                openEditor(row.original);
              }}
              aria-label={`Edit category for ${row.original.merchant}`}
            >
              <Pencil />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              className="hover:text-destructive"
              onClick={(event) => {
                event.stopPropagation();
                void handleDelete(row.original);
              }}
              aria-label={`Delete ${row.original.merchant}`}
            >
              <Trash2 />
            </Button>
          </div>
        ),
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered.length, selectedVisibleCount, filteredIds, selection, transactions]);

  const allSelected = filtered.length > 0 && selectedVisibleCount === filtered.length;

  return (
    <>
      <section className="rounded-xl border border-border bg-card shadow-card">
        {/* toolbar */}
        <div className="flex flex-wrap items-center gap-2 p-3.5">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              className="pl-8"
              placeholder="Search merchant, description, amount…"
              value={filters.search}
              onChange={(event) => patchFilters({ search: event.target.value })}
              aria-label="Search transactions"
            />
          </div>

          <Input
            type="date"
            className="w-[136px]"
            value={filters.from}
            onChange={(event) => patchFilters({ from: event.target.value })}
            aria-label="From date"
          />
          <Input
            type="date"
            className="w-[136px]"
            value={filters.to}
            onChange={(event) => patchFilters({ to: event.target.value })}
            aria-label="To date"
          />

          <select
            className="select h-9 max-w-[180px]"
            value={filters.statementId}
            onChange={(event) => patchFilters({ statementId: event.target.value })}
            aria-label="Statement"
          >
            <option value="">All statements</option>
            {statements.map((statement) => (
              <option key={statement.id} value={statement.id}>
                {statement.name}
              </option>
            ))}
          </select>

          <select
            className="select h-9"
            value={filters.type}
            onChange={(event) => patchFilters({ type: event.target.value })}
            aria-label="Transaction type"
          >
            <option value="">All types</option>
            <option value="expense">Expenses</option>
            <option value="income">Income</option>
            <option value="transfer">Transfers</option>
          </select>

          <Input
            className="w-[94px]"
            placeholder="Min ₹"
            inputMode="numeric"
            value={filters.minRupees}
            onChange={(event) => patchFilters({ minRupees: event.target.value })}
            aria-label="Minimum amount"
          />
          <Input
            className="w-[94px]"
            placeholder="Max ₹"
            inputMode="numeric"
            value={filters.maxRupees}
            onChange={(event) => patchFilters({ maxRupees: event.target.value })}
            aria-label="Maximum amount"
          />

          <button
            className={`chip h-8 ${filters.needsReview ? 'active' : ''}`}
            aria-pressed={filters.needsReview}
            onClick={() => patchFilters({ needsReview: !filters.needsReview })}
          >
            <TriangleAlert className="size-3.5" aria-hidden /> Needs review
          </button>
          <button
            className={`chip h-8 ${filters.recurringOnly ? 'active' : ''}`}
            aria-pressed={filters.recurringOnly}
            onClick={() => patchFilters({ recurringOnly: !filters.recurringOnly })}
          >
            <Repeat2 className="size-3.5" aria-hidden /> Recurring
          </button>

          {activeFilterCount > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setFilters(EMPTY_FILTERS);
                setPage(0);
              }}
            >
              <X /> Clear ({activeFilterCount})
            </Button>
          )}

          <div className="ml-auto flex items-center gap-1.5">
            <Button variant="secondary" size="sm" onClick={() => downloadTransactionsCsv(filtered)}>
              <Download /> CSV
            </Button>
            <Button variant="secondary" size="sm" onClick={() => void exportExcel()}>
              <Download /> Excel
            </Button>
          </div>
        </div>

        {topCategories.length > 0 && (
          <div className="flex flex-wrap gap-1.5 px-3.5 pb-3">
            {topCategories.map((category) => {
              const active = filters.categories.includes(category.value);
              return (
                <button
                  key={category.value}
                  aria-pressed={active}
                  className={`chip h-7 text-[11.5px] ${active ? 'active' : ''}`}
                  onClick={() =>
                    patchFilters({
                      categories: active
                        ? filters.categories.filter((value) => value !== category.value)
                        : [...filters.categories, category.value],
                    })
                  }
                >
                  <span
                    className="size-1.5 rounded-full"
                    style={{ background: categoryColor(category.value) }}
                    aria-hidden
                  />
                  {categoryName(category.value)}
                  <span className="tabular-nums text-muted-foreground">{category.count}</span>
                </button>
              );
            })}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 border-t border-border px-3.5 py-2.5 text-[11.5px] text-muted-foreground">
          <span aria-live="polite">
            <strong className="font-medium text-foreground">{filtered.length}</strong> transactions
          </span>
          <Badge variant="success">In {formatPaise(totals.income)}</Badge>
          <Badge variant="danger">Out {formatPaise(totals.expense)}</Badge>
          <div className="ml-auto flex items-center gap-1.5">
            <SlidersHorizontal className="size-3.5" aria-hidden />
            <select
              className="select h-7 text-[11.5px]"
              value={pageSize}
              onChange={(event) => {
                setPageSize(Number(event.target.value));
                setPage(0);
              }}
              aria-label="Rows per page"
            >
              {[25, 50, 100, 200].map((size) => (
                <option key={size} value={size}>
                  {size} per page
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="border-t border-border">
          <DataTable
            ariaLabel="Transactions"
            data={visible}
            columns={columns}
            getRowId={(row) => row.id}
            sorting={sortingState}
            onSortingChange={handleSorting}
            selectedIds={new Set(selection.ids)}
            dense
            maxHeight="60vh"
            empty={
              <EmptyState
                icon={Search}
                title="No transactions match these filters"
                body={
                  transactions.length === 0
                    ? 'Import a GPay statement to populate your ledger.'
                    : 'Try clearing a filter or widening the date range.'
                }
                action={
                  activeFilterCount > 0 ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setFilters(EMPTY_FILTERS);
                        setPage(0);
                      }}
                    >
                      Clear filters
                    </Button>
                  ) : undefined
                }
              />
            }
          />
        </div>

        {filtered.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-border px-3.5 py-2.5 text-[11.5px] text-muted-foreground">
            <span>
              Showing {safePage * pageSize + 1}–{Math.min(filtered.length, (safePage + 1) * pageSize)} of{' '}
              {filtered.length}
            </span>
            <div className="ml-auto flex items-center gap-1.5">
              <Button
                variant="ghost"
                size="sm"
                disabled={safePage === 0}
                onClick={() => setPage(safePage - 1)}
              >
                Prev
              </Button>
              <span className="px-1 tabular-nums">
                Page {safePage + 1} / {pageCount}
              </span>
              <Button
                variant="ghost"
                size="sm"
                disabled={safePage >= pageCount - 1}
                onClick={() => setPage(safePage + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </section>

      <AnimatePresence>
        {selection.count > 0 && (
          <PopIn className="sticky bottom-3 z-[15]">
            <SelectionBar
              count={selection.count}
              total={filtered.length}
              unit="transaction"
              onSelectAll={() => selection.selectAll(filteredIds)}
              onClear={selection.clear}
            >
              <div className="hidden items-center gap-1.5 sm:flex">
                <Badge variant="success">In {formatPaise(selectedTotals.income)}</Badge>
                <Badge variant="danger">Out {formatPaise(selectedTotals.expense)}</Badge>
              </div>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setBulkCategory(categoryName('food_dining'));
                  setBulkSub(subcategories('food_dining')[0] ?? 'Food Delivery');
                  setBulkCategoryOpen(true);
                }}
              >
                <Tag /> Category
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setGroupName('');
                  setGroupOpen(true);
                }}
              >
                <FolderPlus /> Group
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => downloadTransactionsCsv(selectedTransactions)}
              >
                <Download /> Export
              </Button>
              <Button size="sm" variant="destructive" onClick={() => setBulkDeleteOpen(true)}>
                <Trash2 /> Delete
              </Button>
            </SelectionBar>
          </PopIn>
        )}
      </AnimatePresence>

      <Dialog open={groupOpen} onOpenChange={setGroupOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Group {selection.count} transaction{selection.count === 1 ? '' : 's'} into a category
            </DialogTitle>
            <DialogDescription>
              Rows can come from any category. The grouping does not change their own categories.
            </DialogDescription>
          </DialogHeader>
          <div className="field">
            <label htmlFor="group-name">Category name</label>
            <Input
              id="group-name"
              value={groupName}
              maxLength={60}
              placeholder="e.g. Goa trip, House deposit"
              autoFocus
              onChange={(event) => setGroupName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void runGroup();
              }}
            />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setGroupOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="default"
              onClick={() => void runGroup()}
              disabled={bulkBusy || !groupName.trim()}
            >
              {bulkBusy ? 'Creating…' : 'Create category'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={bulkCategoryOpen} onOpenChange={setBulkCategoryOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Categorise {selection.count} transaction{selection.count === 1 ? '' : 's'}
            </DialogTitle>
            <DialogDescription>
              The new category replaces the current one on every selected row.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="field">
              <label htmlFor="bulk-category">Category</label>
              <Combobox
                id="bulk-category"
                value={bulkCategory}
                options={CATEGORY_OPTIONS}
                placeholder="Choose or type a new category"
                onChange={(next) => {
                  setBulkCategory(next);
                  setBulkSub((current) => nextSubcategory(next, current));
                }}
              />
            </div>
            <div className="field">
              <label htmlFor="bulk-subcategory">Subcategory</label>
              <Combobox
                id="bulk-subcategory"
                value={bulkSub}
                options={subcategories(resolveCategory(bulkCategory))}
                placeholder="Choose or type a new subcategory"
                onChange={setBulkSub}
              />
            </div>
          </div>
          <p className="mt-3 text-[11.5px] leading-relaxed text-muted-foreground">
            Pick a suggestion or type your own name. Custom names become new categories and subcategories
            for these transactions only — they never change the built-in taxonomy.
          </p>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setBulkCategoryOpen(false)}>
              Cancel
            </Button>
            <Button variant="default" onClick={() => void runBulkCategory()} disabled={bulkBusy}>
              {bulkBusy ? 'Saving…' : 'Apply to selection'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={bulkDeleteOpen} onOpenChange={setBulkDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Delete {selection.count} transaction{selection.count === 1 ? '' : 's'}?
            </DialogTitle>
            <DialogDescription>This cannot be undone.</DialogDescription>
          </DialogHeader>
          <p className="text-[13px] leading-relaxed">
            {selection.count} transaction{selection.count === 1 ? '' : 's'} totalling{' '}
            {formatPaise(selectedTotals.expense)} in spending will be removed from your ledger. Importing
            the same statement again can restore them.
          </p>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setBulkDeleteOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void runBulkDelete()} disabled={bulkBusy}>
              {bulkBusy ? 'Deleting…' : `Delete ${selection.count}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Correct category</DialogTitle>
            <DialogDescription>
              {editing
                ? `${editing.merchant} · ${formatDate(editing.date)} · ${formatPaise(editing.amount)}`
                : ''}
            </DialogDescription>
          </DialogHeader>
          {editing && (
            <div className="grid gap-4">
              <div className="grid gap-2 rounded-lg border border-border bg-surface-2 p-3">
                <div className="text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
                  Original narration
                </div>
                <div className="break-words text-[12px] leading-relaxed">{editing.description}</div>
                <div className="flex flex-wrap gap-1.5">
                  <Badge>Engine: {editing.source}</Badge>
                  <Badge
                    variant={
                      editing.confidence >= 0.8 ? 'success' : editing.confidence >= 0.5 ? 'warning' : 'danger'
                    }
                  >
                    {Math.round(editing.confidence * 100)}% confidence
                  </Badge>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="field">
                  <label htmlFor="edit-category">Category</label>
                  <Combobox
                    id="edit-category"
                    value={editCategory}
                    options={CATEGORY_OPTIONS}
                    placeholder="Choose or type a category"
                    onChange={(next) => {
                      setEditCategory(next);
                      setEditSub((current) => nextSubcategory(next, current));
                    }}
                  />
                </div>
                <div className="field">
                  <label htmlFor="edit-sub">Subcategory</label>
                  <Combobox
                    id="edit-sub"
                    value={editSub}
                    options={subcategories(resolveCategory(editCategory))}
                    placeholder="Choose or type a subcategory"
                    onChange={setEditSub}
                  />
                </div>
              </div>

              <label className="flex cursor-pointer items-start gap-2 text-[12px] text-muted-foreground">
                <input
                  type="checkbox"
                  className="mt-0.5 accent-[hsl(var(--primary))]"
                  checked={applyMerchant}
                  onChange={(event) => setApplyMerchant(event.target.checked)}
                />
                Apply this category to future imports from {editing.merchant}
              </label>
            </div>
          )}
          <DialogFooter className="justify-between">
            <Button variant="destructive" onClick={() => editing && void handleDelete(editing)}>
              <Trash2 /> Delete
            </Button>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button variant="default" onClick={() => void saveCategory()} disabled={saving}>
                {saving ? <RefreshCcw className="size-4 animate-spin" aria-hidden /> : null}
                {saving ? 'Saving…' : 'Save category'}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
