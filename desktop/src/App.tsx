import { useMemo, useState } from 'react';
import {
  ChevronRight,
  FolderTree,
  Layers,
  LayoutDashboard,
  LibraryBig,
  ListOrdered,
  Monitor,
  Moon,
  MoreHorizontal,
  RefreshCw,
  ScrollText,
  Settings2,
  ShieldCheck,
  Sparkles,
  Store,
  Sun,
  Tags,
  Wallet,
  GitCompareArrows,
  WifiOff,
} from 'lucide-react';
import { AppProvider, useApp } from './state/AppStore';
import { Toasts } from './components/ui';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from './components/ui/dialog';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './components/ui/tooltip';
import { Skeleton } from './components/ui/skeleton';
import { PageTransition } from './components/motion';
import type { ThemeMode } from './lib/theme';
import { Dashboard } from './pages/Dashboard';
import { Transactions } from './pages/Transactions';
import { CustomCategories } from './pages/CustomCategories';
import { StatementLibrary } from './pages/StatementLibrary';
import { StatementDetail } from './pages/StatementDetail';
import { Groups } from './pages/Groups';
import { Labels } from './pages/Labels';
import { Analytics } from './pages/Analytics';
import { Comparisons } from './pages/Comparisons';
import { Budgets } from './pages/Budgets';
import { Merchants } from './pages/Merchants';
import { Reports } from './pages/Reports';
import { Settings } from './pages/Settings';

export type Page =
  | 'dashboard'
  | 'library'
  | 'statement'
  | 'groups'
  | 'labels'
  | 'analytics'
  | 'comparisons'
  | 'transactions'
  | 'categories'
  | 'merchants'
  | 'budgets'
  | 'reports'
  | 'settings';

type NavItem = {
  id: Page;
  label: string;
  icon: typeof LayoutDashboard;
  group: string;
  mobile?: boolean;
};

const NAV: NavItem[] = [
  { id: 'dashboard', label: 'Overview', icon: LayoutDashboard, group: 'Overview', mobile: true },
  { id: 'transactions', label: 'Transactions', icon: ListOrdered, group: 'Overview', mobile: true },
  { id: 'categories', label: 'My categories', icon: Layers, group: 'Overview' },
  { id: 'library', label: 'Statement Library', icon: LibraryBig, group: 'Library', mobile: true },
  { id: 'groups', label: 'Groups', icon: FolderTree, group: 'Library' },
  { id: 'labels', label: 'Labels', icon: Tags, group: 'Library' },
  { id: 'analytics', label: 'Analytics', icon: Sparkles, group: 'Insights', mobile: true },
  { id: 'comparisons', label: 'Comparisons', icon: GitCompareArrows, group: 'Insights' },
  { id: 'merchants', label: 'Merchants', icon: Store, group: 'Insights' },
  { id: 'budgets', label: 'Budgets', icon: Wallet, group: 'Planning' },
  { id: 'reports', label: 'Reports', icon: ScrollText, group: 'Planning' },
  { id: 'settings', label: 'Settings', icon: Settings2, group: 'Data' },
];

const TITLES: Record<Page, { title: string; subtitle: string }> = {
  dashboard: { title: 'Overview', subtitle: 'Your money at a glance' },
  library: { title: 'Statement Library', subtitle: 'Upload, organise and analyse every statement' },
  statement: { title: 'Statement', subtitle: 'Full history, breakdown and metadata' },
  groups: { title: 'Groups', subtitle: 'Nested folders for your statements' },
  labels: { title: 'Labels', subtitle: 'Colour-coded tags that cut across groups' },
  analytics: { title: 'Analytics', subtitle: 'Combined, deduplicated statistics for your selection' },
  comparisons: { title: 'Comparisons', subtitle: 'Statement against statement, group against group' },
  transactions: { title: 'Transactions', subtitle: 'Search, filter and correct every payment' },
  categories: { title: 'My categories', subtitle: 'Your own groups, drawn from any category' },
  merchants: { title: 'Merchant analysis', subtitle: 'Where your money actually goes' },
  budgets: { title: 'Budgets', subtitle: 'Monthly limits and projections' },
  reports: { title: 'Reports', subtitle: 'Monthly and yearly statements' },
  settings: { title: 'Settings', subtitle: 'Privacy, data and sync' },
};

const MOBILE_NAV = NAV.filter((item) => item.mobile);

function Brand() {
  return (
    <div className="brand">
      <span className="brand-mark" aria-hidden>
        ₹
      </span>
      <div>
        <div className="brand-name">GPay Analyser</div>
      </div>
    </div>
  );
}

