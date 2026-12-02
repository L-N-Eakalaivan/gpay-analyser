import type {
  AnalysisResponse,
  ApiBudget,
  ApiTransaction,
  BudgetListResponse,
  ComparisonResult,
  CustomCategory,
  CustomCategoryListResponse,
  Group,
  ImportResponse,
  Label,
  LibraryResponse,
  StatementDetailResponse,
  StatementSummary,
  SyncStatus,
  TransactionListResponse,
} from './types';

/**
 * Thin typed client for the local FastAPI service.
 *
 * In local-only mode the service is a sidecar bound to 127.0.0.1; when the user
 * enables sync it can point at their own server. No third-party endpoint is
 * ever contacted.
 */
export const API_BASE: string =
  (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ??
  'http://127.0.0.1:8765';

const TOKEN_KEY = 'gpay-analyser.token';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

type QueryValue = string | number | boolean | null | undefined | string[];

function queryString(params: Record<string, QueryValue>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      for (const item of value) search.append(key, item);
    } else {
      search.append(key, String(value));
    }
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

export interface TransactionQuery {
  from?: string;
  to?: string;
  search?: string;
  category?: string[];
  type?: string[];
  merchant?: string[];
  minAmount?: number;
  maxAmount?: number;
  needsReview?: boolean;
  recurringOnly?: boolean;
  sort?: string;
  direction?: 'asc' | 'desc';
  limit?: number;
  offset?: number;
}

export class ApiClient {
  private token: string | null = localStorage.getItem(TOKEN_KEY);
  private authPromise: Promise<void> | null = null;

  get isAuthenticated(): boolean {
    return Boolean(this.token);
  }

  setToken(token: string | null): void {
    this.token = token;
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  }

  /** Establish the device-local session (no account, no password). */
  async connect(): Promise<void> {
    if (this.token) {
      try {
        await this.request('/api/auth/me');
        return;
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 401) throw error;
        this.setToken(null);
      }
    }
    await this.openLocalSession();
  }

  private async openLocalSession(): Promise<void> {
    if (!this.authPromise) {
      this.authPromise = (async () => {
        const response = await fetch(`${API_BASE}/api/auth/local`, { method: 'POST' });
        if (!response.ok) {
          throw new ApiError(
            response.status === 403
              ? 'Local sessions are only available on this device.'
              : 'Could not reach the GPay Analyser service.',
            response.status,
          );
        }
        const body = (await response.json()) as { token: string };
        this.setToken(body.token);
      })().finally(() => {
        this.authPromise = null;
      });
    }
    return this.authPromise;
  }

  private async request<T>(
    path: string,
    options: RequestInit = {},
    retry = true,
  ): Promise<T> {
    const response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
        ...(options.headers ?? {}),
      },
    });

    if (response.status === 401 && retry) {
      this.setToken(null);
      await this.openLocalSession();
      return this.request<T>(path, options, false);
    }
    if (!response.ok) {
      let detail = `Request failed (${response.status})`;
      try {
        const body = await response.json();
        if (typeof body?.detail === 'string') detail = body.detail;
        else if (Array.isArray(body?.detail)) detail = body.detail.map((d: { msg?: string }) => d.msg).join(', ');
      } catch {
        /* response had no JSON body */
      }
      throw new ApiError(detail, response.status);
    }
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }

  createAccount(email: string, password: string) {
    return this.request<{ token: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }).then((body) => {
      this.setToken(body.token);
      return body;
    });
  }

  async signIn(email: string, password: string): Promise<void> {
    const body = await this.request<{ token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    this.setToken(body.token);
  }

  health() {
    return this.request<{ status: string; version: string; syncEnabled: boolean }>('/api/health');
  }

  transactions(query: TransactionQuery = {}) {
    return this.request<TransactionListResponse>(
      `/api/transactions${queryString(query as Record<string, QueryValue>)}`,
    );
  }

  updateCategory(id: string, category: string, subcategory: string, applyToMerchant = true) {
    return this.request<ApiTransaction>(`/api/transactions/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ category, subcategory, applyToMerchant }),
    });
  }

  deleteTransaction(id: string) {
    return this.request<{ deleted: boolean }>(`/api/transactions/${id}`, { method: 'DELETE' });
  }

  recategorize() {
    return this.request<{ updated: number; checked: number }>('/api/transactions/recategorize', {
      method: 'POST',
    });
  }

  statements(query: Record<string, unknown> = {}) {
    return this.request<LibraryResponse>(
      `/api/statements${queryString(query as Record<string, QueryValue>)}`,
    );
  }

  statementDetail(id: string) {
    return this.request<StatementDetailResponse>(`/api/statements/${id}/detail`);
  }

  updateStatement(
    id: string,
    patch: { name?: string; description?: string | null; groupId?: string | null; labelIds?: string[] },
  ) {
    return this.request<StatementSummary>(`/api/statements/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  bulkStatements(payload: {
    ids: string[];
    action: 'delete' | 'move' | 'label' | 'unlabel';
    groupId?: string | null;
    labelId?: string | null;
  }) {
    return this.request<Record<string, number | boolean | string>>('/api/statements/bulk', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  analyzeStatements(ids: string[]) {
    return this.request<AnalysisResponse>('/api/statements/analyze', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    });
  }

  compareSelections(selections: Array<{ type: 'statement' | 'group'; id: string; name?: string }>) {
    return this.request<ComparisonResult>('/api/statements/compare', {
      method: 'POST',
      body: JSON.stringify({ selections }),
    });
  }

  groups() {
    return this.request<{ groups: Group[]; ungrouped: number }>('/api/groups');
  }

  createGroup(payload: Partial<Group> & { name: string }) {
    return this.request<Group>('/api/groups', { method: 'POST', body: JSON.stringify(payload) });
  }

  updateGroup(id: string, payload: Partial<Group>) {
    return this.request<Group>(`/api/groups/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  deleteGroup(id: string) {
    return this.request<{ deleted: boolean; statementsKept: number; message: string }>(
      `/api/groups/${id}`,
      { method: 'DELETE' },
    );
  }

  labels() {
    return this.request<{ labels: Label[] }>('/api/labels');
  }

  createLabel(payload: { name: string; color?: string }) {
    return this.request<Label>('/api/labels', { method: 'POST', body: JSON.stringify(payload) });
  }

  updateLabel(id: string, payload: { name?: string; color?: string }) {
    return this.request<Label>(`/api/labels/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  deleteLabel(id: string) {
    return this.request<{ deleted: boolean }>(`/api/labels/${id}`, { method: 'DELETE' });
  }

  customCategories() {
    return this.request<CustomCategoryListResponse>('/api/custom-categories');
  }

  createCustomCategory(name: string, transactionIds: string[]) {
    return this.request<CustomCategory>('/api/custom-categories', {
      method: 'POST',
      body: JSON.stringify({ name, transactionIds }),
    });
  }

  renameCustomCategory(id: string, name: string) {
    return this.request<CustomCategory>(`/api/custom-categories/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    });
  }

  deleteCustomCategory(id: string) {
    return this.request<{ deleted: boolean; transactionsKept: boolean }>(
      `/api/custom-categories/${id}`,
      { method: 'DELETE' },
    );
  }

  addCustomCategoryItems(id: string, ids: string[]) {
    return this.request<CustomCategory>(`/api/custom-categories/${id}/items`, {
      method: 'POST',
      body: JSON.stringify({ ids }),
    });
  }

  updateCustomCategoryItem(id: string, transactionId: string, adjustment: number) {
    return this.request<CustomCategory>(
      `/api/custom-categories/${id}/items/${transactionId}`,
      { method: 'PATCH', body: JSON.stringify({ adjustment }) },
    );
  }

  removeCustomCategoryItem(id: string, transactionId: string) {
    return this.request<CustomCategory>(
      `/api/custom-categories/${id}/items/${transactionId}`,
      { method: 'DELETE' },
    );
  }

  deleteStatement(id: string) {
    return this.request<{ deleted: boolean; transactionsRemoved: number }>(`/api/statements/${id}`, {
      method: 'DELETE',
    });
  }

  async downloadPost(path: string, body: unknown, fallbackName: string): Promise<void> {
    const response = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
      },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new ApiError(`Export failed (${response.status})`, response.status);
    const blob = await response.blob();
    const disposition = response.headers.get('content-disposition') ?? '';
    const match = disposition.match(/filename="([^"]+)"/);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = match?.[1] ?? fallbackName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  async importStatement(
    file: File,
    account?: string,
    extras: { name?: string; groupId?: string | null; labelIds?: string[] } = {},
  ): Promise<ImportResponse> {
    const form = new FormData();
    form.append('file', file, file.name);
    if (account) form.append('account', account);
    if (extras.name) form.append('name', extras.name);
    if (extras.groupId) form.append('groupId', extras.groupId);
    if (extras.labelIds?.length) form.append('labelIds', extras.labelIds.join(','));
    form.append('commit', 'true');

    const response = await fetch(`${API_BASE}/api/statements/import`, {
      method: 'POST',
      headers: this.token ? { Authorization: `Bearer ${this.token}` } : {},
      body: form,
    });
    if (response.status === 401) {
      this.setToken(null);
      await this.openLocalSession();
      return this.importStatement(file, account, extras);
    }
    if (!response.ok) {
      let detail = `Import failed (${response.status})`;
      try {
        const body = await response.json();
        if (typeof body?.detail === 'string') detail = body.detail;
      } catch {
        /* ignore */
      }
      throw new ApiError(detail, response.status);
    }
    return (await response.json()) as ImportResponse;
  }

  budgets(month?: string) {
    return this.request<BudgetListResponse>(`/api/budgets${queryString({ month })}`);
  }

  saveBudget(category: string, limit: number) {
    return this.request<ApiBudget>('/api/budgets', {
      method: 'PUT',
      body: JSON.stringify({ category, limit }),
    });
  }

  deleteBudget(id: string) {
    return this.request<{ deleted: boolean }>(`/api/budgets/${id}`, { method: 'DELETE' });
  }

  analytics(params: { from?: string; to?: string; month?: string } = {}) {
    return this.request<Record<string, unknown>>(
      `/api/analytics${queryString(params)}`,
    );
  }

  monthlyReport(month: string) {
    return this.request<Record<string, unknown>>(`/api/reports/monthly${queryString({ month })}`);
  }

  yearlyReport(year: string) {
    return this.request<Record<string, unknown>>(`/api/reports/yearly${queryString({ year })}`);
  }

  syncStatus() {
    return this.request<SyncStatus>('/api/sync/status');
  }

  pushSync(payload: Record<string, unknown>) {
    return this.request<{ applied: number; skipped: number; serverTime: string }>('/api/sync/push', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async download(path: string, fallbackName: string): Promise<void> {
    const response = await fetch(`${API_BASE}${path}`, {
      headers: this.token ? { Authorization: `Bearer ${this.token}` } : {},
    });
    if (!response.ok) throw new ApiError(`Download failed (${response.status})`, response.status);

    const blob = await response.blob();
    const disposition = response.headers.get('content-disposition') ?? '';
    const match = disposition.match(/filename="([^"]+)"/);
    const name = match?.[1] ?? fallbackName;

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  async exportBackup(): Promise<unknown> {
    return this.request<unknown>('/api/data/export');
  }

  restoreBackup(payload: unknown) {
    return this.request<{ restored: number; skipped: number }>('/api/data/restore', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  deleteAllData() {
    return this.request<{ deleted: boolean; transactionsRemoved: number }>(
      '/api/data?confirm=DELETE',
      { method: 'DELETE' },
    );
  }
}

export const api = new ApiClient();
