import { useState } from 'react';
import { Alert, Linking, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { formatPaise } from '@gpay-analyser/engine';
import { useApp } from '../state/AppStore';
import { Button, Card, Chip, SectionTitle } from '../components/ui';
import { radius, spacing } from '../theme';

export function Settings() {
  const {
    palette,
    toggleTheme,
    transactions,
    budgets,
    exportBackup,
    eraseAll,
    syncUrl,
    syncConnected,
    lastSyncAt,
    connectSync,
    disconnectSync,
    syncNow,
    notify,
  } = useApp();

  const [url, setUrl] = useState(syncUrl || 'http://192.168.1.5:8765');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [busy, setBusy] = useState('');

  const spend = transactions
    .filter((t) => t.type === 'expense')
    .reduce((sum, t) => sum + Math.abs(t.amount), 0);

  const connect = async () => {
    setBusy('connect');
    try {
      await connectSync(url, email.trim(), password, mode);
      setPassword('');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not connect', 'error');
    } finally {
      setBusy('');
    }
  };

  const sync = async () => {
    setBusy('sync');
    try {
      await syncNow();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Sync failed', 'error');
    } finally {
      setBusy('');
    }
  };

  const erase = () => {
    Alert.alert(
      'Erase all financial data?',
      'Transactions, budgets and statements will be removed from this device. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Erase', style: 'destructive', onPress: eraseAll },
      ],
    );
  };

  const inputStyle = {
    backgroundColor: palette.surfaceAlt,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.border,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    color: palette.text,
  } as const;

  return (
    <ScrollView contentContainerStyle={{ padding: spacing.lg, gap: spacing.lg, paddingBottom: 130 }}>
      <Card>
        <SectionTitle title="Appearance" subtitle="Follows your choice, not the system" />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Chip label="Dark" active={palette.mode === 'dark'} onPress={() => palette.mode === 'light' && toggleTheme()} />
          <Chip label="Light" active={palette.mode === 'light'} onPress={() => palette.mode === 'dark' && toggleTheme()} />
        </View>
      </Card>

      <Card>
        <SectionTitle title="On this device" subtitle="Local-only by default" />
        <View style={{ gap: 8 }}>
          <Row label="Transactions" value={String(transactions.length)} />
          <Row label="Budgets" value={String(budgets.length)} />
          <Row label="Total spend tracked" value={formatPaise(spend)} />
          <Row label="Storage" value="Encrypted SQLite (AES-256-GCM)" />
        </View>
      </Card>

      <Card>
        <SectionTitle
          title="Optional sync"
          subtitle={syncConnected ? 'Connected to your server' : 'Not connected — nothing leaves this phone'}
        />
        {syncConnected ? (
          <View style={{ gap: spacing.md }}>
            <Row label="Server" value={syncUrl} />
            <Row label="Last sync" value={lastSyncAt ? new Date(lastSyncAt).toLocaleString() : 'Never'} />
            <Button label="Sync now" onPress={sync} loading={busy === 'sync'} />
            <Button label="Disconnect" variant="ghost" onPress={disconnectSync} />
            <Text style={{ color: palette.muted, fontSize: 11, lineHeight: 16 }}>
              Sync uses the same authenticated API as the desktop app. Records merge by id, so
              nothing is duplicated. Your data is only sent to the server you configure.
            </Text>
          </View>
        ) : (
          <View style={{ gap: spacing.md }}>
            <TextInput
              value={url}
              onChangeText={setUrl}
              placeholder="http://192.168.1.5:8765"
              placeholderTextColor={palette.muted}
              autoCapitalize="none"
              style={inputStyle}
            />
            <TextInput
              value={email}
              onChangeText={setEmail}
              placeholder="Email"
              placeholderTextColor={palette.muted}
              autoCapitalize="none"
              keyboardType="email-address"
              style={inputStyle}
            />
            <TextInput
              value={password}
              onChangeText={setPassword}
              placeholder="Password"
              placeholderTextColor={palette.muted}
              secureTextEntry
              style={inputStyle}
            />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Chip label="Sign in" active={mode === 'login'} onPress={() => setMode('login')} />
              <Chip label="Create account" active={mode === 'register'} onPress={() => setMode('register')} />
            </View>
            <Button
              label={mode === 'login' ? 'Connect' : 'Create account & connect'}
              onPress={connect}
              loading={busy === 'connect'}
              disabled={!email || password.length < 8}
            />
            <Text style={{ color: palette.muted, fontSize: 11, lineHeight: 16 }}>
              Run the GPay Analyser server on your computer and reach it over your local network or
              a VPN. Plain HTTP is only appropriate on a trusted network.
            </Text>
          </View>
        )}
      </Card>

      <Card>
        <SectionTitle title="Your data" subtitle="Export, back up or delete" />
        <View style={{ gap: spacing.md }}>
          <Button label="Export backup (JSON)" variant="ghost" onPress={() => void exportBackup()} />
          <Button label="Erase all data" variant="danger" onPress={erase} />
        </View>
      </Card>

      <Card>
        <SectionTitle title="Privacy" subtitle="What this app never does" />
        <View style={{ gap: 8 }}>
          <Bullet text="No UPI PIN, OTP, card number or banking credential is ever requested or stored." />
          <Bullet text="No access to your Google Pay account — only statements you choose to import." />
          <Bullet text="No third-party analytics, ads or financial-data sharing." />
          <Bullet text="Statement narrations and notes are encrypted with AES-256-GCM using a key held in Android Keystore." />
          <Bullet text="Logs never contain transaction descriptions or amounts." />
        </View>
        <View style={{ marginTop: spacing.md }}>
          <Button
            label="Read the security notes"
            variant="ghost"
            onPress={() => void Linking.openURL('https://github.com/gpay-analyser/docs')}
          />
        </View>
      </Card>

      <Text style={{ color: palette.muted, fontSize: 10.5, textAlign: 'center' }}>
        GPay Analyser 1.0.0 · shared engine build · amounts stored as integer paise
      </Text>
    </ScrollView>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  const { palette } = useApp();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <Text style={{ color: palette.muted, fontSize: 12, flex: 1 }}>{label}</Text>
      <Text style={{ color: palette.textDim, fontSize: 12 }} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

function Bullet({ text }: { text: string }) {
  const { palette } = useApp();
  return (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      <Text style={{ color: palette.positive, fontSize: 12 }}>•</Text>
      <Text style={{ color: palette.textDim, fontSize: 11.5, lineHeight: 17, flex: 1 }}>{text}</Text>
    </View>
  );
}
