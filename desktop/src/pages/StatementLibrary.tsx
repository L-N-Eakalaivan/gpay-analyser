import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Page } from '../App';
import { api } from '../lib/api';
import { Badge, Card, EmptyState, Modal } from '../components/ui';
import { SelectionCheckbox } from '../components/Selection';
import { rangeIds } from '../lib/useSelection';
import { Icon } from '../components/icons';
import { formatDate, formatPaise } from '../lib/format';
import { useApp } from '../state/AppStore';
import type { Group, LibraryResponse, StatementSummary } from '../lib/types';

type View = 'grid' | 'list';

interface Filters {
  search: string;
  groupId: string;
  labelIds: string[];
  formats: string[];
  from: string;
  to: string;
  minCount: string;
  minExpense: string;
  minIncome: string;
  sort: 'name' | 'date' | 'spending' | 'income' | 'count' | 'imported';
  direction: 'asc' | 'desc';
}

const EMPTY: Filters = {
  search: '',
  groupId: '',
  labelIds: [],
  formats: [],
  from: '',
  to: '',
  minCount: '',
  minExpense: '',
  minIncome: '',
  sort: 'imported',
  direction: 'desc',
};

const FORMATS = ['pdf', 'csv', 'xlsx'];

function groupOptions(groups: Group[], depth = 0): Array<{ id: string; label: string }> {
  const out: Array<{ id: string; label: string }> = [];
  for (const group of groups.filter((g) => (g.parentId ?? null) === null)) {
    out.push({ id: group.id, label: `${'— '.repeat(depth)}${group.name}` });
    out.push(...children(groups, group.id, depth + 1));
  }
  return out;
}

function children(groups: Group[], parentId: string, depth: number): Array<{ id: string; label: string }> {
  const out: Array<{ id: string; label: string }> = [];
  for (const group of groups.filter((g) => g.parentId === parentId)) {
    out.push({ id: group.id, label: `${'— '.repeat(depth)}${group.name}` });
    out.push(...children(groups, group.id, depth + 1));
  }
  return out;
}

