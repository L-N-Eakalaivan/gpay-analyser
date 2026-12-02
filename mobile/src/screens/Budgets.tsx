import { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import {
  budgetStatus,
  daysInMonth,
  formatMonth,
  formatPaise,
  suggestBudgets,
} from '@gpay-analyser/engine';
import { useApp } from '../state/AppStore';
import { Button, Card, Chip, EmptyState, ProgressBar, SectionTitle, Sheet } from '../components/ui';
import { ruleset } from '../lib/ruleset';
import { radius, spacing } from '../theme';

function anchor(month: string): string {
  const today = new Date().toISOString().slice(0, 10);
  if (month === today.slice(0, 7)) return today;
  return `${month}-${String(daysInMonth(month)).padStart(2, '0')}`;
}

export function Budgets() {
  const { transactions, budgets, palette, saveBudget, removeBudget } = useApp();
  const month = transactions[0]?.date.slice(0, 7) ?? new Date().toISOString().slice(0, 7);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [category, setCategory] = useState('food_dining');
  const [amount, setAmount] = useState('');

  const status = useMemo(
    () =>
      budgetStatus(
        transactions,
        budgets.map((b) => ({ id: b.id, category: b.category, limit: b.limit })),
        month,
        ruleset,
        { today: anchor(month) },
      ),
    [transactions, budgets, month],
  );

  const suggestions = useMemo(
    () => suggestBudgets(transactions, ruleset, { today: anchor(month) }).filter(
      (s) => !budgets.some((b) => b.category === s.category),
    ),
    [transactions, budgets, month],
  );

  const totalLimit = status.reduce((sum, row) => sum + row.limit, 0);
  const totalSpent = status.reduce((sum, row) => sum + row.spent, 0);

  const save = () => {
    const rupees = Number(amount.replace(/[^0-9.]/g, ''));
    if (!Number.isFinite(rupees) || rupees <= 0) return;
    saveBudget(category, Math.round(rupees * 100));
    setSheetOpen(false);
    setAmount('');
  };

  return (
    <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.lg, paddingBottom: 120 }}>
      <Card>
        <SectionTitle title={`Budgets · ${formatMonth(month)}`} subtitle="Monthly limits by category" />
        <View style={{ flexDirection: 'row', gap: spacing.lg }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: palette.muted, fontSize: 11 }}>Budgeted</Text>
            <Text style={{ color: palette.text, fontSize: 19, fontWeight: '700' }}>{formatPaise(totalLimit)}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: palette.muted, fontSize: 11 }}>Spent</Text>
            <Text style={{ color: palette.text, fontSize: 19, fontWeight: '700' }}>{formatPaise(totalSpent)}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: palette.muted, fontSize: 11 }}>Left</Text>
            <Text
              style={{
                color: totalLimit - totalSpent < 0 ? palette.negative : palette.positive,
                fontSize: 19,
                fontWeight: '700',
              }}
            >
              {formatPaise(totalLimit - totalSpent)}
            </Text>
          </View>
        </View>
        <View style={{ marginTop: spacing.md }}>
          <Button label="New budget" variant="ghost" onPress={() => setSheetOpen(true)} />
        </View>
      </Card>

      {status.length === 0 ? (
        <Card>
          <EmptyState title="No budgets yet" body="Set a limit for a category to start monitoring." />
        </Card>
      ) : (
        status.map((row) => (
          <Card key={row.budgetId}>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 6 }}>
              <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: row.color, marginRight: 8 }} />
              <Text style={{ color: palette.text, fontSize: 13.5, fontWeight: '600', flex: 1 }}>{row.name}</Text>
              <Text
                style={{
                  color:
                    row.status === 'over'
                      ? palette.negative
                      : row.status === 'watch'
                        ? palette.warning
                        : palette.positive,
                  fontSize: 11,
                }}
              >
                {row.percentUsed.toFixed(0)}%
              </Text>
            </View>
            <ProgressBar
              value={row.percentUsed}
              tone={row.status === 'over' ? 'over' : row.status === 'watch' ? 'watch' : 'normal'}
            />
            <View style={{ flexDirection: 'row', marginTop: 8 }}>
              <Text style={{ color: palette.muted, fontSize: 11, flex: 1 }}>
                {formatPaise(row.spent)} of {formatPaise(row.limit)} · projected {formatPaise(row.projected)}
              </Text>
              <Pressable
                onPress={() =>
                  Alert.alert(`Delete ${row.name} budget?`, 'This only removes the limit.', [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Delete', style: 'destructive', onPress: () => removeBudget(row.budgetId) },
                  ])
                }
              >
                <Text style={{ color: palette.negative, fontSize: 11 }}>Delete</Text>
              </Pressable>
            </View>
          </Card>
        ))
      )}

      {suggestions.length > 0 ? (
        <Card>
          <SectionTitle title="Suggestions" subtitle="From your last three months" />
          <View style={{ gap: spacing.md }}>
            {suggestions.slice(0, 4).map((suggestion) => (
              <View key={suggestion.category} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ color: palette.textDim, fontSize: 12, flex: 1 }} numberOfLines={1}>
                  {suggestion.name}
                </Text>
                <Text style={{ color: palette.muted, fontSize: 11 }}>{formatPaise(suggestion.suggested)}</Text>
                <Pressable
                  onPress={() => {
                    setCategory(suggestion.category);
                    setAmount(String(Math.round(suggestion.suggested / 100)));
                    setSheetOpen(true);
                  }}
                >
                  <Text style={{ color: palette.accent, fontSize: 11.5 }}>Use</Text>
                </Pressable>
              </View>
            ))}
          </View>
        </Card>
      ) : null}

      <Sheet visible={sheetOpen} onClose={() => setSheetOpen(false)} title="New budget">
        <View style={{ gap: spacing.md }}>
          <Text style={{ color: palette.muted, fontSize: 11, textTransform: 'uppercase' }}>Category</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {ruleset.categories.map((c) => (
              <Chip
                key={c.id}
                label={c.name}
                color={c.color}
                active={category === c.id}
                onPress={() => setCategory(c.id)}
              />
            ))}
          </View>

          <Text style={{ color: palette.muted, fontSize: 11, textTransform: 'uppercase' }}>Monthly limit (₹)</Text>
          <TextInput
            value={amount}
            onChangeText={setAmount}
            keyboardType="numeric"
            placeholder="5000"
            placeholderTextColor={palette.muted}
            style={{
              backgroundColor: palette.surfaceAlt,
              borderRadius: radius.md,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: palette.border,
              paddingHorizontal: spacing.md,
              paddingVertical: 11,
              color: palette.text,
            }}
          />
          <Button label="Save budget" onPress={save} />
        </View>
      </Sheet>
    </ScrollView>
  );
}
