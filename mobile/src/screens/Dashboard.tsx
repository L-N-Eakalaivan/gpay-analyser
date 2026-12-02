import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  buildAnalytics,
  budgetStatus,
  daysInMonth,
  formatMonth,
  formatPaise,
  monthlyTotals,
  recurringMonthlyCommitment,
  detectRecurring,
} from '@gpay-analyser/engine';
import { useApp } from '../state/AppStore';
import { Button, Card, Chip, Donut, EmptyState, ProgressBar, SectionTitle } from '../components/ui';
import { categoryColor, categoryName, ruleset } from '../lib/ruleset';
import { radius, spacing } from '../theme';
import type { NavigateOptions, Tab } from '../navigation';

function monthKey(offset: number): string {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1));
  return d.toISOString().slice(0, 7);
}

function anchor(month: string): string {
  const today = new Date().toISOString().slice(0, 10);
  if (month === today.slice(0, 7)) return today;
  return `${month}-${String(daysInMonth(month)).padStart(2, '0')}`;
}

export function Dashboard({ onNavigate }: { onNavigate: (tab: Tab, options?: NavigateOptions) => void }) {
  const { transactions, budgets, palette } = useApp();

  const latest = transactions[0]?.date.slice(0, 7) ?? new Date().toISOString().slice(0, 7);
  const [month, setMonth] = useState(latest);

  const months = useMemo(() => {
    const keys = new Set<string>([month, latest]);
    transactions.forEach((t) => keys.add(t.date.slice(0, 7)));
    return [...keys].sort().reverse().slice(0, 8);
  }, [transactions, month, latest]);

  const monthTxns = useMemo(
    () => transactions.filter((t) => t.date.startsWith(month)),
    [transactions, month],
  );

  const analytics = useMemo(
    () => buildAnalytics(monthTxns, ruleset, { today: anchor(month) }),
    [monthTxns, month],
  );

  const overall = useMemo(() => {
    const totals = monthlyTotals(transactions);
    const recurring = detectRecurring(transactions, { today: new Date().toISOString().slice(0, 10) });
    return { totals, recurring, commitment: recurringMonthlyCommitment(recurring) };
  }, [transactions]);

  const budgetRows = useMemo(() => {
    const engineBudgets = budgets.map((b) => ({ id: b.id, category: b.category, limit: b.limit }));
    return budgetStatus(transactions, engineBudgets, month, ruleset, { today: anchor(month) });
  }, [transactions, budgets, month]);

  const donut = analytics.expenses.slice(0, 5);
  const trend = overall.totals.slice(-6);
  const maxTrend = Math.max(1, ...trend.map((m) => Math.max(m.expense, m.income)));
  const recent = monthTxns.slice(0, 5);
  const netPositive = analytics.summary.net >= 0;

  const budgetTone = (percent: number) => (percent >= 100 ? 'over' : percent >= 80 ? 'watch' : 'normal');

  return (
    <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.lg, paddingBottom: 120 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {months.map((option) => (
          <Chip
            key={option}
            label={formatMonth(option)}
            active={option === month}
            onPress={() => setMonth(option)}
          />
        ))}
      </ScrollView>

      <Card>
        <Text style={{ color: palette.muted, fontSize: 11.5, letterSpacing: 1, textTransform: 'uppercase' }}>
          Net this month
        </Text>
        <Text
          style={{
            color: netPositive ? palette.text : palette.negative,
            fontSize: 36,
            fontWeight: '700',
            marginTop: 4,
            letterSpacing: -1.4,
          }}
        >
          {formatPaise(analytics.summary.net)}
        </Text>
        <View style={{ flexDirection: 'row', gap: spacing.lg, marginTop: spacing.md }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: palette.muted, fontSize: 11 }}>Money in</Text>
            <Text style={{ color: palette.positive, fontSize: 15, fontWeight: '600' }}>
              {formatPaise(analytics.summary.income)}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: palette.muted, fontSize: 11 }}>Money out</Text>
            <Text style={{ color: palette.text, fontSize: 15, fontWeight: '600' }}>
              {formatPaise(analytics.summary.expense)}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: palette.muted, fontSize: 11 }}>Saved</Text>
            <Text style={{ color: palette.textDim, fontSize: 15, fontWeight: '600' }}>
              {analytics.summary.savingsRate.toFixed(0)}%
            </Text>
          </View>
        </View>
      </Card>

      {analytics.summary.uncategorisedCount > 0 ? (
        <Pressable onPress={() => onNavigate('transactions', { needsReview: true })}>
          <Card style={{ borderColor: palette.warning }}>
            <Text style={{ color: palette.warning, fontWeight: '600', fontSize: 13 }}>
              {analytics.summary.uncategorisedCount} transaction(s) need a category
            </Text>
            <Text style={{ color: palette.muted, fontSize: 12, marginTop: 3 }}>
              Tap to review — the engine remembers merchants you correct.
            </Text>
          </Card>
        </Pressable>
      ) : null}

      <Card>
        <SectionTitle title="Category mix" subtitle={`${formatMonth(month)} spending`} />
        {donut.length === 0 ? (
          <EmptyState title="No spending yet" body="Import a statement to see the breakdown." />
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.lg }}>
            <Donut data={donut.map((c) => ({ value: c.total, color: c.color }))} size={124} />
            <View style={{ flex: 1, gap: 7 }}>
              {donut.map((category) => (
                <View key={category.category} style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
                  <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: category.color }} />
                  <Text style={{ color: palette.textDim, fontSize: 12, flex: 1 }} numberOfLines={1}>
                    {category.name}
                  </Text>
                  <Text style={{ color: palette.muted, fontSize: 11.5 }}>{category.share.toFixed(0)}%</Text>
                </View>
              ))}
            </View>
          </View>
        )}
      </Card>

      <Card>
        <SectionTitle title="Six month trend" subtitle="Income against spending" />
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 128, gap: 10 }}>
          {trend.map((row) => (
            <View key={row.month} style={{ flex: 1, alignItems: 'center', gap: 3 }}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 104 }}>
                <View
                  style={{
                    width: 8,
                    height: Math.max(3, (row.income / maxTrend) * 100),
                    backgroundColor: palette.accent,
                    borderRadius: 3,
                  }}
                />
                <View
                  style={{
                    width: 8,
                    height: Math.max(3, (row.expense / maxTrend) * 100),
                    backgroundColor: palette.negative,
                    borderRadius: 3,
                    opacity: 0.85,
                  }}
                />
              </View>
              <Text style={{ color: palette.muted, fontSize: 9.5 }}>
                {formatMonth(row.month).split(' ')[0]}
              </Text>
            </View>
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: 16, marginTop: spacing.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 8, height: 8, borderRadius: 3, backgroundColor: palette.accent }} />
            <Text style={{ color: palette.muted, fontSize: 11 }}>Income</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 8, height: 8, borderRadius: 3, backgroundColor: palette.negative }} />
            <Text style={{ color: palette.muted, fontSize: 11 }}>Spending</Text>
          </View>
        </View>
      </Card>

      <Card>
        <SectionTitle
          title="Budgets"
          subtitle={budgetRows.length ? `${formatMonth(month)} progress` : 'No budgets yet'}
          right={
            <Pressable onPress={() => onNavigate('budgets')}>
              <Text style={{ color: palette.accent, fontSize: 12 }}>Manage</Text>
            </Pressable>
          }
        />
        {budgetRows.length === 0 ? (
          <EmptyState title="Set a monthly limit" body="Budgets use your transaction categories." />
        ) : (
          <View style={{ gap: spacing.md }}>
            {budgetRows.slice(0, 3).map((row) => (
              <View key={row.budgetId} style={{ gap: 5 }}>
                <View style={{ flexDirection: 'row' }}>
                  <Text style={{ color: palette.textDim, fontSize: 12, flex: 1 }}>{row.name}</Text>
                  <Text style={{ color: palette.muted, fontSize: 11.5 }}>
                    {formatPaise(row.spent)} / {formatPaise(row.limit)}
                  </Text>
                </View>
                <ProgressBar value={row.percentUsed} tone={budgetTone(row.percentUsed)} />
              </View>
            ))}
          </View>
        )}
      </Card>

      <Card>
        <SectionTitle
          title="Recent"
          subtitle={`${monthTxns.length} transactions`}
          right={
            <Pressable onPress={() => onNavigate('transactions')}>
              <Text style={{ color: palette.accent, fontSize: 12 }}>All</Text>
            </Pressable>
          }
        />
        {recent.length === 0 ? (
          <EmptyState title="Nothing here yet" body="Import a GPay statement to get started." />
        ) : (
          <View style={{ gap: 2 }}>
            {recent.map((txn) => (
              <View
                key={txn.id}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  paddingVertical: 9,
                  borderBottomWidth: StyleSheet.hairlineWidth,
                  borderBottomColor: palette.border,
                }}
              >
                <View
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: 10,
                    backgroundColor: palette.surfaceAlt,
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginRight: 10,
                  }}
                >
                  <View
                    style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: categoryColor(txn.category) }}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: palette.text, fontSize: 13, fontWeight: '500' }} numberOfLines={1}>
                    {txn.merchant}
                  </Text>
                  <Text style={{ color: palette.muted, fontSize: 10.5 }} numberOfLines={1}>
                    {txn.date} · {categoryName(txn.category)}
                  </Text>
                </View>
                <Text
                  style={{
                    color: txn.amount > 0 ? palette.positive : palette.text,
                    fontSize: 13,
                    fontWeight: '600',
                  }}
                >
                  {formatPaise(txn.amount)}
                </Text>
              </View>
            ))}
          </View>
        )}
      </Card>

      {overall.recurring.length > 0 ? (
        <Card>
          <SectionTitle
            title="Recurring"
            subtitle={`${formatPaise(overall.commitment)} committed monthly`}
          />
          <View style={{ gap: 8 }}>
            {overall.recurring.slice(0, 4).map((item) => (
              <View key={item.merchant} style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: palette.textDim, fontSize: 12.5 }}>{item.merchant}</Text>
                  <Text style={{ color: palette.muted, fontSize: 10.5 }}>
                    {item.cadence} · next {item.nextExpected}
                  </Text>
                </View>
                <Text style={{ color: palette.text, fontSize: 12.5, fontWeight: '600' }}>
                  {formatPaise(item.amount)}
                </Text>
              </View>
            ))}
          </View>
        </Card>
      ) : null}

      <View style={{ flexDirection: 'row', gap: spacing.md }}>
        <Button label="Import statement" onPress={() => onNavigate('library')} />
      </View>
    </ScrollView>
  );
}
