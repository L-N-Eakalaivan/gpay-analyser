import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BellRing,
  CalendarDays,
  FileBarChart,
  Gauge,
  PiggyBank,
  Repeat,
  ShieldCheck,
  Sparkles,
  Store,
  TriangleAlert,
  Upload,
  Wallet,
} from 'lucide-react';
import type { Page } from '../App';
import { useApp } from '../state/AppStore';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Progress } from '../components/ui';
import { EmptyState } from '../components/ui/empty-state';
import { MetricCard } from '../components/MetricCard';
import { ChartTooltip } from '../components/ChartTooltip';
import { Skeleton } from '../components/ui/skeleton';
import {
  formatCompact,
  formatDate,
  formatMonth,
  formatPaise,
  formatPercent,
  initials,
  monthOptions,
} from '../lib/format';
import { categoryColor, categoryName, ruleset } from '../lib/ruleset';
import {
  latestMonth,
  useBudgetStatus,
  useMonthlyAnalytics,
  useOverallAnalytics,
} from '../lib/useFinance';

function SectionCard({
  title,
  subtitle,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section
      className={`flex min-w-0 flex-col rounded-xl border border-border bg-card shadow-card ${className ?? ''}`}
    >
      <header className="flex items-start gap-3 px-5 pb-3 pt-4">
        <div className="min-w-0">
          <h3 className="text-[14px] font-semibold tracking-[-0.015em]">{title}</h3>
          {subtitle && <p className="mt-0.5 truncate text-[11.5px] text-muted-foreground">{subtitle}</p>}
        </div>
        {actions && <div className="ml-auto flex shrink-0 items-center gap-1.5">{actions}</div>}
      </header>
      <div className={`min-w-0 flex-1 ${bodyClassName ?? 'px-5 pb-5'}`}>{children}</div>
    </section>
  );
}