function BootScreen() {
  return (
    <div className="flex min-h-screen">
      <div className="hidden w-[248px] shrink-0 border-r border-border bg-card/40 p-4 md:block">
        <div className="mb-8 flex items-center gap-2.5 px-2">
          <Skeleton className="size-9 rounded-xl" />
          <div className="grid gap-1.5">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-2.5 w-16" />
          </div>
        </div>
        <div className="grid gap-2">
          {Array.from({ length: 7 }).map((_, index) => (
            <Skeleton key={index} className="h-9 w-full rounded-xl" />
          ))}
        </div>
      </div>
      <div className="min-w-0 flex-1 p-6 md:p-8">
        <Skeleton className="mb-6 h-4 w-40" />
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-32 rounded-xl" />
          ))}
        </div>
        <div className="mt-4 grid gap-3 lg:grid-cols-3">
          <Skeleton className="h-80 rounded-xl lg:col-span-2" />
          <Skeleton className="h-80 rounded-xl" />
        </div>
      </div>
    </div>
  );
}

function Offline() {
  const { errorMessage, connect } = useApp();
  return (
    <div className="offline">
      <div className="offline-card">
        <div className="flex items-center gap-3">
          <span className="brand-mark" aria-hidden>
            ₹
          </span>
          <div>
            <div className="brand-name">GPay Analyser</div>
            <div className="brand-sub">Local engine</div>
          </div>
          <Badge variant="warning" className="ml-auto" dot>
            Offline
          </Badge>
        </div>
        <div className="flex items-start gap-3">
          <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg bg-surface-2 text-muted-foreground">
            <WifiOff className="size-4" aria-hidden />
          </span>
          <div>
            <h2 className="text-[17px] tracking-[-0.02em]">The local finance service is not running</h2>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
              Your data stays on this computer. Start the bundled service, then retry — nothing is
              sent to a third party.
            </p>
          </div>
        </div>
        {errorMessage && (
          <div
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            {errorMessage}
          </div>
        )}
        <code>cd backend &amp;&amp; .venv\Scripts\python -m uvicorn app.main:app --port 8765</code>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="default" onClick={() => void connect()}>
            <RefreshCw className="size-4" aria-hidden /> Retry connection
          </Button>
          <span className="text-[11.5px] text-muted-foreground">Bound to 127.0.0.1 only</span>
        </div>
      </div>
    </div>
  );
}

const THEME_OPTIONS: Array<{ mode: ThemeMode; label: string; icon: typeof Sun }> = [
  { mode: 'light', label: 'Light', icon: Sun },
  { mode: 'system', label: 'System', icon: Monitor },
  { mode: 'dark', label: 'Dark', icon: Moon },
];

function ThemeToggle() {
  const { themeMode, setThemeMode } = useApp();
  return (
    <div className="theme-toggle" role="group" aria-label="Colour theme">
      {THEME_OPTIONS.map(({ mode, label, icon: Icon }) => (
        <Tooltip key={mode}>
          <TooltipTrigger asChild>
            <button
              type="button"
              className="theme-toggle-option"
              aria-pressed={themeMode === mode}
              aria-label={`${label} theme${mode === 'system' ? ' (follows your system)' : ''}`}
              onClick={() => setThemeMode(mode)}
            >
              <Icon className="size-[15px]" aria-hidden />
            </button>
          </TooltipTrigger>
          <TooltipContent>{mode === 'system' ? 'Follow system' : `${label} theme`}</TooltipContent>
        </Tooltip>
      ))}
    </div>
  );
}

function MobileNav({ page, onNavigate }: { page: Page; onNavigate: (page: Page) => void }) {
  const [moreOpen, setMoreOpen] = useState(false);
  return (
    <>
      <nav className="mobile-nav" aria-label="Primary">
        {MOBILE_NAV.map((item) => {
          const ItemIcon = item.icon;
          const active = page === item.id || (page === 'statement' && item.id === 'library');
          return (
            <button
              key={item.id}
              onClick={() => onNavigate(item.id)}
              className={`mobile-nav-item ${active ? 'active' : ''}`}
              aria-current={active ? 'page' : undefined}
            >
              <ItemIcon className="size-[19px]" aria-hidden />
              <span>{item.label.replace('Statement Library', 'Library')}</span>
            </button>
          );
        })}
        <Dialog open={moreOpen} onOpenChange={setMoreOpen}>
          <DialogTrigger asChild>
            <button className="mobile-nav-item" aria-label="More sections">
              <MoreHorizontal className="size-[19px]" aria-hidden />
              <span>More</span>
            </button>
          </DialogTrigger>
          <DialogContent className="w-[min(420px,calc(100vw-32px))]">
            <DialogHeader>
              <DialogTitle>All sections</DialogTitle>
            </DialogHeader>
            <div className="grid gap-1">
              {NAV.map((item) => {
                const ItemIcon = item.icon;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      onNavigate(item.id);
                      setMoreOpen(false);
                    }}
                    className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[13.5px] text-foreground transition-colors hover:bg-surface-2"
                  >
                    <ItemIcon className="size-4 text-muted-foreground" aria-hidden />
                    {item.label}
                    <ChevronRight className="ml-auto size-4 text-muted-foreground/60" aria-hidden />
                  </button>
                );
              })}
            </div>
          </DialogContent>
        </Dialog>
      </nav>
    </>
  );
}

