import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { Page } from '../App';
import { api } from '../lib/api';
import { Badge, Card, EmptyState, SectionHeading, Spinner } from '../components/ui';
import { Icon } from '../components/icons';
import { ChartTooltip } from '../components/ChartTooltip';
import { formatPaise } from '../lib/format';
import { useApp } from '../state/AppStore';
import type { ComparisonResult } from '../lib/types';

interface Selection {
  type: 'statement' | 'group';
  id: string;
  name: string;
}

const SERIES_COLORS = [
  'hsl(var(--chart-1))',
  'hsl(var(--chart-2))',
  'hsl(var(--chart-3))',
  'hsl(var(--chart-4))',
  'hsl(var(--chart-5))',
  'hsl(var(--success))',
];

export function Comparisons({ onNavigate }: { onNavigate: (page: Page) => void }) {
  const { statements, groups, selectedStatementIds, notify } = useApp();
  const [selections, setSelections] = useState<Selection[]>(() =>
    selectedStatementIds
      .map((id) => statements.find((s) => s.id === id))
      .filter((s): s is NonNullable<typeof s> => Boolean(s))
      .map((s) => ({ type: 'statement' as const, id: s.id, name: s.name })),
  );
  const [result, setResult] = useState<ComparisonResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const key = useMemo(
    () => selections.map((s) => `${s.type}:${s.id}`).join('|'),
    [selections],
  );

  const load = useCallback(async () => {
    if (selections.length < 2) {
      setResult(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const body = await api.compareSelections(
        selections.map((s) => ({ type: s.type, id: s.id, name: s.name })),
      );
      setResult(body);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not compare these selections');
    } finally {
      setLoading(false);
    }
  }, [selections]);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const add = (selection: Selection) => {
    if (selections.some((s) => s.type === selection.type && s.id === selection.id)) return;
    if (selections.length >= 6) {
      notify('Compare up to six selections at once.', 'info');
      return;
    }
    setSelections([...selections, selection]);
  };

  const toggleStatement = (id: string, name: string) => {
    const existing = selections.find((s) => s.type === 'statement' && s.id === id);
    if (existing) setSelections(selections.filter((s) => !(s.type === 'statement' && s.id === id)));
    else add({ type: 'statement', id, name });
  };

  const toggleGroup = (id: string, name: string) => {
    const existing = selections.find((s) => s.type === 'group' && s.id === id);
    if (existing) setSelections(selections.filter((s) => !(s.type === 'group' && s.id === id)));
    else add({ type: 'group', id, name });
  };

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <SectionHeading
          title="Compare statements & groups"
          description="Pick two to six selections. Differences and percentage changes are measured against the first one."
        />
        <div className="spacer" />
        <button className="btn ghost small" onClick={() => onNavigate('library')}>
          <Icon name="statement" size={14} /> Library
        </button>
      </div>

      <div className="compare-layout">
        <Card title="Selections" subtitle={`${selections.length} of 6`} className="compare-picker">
          {selections.length > 0 && (
            <div className="stack" style={{ gap: 6, marginBottom: 10 }}>
              {selections.map((selection, index) => (
                <div key={`${selection.type}-${selection.id}`} className="picker-row active">
                  <span className="series-dot" style={{ background: SERIES_COLORS[index] }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="truncate" style={{ fontWeight: 540 }}>{selection.name}</div>
                    <div className="tiny muted">{selection.type === 'group' ? 'Group' : 'Statement'}</div>
                  </div>
                  <button
                    className="btn ghost icon small"
                    onClick={() => setSelections(selections.filter((s) => s !== selection))}
                    aria-label="Remove selection"
                  >
                    <Icon name="close" size={13} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {groups.length > 0 && (
            <>
              <div className="tiny muted" style={{ textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 6 }}>Groups</div>
              <div className="tag-list" style={{ marginBottom: 12 }}>
                {groups.map((group) => {
                  const active = selections.some((s) => s.type === 'group' && s.id === group.id);
                  return (
                    <button
                      key={group.id}
                      className={`chip ${active ? 'active' : ''}`}
                      onClick={() => toggleGroup(group.id, group.name)}
                    >
                      <span className="group-dot" style={{ background: group.color }} />
                      {group.name}
                    </button>
                  );
                })}
              </div>
            </>
          )}

          <div className="tiny muted" style={{ textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 6 }}>Statements</div>
          <div className="stack" style={{ gap: 4, maxHeight: 320, overflow: 'auto' }}>
            {statements.length === 0 && <p className="tiny muted">Import statements to compare them.</p>}
            {statements.map((statement) => {
              const active = selections.some((s) => s.type === 'statement' && s.id === statement.id);
              return (
                <button
                  key={statement.id}
                  className={`picker-row ${active ? 'active' : ''}`}
                  onClick={() => toggleStatement(statement.id, statement.name)}
                >
                  <span className={`checkbox ${active ? 'checked' : ''}`} aria-hidden="true">
                    {active && <Icon name="check" size={11} />}
                  </span>
                  <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                    <div className="truncate" style={{ fontWeight: 520 }}>{statement.name}</div>
                    <div className="tiny muted truncate">
                      {statement.groupPath} · {statement.transactionCount} txns · {formatPaise(statement.expense)}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </Card>

        <div className="stack" style={{ gap: 16 }}>
          {selections.length < 2 ? (
            <Card>
              <EmptyState
                icon="sort"
                title="Choose at least two selections"
                body="Compare spending, income, transaction counts, categories, merchants and monthly trends."
              />
            </Card>
          ) : loading && !result ? (
            <Card><div className="stack"><Spinner /><span className="tiny muted">Comparing…</span></div></Card>
          ) : error ? (
            <Card><EmptyState icon="alert" title="Comparison failed" body={error}
              action={<button className="btn primary" onClick={() => void load()}>Retry</button>} /></Card>
          ) : result ? (
            <>
              <Card title="Headline metrics" subtitle="Percentage change is relative to the first selection" flush>
                <div className="table-wrap">
                  <table className="data compare-table">
                    <thead>
                      <tr>
                        <th>Metric</th>
                        {result.entries.map((entry, index) => (
                          <th key={entry.id} style={{ textAlign: 'right' }}>
                            <span className="series-dot" style={{ background: SERIES_COLORS[index], marginRight: 6 }} />
                            {entry.name}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {result.metrics.map((metric) => (
                        <tr key={metric.key}>
                          <td>{metric.label}</td>
                          {metric.values.map((value, index) => (
                            <td key={`${metric.key}-${index}`} className="num">
                              <div>{metric.unit === 'paise' ? formatPaise(value) : value}</div>
                              {index > 0 && metric.changePct[index] !== null && (
                                <div className={`tiny ${metric.changePct[index]! >= 0 ? 'positive' : 'negative'}`}>
                                  {metric.changePct[index]! >= 0 ? '+' : ''}{metric.changePct[index]!.toFixed(1)}%
                                </div>
                              )}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>

              <Card title="Monthly spending" subtitle="Aligned on the union of months">
                <div style={{ height: 240 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                      data={result.months.months.map((month, index) => {
                        const row: Record<string, string | number> = { month };
                        for (const series of result.months.series) row[series.id] = (series.values[index] ?? 0) / 100;
                        return row;
                      })}
                      margin={{ left: -14 }}
                    >
                      <CartesianGrid strokeDasharray="3 6" stroke="hsl(var(--border))" vertical={false} />
                      <XAxis dataKey="month" tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} tickLine={false} axisLine={false} />
                      <YAxis tick={{ fontSize: 10, fill: 'hsl(var(--muted-foreground))' }} tickLine={false} axisLine={false} />
                      <Tooltip content={<ChartTooltip valueFormat={(value) => formatPaise(Math.round(Number(value) * 100))} />} />
                      <Legend formatter={(value: string) => result.entries.find((e) => e.id === value)?.name ?? value} />
                      {result.months.series.map((series, index) => (
                        <Line
                          key={series.id}
                          type="monotone"
                          dataKey={series.id}
                          name={result.entries.find((e) => e.id === series.id)?.name ?? series.id}
                          stroke={SERIES_COLORS[index]}
                          strokeWidth={2}
                          dot={false}
                        />
                      ))}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </Card>

              <Card title="Category comparison" subtitle="Spend per category, with share of each selection" flush>
                <div className="table-wrap" style={{ maxHeight: 320 }}>
                  <table className="data">
                    <thead>
                      <tr>
                        <th>Category</th>
                        {result.entries.map((entry, index) => (
                          <th key={entry.id} style={{ textAlign: 'right' }}>
                            <span className="series-dot" style={{ background: SERIES_COLORS[index], marginRight: 6 }} />
                            {entry.name}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {result.categories.map((category) => (
                        <tr key={category.category}>
                          <td>
                            <span className="dot" style={{ background: category.color, display: 'inline-block', marginRight: 6 }} />
                            {category.name}
                          </td>
                          {category.values.map((value, index) => (
                            <td key={`${category.category}-${index}`} className="num">
                              {formatPaise(value.total)}
                              <div className="tiny muted">{value.share.toFixed(1)}%</div>
                            </td>
                          ))}
                        </tr>
                      ))}
                      {result.categories.length === 0 && (
                        <tr><td colSpan={result.entries.length + 1} className="muted">No expenses in these selections.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </Card>

              <Card title="Merchant comparison" subtitle="Top merchants across all selections" flush>
                <div className="table-wrap" style={{ maxHeight: 300 }}>
                  <table className="data">
                    <thead>
                      <tr>
                        <th>Merchant</th>
                        {result.entries.map((entry, index) => (
                          <th key={entry.id} style={{ textAlign: 'right' }}>
                            <span className="series-dot" style={{ background: SERIES_COLORS[index], marginRight: 6 }} />
                            {entry.name}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {result.merchants.slice(0, 15).map((merchant) => (
                        <tr key={merchant.merchant}>
                          <td>{merchant.merchant}</td>
                          {merchant.values.map((value, index) => (
                            <td key={`${merchant.merchant}-${index}`} className="num">
                              {value.total ? formatPaise(value.total) : '—'}
                              {value.count > 0 && <div className="tiny muted">{value.count} visit(s)</div>}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>

              <div className="row tiny muted">
                <Badge tone="accent">{result.entries.length} selections</Badge>
                {result.entries.map((entry, index) => (
                  <span key={entry.id} className="row" style={{ gap: 5 }}>
                    <span className="series-dot" style={{ background: SERIES_COLORS[index] }} />
                    {entry.name}: {entry.summary.count} txns · {formatPaise(entry.summary.net)} net
                  </span>
                ))}
                <span>· period {result.allMonths.join(', ')}</span>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

