import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { merchantAnalysis } from '@gpay-analyser/engine';
import { useApp } from '../state/AppStore';
import { Badge, Card, EmptyState } from '../components/ui';
import { Icon } from '../components/icons';
import { ChartTooltip } from '../components/ChartTooltip';
import { formatCompact, formatDate, formatPaise, formatPercent, initials } from '../lib/format';
import { categoryColor, categoryName } from '../lib/ruleset';
import { asEngineTransactions } from '../lib/useFinance';

export function Merchants() {
  const { transactions } = useApp();
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<'total' | 'count' | 'average'>('total');

  const rows = useMemo(
    () => merchantAnalysis(asEngineTransactions(transactions), 500),
    [transactions],
  );

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const matched = needle
      ? rows.filter((r) => r.merchant.toLowerCase().includes(needle) || r.category.includes(needle))
      : rows;
    return [...matched].sort((a, b) => b[sort] - a[sort]);
  }, [rows, search, sort]);

  const top = filtered.slice(0, 10);
  const totalSpend = filtered.reduce((sum, r) => sum + r.total, 0);

  return (
    <>
      <div className="stat-grid">
        <div className="stat">
          <div className="label"><Icon name="store" size={13} /> Merchants</div>
          <div className="value">{rows.length}</div>
          <div className="delta"><span>distinct payees</span></div>
        </div>
        <div className="stat">
          <div className="label"><Icon name="wallet" size={13} /> Tracked spend</div>
          <div className="value">{formatPaise(totalSpend)}</div>
          <div className="delta"><span>expenses only</span></div>
        </div>
        <div className="stat">
          <div className="label"><Icon name="repeat" size={13} /> Most frequent</div>
          <div className="value" style={{ fontSize: 21 }}>
            {[...rows].sort((a, b) => b.count - a.count)[0]?.merchant ?? '—'}
          </div>
          <div className="delta"><span>{[...rows].sort((a, b) => b.count - a.count)[0]?.count ?? 0} payments</span></div>
        </div>
        <div className="stat">
          <div className="label"><Icon name="sparkles" size={13} /> Highest average</div>
          <div className="value" style={{ fontSize: 21 }}>
            {[...rows].sort((a, b) => b.average - a.average)[0]?.merchant ?? '—'}
          </div>
          <div className="delta">
            <span>{formatPaise([...rows].sort((a, b) => b.average - a.average)[0]?.average ?? 0)} / visit</span>
          </div>
        </div>
      </div>

      <Card title="Spend concentration" subtitle="Top merchants by total outflow">
        {top.length === 0 ? (
          <EmptyState icon="store" title="No merchants yet" body="Import a statement to analyse where money goes." />
        ) : (
          <div style={{ height: 320 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={top} layout="vertical" margin={{ top: 4, right: 24, left: 8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 6" horizontal={false} />
                <XAxis type="number" tickFormatter={(v: number) => formatCompact(v)} tickLine={false} axisLine={false} />
                <YAxis type="category" dataKey="merchant" width={128} tickLine={false} axisLine={false} tick={{ fontSize: 11.5 }} />
                <Tooltip
                  content={<ChartTooltip valueFormat={(value) => formatPaise(Number(value))} />}
                  cursor={{ fill: 'hsl(var(--surface-2))' }}
                />
                <Bar dataKey="total" name="Spent" radius={[0, 6, 6, 0]} maxBarSize={20}>
                  {top.map((row) => (
                    <Cell key={row.merchant} fill={categoryColor(row.category)} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>

      <Card
        title="Merchant ledger"
        subtitle={`${filtered.length} merchants`}
        flush
        actions={
          <div className="row" style={{ gap: 8 }}>
            <div className="search" style={{ width: 210 }}>
              <Icon name="search" size={15} />
              <input
                className="input"
                placeholder="Search merchant"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{ height: 32 }}
              />
            </div>
            <select
              className="select"
              style={{ height: 32 }}
              value={sort}
              onChange={(e) => setSort(e.target.value as typeof sort)}
              aria-label="Sort merchants"
            >
              <option value="total">Sort by spend</option>
              <option value="count">Sort by visits</option>
              <option value="average">Sort by average</option>
            </select>
          </div>
        }
      >
        {filtered.length === 0 ? (
          <EmptyState icon="search" title="No matching merchants" body="Try a different search term." />
        ) : (
          <div className="table-wrap" style={{ maxHeight: '58vh' }}>
            <table className="data">
              <thead>
                <tr>
                  <th>Merchant</th>
                  <th>Category</th>
                  <th style={{ textAlign: 'right' }}>Spend</th>
                  <th style={{ textAlign: 'right' }}>Visits</th>
                  <th style={{ textAlign: 'right' }}>Average</th>
                  <th style={{ textAlign: 'right' }}>Share</th>
                  <th>Last payment</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <tr key={row.merchant}>
                    <td>
                      <div className="cell-merchant">
                        <span className="avatar">{initials(row.merchant)}</span>
                        <div style={{ fontWeight: 540 }}>{row.merchant}</div>
                      </div>
                    </td>
                    <td>
                      <Badge>
                        <span className="dot" style={{ background: categoryColor(row.category) }} />
                        {categoryName(row.category)}
                      </Badge>
                    </td>
                    <td className="num" style={{ fontWeight: 560 }}>{formatPaise(row.total)}</td>
                    <td className="num">{row.count}</td>
                    <td className="num muted">{formatPaise(row.average)}</td>
                    <td className="num muted">{formatPercent(row.share, 1)}</td>
                    <td className="tiny muted">{formatDate(row.lastDate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
