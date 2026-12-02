import { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { formatDate, formatPaise } from '@gpay-analyser/engine';
import { useApp } from '../state/AppStore';
import { Button, Card, EmptyState, SectionTitle } from '../components/ui';
import { categoryName } from '../lib/ruleset';
import type { PreparedImport } from '../lib/importers';
import { radius, spacing } from '../theme';

export function ImportScreen() {
  const { palette, pickAndPrepare, commitImport, statements, removeStatement, notify } = useApp();
  const [account, setAccount] = useState('');
  const [prepared, setPrepared] = useState<PreparedImport | null>(null);
  const [busy, setBusy] = useState(false);

  const pick = async () => {
    setBusy(true);
    try {
      const result = await pickAndPrepare(account || undefined);
      setPrepared(result);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not read that file', 'error');
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!prepared) return;
    await commitImport(prepared);
    setPrepared(null);
  };

  return (
    <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.lg, paddingBottom: 120 }}>
      <Card>
        <SectionTitle
          title="Import a statement"
          subtitle="GPay PDF · CSV · Excel — parsed on this device"
        />
        <View style={{ gap: spacing.md }}>
          <TextInput
            value={account}
            onChangeText={setAccount}
            placeholder="Account label (optional)"
            placeholderTextColor={palette.muted}
            style={{
              backgroundColor: palette.surfaceAlt,
              borderRadius: radius.md,
              borderWidth: StyleSheet.hairlineWidth,
              borderColor: palette.border,
              paddingHorizontal: spacing.md,
              paddingVertical: 10,
              color: palette.text,
            }}
          />
          <Button label={busy ? 'Reading file…' : 'Choose statement file'} onPress={pick} loading={busy} />
          <Text style={{ color: palette.muted, fontSize: 11, lineHeight: 16 }}>
            CSV and Excel are read directly. Text-based PDFs are decoded on-device; scanned
            (image-only) PDFs need OCR and should be imported on the desktop app.
          </Text>
        </View>
      </Card>

      {prepared ? (
        <Card>
          <SectionTitle
            title={prepared.file.name}
            subtitle={`${prepared.format.toUpperCase()} · ${
              prepared.parsed.meta.periodFrom
                ? `${formatDate(prepared.parsed.meta.periodFrom)} → ${formatDate(prepared.parsed.meta.periodTo ?? '')}`
                : 'period unknown'
            }`}
            right={
              <Pressable onPress={() => setPrepared(null)}>
                <Text style={{ color: palette.muted, fontSize: 18 }}>×</Text>
              </Pressable>
            }
          />

          <View style={{ flexDirection: 'row', gap: spacing.md, marginBottom: spacing.md }}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: palette.positive, fontSize: 18, fontWeight: '700' }}>
                {prepared.batch.transactions.length}
              </Text>
              <Text style={{ color: palette.muted, fontSize: 10.5 }}>new transactions</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: palette.text, fontSize: 18, fontWeight: '700' }}>
                {prepared.batch.duplicates.length}
              </Text>
              <Text style={{ color: palette.muted, fontSize: 10.5 }}>duplicates skipped</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: palette.warning, fontSize: 18, fontWeight: '700' }}>
                {prepared.parsed.issues.length}
              </Text>
              <Text style={{ color: palette.muted, fontSize: 10.5 }}>row issues</Text>
            </View>
          </View>

          <View style={{ gap: 6, marginBottom: spacing.md }}>
            {prepared.batch.transactions.slice(0, 6).map((txn) => (
              <View key={txn.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={{ color: palette.muted, fontSize: 10.5, width: 62 }}>{txn.date.slice(5)}</Text>
                <Text style={{ color: palette.textDim, fontSize: 12, flex: 1 }} numberOfLines={1}>
                  {txn.merchant}
                </Text>
                <Text style={{ color: palette.muted, fontSize: 10.5, width: 94 }} numberOfLines={1}>
                  {categoryName(txn.category)}
                </Text>
                <Text style={{ color: palette.text, fontSize: 11.5 }}>{formatPaise(txn.amount)}</Text>
              </View>
            ))}
            {prepared.batch.transactions.length > 6 ? (
              <Text style={{ color: palette.muted, fontSize: 10.5 }}>
                + {prepared.batch.transactions.length - 6} more
              </Text>
            ) : null}
          </View>

          <Button
            label={`Import ${prepared.batch.transactions.length} transaction(s)`}
            onPress={save}
            disabled={prepared.batch.transactions.length === 0}
          />
        </Card>
      ) : null}

      <Card>
        <SectionTitle title="Imported files" subtitle={`${statements.length} statement(s) on this device`} />
        {statements.length === 0 ? (
          <EmptyState title="No imports yet" body="Your statements stay in app-private storage." />
        ) : (
          <View style={{ gap: spacing.md }}>
            {statements.map((statement) => (
              <View
                key={statement.id}
                style={{
                  borderBottomWidth: StyleSheet.hairlineWidth,
                  borderBottomColor: palette.border,
                  paddingBottom: spacing.sm,
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={{ color: palette.text, fontSize: 12.5, flex: 1 }} numberOfLines={1}>
                    {statement.filename}
                  </Text>
                  <Pressable
                    hitSlop={10}
                    onPress={() =>
                      Alert.alert('Remove statement?', `This removes ${statement.imported} transactions.`, [
                        { text: 'Cancel', style: 'cancel' },
                        { text: 'Remove', style: 'destructive', onPress: () => removeStatement(statement.id) },
                      ])
                    }
                  >
                    <Text style={{ color: palette.negative, fontSize: 11.5 }}>Remove</Text>
                  </Pressable>
                </View>
                <Text style={{ color: palette.muted, fontSize: 10.5, marginTop: 2 }}>
                  {statement.format.toUpperCase()} · {statement.imported} imported ·{' '}
                  {statement.duplicates} duplicates · {new Date(statement.createdAt).toLocaleDateString()}
                </Text>
              </View>
            ))}
          </View>
        )}
      </Card>
    </ScrollView>
  );
}