export function StatementLibrary({ onNavigate }: { onNavigate: (page: Page) => void }) {
  const {
    groups,
    labels,
    selectedStatementIds,
    toggleStatement,
    setSelectedStatementIds,
    clearSelection,
    openStatement,
    importFiles,
    updateStatement,
    bulkStatements,
    bulkRenameStatements,
    notify,
    libraryGroupId,
    libraryLabelId,
    refresh,
    ungrouped,
  } = useApp();

  const [filters, setFilters] = useState<Filters>({
    ...EMPTY,
    groupId: libraryGroupId ?? '',
    labelIds: libraryLabelId ? [libraryLabelId] : [],
  });
  const [view, setView] = useState<View>(
    () => (localStorage.getItem('gpay-analyser.library-view') as View) ?? 'grid',
  );
  const [data, setData] = useState<LibraryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [editTarget, setEditTarget] = useState<StatementSummary | null>(null);
  const [editName, setEditName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editGroup, setEditGroup] = useState('');
  const [editLabels, setEditLabels] = useState<string[]>([]);
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveTarget, setMoveTarget] = useState('');
  const [labelOpen, setLabelOpen] = useState(false);
  const [labelTarget, setLabelTarget] = useState('');
  const [exportOpen, setExportOpen] = useState(false);
  const [exportFormat, setExportFormat] = useState<'xlsx' | 'csv' | 'pdf'>('xlsx');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameBase, setRenameBase] = useState('');
  const [busy, setBusy] = useState(false);
  const [showFilters, setShowFilters] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const dragStatement = useRef<string | null>(null);
  const anchorRef = useRef<string | null>(null);

  useEffect(() => {
    localStorage.setItem('gpay-analyser.library-view', view);
  }, [view]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const body = await api.statements({
        search: filters.search || undefined,
        groupId: filters.groupId || undefined,
        labelId: filters.labelIds.length ? filters.labelIds : undefined,
        format: filters.formats.length ? filters.formats : undefined,
        from: filters.from || undefined,
        to: filters.to || undefined,
        minCount: filters.minCount ? Number(filters.minCount) : undefined,
        minExpense: filters.minExpense ? Math.round(Number(filters.minExpense) * 100) : undefined,
        minIncome: filters.minIncome ? Math.round(Number(filters.minIncome) * 100) : undefined,
        sort: filters.sort,
        direction: filters.direction,
      });
      setData(body);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not load the statement library', 'error');
    } finally {
      setLoading(false);
    }
  }, [filters, notify]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 180);
    return () => window.clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    if (libraryGroupId !== null) {
      setFilters((current) => ({ ...current, groupId: libraryGroupId }));
    }
    if (libraryLabelId !== null) {
      setFilters((current) => ({ ...current, labelIds: [libraryLabelId] }));
    }
  }, [libraryGroupId, libraryLabelId]);

  const items = data?.items ?? [];
  const selected = useMemo(
    () => items.filter((s) => selectedStatementIds.includes(s.id)),
    [items, selectedStatementIds],
  );
  const selectedTotals = useMemo(
    () =>
      selected.reduce(
        (acc, s) => ({
          count: acc.count + s.transactionCount,
          expense: acc.expense + s.expense,
          income: acc.income + s.income,
          net: acc.net + s.net,
        }),
        { count: 0, expense: 0, income: 0, net: 0 },
      ),
    [selected],
  );

  const activeFilters =
    (filters.search ? 1 : 0) +
    (filters.groupId ? 1 : 0) +
    filters.labelIds.length +
    filters.formats.length +
    (filters.from || filters.to ? 1 : 0) +
    (filters.minCount ? 1 : 0) +
    (filters.minExpense ? 1 : 0) +
    (filters.minIncome ? 1 : 0);

  const selectAllVisible = () => {
    const ids = new Set(selectedStatementIds);
    for (const item of items) ids.add(item.id);
    setSelectedStatementIds([...ids]);
  };

  /**
   * Shift+Click selects the visual range between the last clicked card and this
   * one. Ids are always resolved against the full statement set, so bulk actions
   * keep covering items that later scroll or filter out of view.
   */
  const selectStatement = (statement: StatementSummary, event?: { shiftKey?: boolean }) => {
    const ordered = items.map((item) => item.id);
    if (event?.shiftKey && anchorRef.current) {
      const range = rangeIds(ordered, anchorRef.current, statement.id);
      if (range.length > 0) {
        setSelectedStatementIds([...new Set([...selectedStatementIds, ...range])]);
        return;
      }
    }
    anchorRef.current = statement.id;
    toggleStatement(statement.id);
  };

  const allVisibleSelected =
    items.length > 0 && items.every((item) => selectedStatementIds.includes(item.id));
  const someVisibleSelected = items.some((item) => selectedStatementIds.includes(item.id));

  const runRename = async () => {
    if (selectedStatementIds.length === 0 || !renameBase.trim()) return;
    setBusy(true);
    try {
      await bulkRenameStatements(selectedStatementIds, renameBase);
      setRenameOpen(false);
      await load();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not rename the statements', 'error');
    } finally {
      setBusy(false);
    }
  };

  const uploadFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setUploading(true);
    try {
      const outcome = await importFiles(files, { groupId: filters.groupId || null });
      await load();
      if (outcome.failed.length > 0) {
        notify(
          `${outcome.imported} imported · ${outcome.failed.length} failed: ${outcome.failed[0].message}`,
          'error',
        );
      } else if (outcome.imported === 0) {
        notify(
          outcome.duplicates > 0
            ? `All ${outcome.duplicates} transaction(s) were already in your ledger.`
            : `No transactions were recognised in those files.${outcome.issues.length ? ` ${outcome.issues[0]}` : ''}`,
          outcome.duplicates > 0 ? 'info' : 'error',
        );
      } else {
        notify(
          `${outcome.imported} transactions imported from ${files.length} file(s)` +
            (outcome.duplicates ? ` · ${outcome.duplicates} duplicate(s) skipped` : ''),
          'success',
        );
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Import failed', 'error');
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const onDropFiles = (event: React.DragEvent) => {
    event.preventDefault();
    setDragging(false);
    const files = Array.from(event.dataTransfer.files ?? []);
    if (files.length > 0) void uploadFiles(files);
  };

  const openEditor = (statement: StatementSummary) => {
    setEditTarget(statement);
    setEditName(statement.name);
    setEditDescription(statement.description ?? '');
    setEditGroup(statement.groupId ?? '');
    setEditLabels(statement.labelIds);
  };

  const saveEditor = async () => {
    if (!editTarget) return;
    setBusy(true);
    try {
      await updateStatement(editTarget.id, {
        name: editName.trim() || editTarget.name,
        description: editDescription.trim() || null,
        groupId: editGroup || null,
        labelIds: editLabels,
      });
      setEditTarget(null);
      await load();
      notify('Statement updated', 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not update the statement', 'error');
    } finally {
      setBusy(false);
    }
  };

  const runBulk = async (action: 'move' | 'label' | 'unlabel' | 'delete') => {
    if (selectedStatementIds.length === 0) return;
    setBusy(true);
    try {
      await bulkStatements({
        ids: selectedStatementIds,
        action,
        groupId: action === 'move' ? moveTarget : undefined,
        labelId: action === 'label' || action === 'unlabel' ? labelTarget : undefined,
      });
      setMoveOpen(false);
      setLabelOpen(false);
      setDeleteOpen(false);
      await load();
      notify(
        action === 'delete'
          ? `${selectedStatementIds.length} statement(s) removed — original files archived`
          : action === 'move'
            ? 'Statements moved'
            : action === 'label'
              ? 'Label added'
              : 'Label removed',
        'success',
      );
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Bulk action failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const exportSelection = async () => {
    setBusy(true);
    try {
      await api.downloadPost(
        '/api/statements/export',
        { ids: selectedStatementIds, format: exportFormat },
        `gpay-selection.${exportFormat}`,
      );
      setExportOpen(false);
      notify(`${exportFormat.toUpperCase()} export downloaded`, 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Export failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const dropOnGroup = async (groupId: string) => {
    const id = dragStatement.current;
    dragStatement.current = null;
    if (!id) return;
    try {
      await bulkStatements({ ids: [id], action: 'move', groupId });
      await load();
      notify('Statement moved', 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not move the statement', 'error');
    }
  };

  const open = (id: string) => {
    openStatement(id);
    onNavigate('statement');
  };

  const activeGroupName = filters.groupId
    ? groups.find((g) => g.id === filters.groupId)?.name ?? 'Group'
    : 'All statements';

  return (
    <div
      className="library"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={onDropFiles}
    >
      {dragging && (
        <div className="drop-overlay">
          <Icon name="upload" size={30} />
          <strong>Drop statements to import</strong>
          <span className="tiny">PDF, CSV or Excel · parsed locally</span>
        </div>
      )}

      <div className="library-layout">
        <aside className="folder-rail">
          <div className="rail-title">Library</div>
          <button
            className={`tree-item ${!filters.groupId ? 'active' : ''}`}
            onClick={() => setFilters({ ...filters, groupId: '' })}
          >
            <Icon name="database" size={15} />
            <span className="truncate">All statements</span>
            <span className="count">{data?.total ?? 0}</span>
          </button>
          <button
            className={`tree-item ${filters.groupId === 'ungrouped' ? 'active' : ''}`}
            onClick={() => setFilters({ ...filters, groupId: 'ungrouped' })}
          >
            <Icon name="info" size={15} />
            <span className="truncate">Ungrouped</span>
            <span className="count">{ungrouped}</span>
          </button>

          <div className="rail-title" style={{ display: 'flex', alignItems: 'center' }}>
            Groups
            <div className="spacer" />
            <button className="btn ghost icon small" onClick={() => onNavigate('groups')} title="Manage groups">
              <Icon name="edit" size={12} />
            </button>
          </div>
          {groupTree(groups).map(({ group, depth }) => (
            <button
              key={group.id}
              className={`tree-item ${filters.groupId === group.id ? 'active' : ''}`}
              style={{ paddingLeft: 10 + depth * 14 }}
              onClick={() => setFilters({ ...filters, groupId: group.id })}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                void dropOnGroup(group.id);
              }}
              title={`${group.name} — drop a statement here to move it`}
            >
              <span className="group-dot" style={{ background: group.color }} />
              <span className="truncate">{group.name}</span>
              <span className="count">{group.count ?? 0}</span>
            </button>
          ))}
          {groups.length === 0 && <div className="rail-empty tiny muted">No groups yet</div>}

          <div className="rail-title" style={{ display: 'flex', alignItems: 'center' }}>
            Labels
            <div className="spacer" />
            <button className="btn ghost icon small" onClick={() => onNavigate('labels')} title="Manage labels">
              <Icon name="edit" size={12} />
            </button>
          </div>
          {labels.map((label) => {
            const active = filters.labelIds.includes(label.id);
            return (
              <button
                key={label.id}
                className={`tree-item ${active ? 'active' : ''}`}
                onClick={() =>
                  setFilters({
                    ...filters,
                    labelIds: active
                      ? filters.labelIds.filter((id) => id !== label.id)
                      : [...filters.labelIds, label.id],
                  })
                }
              >
                <span className="group-dot" style={{ background: label.color }} />
                <span className="truncate">{label.name}</span>
                <span className="count">{label.count ?? 0}</span>
              </button>
            );
          })}
          {labels.length === 0 && <div className="rail-empty tiny muted">No labels yet</div>}
        </aside>

        <div className="library-main">
          <div className="toolbar library-toolbar">
            <div className="search" style={{ minWidth: 220 }}>
              <Icon name="search" size={15} />
              <input
                className="input"
                placeholder="Search names, files, labels…"
                value={filters.search}
                onChange={(e) => setFilters({ ...filters, search: e.target.value })}
              />
            </div>

            {FORMATS.map((format) => {
              const active = filters.formats.includes(format);
              return (
                <button
                  key={format}
                  className={`chip ${active ? 'active' : ''}`}
                  onClick={() =>
                    setFilters({
                      ...filters,
                      formats: active
                        ? filters.formats.filter((f) => f !== format)
                        : [...filters.formats, format],
                    })
                  }
                >
                  {format.toUpperCase()}
                </button>
              );
            })}

            <button
              className={`chip ${showFilters ? 'active' : ''}`}
              onClick={() => setShowFilters((value) => !value)}
            >
              <Icon name="filter" size={13} /> Filters {activeFilters > 0 ? `(${activeFilters})` : ''}
            </button>

            <div className="spacer" />

            <select
              className="select"
              value={`${filters.sort}:${filters.direction}`}
              onChange={(e) => {
                const [sort, direction] = e.target.value.split(':') as [Filters['sort'], 'asc' | 'desc'];
                setFilters({ ...filters, sort, direction });
              }}
              aria-label="Sort statements"
            >
              <option value="imported:desc">Newest import</option>
              <option value="date:desc">Statement date</option>
              <option value="name:asc">Name A–Z</option>
              <option value="spending:desc">Highest spend</option>
              <option value="income:desc">Highest income</option>
              <option value="count:desc">Most transactions</option>
            </select>

            <div className="view-toggle">
              <button className={view === 'grid' ? 'active' : ''} onClick={() => setView('grid')} aria-label="Grid view">
                <Icon name="dashboard" size={14} />
              </button>
              <button className={view === 'list' ? 'active' : ''} onClick={() => setView('list')} aria-label="List view">
                <Icon name="list" size={14} />
              </button>
            </div>

            <button className="btn primary small" onClick={() => inputRef.current?.click()} disabled={uploading}>
              {uploading ? <span className="spinner" /> : <Icon name="upload" size={14} />}
              {uploading ? 'Importing…' : 'Upload'}
            </button>
            <input
              ref={inputRef}
              type="file"
              accept=".pdf,.csv,.xlsx,.xls"
              multiple
              hidden
              onChange={(e) => void uploadFiles(Array.from(e.target.files ?? []))}
            />
          </div>

          {showFilters && (
            <div className="filter-panel" style={{ margin: '0 16px 12px' }}>
              <div className="filter-grid">
                <div className="field">
                  <label htmlFor="lib-from">Statement date from</label>
                  <input id="lib-from" type="date" className="input" value={filters.from}
                    onChange={(e) => setFilters({ ...filters, from: e.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor="lib-to">Statement date to</label>
                  <input id="lib-to" type="date" className="input" value={filters.to}
                    onChange={(e) => setFilters({ ...filters, to: e.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor="lib-count">Min transactions</label>
                  <input id="lib-count" className="input" inputMode="numeric" value={filters.minCount}
                    onChange={(e) => setFilters({ ...filters, minCount: e.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor="lib-spend">Min spend (₹)</label>
                  <input id="lib-spend" className="input" inputMode="numeric" value={filters.minExpense}
                    onChange={(e) => setFilters({ ...filters, minExpense: e.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor="lib-income">Min received (₹)</label>
                  <input id="lib-income" className="input" inputMode="numeric" value={filters.minIncome}
                    onChange={(e) => setFilters({ ...filters, minIncome: e.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor="lib-group">Group</label>
                  <select id="lib-group" className="select" value={filters.groupId}
                    onChange={(e) => setFilters({ ...filters, groupId: e.target.value })}>
                    <option value="">All groups</option>
                    <option value="ungrouped">Ungrouped</option>
                    {groupOptions(groups).map((option) => (
                      <option key={option.id} value={option.id}>{option.label}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="row" style={{ marginTop: 10 }}>
                <button className="btn ghost small" onClick={() => setFilters(EMPTY)}>
                  <Icon name="close" size={13} /> Reset filters
                </button>
                <span className="tiny muted">Filters combine. Selecting “All statements” clears the group filter.</span>
              </div>
            </div>
          )}

          <div className="library-summary">
            <div>
              <div className="tiny muted">{activeGroupName}</div>
              <strong style={{ fontSize: 15 }}>
                {loading ? 'Loading…' : `${items.length} statement(s)`}
                {activeFilters > 0 && <span className="tiny muted"> · filtered</span>}
              </strong>
            </div>
            <div className="spacer" />
            <button className="btn ghost small" onClick={selectAllVisible} disabled={items.length === 0}>
              Select all
            </button>
            <button className="btn ghost small" onClick={clearSelection} disabled={selectedStatementIds.length === 0}>
              Deselect all
            </button>
            <button className="btn ghost small" onClick={() => void refresh().then(load)}>
              <Icon name="refresh" size={13} /> Refresh
            </button>
          </div>

          {loading && items.length === 0 ? (
            <div className="skeleton-grid">
              {[0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 168 }} />)}
            </div>
          ) : items.length === 0 ? (
            <Card>
              <EmptyState
                icon="statement"
                title={activeFilters > 0 ? 'No statements match these filters' : 'Your statement library is empty'}
                body={
                  activeFilters > 0
                    ? 'Try resetting the filters or choosing another group.'
                    : 'Drop GPay PDF, CSV or Excel exports here — parsed on this device, never uploaded.'
                }
                action={
                  <button className="btn primary" onClick={() => inputRef.current?.click()}>
                    <Icon name="upload" size={15} /> Import statements
                  </button>
                }
              />
            </Card>
          ) : view === 'grid' ? (
            <div className="statement-grid">
              {items.map((statement) => (
                <article
                  key={statement.id}
                  className={`statement-card ${selectedStatementIds.includes(statement.id) ? 'selected' : ''}`}
                  draggable
                  onDragStart={() => { dragStatement.current = statement.id; }}
                >
                  <div className="statement-head">
                    <label className="checkbox" title="Select statement">
                      <input
                        type="checkbox"
                        checked={selectedStatementIds.includes(statement.id)}
                        onChange={() => undefined}
                        onClick={(event) => selectStatement(statement, event)}
                      />
                      <span />
                    </label>
                    <Badge tone="accent">{statement.format.toUpperCase()}</Badge>
                    <div className="spacer" />
                    <div className="stmt-labels">
                      {statement.labelIds.map((id) => {
                        const label = labels.find((l) => l.id === id);
                        return label ? (
                          <span key={id} className="label-pill" style={{ borderColor: label.color, color: label.color }}>
                            {label.name}
                          </span>
                        ) : null;
                      })}
                    </div>
                  </div>

                  <button className="statement-title" onClick={() => open(statement.id)}>
                    {statement.name}
                  </button>
                  <div className="tiny muted truncate" title={statement.filename}>{statement.filename}</div>
                  {statement.description && <div className="tiny dim clamp-2">{statement.description}</div>}

                  <div className="stmt-meta">
                    <span>{statement.groupPath}</span>
                    <span>·</span>
                    <span>{statement.transactionCount} txns</span>
                    <span>·</span>
                    <span>{statement.periodFrom ? `${formatDate(statement.periodFrom)} → ${formatDate(statement.periodTo ?? '')}` : 'No period'}</span>
                  </div>

                  <div className="stmt-figures">
                    <div>
                      <span className="tiny muted">Received</span>
                      <strong className="positive">{formatPaise(statement.income)}</strong>
                    </div>
                    <div>
                      <span className="tiny muted">Spent</span>
                      <strong>{formatPaise(statement.expense)}</strong>
                    </div>
                    <div>
                      <span className="tiny muted">Net</span>
                      <strong className={statement.net >= 0 ? 'positive' : 'negative'}>{formatPaise(statement.net)}</strong>
                    </div>
                  </div>

                  <div className="statement-actions">
                    <button className="btn ghost small" onClick={() => open(statement.id)}>
                      Open
                    </button>
                    <button className="btn ghost small" onClick={() => openEditor(statement)}>
                      <Icon name="edit" size={13} /> Edit
                    </button>
                    <button
                      className="btn ghost icon small"
                      title="Export this statement"
                      onClick={() => {
                        setSelectedStatementIds([statement.id]);
                        setExportOpen(true);
                      }}
                    >
                      <Icon name="download" size={14} />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <Card flush>
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th style={{ width: 34 }}>
                        <SelectionCheckbox
                          checked={allVisibleSelected}
                          indeterminate={someVisibleSelected}
                          label="Select all statements in this view"
                          onChange={() =>
                            allVisibleSelected
                              ? setSelectedStatementIds(
                                  selectedStatementIds.filter(
                                    (id) => !items.some((item) => item.id === id),
                                  ),
                                )
                              : selectAllVisible()
                          }
                        />
                      </th>
                      <th>Statement</th>
                      <th>Group</th>
                      <th>Period</th>
                      <th style={{ textAlign: 'right' }}>Txns</th>
                      <th style={{ textAlign: 'right' }}>Received</th>
                      <th style={{ textAlign: 'right' }}>Spent</th>
                      <th style={{ textAlign: 'right' }}>Net</th>
                      <th>Format</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((statement) => (
                      <tr
                        key={statement.id}
                        className={selectedStatementIds.includes(statement.id) ? 'selected' : ''}
                      >
                        <td>
                          <SelectionCheckbox
                            checked={selectedStatementIds.includes(statement.id)}
                            label={`Select ${statement.name}`}
                            onChange={(event) => selectStatement(statement, event)}
                          />
                        </td>
                        <td>
                          <button className="link-button" onClick={() => open(statement.id)}>
                            {statement.name}
                          </button>
                          <div className="tiny muted truncate" style={{ maxWidth: 280 }}>{statement.filename}</div>
                        </td>
                        <td className="tiny dim">{statement.groupPath}</td>
                        <td className="tiny dim">
                          {statement.periodFrom ? `${formatDate(statement.periodFrom)} → ${formatDate(statement.periodTo ?? '')}` : '—'}
                        </td>
                        <td className="num">{statement.transactionCount}</td>
                        <td className="num positive">{formatPaise(statement.income)}</td>
                        <td className="num">{formatPaise(statement.expense)}</td>
                        <td className={`num ${statement.net >= 0 ? 'positive' : 'negative'}`}>{formatPaise(statement.net)}</td>
                        <td><Badge>{statement.format.toUpperCase()}</Badge></td>
                        <td>
                          <div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                            <button className="btn ghost icon small" onClick={() => openEditor(statement)} aria-label="Edit statement">
                              <Icon name="edit" size={14} />
                            </button>
                            <button className="btn ghost icon small" onClick={() => open(statement.id)} aria-label="Open statement">
                              <Icon name="chevronRight" size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      </div>

      {selectedStatementIds.length > 0 && (
        <div className="selection-bar">
          <div className="selection-count">
            <strong>{selectedStatementIds.length}</strong>
            <span className="tiny">selected</span>
          </div>
          <div className="selection-stats">
            <Stat label="Transactions" value={String(selectedTotals.count)} />
            <Stat label="Spent" value={formatPaise(selectedTotals.expense)} />
            <Stat label="Received" value={formatPaise(selectedTotals.income)} />
            <Stat label="Net" value={formatPaise(selectedTotals.net)} />
          </div>
          <div className="spacer" />
          <button className="btn primary small" onClick={() => onNavigate('analytics')}>
            <Icon name="sparkles" size={14} /> Analyse selection
          </button>
          <button className="btn small" onClick={() => { setMoveTarget(selected[0]?.groupId ?? ''); setMoveOpen(true); }}>
            Move to group
          </button>
          <button className="btn small" onClick={() => { setLabelTarget(''); setLabelOpen(true); }}>
            Add labels
          </button>
          <button
            className="btn small"
            onClick={() => {
              setRenameBase(selected.length === 1 ? selected[0].name : '');
              setRenameOpen(true);
            }}
          >
            <Icon name="edit" size={14} /> Rename
          </button>
          <button className="btn small" onClick={() => setExportOpen(true)}>
            Export
          </button>
          <button className="btn danger small" onClick={() => setDeleteOpen(true)}>
            Delete
          </button>
          <button className="btn ghost icon small" onClick={clearSelection} aria-label="Clear selection">
            <Icon name="close" size={14} />
          </button>
        </div>
      )}

      <Modal
        open={Boolean(editTarget)}
        title="Statement details"
        subtitle={editTarget ? `${editTarget.filename} · ${editTarget.format.toUpperCase()}` : undefined}
        onClose={() => setEditTarget(null)}
        actions={
          <>
            <button className="btn ghost" onClick={() => setEditTarget(null)}>Cancel</button>
            <button className="btn primary" onClick={() => void saveEditor()} disabled={busy}>
              {busy ? 'Saving…' : 'Save'}
            </button>
          </>
        }
      >
        {editTarget && (
          <div className="stack">
            <div className="field">
              <label htmlFor="stmt-name">Statement name</label>
              <input id="stmt-name" className="input" value={editName} maxLength={120}
                onChange={(e) => setEditName(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="stmt-desc">Description</label>
              <textarea id="stmt-desc" className="input" rows={3} value={editDescription}
                placeholder="e.g. Semester 1 expenses and trip refunds"
                onChange={(e) => setEditDescription(e.target.value)} />
            </div>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="stmt-group">Group</label>
                <select id="stmt-group" className="select" value={editGroup}
                  onChange={(e) => setEditGroup(e.target.value)}>
                  <option value="">Ungrouped</option>
                  {groupOptions(groups).map((option) => (
                    <option key={option.id} value={option.id}>{option.label}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Labels</label>
                <div className="tag-list" style={{ paddingTop: 4 }}>
                  {labels.length === 0 && <span className="tiny muted">No labels yet — create some in Labels.</span>}
                  {labels.map((label) => {
                    const active = editLabels.includes(label.id);
                    return (
                      <button
                        key={label.id}
                        className={`chip ${active ? 'active' : ''}`}
                        onClick={() =>
                          setEditLabels(active
                            ? editLabels.filter((id) => id !== label.id)
                            : [...editLabels, label.id])
                        }
                      >
                        <span className="group-dot" style={{ background: label.color }} />
                        {label.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            <div className="filter-panel">
              <div className="kv"><span className="k">Imported</span><span className="v">{new Date(editTarget.importedAt).toLocaleString()}</span></div>
              <div className="kv"><span className="k">File size</span><span className="v">{Math.max(1, Math.round(editTarget.fileSize / 1024))} KB</span></div>
              <div className="kv"><span className="k">Duplicates skipped</span><span className="v">{editTarget.duplicateCount}</span></div>
              <div className="row" style={{ marginTop: 8 }}>
                <button className="btn ghost small" onClick={() => void api.download(`/api/statements/${editTarget.id}/file`, `${editTarget.name}.${editTarget.format}`)}>
                  <Icon name="download" size={13} /> Download original file
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={renameOpen}
        title={selectedStatementIds.length === 1 ? 'Rename statement' : `Rename ${selectedStatementIds.length} statements`}
        subtitle={
          selectedStatementIds.length === 1
            ? undefined
            : 'Each statement gets this name plus a number: “Semester 1”, “Semester 2”…'
        }
        onClose={() => setRenameOpen(false)}
        actions={
          <>
            <button className="btn ghost" onClick={() => setRenameOpen(false)}>Cancel</button>
            <button
              className="btn primary"
              onClick={() => void runRename()}
              disabled={busy || !renameBase.trim()}
            >
              {busy ? 'Renaming…' : 'Rename'}
            </button>
          </>
        }
      >
        <div className="field">
          <label htmlFor="bulk-rename">Name</label>
          <input
            id="bulk-rename"
            className="input"
            value={renameBase}
            maxLength={100}
            autoFocus
            placeholder="e.g. Semester 1"
            onChange={(e) => setRenameBase(e.target.value)}
          />
        </div>
        <p className="tiny muted">
          Only the display name changes. Filenames, transactions and labels stay as they are.
        </p>
      </Modal>

      <Modal
        open={moveOpen}
        title="Move selected statements"
        subtitle={`${selectedStatementIds.length} statement(s)`}
        onClose={() => setMoveOpen(false)}
        actions={
          <>
            <button className="btn ghost" onClick={() => setMoveOpen(false)}>Cancel</button>
            <button className="btn primary" onClick={() => void runBulk('move')} disabled={busy}>
              {busy ? 'Moving…' : 'Move'}
            </button>
          </>
        }
      >
        <div className="field">
          <label htmlFor="move-group">Target group</label>
          <select id="move-group" className="select" value={moveTarget} onChange={(e) => setMoveTarget(e.target.value)}>
            <option value="">Ungrouped</option>
            {groupOptions(groups).map((option) => (
              <option key={option.id} value={option.id}>{option.label}</option>
            ))}
          </select>
        </div>
        <p className="tiny muted">Groups only organise statements — removing a group never deletes them.</p>
      </Modal>

      <Modal
        open={labelOpen}
        title="Add labels"
        subtitle={`${selectedStatementIds.length} statement(s)`}
        onClose={() => setLabelOpen(false)}
        actions={
          <>
            <button className="btn ghost" onClick={() => setLabelOpen(false)}>Cancel</button>
            <button className="btn primary" onClick={() => void runBulk('label')} disabled={busy || !labelTarget}>
              {busy ? 'Applying…' : 'Add label'}
            </button>
          </>
        }
      >
        <div className="field">
          <label htmlFor="label-target">Label</label>
          <select id="label-target" className="select" value={labelTarget} onChange={(e) => setLabelTarget(e.target.value)}>
            <option value="">Choose a label…</option>
            {labels.map((label) => (
              <option key={label.id} value={label.id}>{label.name}</option>
            ))}
          </select>
        </div>
        {labels.length === 0 && (
          <p className="tiny muted">No labels yet. Create one in the Labels section first.</p>
        )}
      </Modal>

      <Modal
        open={exportOpen}
        title="Export selection"
        subtitle={`${selectedStatementIds.length} statement(s) · deduplicated`}
        onClose={() => setExportOpen(false)}
        actions={
          <>
            <button className="btn ghost" onClick={() => setExportOpen(false)}>Cancel</button>
            <button className="btn primary" onClick={() => void exportSelection()} disabled={busy}>
              {busy ? 'Preparing…' : 'Download'}
            </button>
          </>
        }
      >
        <div className="stack">
          {(['xlsx', 'csv', 'pdf'] as const).map((format) => (
            <label key={format} className={`radio-card ${exportFormat === format ? 'active' : ''}`}>
              <input
                type="radio"
                name="export-format"
                checked={exportFormat === format}
                onChange={() => setExportFormat(format)}
              />
              <div>
                <strong>{format === 'xlsx' ? 'Excel workbook' : format === 'csv' ? 'CSV data' : 'PDF report'}</strong>
                <div className="tiny muted">
                  {format === 'xlsx'
                    ? 'Transactions, monthly totals and category breakdown'
                    : format === 'csv'
                      ? 'Every transaction, one row each'
                      : 'Summary, statements, categories and merchants'}
                </div>
              </div>
            </label>
          ))}
        </div>
      </Modal>

      <Modal
        open={deleteOpen}
        title="Delete selected statements?"
        subtitle="This cannot be undone"
        onClose={() => setDeleteOpen(false)}
        actions={
          <>
            <button className="btn ghost" onClick={() => setDeleteOpen(false)}>Cancel</button>
            <button className="btn danger" onClick={() => void runBulk('delete')} disabled={busy}>
              {busy ? 'Deleting…' : `Delete ${selectedStatementIds.length} statement(s)`}
            </button>
          </>
        }
      >
        <p style={{ fontSize: 13 }}>
          Their {selectedTotals.count} transactions will be removed from every chart and budget.
          The original files stay archived on this device.
        </p>
      </Modal>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="selection-stat">
      <span className="tiny muted">{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function groupTree(groups: Group[], parentId: string | null = null, depth = 0): Array<{ group: Group; depth: number }> {
  if (depth > 12) return [];
  return groups
    .filter((g) => (g.parentId ?? null) === parentId)
    .flatMap((group) => [
      { group, depth },
      ...groupTree(groups, group.id, depth + 1),
    ]);
}
