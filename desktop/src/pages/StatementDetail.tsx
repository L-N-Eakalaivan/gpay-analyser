import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/api';
import { Badge, Card, EmptyState, Modal, SectionHeading } from '../components/ui';
import { Icon } from '../components/icons';
import { ChartTooltip } from '../components/ChartTooltip';
import { formatDate, formatPaise, initials } from '../lib/format';
import { categoryColor, categoryName, ruleset, subcategories } from '../lib/ruleset';
import { useApp } from '../state/AppStore';
import type { ApiTransaction, StatementDetailResponse } from '../lib/types';

type Tab = 'overview' | 'transactions' | 'breakdown' | 'info';

export function StatementDetail({ statementId, onBack }: { statementId: string; onBack: () => void }) {
  const { changeCategory, updateStatement, groups, labels, notify, removeStatement, statements, openStatement } = useApp();
  const [detail, setDetail] = useState<StatementDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>('overview');
  const [editing, setEditing] = useState<ApiTransaction | null>(null);
  const [category, setCategory] = useState('food_dining');
  const [subcategory, setSubcategory] = useState('Food Delivery');
  const [saving, setSaving] = useState(false);
  const [metaOpen, setMetaOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [groupId, setGroupId] = useState('');
  const [labelIds, setLabelIds] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const body = await api.statementDetail(statementId);
      setDetail(body);
      setName(body.statement.name);
      setDescription(body.statement.description ?? '');
      setGroupId(body.statement.groupId ?? '');
      setLabelIds(body.statement.labelIds);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not load the statement', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify, statementId]);

  useEffect(() => {
    void load();
  }, [load]);

  // A different statement means a fresh table: old filters and search no longer apply.
  useEffect(() => {
    setSearch('');
    setCategoryFilter(null);
  }, [statementId]);

  const analysis = detail?.analysis;
  const statement = detail?.statement;

  const dailyData = useMemo(
    () => (analysis?.daily ?? []).map((d) => ({
      date: d.date.slice(5),
      spend: d.expense / 100,
      income: d.income / 100,
    })),
    [analysis],
  );

  const categoryFacets = useMemo(() => {
    const tally = new Map<string, number>();
    for (const txn of detail?.transactions ?? []) {
      tally.set(txn.category, (tally.get(txn.category) ?? 0) + 1);
    }
    return [...tally.entries()]
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count || categoryName(a.category).localeCompare(categoryName(b.category)));
  }, [detail]);

  const transactions = useMemo(() => {
    const rows = (detail?.transactions ?? []).filter(
      (t) => !categoryFilter || t.category === categoryFilter,
    );
    if (!search.trim()) return rows;
    const needle = search.toLowerCase();
    return rows.filter((t) =>
      [t.merchant, t.description, t.category, formatPaise(t.amount)]
        .join(' ')
        .toLowerCase()
        .includes(needle),
    );
  }, [detail, search, categoryFilter]);

  // Totals and dates follow the current chips and search, so a filtered slice can be checked.
  const totals = useMemo(() => {
    let income = 0;
    let expense = 0;
    let from: string | null = null;
    let to: string | null = null;
    for (const txn of transactions) {
      if (txn.amount > 0) income += txn.amount;
      else expense += Math.abs(txn.amount);
      if (!from || txn.date < from) from = txn.date;
      if (!to || txn.date > to) to = txn.date;
    }
    return { income, expense, from, to };
  }, [transactions]);

  const openEditor = (txn: ApiTransaction) => {
    setEditing(txn);
    setCategory(txn.category);
    setSubcategory(txn.subcategory);
  };

  const saveCategory = async () => {
    if (!editing) return;
    setSaving(true);
    try {
      await changeCategory(editing.id, category, subcategory, true);
      setEditing(null);
      await load();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not update the category', 'error');
    } finally {
      setSaving(false);
    }
  };

  const saveMeta = async () => {
    if (!statement) return;
    setSaving(true);
    try {
      await updateStatement(statement.id, {
        name: name.trim() || statement.name,
        description: description.trim() || null,
        groupId: groupId || null,
        labelIds,
      });
      setMetaOpen(false);
      await load();
      notify('Statement updated', 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not update the statement', 'error');
    } finally {
      setSaving(false);
    }
  };

  const exportStatement = async (format: 'xlsx' | 'csv' | 'pdf') => {
    if (!statement) return;
    try {
      await api.downloadPost(
        '/api/statements/export',
        { ids: [statement.id], format, title: statement.name },
        `${statement.name}.${format}`,
      );
      notify(`${format.toUpperCase()} export downloaded`, 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Export failed', 'error');
    }
  };

  if (loading && !detail) {
    return (
      <Card>
        <div className="stack">
          <div className="skeleton" style={{ height: 24, width: '40%' }} />
          <div className="skeleton" style={{ height: 120 }} />
        </div>
      </Card>
    );
  }

  if (!detail || !statement || !analysis) {
    return (
      <Card>
        <EmptyState
          icon="alert"
          title="Statement not found"
          body="It may have been deleted on this device."
          action={<button className="btn primary" onClick={onBack}>Back to library</button>}
        />
      </Card>
    );
  }

  const summary = analysis.summary;

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <button className="btn ghost small" onClick={onBack}>
          <Icon name="chevronLeft" size={14} /> Library
        </button>
        {statements.length > 1 && (
          <select
            className="select"
            style={{ width: 'auto', maxWidth: 220, height: 32 }}
            value={statement.id}
            onChange={(e) => openStatement(e.target.value)}
            aria-label="Switch statement"
          >
            {statements.map((entry) => (
              <option key={entry.id} value={entry.id}>{entry.name}</option>
            ))}
          </select>
        )}
        <div style={{ minWidth: 0 }}>
          <SectionHeading
            eyebrow={`${statement.format.toUpperCase()} · ${statement.groupPath}`}
            title={statement.name}
            description={`${statement.filename} · imported ${new Date(statement.importedAt).toLocaleString()}`}
          />
        </div>
        <div className="spacer" />
        <button className="btn small" onClick={() => setMetaOpen(true)}>
          <Icon name="edit" size={14} /> Edit details
        </button>
        <button className="btn small" onClick={() => void api.download(`/api/statements/${statement.id}/file`, statement.filename)}>
          <Icon name="download" size={14} /> Original file
        </button>
        <button className="btn small" onClick={() => void exportStatement('xlsx')}>Excel</button>
        <button className="btn small" onClick={() => void exportStatement('pdf')}>PDF</button>
        <button
          className="btn danger small"
          onClick={async () => {
            if (!window.confirm(`Delete "${statement.name}" and its ${statement.transactionCount} transactions? The original file is archived.`)) return;
            try {
              await removeStatement(statement.id);
              onBack();
            } catch (error) {
              notify(error instanceof Error ? error.message : 'Could not delete', 'error');
            }
          }}
        >
          <Icon name="trash" size={14} />
        </button>
      </div>

      <div className="stat-strip">
        <Metric label="Money received" value={formatPaise(summary.income)} tone="positive" />
        <Metric label="Money sent" value={formatPaise(summary.sent)} />
        <Metric label="After refunds" value={formatPaise(summary.expensesAfterRefunds)} />
        <Metric label="Net" value={formatPaise(summary.net)} tone={summary.net >= 0 ? 'positive' : 'negative'} />
        <Metric label="Average" value={formatPaise(summary.average)} />
        <Metric label="Median" value={formatPaise(summary.median)} />
        <Metric label="Highest" value={summary.highest ? formatPaise(summary.highest.amount) : '—'} hint={summary.highest?.merchant} />
        <Metric label="Lowest" value={summary.lowest ? formatPaise(summary.lowest.amount) : '—'} hint={summary.lowest?.merchant} />
      </div>

      <div className="tabs">
        {(['overview', 'transactions', 'breakdown', 'info'] as Tab[]).map((item) => (
          <button key={item} className={tab === item ? 'active' : ''} onClick={() => setTab(item)}>
            {item === 'overview' ? 'Overview' : item === 'transactions' ? `Transactions (${detail.transactions.length})` : item === 'breakdown' ? 'Breakdown' : 'Information'}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="stack" style={{ gap: 16 }}>
          <Card title="Daily spending" subtitle="Zero-filled across the statement period">
            {dailyData.length === 0 ? (
              <EmptyState icon="report" title="No daily activity" />
            ) : (
              <div style={{ height: 220 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={dailyData} margin={{ top: 6, right: 6, left: -14, bottom: 0 }}>
                    <defs>
                      <linearGradient id="detail-spend" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="hsl(var(--chart-1))" stopOpacity={0.3} />
                        <stop offset="100%" stopColor="hsl(var(--chart-1))" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 6" stroke="hsl(var(--border))" vertical={false} />
                    <XAxis dataKey="date" tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
                    <YAxis tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} tickLine={false} axisLine={false} />
                    <Tooltip content={<ChartTooltip valueFormat={(value) => formatPaise(Math.round(Number(value) * 100))} />} />
                    <Area type="monotone" dataKey="spend" name="Sent" stroke="hsl(var(--chart-1))" strokeWidth={2} fill="url(#detail-spend)" />
                    <Area type="monotone" dataKey="income" name="Received" stroke="#22C55E" strokeWidth={1.4} fill="transparent" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>

          <div className="grid-2">
            <Card title="Monthly trend" subtitle="Income vs spending in this statement">
              <div style={{ height: 200 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analysis.monthly.map((m) => ({ month: m.month, income: m.income / 100, expense: m.expense / 100 }))} margin={{ left: -18 }}>
                    <CartesianGrid strokeDasharray="3 6" stroke="hsl(var(--border))" vertical={false} />
                    <XAxis dataKey="month" tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} tickLine={false} axisLine={false} />
                    <YAxis tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} tickLine={false} axisLine={false} />
                    <Tooltip content={<ChartTooltip valueFormat={(value) => formatPaise(Math.round(Number(value) * 100))} />} />
                    <Bar dataKey="income" name="Income" fill="#22C55E" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="expense" name="Spent" fill="hsl(var(--chart-1))" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card title="Incoming vs outgoing" subtitle={`${summary.incomingCount} in · ${summary.outgoingCount} out`}>
              <div className="kv"><span className="k">Refunds</span><span className="v">{summary.refundCount} · {formatPaise(summary.refunds)}</span></div>
              <div className="kv"><span className="k">Transfers</span><span className="v">{summary.transfers} · {formatPaise(summary.transferTotal)}</span></div>
              <div className="kv"><span className="k">Categories used</span><span className="v">{analysis.categories.length}</span></div>
              <div className="kv"><span className="k">Merchants</span><span className="v">{analysis.merchants.length}</span></div>
              <div className="kv"><span className="k">Period</span><span className="v">{analysis.from ? `${formatDate(analysis.from)} → ${formatDate(analysis.to ?? '')}` : '—'}</span></div>
              <div className="kv"><span className="k">Overlaps detected</span><span className="v">{analysis.duplicateCount}</span></div>
            </Card>
          </div>
        </div>
      )}

      {tab === 'transactions' && (
        <Card
          title="Complete transaction history"
          subtitle="Correct categories inline — changes flow into every chart and budget"
          actions={
            <div className="search">
              <Icon name="search" size={14} />
              <input className="input" placeholder="Search this statement" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
          }
          flush
        >
          <div
            className="row"
            style={{ flexWrap: 'wrap', gap: 10, padding: '0 14px 10px', fontSize: 11.5 }}
          >
            <span className="muted">
              {transactions.length === detail.transactions.length
                ? `${transactions.length} transactions`
                : `${transactions.length} of ${detail.transactions.length} transactions`}
            </span>
            <span className="badge" style={{ color: 'hsl(var(--success))' }}>
              <span className="dot" style={{ background: 'hsl(var(--success))' }} />
              In {formatPaise(totals.income)}
            </span>
            <span className="badge">
              <span className="dot" style={{ background: 'hsl(var(--muted-foreground))' }} />
              Out {formatPaise(totals.expense)}
            </span>
            <span className="badge">
              Net {formatPaise(totals.income - totals.expense, { sign: true })}
            </span>
            {totals.from && totals.to && (
              <span className="muted">
                {formatDate(totals.from)} → {formatDate(totals.to)}
              </span>
            )}
          </div>

          <div className="row" style={{ flexWrap: 'wrap', gap: 6, padding: '0 14px 12px' }}>
            {categoryFacets.map((facet) => {
              const active = categoryFilter === facet.category;
              return (
                <button
                  key={facet.category}
                  className={`chip ${active ? 'active' : ''}`}
                  aria-pressed={active}
                  onClick={() => setCategoryFilter(active ? null : facet.category)}
                >
                  <span className="dot" style={{ background: categoryColor(facet.category) }} />
                  {categoryName(facet.category)}
                  <span className="tiny muted">{facet.count}</span>
                </button>
              );
            })}
          </div>
          <div className="table-wrap" style={{ maxHeight: '58vh' }}>
            <table className="data">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Merchant</th>
                  <th>Category</th>
                  <th style={{ textAlign: 'right' }}>Amount</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {transactions.length === 0 && (
                  <tr>
                    <td colSpan={5} className="tiny muted" style={{ textAlign: 'center', padding: '24px 0' }}>
                      No transactions match this filter.
                    </td>
                  </tr>
                )}
                {transactions.map((txn) => (
                  <tr key={txn.id}>
                    <td className="mono tiny">{formatDate(txn.date)}</td>
                    <td>
                      <div className="cell-merchant">
                        <span className="avatar">{initials(txn.merchant)}</span>
                        <div style={{ minWidth: 0 }}>
                          <div className="truncate" style={{ fontWeight: 540 }}>{txn.merchant}</div>
                          <div className="tiny muted truncate" style={{ maxWidth: 340 }} title={txn.description}>{txn.description}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className="badge" style={{ color: categoryColor(txn.category) }}>
                        <span className="dot" style={{ background: categoryColor(txn.category) }} />
                        {categoryName(txn.category)}
                      </span>
                      <div className="tiny muted">{txn.subcategory}</div>
                    </td>
                    <td className={`num ${txn.amount > 0 ? 'positive' : ''}`}>{formatPaise(txn.amount, { sign: txn.amount > 0 })}</td>
                    <td>
                      <button className="btn ghost icon small" onClick={() => openEditor(txn)} aria-label="Edit category">
                        <Icon name="edit" size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'breakdown' && (
        <div className="grid-2">
          <Card title="Category breakdown" subtitle="Share of spending">
            {analysis.categories.length === 0 ? (
              <EmptyState icon="info" title="No expenses in this statement" />
            ) : (
              <>
                <div style={{ height: 210 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={analysis.categories}
                        dataKey="total"
                        nameKey="name"
                        innerRadius={52}
                        outerRadius={82}
                        paddingAngle={2}
                        stroke="transparent"
                      >
                        {analysis.categories.map((entry) => (
                          <Cell key={entry.category} fill={entry.color} />
                        ))}
                      </Pie>
                      <Tooltip content={<ChartTooltip valueFormat={(value) => formatPaise(Number(value))} />} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="stack" style={{ gap: 6 }}>
                  {analysis.categories.slice(0, 8).map((entry) => (
                    <div key={entry.category} className="kv">
                      <span className="k">
                        <span className="dot" style={{ background: entry.color, display: 'inline-block', marginRight: 6 }} />
                        {entry.name}
                      </span>
                      <span className="v">{formatPaise(entry.total)} · {entry.share.toFixed(1)}%</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </Card>

          <Card title="Merchant breakdown" subtitle="Top 12 by spend" flush>
            <div className="table-wrap" style={{ maxHeight: 380 }}>
              <table className="data">
                <thead>
                  <tr><th>Merchant</th><th style={{ textAlign: 'right' }}>Spent</th><th style={{ textAlign: 'right' }}>Visits</th></tr>
                </thead>
                <tbody>
                  {analysis.merchants.slice(0, 12).map((merchant) => (
                    <tr key={merchant.merchant}>
                      <td>
                        <div style={{ fontWeight: 540 }}>{merchant.merchant}</div>
                        <div className="tiny muted">{categoryName(merchant.category)}</div>
                      </td>
                      <td className="num">{formatPaise(merchant.total)}</td>
                      <td className="num muted">{merchant.count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {tab === 'info' && (
        <div className="grid-2">
          <Card title="Statement information">
            <div className="kv"><span className="k">Name</span><span className="v">{statement.name}</span></div>
            <div className="kv"><span className="k">Original filename</span><span className="v truncate">{statement.filename}</span></div>
            <div className="kv"><span className="k">Format</span><span className="v">{statement.format.toUpperCase()}</span></div>
            <div className="kv"><span className="k">Imported</span><span className="v">{new Date(statement.importedAt).toLocaleString()}</span></div>
            <div className="kv"><span className="k">Statement period</span><span className="v">{statement.periodFrom ? `${formatDate(statement.periodFrom)} → ${formatDate(statement.periodTo ?? '')}` : '—'}</span></div>
            <div className="kv"><span className="k">Transactions</span><span className="v">{statement.transactionCount}</span></div>
            <div className="kv"><span className="k">Duplicates skipped at import</span><span className="v">{statement.duplicateCount}</span></div>
            <div className="kv"><span className="k">File size</span><span className="v">{Math.max(1, Math.round(statement.fileSize / 1024))} KB</span></div>
            <div className="kv"><span className="k">Group</span><span className="v">{statement.groupPath}</span></div>
            <div className="kv"><span className="k">Labels</span><span className="v">{statement.labelIds.map((id) => labels.find((l) => l.id === id)?.name).filter(Boolean).join(', ') || '—'}</span></div>
          </Card>

          <Card title="Import history" subtitle="Every attempt is recorded">
            {detail.history.length === 0 ? (
              <EmptyState icon="info" title="No history" />
            ) : (
              <div className="stack" style={{ gap: 8 }}>
                {detail.history.map((entry) => (
                  <div key={`${entry.created_at}-${entry.status}`} className="filter-panel">
                    <div className="row">
                      <Badge tone={entry.status === 'committed' ? 'success' : 'warning'}>{entry.status}</Badge>
                      <span className="tiny muted">{new Date(entry.created_at).toLocaleString()}</span>
                    </div>
                    <div className="tiny">{entry.filename} · {entry.format.toUpperCase()}</div>
                    <div className="tiny muted">
                      {entry.imported_count} imported · {entry.duplicate_count} duplicates · {entry.skipped_count} issues
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      <Modal
        open={Boolean(editing)}
        title="Correct category"
        subtitle={editing ? `${editing.merchant} · ${formatDate(editing.date)} · ${formatPaise(editing.amount)}` : undefined}
        onClose={() => setEditing(null)}
        actions={
          <>
            <button className="btn ghost" onClick={() => setEditing(null)}>Cancel</button>
            <button className="btn primary" onClick={() => void saveCategory()} disabled={saving}>
              {saving ? 'Saving…' : 'Save category'}
            </button>
          </>
        }
      >
        <div className="grid-2">
          <div className="field">
            <label htmlFor="detail-category">Category</label>
            <select
              id="detail-category"
              className="select"
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setSubcategory(subcategories(e.target.value)[0] ?? 'Needs Review');
              }}
            >
              {ruleset.categories.map((entry) => (
                <option key={entry.id} value={entry.id}>{entry.name}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="detail-sub">Subcategory</label>
            <select id="detail-sub" className="select" value={subcategory} onChange={(e) => setSubcategory(e.target.value)}>
              {subcategories(category).map((sub) => (
                <option key={sub} value={sub}>{sub}</option>
              ))}
            </select>
          </div>
        </div>
      </Modal>

      <Modal
        open={metaOpen}
        title="Edit statement"
        onClose={() => setMetaOpen(false)}
        actions={
          <>
            <button className="btn ghost" onClick={() => setMetaOpen(false)}>Cancel</button>
            <button className="btn primary" onClick={() => void saveMeta()} disabled={saving}>
              {saving ? 'Saving…' : 'Save'}
            </button>
          </>
        }
      >
        <div className="stack">
          <div className="field">
            <label htmlFor="detail-name">Name</label>
            <input id="detail-name" className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="detail-desc">Description</label>
            <textarea id="detail-desc" className="input" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="detail-group">Group</label>
            <select id="detail-group" className="select" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
              <option value="">Ungrouped</option>
              {groups.map((group) => (
                <option key={group.id} value={group.id}>{group.name}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Labels</label>
            <div className="tag-list">
              {labels.map((label) => {
                const active = labelIds.includes(label.id);
                return (
                  <button
                    key={label.id}
                    className={`chip ${active ? 'active' : ''}`}
                    onClick={() => setLabelIds(active ? labelIds.filter((id) => id !== label.id) : [...labelIds, label.id])}
                  >
                    <span className="group-dot" style={{ background: label.color }} />
                    {label.name}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}

function Metric({
  label,
  value,
  tone,
  hint,
}: {
  label: string;
  value: string;
  tone?: 'positive' | 'negative';
  hint?: string;
}) {
  return (
    <div className="metric">
      <span className="tiny muted">{label}</span>
      <strong className={tone ?? ''}>{value}</strong>
      {hint && <span className="tiny muted truncate">{hint}</span>}
    </div>
  );
}
