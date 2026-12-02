import { useEffect, useRef, useState } from 'react';
import { api, API_BASE } from '../lib/api';
import { useApp } from '../state/AppStore';
import { Badge, Card } from '../components/ui';
import { Icon } from '../components/icons';
import { downloadJson } from '../lib/csv';
import { formatPaise } from '../lib/format';
import type { SyncStatus } from '../lib/types';

export function Settings() {
  const { themeMode, setThemeMode, transactions, budgets, notify, refresh, recategorizeAll } = useApp();
  const [sync, setSync] = useState<SyncStatus | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState('');
  const restoreRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api.syncStatus().then(setSync).catch(() => setSync(null));
  }, []);

  const exportBackup = async () => {
    setBusy('export');
    try {
      const data = await api.exportBackup();
      downloadJson(data, `gpay-analyser-backup-${new Date().toISOString().slice(0, 10)}.json`);
      notify('Backup downloaded — keep it somewhere safe', 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Backup failed', 'error');
    } finally {
      setBusy('');
    }
  };

  const restoreBackup = async (file: File) => {
    setBusy('restore');
    try {
      const payload = JSON.parse(await file.text());
      const result = await api.restoreBackup(payload);
      await refresh();
      notify(`Restored ${result.restored} transactions`, 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Restore failed', 'error');
    } finally {
      setBusy('');
      if (restoreRef.current) restoreRef.current.value = '';
    }
  };

  const recategorize = async () => {
    setBusy('categorize');
    try {
      await recategorizeAll();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Categorisation failed', 'error');
    } finally {
      setBusy('');
    }
  };

  const deleteEverything = async () => {
    if (confirmText !== 'DELETE') {
      notify('Type DELETE to confirm', 'error');
      return;
    }
    setBusy('delete');
    try {
      const result = await api.deleteAllData();
      await refresh();
      setConfirmText('');
      notify(`All financial data erased (${result.transactionsRemoved} transactions)`, 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Deletion failed', 'error');
    } finally {
      setBusy('');
    }
  };

  const pushLedger = async () => {
    setBusy('sync');
    try {
      const result = await api.pushSync({
        deviceId: 'desktop',
        transactions: transactions.map((t) => ({
          ...t,
          updatedAt: t.updatedAt ?? new Date().toISOString(),
          createdAt: t.createdAt ?? new Date().toISOString(),
        })),
        budgets,
        deletedTransactionIds: [],
        deletedBudgetIds: [],
      });
      const status = await api.syncStatus();
      setSync(status);
      notify(`Pushed ${result.applied} records to your sync server`, 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Sync push failed', 'error');
    } finally {
      setBusy('');
    }
  };

  return (
    <>
      <div className="grid-2">
        <Card title="Appearance" subtitle="Follows your system unless you pick a theme">
          <div className="row">
            <button
              className={`chip ${themeMode === 'system' ? 'active' : ''}`}
              onClick={() => setThemeMode('system')}
            >
              System
            </button>
            <button
              className={`chip ${themeMode === 'light' ? 'active' : ''}`}
              onClick={() => setThemeMode('light')}
            >
              <Icon name="sun" size={14} /> Light
            </button>
            <button
              className={`chip ${themeMode === 'dark' ? 'active' : ''}`}
              onClick={() => setThemeMode('dark')}
            >
              <Icon name="moon" size={14} /> Dark
            </button>
          </div>
          <p className="tiny muted" style={{ marginTop: 12 }}>
            Theme preference is stored on this device only.
          </p>
        </Card>

        <Card title="Your profile" subtitle="Device-local by default">
          <div className="kv">
            <span className="k">Mode</span>
            <span className="v"><Badge tone="success" dot>Local-only</Badge></span>
          </div>
          <div className="kv">
            <span className="k">Local service</span>
            <span className="v mono tiny">{API_BASE}</span>
          </div>
          <div className="kv">
            <span className="k">Transactions</span>
            <span className="v">{transactions.length}</span>
          </div>
          <div className="kv">
            <span className="k">Budgets</span>
            <span className="v">{budgets.length}</span>
          </div>
          <p className="tiny muted" style={{ marginTop: 12 }}>
            A local session is created automatically on this computer. There is no cloud account,
            and no password is stored for the desktop app.
          </p>
        </Card>
      </div>

      <Card title="Security model" subtitle="What the app deliberately does not do">
        <div className="grid-2" style={{ gap: 18 }}>
          <div className="stack">
            <div className="row">
              <Icon name="shield" size={16} style={{ color: 'hsl(var(--success))' }} />
              <span className="tiny">Merchant narrations and notes are encrypted with Fernet (AES-128-CBC + HMAC) before being written to SQLite.</span>
            </div>
            <div className="row">
              <Icon name="shield" size={16} style={{ color: 'hsl(var(--success))' }} />
              <span className="tiny">Amounts are stored as integer paise, so totals never drift.</span>
            </div>
            <div className="row">
              <Icon name="shield" size={16} style={{ color: 'hsl(var(--success))' }} />
              <span className="tiny">The API is bound to 127.0.0.1 and requires a signed bearer token.</span>
            </div>
          </div>
          <div className="stack">
            <div className="row">
              <Icon name="close" size={15} style={{ color: 'hsl(var(--destructive))' }} />
              <span className="tiny">No UPI PIN, OTP, card number or banking credential is ever requested or stored.</span>
            </div>
            <div className="row">
              <Icon name="close" size={15} style={{ color: 'hsl(var(--destructive))' }} />
              <span className="tiny">No access to your GPay account — everything comes from statements you import.</span>
            </div>
            <div className="row">
              <Icon name="close" size={15} style={{ color: 'hsl(var(--destructive))' }} />
              <span className="tiny">No third-party analytics or financial-data sharing. Logs never include narrations.</span>
            </div>
          </div>
        </div>
      </Card>

      <div className="grid-2">
        <Card title="Backup & restore" subtitle="You own the data">
          <div className="stack">
            <div className="row">
              <button className="btn" onClick={() => void exportBackup()} disabled={busy !== ''}>
                <Icon name="download" size={15} /> Export backup (JSON)
              </button>
              <button className="btn ghost" onClick={() => restoreRef.current?.click()} disabled={busy !== ''}>
                <Icon name="upload" size={15} /> Restore backup
              </button>
              <input
                ref={restoreRef}
                type="file"
                accept=".json"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void restoreBackup(file);
                }}
              />
            </div>
            <p className="tiny muted">
              The export contains decrypted transactions and budgets, so treat the file as
              sensitive. Restoring merges records by id and re-runs categorisation only for
              rows that arrive without a category.
            </p>
            <div className="divider" />
            <div className="row">
              <span className="tiny muted">Ledger value</span>
              <span className="spacer" />
              <span className="tiny">{formatPaise(transactions.filter((t) => t.type === 'expense').reduce((s, t) => s + Math.abs(t.amount), 0))}</span>
            </div>
          </div>
        </Card>

        <Card title="Categories" subtitle="Rules shared by desktop and Android">
          <div className="stack">
            <button className="btn" onClick={() => void recategorize()} disabled={busy !== ''}>
              <Icon name="refresh" size={15} /> Re-run categorisation
            </button>
            <p className="tiny muted">
              Applies the current merchant rules to transactions that were imported earlier.
              Your manual corrections are kept, and no amount is changed.
            </p>
          </div>
        </Card>

        <Card title="Optional sync" subtitle="Only if you run your own server">
          <div className="stack">
            <div className="kv">
              <span className="k">Sync endpoints</span>
              <span className="v">{sync ? (sync.enabled ? <Badge tone="accent">Available</Badge> : <Badge>Disabled</Badge>) : <Badge>Offline</Badge>}</span>
            </div>
            <div className="kv">
              <span className="k">Last sync</span>
              <span className="v tiny">{sync?.lastSyncAt ? new Date(sync.lastSyncAt).toLocaleString() : 'Never'}</span>
            </div>
            <div className="row">
              <button className="btn" onClick={() => void pushLedger()} disabled={busy !== '' || !sync?.enabled}>
                <Icon name="refresh" size={15} /> Push ledger to server
              </button>
              <button className="btn ghost" onClick={() => void api.syncStatus().then(setSync).catch(() => setSync(null))}>
                Refresh status
              </button>
            </div>
            <p className="tiny muted">
              Sync is off unless you configure a server. The Android app pulls from the same
              authenticated API using the same transaction ids, so records never duplicate.
              Start the server with <code style={{ fontSize: 11 }}>GPAY_ALLOW_SYNC=1</code>.
            </p>
          </div>
        </Card>
      </div>

      <Card title="Delete all data" subtitle="Irreversible">
        <div className="row" style={{ alignItems: 'flex-end', gap: 12 }}>
          <div className="field" style={{ flex: 1 }}>
            <label htmlFor="delete-confirm">Type DELETE to erase every transaction, budget and statement</label>
            <input
              id="delete-confirm"
              className="input"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder="DELETE"
            />
          </div>
          <button
            className="btn danger"
            onClick={() => void deleteEverything()}
            disabled={busy !== '' || confirmText !== 'DELETE'}
          >
            <Icon name="trash" size={15} /> Erase financial data
          </button>
        </div>
        <p className="tiny muted" style={{ marginTop: 10 }}>
          This removes transactions, budgets, statements and learned merchant corrections from the
          local database. Export a backup first if you may want the data later.
        </p>
      </Card>
    </>
  );
}