function Shell() {
  const {
    status,
    theme,
    refresh,
    loading,
    toasts,
    dismissToast,
    transactions,
    statements,
    detailStatementId,
    closeStatement,
  } = useApp();
  const [page, setPage] = useState<Page>('dashboard');

  const groups = useMemo(() => {
    const map = new Map<string, NavItem[]>();
    for (const item of NAV) {
      const list = map.get(item.group) ?? [];
      list.push(item);
      map.set(item.group, list);
    }
    return [...map.entries()];
  }, []);

  const navigate = (next: Page) => {
    if (next !== 'statement') closeStatement();
    setPage(next);
    document.getElementById('main-content')?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
  };

  if (status === 'booting') return <BootScreen />;
  if (status === 'offline') return <Offline />;

  const meta = TITLES[page];
  // Keep the same key across statement switches so the open tab and filters survive.
  const activeKey = page;

  return (
    <TooltipProvider delayDuration={350}>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:text-primary-foreground"
      >
        Skip to content
      </a>

      <div className="app-shell">
        <aside className="sidebar">
          <Brand />

          {groups.map(([group, items]) => (
            <div className="nav-group" key={group}>
              <div className="nav-label">{group}</div>
              {items.map((item) => {
                const ItemIcon = item.icon;
                const active = page === item.id;
                return (
                  <button
                    key={item.id}
                    className={`nav-item ${active ? 'active' : ''}`}
                    onClick={() => navigate(item.id)}
                    aria-current={active ? 'page' : undefined}
                    aria-label={item.label}
                    title={item.label}
                  >
                    <span className="nav-icon relative z-10">
                      <ItemIcon className="size-[17px]" aria-hidden />
                    </span>
                    <span className="label relative z-10">{item.label}</span>
                  </button>
                );
              })}
            </div>
          ))}

          <div className="sidebar-footer">
            <div className="row" style={{ gap: 6 }}>
              <ShieldCheck className="size-3.5 text-success" aria-hidden />
              <span className="tiny">Local-only storage</span>
            </div>
            <span className="tiny">
              {statements.length} statement(s) · {transactions.length} transactions
            </span>
          </div>
        </aside>

        <div className="main">
          <header className="topbar">
            <div className="topbar-title min-w-0">
              <h1 className="truncate">{meta.title}</h1>
              <p className="truncate">{meta.subtitle}</p>
            </div>
            <div className="topbar-actions">
              <Badge variant="success" dot className="hidden sm:inline-flex">
                Encrypted at rest
              </Badge>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => void refresh()}
                    aria-label="Refresh data"
                  >
                    {loading ? (
                      <RefreshCw className="size-[17px] animate-spin" aria-hidden />
                    ) : (
                      <RefreshCw className="size-[17px]" aria-hidden />
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Refresh data</TooltipContent>
              </Tooltip>
              <ThemeToggle />
            </div>
          </header>

          <main className="content" id="main-content">
            <PageTransition pageKey={activeKey}>
              {page === 'dashboard' && <Dashboard onNavigate={navigate} />}
              {page === 'library' && <StatementLibrary onNavigate={navigate} />}
              {page === 'statement' &&
                (detailStatementId ? (
                  <StatementDetail
                    statementId={detailStatementId}
                    onBack={() => {
                      closeStatement();
                      setPage('library');
                    }}
                  />
                ) : (
                  <StatementLibrary onNavigate={navigate} />
                ))}
              {page === 'groups' && <Groups onNavigate={navigate} />}
              {page === 'labels' && <Labels onNavigate={navigate} />}
              {page === 'analytics' && <Analytics onNavigate={navigate} />}
              {page === 'comparisons' && <Comparisons onNavigate={navigate} />}
              {page === 'transactions' && <Transactions />}
              {page === 'categories' && <CustomCategories onNavigate={navigate} />}
              {page === 'merchants' && <Merchants />}
              {page === 'budgets' && <Budgets />}
              {page === 'reports' && <Reports />}
              {page === 'settings' && <Settings />}
            </PageTransition>
          </main>
        </div>

        <MobileNav page={page} onNavigate={navigate} />
        <Toasts toasts={toasts} onDismiss={dismissToast} />
      </div>
    </TooltipProvider>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}
