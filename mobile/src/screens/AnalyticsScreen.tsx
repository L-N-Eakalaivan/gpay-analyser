import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { analyzeSelection, formatDate, formatPaise } from '@gpay-analyser/engine';
import { useApp } from '../state/AppStore';
import { Button, Card, Chip, EmptyState, SectionTitle } from '../components/ui';
import { radius, spacing } from '../theme';
import { ruleset } from '../lib/ruleset';

export function AnalyticsScreen({ onBack }: { onBack?: () => void }) {
  const { palette, transactions, statements, selectedStatementIds } = useApp();
  const [scope, setScope] = useState<'all' | 'selection'>(
    selectedStatementIds.length > 0 ? 'selection' : 'all',
  );

  const scopeIds = useMemo(() => {
    if (scope === 'selection' && selectedStatementIds.length > 0) return selectedStatementIds;
    return statements.map((statement) => statement.id);
  }, [scope, selectedStatementIds, statements]);

  const scoped = useMemo(() => {
    const ids = new Set(scopeIds);
    return transactions.filter((txn) => txn.statementId && ids.has(txn.statementId));
  }, [transactions, scopeIds]);

  const analysis = useMemo(
    () =>
      analyzeSelection(scoped, ruleset, {
        statementIds: scopeIds,
        statements: statements
          .filter((statement) => scopeIds.includes(statement.id))
          .map((statement) => ({
            id: statement.id,
            name: statement.name,
            filename: statement.filename,
            format: statement.format,
            importedAt: statement.createdAt,
            periodFrom: statement.periodFrom,
            periodTo: statement.periodTo,
            groupId: statement.groupId,
            labelIds: statement.labelIds,
          })),
      }),
    [scoped, scopeIds, statements],
  );

  if (statements.length === 0) {
    return (
      <ScrollView contentContainerStyle={{ padding: spacing.lg }}>
        <EmptyState title="No data to analyse" body="Import a statement first — analytics are computed from your own files." />
      </ScrollView>
    );
  }

  const summary = analysis.summary;
  const topCategory = analysis.categories[0]?.total ?? 0;
  const topWeek = Math.max(1, ...analysis.weekly.map((week) => week.expense));

  return (
    <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.md, paddingBottom: 120 }}>
      {onBack && <Button label="← Back to library" variant="ghost" onPress={onBack} />}

      <Card>
        <SectionTitle
          title="Selection analytics"
          subtitle={
            scope === 'all'
              ? `All ${statements.length} statement(s) · ${scoped.length} transactions`
              : `${scopeIds.length} selected statement(s) · ${scoped.length} transactions`
          }
        />
        <View style={{ flexDirection: 'row', gap: 6, marginBottom: spacing.md }}>
          <Chip label="All statements" active={scope === 'all'} onPress={() => setScope('all')} />
          <Chip
            label={`Selection (${selectedStatementIds.length})`}
            active={scope === 'selection'}
            onPress={() => selectedStatementIds.length > 0 && setScope('selection')}
          />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing.md }}>
          <Metric label="Received" value={formatPaise(summary.income)} tone={palette.positive} />
          <Metric label="Sent" value={formatPaise(summary.sent)} tone={palette.negative} />
          <Metric label="After refunds" value={formatPaise(summary.expensesAfterRefunds)} />
          <Metric label="Net" value={formatPaise(summary.net, { sign: true })} tone={summary.net >= 0 ? palette.positive : palette.negative} />
          <Metric label="Transactions" value={String(summary.count)} />
          <Metric label="Average" value={formatPaise(summary.average)} />
          <Metric label="Median" value={formatPaise(summary.median)} />
          <Metric label="Highest" value={summary.highest ? formatPaise(summary.highest.amount) : '—'} />
          <Metric label="Lowest" value={summary.lowest ? formatPaise(summary.lowest.amount) : '—'} />
          <Metric label="Refunds" value={`${summary.refundCount} · ${formatPaise(summary.refunds)}`} />
          <Metric label="Transfers" value={`${summary.transfers} · ${formatPaise(summary.transferTotal)}`} />
          <Metric
            label="Period"
            value={analysis.from && analysis.to ? `${formatDate(analysis.from)} → ${formatDate(analysis.to)}` : '—'}
          />
        </View>
        <Text style={{ color: palette.muted, fontSize: 10.5, marginTop: spacing.sm }}>
          {analysis.duplicateCount} duplicate transaction(s) excluded across statements
          {analysis.overlap.length > 0 ? ` · ${analysis.overlap.length} overlapping file pair(s)` : ''}
        </Text>
      </Card>

      <Card>
        <SectionTitle title="Categories" subtitle={`${analysis.categories.length} categories`} />
        {analysis.categories.length === 0 ? (
          <EmptyState title="No expenses in this selection" />
        ) : (
          analysis.categories.slice(0, 10).map((category) => (
            <View key={category.category} style={{ marginBottom: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: category.color }} />
                <Text style={{ color: palette.text, fontSize: 12, flex: 1 }}>{category.name}</Text>
                <Text style={{ color: palette.muted, fontSize: 10.5 }}>{category.count} txn · {category.share}%</Text>
                <Text style={{ color: palette.text, fontSize: 12, fontWeight: '600' }}>{formatPaise(category.total)}</Text>
              </View>
              <View style={{ height: 5, borderRadius: 99, backgroundColor: palette.surfaceAlt, marginTop: 5 }}>
                <View
                  style={{
                    height: 5,
                    borderRadius: 99,
                    backgroundColor: category.color,
                    width: `${topCategory ? Math.max(2, (category.total / topCategory) * 100) : 0}%`,
                  }}
                />
              </View>
            </View>
          ))
        )}
      </Card>

      <Card>
        <SectionTitle title="Weekly spending" subtitle={`${analysis.weekly.length} week(s)`} />
        {analysis.weekly.length === 0 ? (
          <EmptyState title="No weeks in this selection" />
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 120 }}>
            {analysis.weekly.slice(-16).map((week) => (
              <View key={week.week} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
                <View
                  style={{
                    width: '100%',
                    height: Math.max(3, (week.expense / topWeek) * 92),
                    backgroundColor: palette.accent,
                    borderRadius: 3,
                  }}
                />
                <Text style={{ color: palette.muted, fontSize: 7.5 }}>
                  {week.week.slice(5)}
                </Text>
              </View>
            ))}
          </View>
        )}
      </Card>

      <Card>
        <SectionTitle title="Top merchants" subtitle="By spend in this selection" />
        {analysis.merchants.slice(0, 8).map((merchant) => (
          <View key={merchant.merchant} style={styles.row}>
            <Text style={{ color: palette.text, fontSize: 12, flex: 1 }} numberOfLines={1}>
              {merchant.merchant}
            </Text>
            <Text style={{ color: palette.muted, fontSize: 10 }}>{merchant.count}×</Text>
            <Text style={{ color: palette.text, fontSize: 12, fontWeight: '600', minWidth: 76, textAlign: 'right' }}>
              {formatPaise(merchant.total)}
            </Text>
          </View>
        ))}
      </Card>

      <Card>
        <SectionTitle title="Per statement" subtitle="Duplicates are counted once" />
        {analysis.statements.map((stat) => {
          const statement = statements.find((entry) => entry.id === stat.id);
          return (
            <View key={stat.id} style={styles.row}>
              <Pressable style={{ flex: 1 }} onPress={undefined}>
                <Text style={{ color: palette.text, fontSize: 12 }} numberOfLines={1}>
                  {statement?.name ?? stat.id}
                </Text>
                <Text style={{ color: palette.muted, fontSize: 10 }}>
                  {stat.count} txn · {stat.from ? formatDate(stat.from) : '—'} → {stat.to ? formatDate(stat.to) : '—'}
                </Text>
              </Pressable>
              <Text style={{ color: palette.negative, fontSize: 11.5, minWidth: 76, textAlign: 'right' }}>
                {formatPaise(stat.expense)}
              </Text>
              <Text
                style={{
                  color: stat.net >= 0 ? palette.positive : palette.textDim,
                  fontSize: 11.5,
                  minWidth: 76,
                  textAlign: 'right',
                }}
              >
                {formatPaise(stat.net, { sign: true })}
              </Text>
            </View>
          );
        })}
      </Card>

      {analysis.duplicates.length > 0 && (
        <Card>
          <SectionTitle
            title="Duplicates found"
            subtitle="Same reference/amount/date in more than one statement"
          />
          {analysis.duplicates.slice(0, 12).map((finding) => (
            <View key={finding.transactionId} style={{ paddingVertical: 6 }}>
              <Text style={{ color: palette.text, fontSize: 11.5 }}>
                {formatDate(finding.date)} · {finding.merchant} · {formatPaise(finding.amount)}
              </Text>
              <Text style={{ color: palette.muted, fontSize: 10 }}>
                kept in {finding.statementId} · duplicate of {finding.matchedStatementId}
              </Text>
            </View>
          ))}
        </Card>
      )}
    </ScrollView>
  );
}

function Metric({ label, value, tone }: { label: string; value: string; tone?: string }) {
  const { palette } = useApp();
  return (
    <View style={{ width: '46%' }}>
      <Text style={{ color: palette.muted, fontSize: 9.5, letterSpacing: 0.4, textTransform: 'uppercase' }}>
        {label}
      </Text>
      <Text style={{ color: tone ?? palette.text, fontSize: 13.5, fontWeight: '600' }} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 7,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(120,120,128,0.24)',
  },
});
