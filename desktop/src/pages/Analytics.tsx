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
import type { Page } from '../App';
import { api } from '../lib/api';
import { Badge, Card, EmptyState, Modal, SectionHeading, Spinner } from '../components/ui';
import { Icon } from '../components/icons';
import { ChartTooltip } from '../components/ChartTooltip';
import { formatDate, formatPaise } from '../lib/format';
import { categoryColor, categoryName } from '../lib/ruleset';
import { useApp } from '../state/AppStore';
import type { AnalysisResponse } from '../lib/types';

export function Analytics({ onNavigate }: { onNavigate: (page: Page) => void }) {
  const {
    statements,
    groups,
    labels,
    selectedStatementIds,
    toggleStatement,
    setSelectedStatementIds,
    clearSelection,
    notify,
  } = useApp();
  const [result, setResult] = useState<AnalysisResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportFormat, setExportFormat] = useState<'xlsx' | 'csv' | 'pdf'>('xlsx');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (selectedStatementIds.length === 0) {
      setResult(null);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const body = await api.analyzeStatements(selectedStatementIds);
      setResult(body);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not analyse this selection');
    } finally {
      setLoading(false);
    }
  }, [selectedStatementIds]);

  useEffect(() => {
    void load();
  }, [load]);

  const analysis = result?.analysis;
  const totals = useMemo(() => {
    if (!analysis) return null;
    return analysis;
  }, [analysis]);

  const selectGroup = (groupId: string) => {
    const descendantIds = new Set([groupId]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const group of groups) {
        if (group.parentId && descendantIds.has(group.parentId) && !descendantIds.has(group.id)) {
          descendantIds.add(group.id);
          changed = true;
        }
      }
    }
    const ids = statements.filter((s) => s.groupId && descendantIds.has(s.groupId)).map((s) => s.id);
    if (ids.length === 0) {
      notify('That group has no statements yet.', 'info');
      return;
    }
    setSelectedStatementIds(ids);
    setPickerOpen(false);
  };

  const exportSelection = async () => {
    setBusy(true);
    try {
      await api.downloadPost(
        '/api/statements/export',
        { ids: selectedStatementIds, format: exportFormat },
        `gpay-analysis.${exportFormat}`,
      );
      setExportOpen(false);
      notify(`${exportFormat.toUpperCase()} export downloaded`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Export failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const nameOf = (id: string) =>
    result?.statements.find((s) => s.id === id)?.name ?? 'Unknown statement';

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <SectionHeading
          title="Selection analytics"
          description="Every figure is computed from the selected statements, deduplicated so an overlapping payment is counted once."
        />
        <div className="spacer" />
        <button className="btn small" onClick={() => setPickerOpen(true)}>
          <Icon name="filter" size={14} /> Choose statements
        </button>
        {selectedStatementIds.length > 0 && (
          <>
            <button className="btn small" onClick={() => setExportOpen(true)}>
              <Icon name="download" size={14} /> Export
            </button>
            <button className="btn small" onClick={() => onNavigate('comparisons')}>
              <Icon name="sort" size={14} /> Compare
            </button>
            <button className="btn ghost icon small" onClick={clearSelection} aria-label="Clear selection">
              <Icon name="close" size={14} />
            </button>
          </>
        )}
      </div>

      {selectedStatementIds.length > 0 && (
        <div className="selection-chips">
          {selectedStatementIds.map((id) => (
            <button key={id} className="chip active" onClick={() => toggleStatement(id)} title="Remove from selection">
              {nameOf(id)} <Icon name="close" size={11} />
            </button>
          ))}
        </div>
      )}

      {selectedStatementIds.length === 0 ? (
        <Card>
          <EmptyState
            icon="sparkles"
            title="Select statements to analyse"
            body="Pick one statement, several, or an entire group. Combined statistics deduplicate overlapping imports automatically."
            action={
              <div className="row" style={{ justifyContent: 'center' }}>
                <button className="btn primary" onClick={() => setPickerOpen(true)}>Choose statements</button>
                <button className="btn ghost" onClick={() => onNavigate('library')}>Open library</button>
              </div>
            }
          />
        </Card>
      ) : loading && !result ? (
        <Card><div className="stack"><Spinner /><span className="tiny muted">Running the shared engine…</span></div></Card>
      ) : error ? (
        <Card>
          <EmptyState icon="alert" title="Could not analyse this selection" body={error}
            action={<button className="btn primary" onClick={() => void load()}>Retry</button>} />
        </Card>
      ) : totals && analysis ? (
        <>
          <div className="stat-strip">
            <Metric label="Money received" value={formatPaise(analysis.summary.income)} tone="positive" />
            <Metric label="Money sent" value={formatPaise(analysis.summary.sent)} />
            <Metric label="After refunds" value={formatPaise(analysis.summary.expensesAfterRefunds)} />
            <Metric label="Net cash flow" value={formatPaise(analysis.summary.net)} tone={analysis.summary.net >= 0 ? 'positive' : 'negative'} />
            <Metric label="Transactions" value={String(analysis.summary.count)} hint={`${analysis.duplicateCount} duplicate(s) excluded`} />
            <Metric label="Average" value={formatPaise(analysis.summary.average)} />
            <Metric label="Median" value={formatPaise(analysis.summary.median)} />
            <Metric
              label="Highest"
              value={analysis.summary.highest ? formatPaise(analysis.summary.highest.amount) : '—'}
              hint={analysis.summary.highest?.merchant}
            />
            <Metric
              label="Lowest"
              value={analysis.summary.lowest ? formatPaise(analysis.summary.lowest.amount) : '—'}
              hint={analysis.summary.lowest?.merchant}
            />
          </div>

          <div className="row tiny muted">
            <Badge tone="accent">{analysis.from ? `${formatDate(analysis.from)} → ${formatDate(analysis.to ?? '')}` : 'No period'}</Badge>
            <span>{analysis.statements.length} statement(s)</span>
            <span>·</span>
            <span>{analysis.summary.refundCount} refund(s) {formatPaise(analysis.summary.refunds)}</span>
            <span>·</span>
            <span>{analysis.summary.transfers} transfer(s) {formatPaise(analysis.summary.transferTotal)}</span>
            {loading && <Spinner />}
          </div>

          <div className="grid-2">
            <Card title="Monthly flow" subtitle="Income and spending across the selection">
              <div style={{ height: 220 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analysis.monthly.map((m) => ({ month: m.month, income: m.income / 100, expense: m.expense / 100 }))} margin={{ left: -16 }}>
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

            <Card title="Category mix" subtitle="Share of deduplicated spending">
              <div style={{ height: 220 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={analysis.categories} dataKey="total" nameKey="name" innerRadius={54} outerRadius={84} paddingAngle={2} stroke="transparent">
                      {analysis.categories.map((entry) => <Cell key={entry.category} fill={entry.color} />)}
                    </Pie>
                    <Tooltip content={<ChartTooltip valueFormat={(value) => formatPaise(Number(value))} />} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="stack" style={{ gap: 4 }}>
                {analysis.categories.slice(0, 5).map((entry) => (
                  <div key={entry.category} className="kv">
                    <span className="k"><span className="dot" style={{ background: entry.color, display: 'inline-block', marginRight: 6 }} />{entry.name}</span>
                    <span className="v">{formatPaise(entry.total)} · {entry.share.toFixed(1)}%</span>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          <Card title="Daily spending" subtitle="Zero-filled across the selected period">
            <div style={{ height: 190 }}>
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={analysis.daily.map((d) => ({ date: d.date.slice(5), spend: d.expense / 100, income: d.income / 100 }))} margin={{ left: -16 }}>
                  <defs>
                    <linearGradient id="selection-spend" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="hsl(var(--chart-1))" stopOpacity={0.3} />
                      <stop offset="100%" stopColor="hsl(var(--chart-1))" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 6" stroke="hsl(var(--border))" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
                  <YAxis tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} tickLine={false} axisLine={false} />
                  <Tooltip content={<ChartTooltip valueFormat={(value) => formatPaise(Math.round(Number(value) * 100))} />} />
                  <Area type="monotone" dataKey="spend" name="Sent" stroke="hsl(var(--chart-1))" strokeWidth={2} fill="url(#selection-spend)" />
                  <Area type="monotone" dataKey="income" name="Received" stroke="#22C55E" strokeWidth={1.3} fill="transparent" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <div className="grid-2">
            <Card title="Weekly spending" subtitle="Monday-start weeks">
              <div style={{ height: 190 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={analysis.weekly.map((w) => ({ week: w.week.slice(5), expense: w.expense / 100 }))} margin={{ left: -16 }}>
                    <CartesianGrid strokeDasharray="3 6" stroke="hsl(var(--border))" vertical={false} />
                    <XAxis dataKey="week" tick={{ fontSize: 9, fill: 'hsl(var(--muted-foreground))' }} tickLine={false} axisLine={false} />
                    <YAxis tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} tickLine={false} axisLine={false} />
                    <Tooltip content={<ChartTooltip valueFormat={(value) => formatPaise(Math.round(Number(value) * 100))} />} />
                    <Bar dataKey="expense" name="Spent" fill="hsl(var(--chart-2))" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card title="Top merchants" subtitle="Deduplicated, all selected statements" flush>
              <div className="table-wrap" style={{ maxHeight: 250 }}>
                <table className="data">
                  <thead><tr><th>Merchant</th><th>Category</th><th style={{ textAlign: 'right' }}>Spent</th><th style={{ textAlign: 'right' }}>Visits</th></tr></thead>
                  <tbody>
                    {analysis.merchants.slice(0, 10).map((merchant) => (
                      <tr key={merchant.merchant}>
                        <td style={{ fontWeight: 540 }}>{merchant.merchant}</td>
                        <td className="tiny" style={{ color: categoryColor(merchant.category) }}>{categoryName(merchant.category)}</td>
                        <td className="num">{formatPaise(merchant.total)}</td>
                        <td className="num muted">{merchant.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>

          <div className="grid-2">
            <Card title="Category table" subtitle="Every category in the selection" flush>
              <div className="table-wrap" style={{ maxHeight: 320 }}>
                <table className="data">
                  <thead><tr><th>Category</th><th style={{ textAlign: 'right' }}>Spent</th><th style={{ textAlign: 'right' }}>Share</th><th style={{ textAlign: 'right' }}>Txns</th></tr></thead>
                  <tbody>
                    {analysis.categories.map((row) => (
                      <tr key={row.category}>
                        <td><span className="dot" style={{ background: row.color, display: 'inline-block', marginRight: 6 }} />{row.name}</td>
                        <td className="num">{formatPaise(row.total)}</td>
                        <td className="num">{row.share.toFixed(1)}%</td>
                        <td className="num muted">{row.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>

            <Card title="Statements in this selection" subtitle="Each contributes to the totals above" flush>
              <div className="table-wrap" style={{ maxHeight: 320 }}>
                <table className="data">
                  <thead><tr><th>Statement</th><th style={{ textAlign: 'right' }}>Txns</th><th style={{ textAlign: 'right' }}>Sent</th><th style={{ textAlign: 'right' }}>Received</th></tr></thead>
                  <tbody>
                    {result.statements.map((statement) => {
                      const stats = analysis.statements.find((s) => s.id === statement.id);
                      return (
                        <tr key={statement.id}>
                          <td>
                            <div style={{ fontWeight: 540 }}>{statement.name}</div>
                            <div className="tiny muted">{statement.groupPath}</div>
                          </td>
                          <td className="num">{stats?.count ?? statement.transactionCount}</td>
                          <td className="num">{formatPaise(stats?.expense ?? statement.expense)}</td>
                          <td className="num positive">{formatPaise(stats?.income ?? statement.income)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>

          {(analysis.duplicates.length > 0 || analysis.overlap.length > 0) && (
            <Card title="Overlap and duplicates" subtitle="What was excluded so totals stay honest">
              {analysis.overlap.length > 0 && (
                <div className="stack" style={{ gap: 6, marginBottom: 10 }}>
                  {analysis.overlap.map((overlap) => (
                    <div key={`${overlap.aId}-${overlap.bId}`} className="kv">
                      <span className="k">{nameOf(overlap.aId)} ↔ {nameOf(overlap.bId)}</span>
                      <span className="v">{formatDate(overlap.from)} → {formatDate(overlap.to)} ({overlap.days} days)</span>
                    </div>
                  ))}
                </div>
              )}
              <div className="table-wrap" style={{ maxHeight: 200 }}>
                <table className="data">
                  <thead><tr><th>Merchant</th><th>Date</th><th>Reason</th><th>Counted from</th><th style={{ textAlign: 'right' }}>Amount</th></tr></thead>
                  <tbody>
                    {analysis.duplicates.map((duplicate) => (
                      <tr key={duplicate.transactionId}>
                        <td>{duplicate.merchant}</td>
                        <td className="mono tiny">{formatDate(duplicate.date)}</td>
                        <td><Badge tone="warning">{duplicate.reason}</Badge></td>
                        <td className="tiny muted">{nameOf(duplicate.matchedStatementId)}</td>
                        <td className="num">{formatPaise(duplicate.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      ) : null}

      <Modal open={pickerOpen} title="Choose statements" subtitle="Selection updates analytics immediately" onClose={() => setPickerOpen(false)}
        actions={<button className="btn primary" onClick={() => setPickerOpen(false)}>Done</button>}>
        <div className="stack">
          {groups.length > 0 && (
            <>
              <div className="tiny muted" style={{ textTransform: 'uppercase', letterSpacing: '0.08em' }}>Groups</div>
              <div className="tag-list">
                {groups.map((group) => (
                  <button key={group.id} className="chip" onClick={() => selectGroup(group.id)}>
                    <span className="group-dot" style={{ background: group.color }} />
                    {group.name}
                    <span className="muted">{group.count ?? 0}</span>
                  </button>
                ))}
              </div>
            </>
          )}
          <div className="tiny muted" style={{ textTransform: 'uppercase', letterSpacing: '0.08em' }}>Statements</div>
          {statements.length === 0 && <p className="tiny muted">Import a statement first.</p>}
          <div className="stack" style={{ gap: 6 }}>
            {statements.map((statement) => {
              const active = selectedStatementIds.includes(statement.id);
              return (
                <label key={statement.id} className={`picker-row ${active ? 'active' : ''}`}>
                  <input type="checkbox" checked={active} onChange={() => toggleStatement(statement.id)} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="row" style={{ gap: 6 }}>
                      <strong className="truncate">{statement.name}</strong>
                      {statement.labelIds.map((id) => {
                        const label = labels.find((l) => l.id === id);
                        return label ? <span key={id} className="label-pill" style={{ borderColor: label.color, color: label.color }}>{label.name}</span> : null;
                      })}
                    </div>
                    <div className="tiny muted truncate">
                      {statement.groupPath} · {statement.transactionCount} txns · {statement.periodFrom ? formatDate(statement.periodFrom) : '—'}
                    </div>
                  </div>
                  <span className="tiny">{formatPaise(statement.expense)}</span>
                </label>
              );
            })}
          </div>
          <div className="row">
            <button className="btn ghost small" onClick={() => setSelectedStatementIds(statements.map((s) => s.id))}>Select all</button>
            <button className="btn ghost small" onClick={clearSelection}>Clear</button>
          </div>
        </div>
      </Modal>

      <Modal open={exportOpen} title="Export analysis" subtitle={`${selectedStatementIds.length} statement(s)`} onClose={() => setExportOpen(false)}
        actions={
          <>
            <button className="btn ghost" onClick={() => setExportOpen(false)}>Cancel</button>
            <button className="btn primary" onClick={() => void exportSelection()} disabled={busy}>
              {busy ? 'Preparing…' : 'Download'}
            </button>
          </>
        }>
        <div className="stack">
          {(['xlsx', 'csv', 'pdf'] as const).map((format) => (
            <label key={format} className={`radio-card ${exportFormat === format ? 'active' : ''}`}>
              <input type="radio" name="analysis-export" checked={exportFormat === format} onChange={() => setExportFormat(format)} />
              <div>
                <strong>{format === 'xlsx' ? 'Excel workbook' : format === 'csv' ? 'CSV data' : 'PDF report'}</strong>
                <div className="tiny muted">
                  {format === 'pdf'
                    ? 'Summary, statements, categories and top merchants'
                    : 'All transactions from the selected statements'}
                </div>
              </div>
            </label>
          ))}
        </div>
      </Modal>
    </div>
  );
}

function Metric({ label, value, tone, hint }: { label: string; value: string; tone?: 'positive' | 'negative'; hint?: string }) {
  return (
    <div className="metric">
      <span className="tiny muted">{label}</span>
      <strong className={tone ?? ''}>{value}</strong>
      {hint && <span className="tiny muted truncate">{hint}</span>}
    </div>
  );
}
