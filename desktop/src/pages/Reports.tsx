import { useMemo, useState } from 'react';
import { useApp } from '../state/AppStore';
import { api } from '../lib/api';
import { Badge, Card, EmptyState, Progress } from '../components/ui';
import { Icon } from '../components/icons';
import {
  formatMonth,
  formatPaise,
  formatPercent,
  monthOptions,
  yearOptions,
} from '../lib/format';
import { categoryColor, categoryName } from '../lib/ruleset';
import {
  latestMonth,
  useBudgetStatus,
  useMonthlyAnalytics,
  useOverallAnalytics,
} from '../lib/useFinance';

export function Reports() {
  const { transactions, budgets, notify } = useApp();
  const [mode, setMode] = useState<'monthly' | 'yearly'>('monthly');
  const [month, setMonth] = useState(() => latestMonth(transactions));
  const [year, setYear] = useState(() => new Date().getFullYear().toString());
  const [busy, setBusy] = useState('');

  const { analytics } = useMonthlyAnalytics(transactions, month);
  const overall = useOverallAnalytics(transactions);
  const budget = useBudgetStatus(transactions, budgets, month);

  const yearMonths = useMemo(
    () => overall.months.filter((m) => m.month.startsWith(year)),
    [overall.months, year],
  );

  const yearTotals = useMemo(() => {
    const income = yearMonths.reduce((s, m) => s + m.income, 0);
    const expense = yearMonths.reduce((s, m) => s + m.expense, 0);
    return {
      income,
      expense,
      net: income - expense,
      savingsRate: income > 0 ? (income - expense) / income * 100 : 0,
      count: yearMonths.reduce((s, m) => s + m.count, 0),
      averageMonth: yearMonths.length ? Math.round(expense / yearMonths.length) : 0,
    };
  }, [yearMonths]);

  const download = async (kind: 'pdf' | 'excel') => {
    setBusy(kind);
    try {
      if (kind === 'pdf') {
        await api.download(`/api/export/report.pdf?month=${month}`, `gpay-report-${month}.pdf`);
      } else {
        await api.download(
          `/api/export/transactions.xlsx?from=${month}-01&to=${month}-31`,
          `gpay-analyser-${month}.xlsx`,
        );
      }
      notify(`${kind === 'pdf' ? 'PDF report' : 'Excel workbook'} downloaded`, 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Export failed', 'error');
    } finally {
      setBusy('');
    }
  };

  return (
    <>
      <div className="row">
        <div className="pill-toggle" role="tablist" aria-label="Report period">
          <button className={mode === 'monthly' ? 'active' : ''} onClick={() => setMode('monthly')}>Monthly</button>
          <button className={mode === 'yearly' ? 'active' : ''} onClick={() => setMode('yearly')}>Yearly</button>
        </div>

        {mode === 'monthly' ? (
          <select className="select" value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Report month">
            {[...new Set([month, ...monthOptions(36)])].map((option) => (
              <option key={option} value={option}>{formatMonth(option)}</option>
            ))}
          </select>
        ) : (
          <select className="select" value={year} onChange={(e) => setYear(e.target.value)} aria-label="Report year">
            {yearOptions(8).map((option) => (
              <option key={option} value={option}>{option}</option>
            ))}
          </select>
        )}

        <div className="spacer" />
        <button className="btn small" onClick={() => void download('excel')} disabled={busy !== ''}>
          <Icon name="download" size={14} /> Excel
        </button>
        <button className="btn small primary" onClick={() => void download('pdf')} disabled={busy !== '' || mode === 'yearly'}>
          <Icon name="download" size={14} /> {mode === 'yearly' ? 'PDF (monthly only)' : 'PDF report'}
        </button>
      </div>

      {mode === 'monthly' ? (
        <>
          <div className="stat-grid">
            <div className="stat">
              <div className="label">Income</div>
              <div className="value positive">{formatPaise(analytics.summary.income)}</div>
              <div className="delta"><span>{formatMonth(month)}</span></div>
            </div>
            <div className="stat">
              <div className="label">Expenses</div>
              <div className="value">{formatPaise(analytics.summary.expense)}</div>
              <div className="delta"><span>{analytics.summary.count} transactions</span></div>
            </div>
            <div className="stat">
              <div className="label">Net savings</div>
              <div className={`value ${analytics.summary.net >= 0 ? 'positive' : 'negative'}`}>
                {formatPaise(analytics.summary.net)}
              </div>
              <div className="delta"><span>{formatPercent(analytics.summary.savingsRate, 1)} rate</span></div>
            </div>
            <div className="stat">
              <div className="label">Average per day</div>
              <div className="value">{formatPaise(analytics.summary.averageExpense)}</div>
              <div className="delta"><span>across the month</span></div>
            </div>
          </div>

          <div className="grid-2">
            <Card title="Category statement" subtitle={formatMonth(month)} flush>
              {analytics.expenses.length === 0 ? (
                <EmptyState icon="budget" title="No expenses recorded" body="Pick another month or import a statement." />
              ) : (
                <table className="data">
                  <thead>
                    <tr>
                      <th>Category</th>
                      <th style={{ textAlign: 'right' }}>Amount</th>
                      <th style={{ textAlign: 'right' }}>Share</th>
                      <th style={{ width: 160 }}>Weight</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analytics.expenses.map((category) => (
                      <tr key={category.category}>
                        <td>
                          <div className="row" style={{ gap: 8 }}>
                            <span className="dot" style={{ background: categoryColor(category.category), width: 8, height: 8, borderRadius: 99 }} />
                            {category.name}
                          </div>
                          <div className="tiny muted">{category.count} payments</div>
                        </td>
                        <td className="num">{formatPaise(category.total)}</td>
                        <td className="num muted">{formatPercent(category.share, 1)}</td>
                        <td>
                          <Progress value={category.share} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>

            <div className="stack">
              <Card title="Budget performance" subtitle={formatMonth(month)}>
                {budget.status.length === 0 ? (
                  <EmptyState icon="budget" title="No budgets set" body="Create budgets to track them here." />
                ) : (
                  <div className="stack">
                    {budget.status.map((item) => (
                      <div key={item.budgetId}>
                        <div className="row tiny" style={{ marginBottom: 5 }}>
                          <span>{item.name}</span>
                          <span className="spacer" />
                          <span className="muted">{formatPaise(item.spent)} / {formatPaise(item.limit)}</span>
                          <Badge tone={item.status === 'over' ? 'danger' : item.status === 'watch' ? 'warning' : 'success'}>
                            {item.percentUsed.toFixed(0)}%
                          </Badge>
                        </div>
                        <Progress
                          value={item.percentUsed}
                          tone={item.status === 'over' ? 'over' : item.status === 'watch' ? 'watch' : 'normal'}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card title="Recurring commitments" subtitle={`${formatPaise(overall.commitment)} / month`}>
                {analytics.recurring.length === 0 ? (
                  <p className="tiny muted">No subscriptions detected this month.</p>
                ) : (
                  <div className="stack">
                    {analytics.recurring.slice(0, 6).map((item) => (
                      <div className="kv" key={item.merchant}>
                        <span className="k">{item.merchant} · {item.cadence}</span>
                        <span className="v">{formatPaise(item.amount)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          </div>

          <Card title="Top merchants this month" flush>
            {analytics.merchants.length === 0 ? (
              <EmptyState icon="store" title="Nothing to rank" body="No merchant activity in this month." />
            ) : (
              <table className="data">
                <thead>
                  <tr>
                    <th>Merchant</th>
                    <th>Category</th>
                    <th style={{ textAlign: 'right' }}>Spend</th>
                    <th style={{ textAlign: 'right' }}>Visits</th>
                    <th style={{ textAlign: 'right' }}>Average</th>
                  </tr>
                </thead>
                <tbody>
                  {analytics.merchants.slice(0, 10).map((merchant) => (
                    <tr key={merchant.merchant}>
                      <td style={{ fontWeight: 540 }}>{merchant.merchant}</td>
                      <td className="tiny muted">{categoryName(merchant.category)}</td>
                      <td className="num">{formatPaise(merchant.total)}</td>
                      <td className="num">{merchant.count}</td>
                      <td className="num muted">{formatPaise(merchant.average)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </>
      ) : (
        <>
          <div className="stat-grid">
            <div className="stat">
              <div className="label">Year income</div>
              <div className="value positive">{formatPaise(yearTotals.income)}</div>
              <div className="delta"><span>{year}</span></div>
            </div>
            <div className="stat">
              <div className="label">Year expenses</div>
              <div className="value">{formatPaise(yearTotals.expense)}</div>
              <div className="delta"><span>{yearTotals.count} transactions</span></div>
            </div>
            <div className="stat">
              <div className="label">Net saved</div>
              <div className={`value ${yearTotals.net >= 0 ? 'positive' : 'negative'}`}>
                {formatPaise(yearTotals.net)}
              </div>
              <div className="delta"><span>{formatPercent(yearTotals.savingsRate, 1)} of income</span></div>
            </div>
            <div className="stat">
              <div className="label">Average month</div>
              <div className="value">{formatPaise(yearTotals.averageMonth)}</div>
              <div className="delta"><span>spending</span></div>
            </div>
          </div>

          <Card title={`Monthly breakdown · ${year}`} flush>
            {yearMonths.length === 0 ? (
              <EmptyState icon="calendar" title="No data for this year" body="Choose another year or import more statements." />
            ) : (
              <table className="data">
                <thead>
                  <tr>
                    <th>Month</th>
                    <th style={{ textAlign: 'right' }}>Income</th>
                    <th style={{ textAlign: 'right' }}>Expense</th>
                    <th style={{ textAlign: 'right' }}>Net</th>
                    <th style={{ textAlign: 'right' }}>Transactions</th>
                    <th style={{ width: 180 }}>Spend weight</th>
                  </tr>
                </thead>
                <tbody>
                  {yearMonths.map((row) => (
                    <tr key={row.month}>
                      <td style={{ fontWeight: 540 }}>{formatMonth(row.month)}</td>
                      <td className="num" style={{ color: 'hsl(var(--success))' }}>{formatPaise(row.income)}</td>
                      <td className="num">{formatPaise(row.expense)}</td>
                      <td className={`num ${row.net >= 0 ? 'value positive' : 'value negative'}`}>{formatPaise(row.net)}</td>
                      <td className="num muted">{row.count}</td>
                      <td>
                        <Progress value={(row.expense / Math.max(1, yearTotals.expense)) * 100} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>

          <Card title="Annual category mix" subtitle={`${year} · expense share`}>
            {yearMonths.length === 0 ? (
              <EmptyState icon="budget" title="Nothing to summarise" />
            ) : (
              <div className="stack">
                {[
                  ...new Map(
                    transactions
                      .filter((t) => t.date.startsWith(year) && t.type === 'expense')
                      .map((t) => [t.category, t.category]),
                  ).keys(),
                ]
                  .map((category) => {
                    const total = transactions
                      .filter((t) => t.date.startsWith(year) && t.type === 'expense' && t.category === category)
                      .reduce((sum, t) => sum + Math.abs(t.amount), 0);
                    return { category, total };
                  })
                  .sort((a, b) => b.total - a.total)
                  .map((row) => (
                    <div key={row.category}>
                      <div className="row tiny" style={{ marginBottom: 5 }}>
                        <span>{categoryName(row.category)}</span>
                        <span className="spacer" />
                        <span className="muted">{formatPaise(row.total)}</span>
                      </div>
                      <Progress value={(row.total / Math.max(1, yearTotals.expense)) * 100} />
                    </div>
                  ))}
              </div>
            )}
          </Card>
        </>
      )}
    </>
  );
}
