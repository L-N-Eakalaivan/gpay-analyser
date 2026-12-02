import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { AppProvider, useApp } from './src/state/AppStore';
import { Dashboard } from './src/screens/Dashboard';
import { Transactions } from './src/screens/Transactions';
import { LibraryScreen } from './src/screens/LibraryScreen';
import { AnalyticsScreen } from './src/screens/AnalyticsScreen';
import { Budgets } from './src/screens/Budgets';
import { Settings } from './src/screens/Settings';
import { Notice } from './src/components/ui';
import { spacing } from './src/theme';
import type { NavigateOptions, Tab } from './src/navigation';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'home', label: 'Home' },
  { id: 'library', label: 'Library' },
  { id: 'transactions', label: 'Activity' },
  { id: 'budgets', label: 'Budgets' },
  { id: 'settings', label: 'Settings' },
];

function Shell() {
  const { ready, palette } = useApp();
  const [tab, setTab] = useState<Tab>('home');
  const [intent, setIntent] = useState<NavigateOptions>({});
  const [navKey, setNavKey] = useState(0);
  const [showAnalytics, setShowAnalytics] = useState(false);

  const navigate = (next: Tab, options?: NavigateOptions) => {
    setIntent(options ?? {});
    setShowAnalytics(false);
    setTab(next);
    setNavKey((key) => key + 1);
  };

  if (!ready) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: palette.bg, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
        <View style={[styles.logo, { backgroundColor: palette.accent }]}>
          <Text style={{ color: palette.accentFg, fontSize: 20, fontWeight: '600' }}>₹</Text>
        </View>
        <ActivityIndicator color={palette.accent} />
        <Text style={{ color: palette.muted, fontSize: 12 }}>Opening your encrypted vault…</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: palette.bg }}>
      <StatusBar
        barStyle={palette.mode === 'dark' ? 'light-content' : 'dark-content'}
        backgroundColor={palette.bg}
      />

      <View style={[styles.header, { borderBottomColor: palette.border }]}>
        <View style={[styles.logo, { backgroundColor: palette.accent }]}>
          <Text style={{ color: palette.accentFg, fontSize: 15, fontWeight: '600' }}>₹</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: palette.text, fontSize: 15.5, fontWeight: '600', letterSpacing: -0.3 }}>
            GPay Analyser
          </Text>
          <Text
            style={{
              color: palette.muted,
              fontSize: 10,
              letterSpacing: 0.07 * 10,
              textTransform: 'uppercase',
              fontWeight: '500',
            }}
          >
            Local-first finance
          </Text>
        </View>
      </View>

      <Notice />

      <View style={{ flex: 1 }}>
        {tab === 'home' && <Dashboard key={`home-${navKey}`} onNavigate={navigate} />}
        {tab === 'transactions' && (
          <Transactions key={`txn-${navKey}`} initialNeedsReview={Boolean(intent.needsReview)} />
        )}
        {tab === 'library' &&
          (showAnalytics ? (
            <AnalyticsScreen key={`analytics-${navKey}`} onBack={() => setShowAnalytics(false)} />
          ) : (
            <LibraryScreen key={`library-${navKey}`} onAnalyse={() => setShowAnalytics(true)} />
          ))}
        {tab === 'budgets' && <Budgets key={`budgets-${navKey}`} />}
        {tab === 'settings' && <Settings key={`settings-${navKey}`} />}
      </View>

      <View
        style={[
          styles.tabbar,
          { backgroundColor: palette.surface, borderTopColor: palette.border },
        ]}
      >
        {TABS.map((item) => {
          const active = tab === item.id;
          return (
            <Pressable
              key={item.id}
              onPress={() => navigate(item.id)}
              style={{ flex: 1, alignItems: 'center', gap: 5, paddingVertical: 4 }}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
            >
              <View
                style={{
                  width: 34,
                  height: 3,
                  borderRadius: 2,
                  backgroundColor: active ? palette.text : 'transparent',
                }}
              />
              <Text
                style={{
                  color: active ? palette.text : palette.muted,
                  fontSize: 11,
                  fontWeight: active ? '600' : '500',
                }}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
  },
  logo: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabbar: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
  },
});

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}
