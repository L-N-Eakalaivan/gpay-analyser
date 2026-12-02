/**
 * Optional sync with the user's own GPay Analyser server.
 *
 * Same authenticated API the desktop app uses. Disabled by default; when no
 * server URL is configured nothing ever leaves the device.
 */
import type { Transaction } from '@gpay-analyser/engine';

export interface SyncConfig {
  url: string;
  token: string | null;
  lastSyncAt: string | null;
}

async function request<T>(config: SyncConfig, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${config.url.replace(/\/$/, '')}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(config.token ? { Authorization: `Bearer ${config.token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  if (!response.ok) {
    let detail = `Sync failed (${response.status})`;
    try {
      const parsed = await response.json();
      if (typeof parsed?.detail === 'string') detail = parsed.detail;
    } catch {
      /* no body */
    }
    throw new Error(detail);
  }
  return (await response.json()) as T;
}

export function login(config: SyncConfig, email: string, password: string): Promise<{ token: string }> {
  return request<{ token: string }>(config, '/api/auth/login', { email, password });
}

export function register(config: SyncConfig, email: string, password: string): Promise<{ token: string }> {
  return request<{ token: string }>(config, '/api/auth/register', { email, password });
}

export function push(
  config: SyncConfig,
  transactions: Transaction[],
  budgets: Array<{ id: string; category: string; limit: number }>,
): Promise<{ applied: number; skipped: number; serverTime: string }> {
  return request(config, '/api/sync/push', {
    deviceId: 'android',
    transactions: transactions.map((t) => ({
      id: t.id,
      date: t.date,
      time: t.time ?? null,
      description: t.description,
      amount: t.amount,
      type: t.type,
      category: t.category,
      subcategory: t.subcategory,
      merchant: t.merchant,
      account: t.account ?? null,
      method: t.method ?? null,
      reference: t.reference ?? null,
      fingerprint: t.fingerprint,
      source: t.source,
      confidence: t.confidence,
      createdAt: t.createdAt ?? new Date().toISOString(),
      updatedAt: t.updatedAt ?? new Date().toISOString(),
    })),
    budgets: budgets.map((b) => ({
      id: b.id,
      category: b.category,
      limit: b.limit,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    })),
    deletedTransactionIds: [],
    deletedBudgetIds: [],
  });
}

export interface PullResponse {
  transactions: Array<Record<string, unknown>>;
  budgets: Array<{ id: string; category: string; limit: number }>;
  serverTime: string;
  cursor: string | null;
}

export function pull(config: SyncConfig, since: string | null): Promise<PullResponse> {
  return request<PullResponse>(
    config,
    `/api/sync/pull${since ? `?since=${encodeURIComponent(since)}` : ''}`,
  );
}
