import { useMemo, useRef, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  detectRecurring,
  filterTransactions,
  formatDate,
  formatPaise,
  sortTransactions,
  summarize,
  type SortSpec,
  type TransactionFilter,
} from '@gpay-analyser/engine';
import { useApp } from '../state/AppStore';
import { Button, Card, Chip, EmptyState, Sheet } from '../components/ui';
import { categoryColor, categoryName, ruleset, subcategoriesOf } from '../lib/ruleset';
import { radius, spacing } from '../theme';

type TypeFilter = '' | 'expense' | 'income' | 'transfer';
type SortKey = 'date-desc' | 'date-asc' | 'amount-desc' | 'amount-asc';

export function Transactions({ initialNeedsReview = false }: { initialNeedsReview?: boolean }) {
  const {
    transactions,
    palette,
    setCategory,
    setCategoryMany,
    removeTransaction,
    removeTransactions,
  } = useApp();

  const [search, setSearch] = useState('');
  const [type, setType] = useState<TypeFilter>('');
  const [needsReview, setNeedsReview] = useState(initialNeedsReview);
  const [recurringOnly, setRecurringOnly] = useState(false);
  const [category, setCategoryFilter] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>('date-desc');
  const [editing, setEditing] = useState<string | null>(null);
  const [pickCategory, setPickCategory] = useState('food_dining');
  const [pickSub, setPickSub] = useState('Food Delivery');
  const [applyMerchant, setApplyMerchant] = useState(true);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkCategory, setBulkCategory] = useState('food_dining');
  const [bulkSub, setBulkSub] = useState(subcategoriesOf('food_dining')[0] ?? 'Needs Review');
  const selecting = selectedIds.length > 0;
  // A long press must not also fire the tap handler that opens the editor.
  const longPressed = useRef(false);

  const recurring = useMemo(
    () => new Set(detectRecurring(transactions, { today: new Date().toISOString().slice(0, 10) }).map((r) => r.merchant)),
    [transactions],
  );

  const filters: TransactionFilter = {
    search: search || null,
    types: type ? [type] : null,
    categories: category ? [category] : null,
    needsReview,
    recurringOnly,
  };

  const rows = useMemo(() => {
    const matched = filterTransactions(transactions, filters, { recurringMerchants: recurring });
    const spec: SortSpec =
      sort === 'date-asc'
        ? { field: 'date', direction: 'asc' }
        : sort === 'amount-desc'
          ? { field: 'amount', direction: 'desc' }
          : sort === 'amount-asc'
            ? { field: 'amount', direction: 'asc' }
            : { field: 'date', direction: 'desc' };
    return sortTransactions(matched, spec);
  }, [transactions, search, type, category, needsReview, recurringOnly, sort, recurring]);

  const totals = useMemo(() => summarize(rows), [rows]);
  const editingTxn = transactions.find((t) => t.id === editing) ?? null;

  const openEditor = (id: string) => {
    const txn = transactions.find((t) => t.id === id);
    if (!txn) return;
    setEditing(id);
    setPickCategory(txn.category);
    setPickSub(txn.subcategory);
    setApplyMerchant(true);
  };

  const save = () => {
    if (!editingTxn) return;
    setCategory(editingTxn.id, pickCategory, pickSub, applyMerchant);
    setEditing(null);
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
    );
  };

  const deleteSelected = () => {
    Alert.alert(
      'Delete selected transactions?',
      `${selectedIds.length} transaction${selectedIds.length === 1 ? '' : 's'} will be removed from this device.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            removeTransactions(selectedIds);
            setSelectedIds([]);
          },
        },
      ],
    );
  };

  const applyBulkCategory = () => {
    setCategoryMany(selectedIds, bulkCategory, bulkSub);
    setSelectedIds([]);
    setBulkOpen(false);
  };

  const confirmDelete = () => {
    if (!editingTxn) return;
    Alert.alert('Delete transaction?', `${editingTxn.merchant} · ${formatPaise(editingTxn.amount)}`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          removeTransaction(editingTxn.id);
          setEditing(null);
        },
      },
    ]);
  };

  return (
    <View style={{ flex: 1, padding: spacing.lg, gap: spacing.md }}>
      <TextInput
        value={search}
        onChangeText={setSearch}
        placeholder="Search merchant, note or amount"
        placeholderTextColor={palette.muted}
        style={{
          backgroundColor: palette.surface,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: palette.border,
          borderRadius: radius.md,
          paddingHorizontal: spacing.lg,
          paddingVertical: 11,
          color: palette.text,
        }}
      />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        <Chip label="All" active={type === '' && !needsReview && !recurringOnly && !category} onPress={() => { setType(''); setNeedsReview(false); setRecurringOnly(false); setCategoryFilter(null); }} />
        <Chip label="Out" active={type === 'expense'} onPress={() => setType(type === 'expense' ? '' : 'expense')} />
        <Chip label="In" active={type === 'income'} onPress={() => setType(type === 'income' ? '' : 'income')} />
        <Chip label="Transfers" active={type === 'transfer'} onPress={() => setType(type === 'transfer' ? '' : 'transfer')} />
        <Chip label="Needs review" active={needsReview} onPress={() => setNeedsReview(!needsReview)} />
        <Chip label="Recurring" active={recurringOnly} onPress={() => setRecurringOnly(!recurringOnly)} />
      </ScrollView>

      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={{ color: palette.muted, fontSize: 11.5 }}>
          {rows.length} transactions · in {formatPaise(totals.income)} · out {formatPaise(totals.expense)}
        </Text>
      </View>

      {selecting && (
        <Card style={{ padding: spacing.md, borderColor: palette.accent }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={{ color: palette.text, fontWeight: '700', fontSize: 13 }}>
              {selectedIds.length} selected
            </Text>
            <View style={{ flex: 1 }} />
            <Text
              style={{ color: palette.accent, fontSize: 11.5 }}
              onPress={() => setSelectedIds(rows.map((txn) => txn.id))}
            >
              Select all {rows.length}
            </Text>
            <Text style={{ color: palette.muted, fontSize: 11.5 }} onPress={() => setSelectedIds([])}>
              Clear
            </Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: spacing.sm, flexWrap: 'wrap' }}>
            <Button label="Category" onPress={() => setBulkOpen(true)} />
            <Button label="Delete" variant="danger" onPress={deleteSelected} />
          </View>
        </Card>
      )}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        <Chip label="Newest" active={sort === 'date-desc'} onPress={() => setSort('date-desc')} />
        <Chip label="Oldest" active={sort === 'date-asc'} onPress={() => setSort('date-asc')} />
        <Chip label="Highest" active={sort === 'amount-desc'} onPress={() => setSort('amount-desc')} />
        <Chip label="Lowest" active={sort === 'amount-asc'} onPress={() => setSort('amount-asc')} />
      </ScrollView>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {ruleset.categories
          .filter((c) => transactions.some((t) => t.category === c.id))
          .map((c) => (
            <Chip
              key={c.id}
              label={c.name}
              color={c.color}
              active={category === c.id}
              onPress={() => setCategoryFilter(category === c.id ? null : c.id)}
            />
          ))}
      </ScrollView>

      <ScrollView contentContainerStyle={{ gap: spacing.sm, paddingBottom: 120 }}>
        {rows.length === 0 ? (
          <Card>
            <EmptyState title="No transactions match" body="Try clearing a filter or importing a statement." />
          </Card>
        ) : (
          rows.map((txn) => (
            <Pressable
              key={txn.id}
              onPress={() => {
                if (longPressed.current) {
                  longPressed.current = false;
                  return;
                }
                if (selecting) toggleSelect(txn.id);
                else openEditor(txn.id);
              }}
              onLongPress={() => {
                longPressed.current = true;
                toggleSelect(txn.id);
              }}
              delayLongPress={280}
            >
              <Card
                style={{
                  padding: spacing.md,
                  borderColor: selectedIds.includes(txn.id) ? palette.accent : undefined,
                  backgroundColor: selectedIds.includes(txn.id) ? palette.surfaceAlt : undefined,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <View
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 11,
                      backgroundColor: palette.surfaceAlt,
                      alignItems: 'center',
                      justifyContent: 'center',
                      marginRight: spacing.md,
                    }}
                  >
                    <View
                      style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: categoryColor(txn.category) }}
                    />
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={{ color: palette.text, fontSize: 13.5, fontWeight: '600' }} numberOfLines={1}>
                      {txn.merchant}
                    </Text>
                    <Text style={{ color: palette.muted, fontSize: 10.5 }} numberOfLines={1}>
                      {formatDate(txn.date)} · {categoryName(txn.category)}
                      {txn.description ? ` · ${txn.description.slice(0, 34)}` : ''}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text
                      style={{
                        color: txn.amount > 0 ? palette.positive : palette.text,
                        fontWeight: '700',
                        fontSize: 13.5,
                      }}
                    >
                      {formatPaise(txn.amount)}
                    </Text>
                    <Text style={{ color: palette.muted, fontSize: 10 }}>
                      {txn.source === 'manual' ? 'edited' : txn.subcategory}
                    </Text>
                  </View>
                </View>
              </Card>
            </Pressable>
          ))
        )}
      </ScrollView>

      <Sheet
        visible={bulkOpen}
        onClose={() => setBulkOpen(false)}
        title={`Categorise ${selectedIds.length} selected`}
      >
        <View style={{ gap: spacing.md }}>
          <Text style={{ color: palette.muted, fontSize: 11, textTransform: 'uppercase' }}>Category</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {ruleset.categories.map((c) => (
              <Chip
                key={c.id}
                label={c.name}
                color={c.color}
                active={bulkCategory === c.id}
                onPress={() => {
                  setBulkCategory(c.id);
                  setBulkSub(subcategoriesOf(c.id)[0] ?? 'Needs Review');
                }}
              />
            ))}
          </View>
          <Text style={{ color: palette.muted, fontSize: 11, textTransform: 'uppercase' }}>Subcategory</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {subcategoriesOf(bulkCategory).map((sub) => (
              <Chip key={sub} label={sub} active={bulkSub === sub} onPress={() => setBulkSub(sub)} />
            ))}
          </View>
          <Button label={`Apply to ${selectedIds.length} transaction(s)`} onPress={applyBulkCategory} />
        </View>
      </Sheet>

      <Sheet visible={Boolean(editingTxn)} onClose={() => setEditing(null)} title="Correct category">
        {editingTxn ? (
          <View style={{ gap: spacing.md }}>
            <View
              style={{
                backgroundColor: palette.surfaceAlt,
                borderRadius: radius.md,
                padding: spacing.md,
                gap: 4,
              }}
            >
              <Text style={{ color: palette.text, fontWeight: '600' }}>{editingTxn.merchant}</Text>
              <Text style={{ color: palette.muted, fontSize: 11.5 }}>
                {formatDate(editingTxn.date)} · {formatPaise(editingTxn.amount)} · engine {editingTxn.source} (
                {Math.round(editingTxn.confidence * 100)}%)
              </Text>
              <Text style={{ color: palette.textDim, fontSize: 11 }}>{editingTxn.description}</Text>
            </View>

            <Text style={{ color: palette.muted, fontSize: 11, textTransform: 'uppercase' }}>Category</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {ruleset.categories.map((c) => (
                <Chip
                  key={c.id}
                  label={c.name}
                  color={c.color}
                  active={pickCategory === c.id}
                  onPress={() => {
                    setPickCategory(c.id);
                    setPickSub(subcategoriesOf(c.id)[0] ?? 'Needs Review');
                  }}
                />
              ))}
            </View>

            <Text style={{ color: palette.muted, fontSize: 11, textTransform: 'uppercase' }}>Subcategory</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {subcategoriesOf(pickCategory).map((sub) => (
                <Chip key={sub} label={sub} active={pickSub === sub} onPress={() => setPickSub(sub)} />
              ))}
            </View>

            <Pressable
              onPress={() => setApplyMerchant(!applyMerchant)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 }}
            >
              <View
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: 6,
                  borderWidth: 1.5,
                  borderColor: applyMerchant ? palette.accent : palette.border,
                  backgroundColor: applyMerchant ? palette.accent : 'transparent',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {applyMerchant ? <Text style={{ color: palette.accentFg, fontSize: 12 }}>✓</Text> : null}
              </View>
              <Text style={{ color: palette.textDim, fontSize: 12, flex: 1 }}>
                Remember this for {editingTxn.merchant}
              </Text>
            </Pressable>

            <Button label="Save category" onPress={save} />
            <Button label="Delete transaction" variant="danger" onPress={confirmDelete} />
          </View>
        ) : null}
      </Sheet>
    </View>
  );
}