export function Dashboard({ onNavigate }: { onNavigate: (page: Page) => void }) {
  const { transactions, budgets, recurringMerchants, loading } = useApp();
  const defaultMonth = useMemo(() => latestMonth(transactions), [transactions]);
  const [picked, setPicked] = useState<string | null>(null);
  const month = picked ?? defaultMonth;

  const { slice, analytics } = useMonthlyAnalytics(transactions, month);
  const overall = useOverallAnalytics(transactions);
  const budget = useBudgetStatus(transactions, budgets, month);

  const trend = useMemo(
    () =>
      overall.months
        .slice(-12)
        .map((entry) => ({ ...entry, label: formatMonth(entry.month).replace(' 20', " '") })),
    [overall.months],
  );

  const previous = useMemo(() => {
    const [year, mon] = month.split('-').map(Number);
    const key = new Date(Date.UTC(year, mon - 2, 1)).toISOString().slice(0, 7);
    return overall.months.find((entry) => entry.month === key) ?? null;
  }, [month, overall.months]);

  const delta = (current: number, prior: number | undefined) => {
    if (!prior) return 0;
    return ((current - prior) / prior) * 100;
  };

  const donut = useMemo(() => {
    const top = analytics.expenses.slice(0, 6);
    const rest = analytics.expenses.slice(6).reduce((sum, item) => sum + item.total, 0);
    const data = top.map((item) => ({
      name: item.name,
      value: item.total,
      color: item.color,
      share: item.share,
    }));
    if (rest > 0) data.push({ name: 'Other', value: rest, color: 'hsl(var(--muted-foreground) / 0.45)', share: 0 });
    return data;
  }, [analytics.expenses]);

  const daily = useMemo(() => {
    const map = new Map<string, number>();
    for (const transaction of slice) {
      if (transaction.type !== 'expense') continue;
      map.set(transaction.date, (map.get(transaction.date) ?? 0) + Math.abs(transaction.amount));
    }
    return [...map.entries()]
      .sort((a, b) => (a[0] < b[0] ? -1 : 1))
      .map(([date, expense]) => ({ date, expense }));
  }, [slice]);

  const topMerchants = analytics.merchants.slice(0, 7);
  const recent = useMemo(
    () => [...slice].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 7),
    [slice],
  );
  const recurring = overall.recurring.slice(0, 4);
  const summary = analytics.summary;
  const netPositive = summary.net >= 0;
  const monthList = useMemo(
    () => [...new Set([month, ...monthOptions(24)])],
    [month],
  );

  const loadingShell = loading && transactions.length === 0;

  return (
    <>
      {/* period + actions */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2.5">
          <span className="grid size-9 place-items-center rounded-lg border border-border bg-card text-muted-foreground shadow-soft">
            <CalendarDays className="size-4" aria-hidden />
          </span>
          <div>
            <label htmlFor="period" className="block text-[10px] font-medium uppercase tracking-[0.11em] text-muted-foreground">
              Statement period
            </label>
            <select
              id="period"
              className="select -ml-0.5 mt-0.5 h-7 border-0 bg-transparent px-0 pr-6 text-[13.5px] font-medium focus:shadow-none"
              value={month}
              onChange={(event) => setPicked(event.target.value)}
            >
              {monthList.map((option) => (
                <option key={option} value={option}>
                  {formatMonth(option)}
                </option>
              ))}
            </select>
          </div>
        </div>
        <span className="text-[11.5px] text-muted-foreground">
          {slice.length} transaction{slice.length === 1 ? '' : 's'} in {formatMonth(month)}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button variant="ghost" onClick={() => onNavigate('reports')}>
            <FileBarChart className="size-4" aria-hidden /> Reports
          </Button>
          <Button variant="default" onClick={() => onNavigate('library')}>
            <Upload className="size-4" aria-hidden /> Import statement
          </Button>
        </div>
      </div>

      {loadingShell ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-[142px] rounded-xl" />
          ))}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            index={0}
            label="Money in"
            value={summary.income}
            format={(value) => formatPaise(value)}
            icon={ArrowDownLeft}
            tone="positive"
            delta={delta(summary.income, previous?.income)}
            sparkline={trend.map((entry) => entry.income)}
            footnote={`${summary.count} payments this period`}
          />
          <MetricCard
            index={1}
            label="Money out"
            value={summary.expense}
            format={(value) => formatPaise(value)}
            icon={ArrowUpRight}
            tone="neutral"
            delta={delta(summary.expense, previous?.expense)}
            invertDelta
            sparkline={trend.map((entry) => entry.expense)}
            footnote={`Daily average ${formatPaise(summary.averageExpense)}`}
          />
          <MetricCard
            index={2}
            label="Net savings"
            value={summary.net}
            format={(value) => formatPaise(value)}
            icon={PiggyBank}
            tone={netPositive ? 'positive' : 'negative'}
            delta={delta(summary.net, previous ? previous.income - previous.expense : undefined)}
            sparkline={trend.map((entry) => entry.income - entry.expense)}
            footnote={`${formatPercent(summary.savingsRate, 1)} savings rate`}
          />
          <MetricCard
            index={3}
            label="Largest payment"
            value={summary.largestExpense}
            format={(value) => formatPaise(value)}
            icon={Gauge}
            tone="primary"
            footnote={summary.largestExpenseMerchant ?? 'No single large payment'}
            deltaLabel=""
            sparkline={daily.map((entry) => entry.expense)}
          />
        </div>
      )}

      {summary.uncategorisedCount > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-warning/30 bg-warning/[0.07] px-4 py-3">
          <span className="grid size-8 place-items-center rounded-lg bg-warning/15 text-warning">
            <TriangleAlert className="size-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <div className="text-[13px] font-medium">
              {summary.uncategorisedCount} transaction{summary.uncategorisedCount === 1 ? '' : 's'} need a category
            </div>
            <div className="text-[11.5px] text-muted-foreground">
              Categorise them once and the engine remembers the merchant.
            </div>
          </div>
          <Button size="sm" variant="secondary" className="ml-auto" onClick={() => onNavigate('transactions')}>
            Review now
          </Button>
        </div>
      )}

      <div className="grid gap-3 lg:grid-cols-3">
        <SectionCard
          className="lg:col-span-2"
          title="Income vs spending"
          subtitle="Last 12 months, transfers excluded"
          actions={
            <div className="hidden items-center gap-3 text-[11px] text-muted-foreground sm:flex">
              <span className="inline-flex items-center gap-1.5">
                <i className="size-2 rounded-[3px] bg-primary" aria-hidden /> Income
              </span>
              <span className="inline-flex items-center gap-1.5">
                <i className="size-2 rounded-[3px] bg-destructive/70" aria-hidden /> Spending
              </span>
            </div>
          }
        >
          <div className="h-[268px]">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={trend} margin={{ top: 8, right: 6, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="incomeFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.22} />
                    <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 6" vertical={false} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} dy={4} />
                <YAxis
                  tickFormatter={(value: number) => formatCompact(value).replace('.00', '')}
                  tickLine={false}
                  axisLine={false}
                  width={62}
                />
                <Tooltip
                  cursor={{ fill: 'hsl(var(--foreground) / 0.04)' }}
                  content={
                    <ChartTooltip
                      valueFormat={(value) => formatPaise(value)}
                      total
                    />
                  }
                />
                <Bar
                  dataKey="expense"
                  name="Spending"
                  fill="hsl(var(--destructive) / 0.62)"
                  radius={[5, 5, 0, 0]}
                  maxBarSize={26}
                  animationDuration={520}
                />
                <Line
                  type="monotone"
                  dataKey="income"
                  name="Income"
                  stroke="hsl(var(--primary))"
                  strokeWidth={2.2}
                  dot={false}
                  activeDot={{ r: 4, strokeWidth: 0 }}
                  animationDuration={620}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </SectionCard>

        <SectionCard title="Category mix" subtitle={`${formatMonth(month)} spending split`}>
          {donut.length === 0 ? (
            <EmptyState
              icon={Wallet}
              title="No spending this month"
              body="Import a statement to see the category split."
            />
          ) : (
            <>
              <div className="relative h-[176px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={donut}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={54}
                      outerRadius={78}
                      paddingAngle={2}
                      strokeWidth={0}
                      animationDuration={600}
                    >
                      {donut.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip content={<ChartTooltip valueFormat={(value) => formatPaise(value)} />} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
                  <div className="text-[10px] uppercase tracking-[0.1em] text-muted-foreground">Spent</div>
                  <div className="text-[17px] font-semibold tabular-nums tracking-[-0.03em]">
                    {formatCompact(summary.expense).replace('.00', '')}
                  </div>
                </div>
              </div>
              <ul className="mt-3 grid gap-1.5">
                {donut.slice(0, 5).map((entry) => (
                  <li key={entry.name} className="flex items-center gap-2 text-[12px]">
                    <span className="size-2 shrink-0 rounded-[3px]" style={{ background: entry.color }} aria-hidden />
                    <span className="truncate text-muted-foreground">{entry.name}</span>
                    <span className="ml-auto tabular-nums">{formatPaise(entry.value)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </SectionCard>
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        <SectionCard
          className="lg:col-span-2"
          title="Spending rhythm"
          subtitle={`Daily outflow in ${formatMonth(month)}`}
          actions={<Badge variant="outline">{daily.length} active days</Badge>}
        >
          {daily.length === 0 ? (
            <EmptyState icon={CalendarDays} title="Nothing spent yet" body="Expenses will plot here day by day." />
          ) : (
            <div className="h-[236px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={daily} margin={{ top: 8, right: 6, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="spendFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="hsl(var(--chart-4))" stopOpacity={0.3} />
                      <stop offset="100%" stopColor="hsl(var(--chart-4))" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 6" vertical={false} />
                  <XAxis
                    dataKey="date"
                    tickLine={false}
                    axisLine={false}
                    dy={4}
                    tickFormatter={(value: string) => value.slice(8)}
                    interval="preserveStartEnd"
                    minTickGap={24}
                  />
                  <YAxis
                    tickFormatter={(value: number) => formatCompact(value).replace('.00', '')}
                    tickLine={false}
                    axisLine={false}
                    width={62}
                  />
                  <Tooltip
                    cursor={{ stroke: 'hsl(hsl(var(--border-strong)))', strokeDasharray: '3 3' }}
                    content={
                      <ChartTooltip
                        valueFormat={(value) => formatPaise(value)}
                        labelFormat={(value) => formatDate(value)}
                      />
                    }
                  />
                  <Area
                    type="monotone"
                    dataKey="expense"
                    name="Spent"
                    stroke="hsl(var(--chart-4))"
                    strokeWidth={2}
                    fill="url(#spendFill)"
                    activeDot={{ r: 4, strokeWidth: 0 }}
                    animationDuration={560}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </SectionCard>

        <SectionCard
          title="Budget pulse"
          subtitle={budget.status.length ? `${formatMonth(month)} · ${budget.status.length} budgets` : 'No budgets yet'}
          actions={
            <Button size="sm" variant="ghost" onClick={() => onNavigate('budgets')}>
              Manage
            </Button>
          }
        >
          {budget.status.length === 0 ? (
            <EmptyState
              icon={Wallet}
              title="Set your first budget"
              body="Budgets use the same categories as your transactions."
              action={
                <Button size="sm" variant="default" onClick={() => onNavigate('budgets')}>
                  Create budget
                </Button>
              }
            />
          ) : (
            <div className="grid gap-3">
              <div>
                <div className="mb-1.5 flex items-center justify-between text-[11.5px] text-muted-foreground">
                  <span>
                    {formatPaise(budget.totalSpent)} of {formatPaise(budget.totalLimit)}
                  </span>
                  <span className="font-medium text-foreground tabular-nums">{budget.overallPercent.toFixed(0)}%</span>
                </div>
                <Progress
                  value={budget.overallPercent}
                  tone={budget.overallPercent >= 100 ? 'over' : budget.overallPercent >= 80 ? 'watch' : 'normal'}
                />
              </div>
              {budget.status.slice(0, 4).map((item) => (
                <div key={item.budgetId}>
                  <div className="mb-1.5 flex items-center gap-2 text-[11.5px]">
                    <span className="font-medium" style={{ color: item.color }}>
                      {item.name}
                    </span>
                    <span className="ml-auto text-muted-foreground tabular-nums">
                      {formatPaise(item.spent)} / {formatPaise(item.limit)}
                    </span>
                  </div>
                  <Progress
                    value={item.percentUsed}
                    tone={item.status === 'over' ? 'over' : item.status === 'watch' ? 'watch' : 'normal'}
                  />
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <SectionCard
          title="Recent activity"
          subtitle={formatMonth(month)}
          actions={
            <Button size="sm" variant="ghost" onClick={() => onNavigate('transactions')}>
              View all
            </Button>
          }
          bodyClassName=""
        >
          {recent.length === 0 ? (
            <EmptyState icon={Sparkles} title="No transactions yet" body="Import a GPay statement to get started." />
          ) : (
            <ul className="divide-y divide-border/70">
              {recent.map((transaction) => (
                <li key={transaction.id} className="flex items-center gap-3 px-5 py-2.5 transition-colors hover:bg-surface-2/60">
                  <span className="avatar">{initials(transaction.merchant)}</span>
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-medium">{transaction.merchant}</div>
                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <span
                        className="size-1.5 rounded-full"
                        style={{ background: categoryColor(transaction.category) }}
                        aria-hidden
                      />
                      {categoryName(transaction.category)}
                      <span aria-hidden>·</span>
                      {formatDate(transaction.date)}
                    </div>
                  </div>
                  <div
                    className={`ml-auto shrink-0 text-[13px] font-medium tabular-nums ${
                      transaction.amount > 0 ? 'text-success' : ''
                    }`}
                  >
                    {formatPaise(transaction.amount, { sign: transaction.amount > 0 })}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard
          title="Top merchants"
          subtitle={`${formatMonth(month)} by spend`}
          actions={
            <Button size="sm" variant="ghost" onClick={() => onNavigate('merchants')}>
              Details
            </Button>
          }
        >
          {topMerchants.length === 0 ? (
            <EmptyState icon={Store} title="No merchant data" body="Merchants appear once transactions are imported." />
          ) : (
            <div className="h-[236px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={topMerchants} layout="vertical" margin={{ top: 0, right: 12, left: 4, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 6" horizontal={false} />
                  <XAxis
                    type="number"
                    tickFormatter={(value: number) => formatCompact(value).replace('.00', '')}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="merchant"
                    width={106}
                    tickLine={false}
                    axisLine={false}
                    tick={{ fontSize: 11.5 }}
                  />
                  <Tooltip
                    cursor={{ fill: 'hsl(var(--foreground) / 0.04)' }}
                    content={<ChartTooltip valueFormat={(value) => formatPaise(value)} />}
                  />
                  <Bar dataKey="total" name="Spent" radius={[0, 5, 5, 0]} maxBarSize={16} animationDuration={520}>
                    {topMerchants.map((merchant) => (
                      <Cell key={merchant.merchant} fill={categoryColor(merchant.category)} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </SectionCard>
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        <SectionCard
          className="lg:col-span-2"
          title="Recurring payments"
          subtitle={`${formatPaise(overall.commitment)} committed per month`}
          actions={<Badge variant="accent">{overall.recurring.length} detected</Badge>}
        >
          {recurring.length === 0 ? (
            <EmptyState
              icon={Repeat}
              title="No subscriptions detected"
              body="At least three similar payments at a regular interval are needed."
            />
          ) : (
            <ul className="divide-y divide-border/70">
              {recurring.map((item) => (
                <li key={item.merchant} className="flex items-center gap-3 px-5 py-2.5">
                  <span className="avatar">{initials(item.merchant)}</span>
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-medium">{item.merchant}</div>
                    <div className="text-[11px] capitalize text-muted-foreground">
                      {item.cadence} · next {formatDate(item.nextExpected)}
                    </div>
                  </div>
                  <div className="ml-auto text-[13px] font-medium tabular-nums">{formatPaise(item.amount)}</div>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard title="Where to look next" subtitle="Signals from your own data">
          <div className="grid gap-3 text-[12px]">
            {analytics.expenses[0] && (
              <div className="flex gap-2.5">
                <Sparkles className="mt-0.5 size-4 shrink-0" style={{ color: analytics.expenses[0].color }} aria-hidden />
                <p>
                  <strong className="font-medium">{analytics.expenses[0].name}</strong> is your largest category at{' '}
                  {formatPercent(analytics.expenses[0].share, 1)} of spending
                  <span className="block text-[11px] text-muted-foreground">
                    {formatPaise(analytics.expenses[0].total)} across {analytics.expenses[0].count} payments
                  </span>
                </p>
              </div>
            )}
            {summary.largestExpense > 0 && (
              <div className="flex gap-2.5">
                <BellRing className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
                <p>
                  Biggest single payment: <strong className="font-medium">{formatPaise(summary.largestExpense)}</strong>
                  {summary.largestExpenseMerchant ? ` at ${summary.largestExpenseMerchant}` : ''}
                </p>
              </div>
            )}
            {recurringMerchants.length > 0 && (
              <div className="flex gap-2.5">
                <Repeat className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                <p>
                  {recurringMerchants.length} merchants bill you repeatedly — review them before the next cycle.
                </p>
              </div>
            )}
            <div className="flex gap-2.5">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
              <p>{transactions.length} transactions stored locally, encrypted at rest.</p>
            </div>
            <div className="mt-1 border-t border-border pt-3 text-[11px] text-muted-foreground">
              Categories from {ruleset.categories.length} groups · engine shared with Android
            </div>
          </div>
        </SectionCard>
      </div>
    </>
  );
}
