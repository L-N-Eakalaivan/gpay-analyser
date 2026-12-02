export type TransactionType = 'expense' | 'income' | 'transfer';

export interface ApiTransaction {
  id: string;
  date: string;
  time?: string | null;
  description: string;
  amount: number;
  type: TransactionType;
  category: string;
  subcategory: string;
  merchant: string;
  account?: string | null;
  method?: string | null;
  reference?: string | null;
  statementId?: string | null;
  source: 'rule' | 'merchant' | 'manual' | 'default';
  confidence: number;
  notes?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface CustomCategoryItem extends ApiTransaction {
  /** Absolute (unsigned) value of the original transaction, in paise. */
  absoluteAmount: number;
  /** Signed money added to / removed from this transaction inside the group. */
  adjustment: number;
  /** Absolute value after the adjustment, in paise. */
  editedAmount: number;
}

export interface CustomCategory {
  id: string;
  name: string;
  color: string;
  createdAt: string;
  updatedAt: string;
  transactionCount: number;
  absoluteTotal: number;
  adjustmentTotal: number;
  editedTotal: number;
  items: CustomCategoryItem[];
}

export interface CustomCategoryListResponse {
  categories: CustomCategory[];
}

export interface ApiBudget {
  id: string;
  category: string;
  limit: number;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface StatementSummary {
  id: string;
  name: string;
  filename: string;
  description?: string | null;
  format: string;
  account?: string | null;
  importedAt: string;
  updatedAt: string;
  periodFrom?: string | null;
  periodTo?: string | null;
  transactionCount: number;
  income: number;
  expense: number;
  net: number;
  firstDate?: string | null;
  lastDate?: string | null;
  importedCount: number;
  duplicateCount: number;
  skippedCount: number;
  fileSize: number;
  groupId?: string | null;
  groupPath: string;
  labelIds: string[];
}

export interface Group {
  id: string;
  name: string;
  parentId: string | null;
  color: string;
  icon: string;
  description?: string | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  count?: number;
  directCount?: number;
}

export interface Label {
  id: string;
  name: string;
  color: string;
  createdAt: string;
  updatedAt: string;
  count?: number;
}

export interface LibraryResponse {
  items: StatementSummary[];
  total: number;
  groups: Group[];
  labels: Label[];
  totals: {
    statements: number;
    transactions: number;
    income: number;
    expense: number;
    net: number;
  };
}

export interface SelectionSummary {
  income: number;
  sent: number;
  refunds: number;
  expensesAfterRefunds: number;
  net: number;
  count: number;
  average: number;
  median: number;
  highest: { amount: number; merchant: string; date: string; type: string } | null;
  lowest: { amount: number; merchant: string; date: string; type: string } | null;
  incomingCount: number;
  outgoingCount: number;
  transfers: number;
  transferTotal: number;
  refundCount: number;
}

export interface DuplicateFinding {
  transactionId: string;
  keptId: string;
  reason: 'reference' | 'fingerprint';
  statementId: string;
  matchedStatementId: string;
  date: string;
  amount: number;
  merchant: string;
}

export interface OverlapFinding {
  aId: string;
  bId: string;
  from: string;
  to: string;
  days: number;
}

export interface SelectionAnalysis {
  summary: SelectionSummary;
  categories: Array<{ category: string; name: string; color: string; total: number; count: number; share: number }>;
  incomeCategories: Array<{ category: string; name: string; color: string; total: number; count: number; share: number }>;
  merchants: Array<{
    merchant: string; category: string; total: number; count: number;
    average: number; firstDate: string; lastDate: string; share: number;
  }>;
  daily: Array<{ date: string; expense: number; income: number }>;
  weekly: Array<{ week: string; expense: number; income: number }>;
  monthly: Array<{ month: string; income: number; expense: number; net: number; count: number }>;
  statements: Array<{
    id: string; count: number; income: number; expense: number;
    net: number; refunds: number; from: string | null; to: string | null;
  }>;
  overlap: OverlapFinding[];
  duplicates: DuplicateFinding[];
  duplicateCount: number;
  from: string | null;
  to: string | null;
}

export interface AnalysisResponse {
  analysis: SelectionAnalysis;
  statements: StatementSummary[];
  groups: Group[];
  labels: Label[];
}

export interface ComparisonResult {
  entries: Array<{
    id: string;
    name: string;
    summary: SelectionSummary;
    count: number;
    months: Array<{ month: string; income: number; expense: number; net: number; count: number }>;
  }>;
  metrics: Array<{
    key: string;
    label: string;
    unit: 'paise' | 'count';
    values: number[];
    changePct: Array<number | null>;
  }>;
  categories: Array<{
    category: string;
    name: string;
    color: string;
    values: Array<{ total: number; share: number; count: number }>;
  }>;
  merchants: Array<{ merchant: string; values: Array<{ total: number; count: number }> }>;
  months: {
    months: string[];
    series: Array<{ id: string; name: string; values: number[] }>;
  };
  allMonths: string[];
}

export interface StatementDetailResponse {
  statement: StatementSummary;
  transactions: ApiTransaction[];
  analysis: SelectionAnalysis;
  groups: Group[];
  labels: Label[];
  history: Array<{
    filename: string; format: string; imported_count: number;
    duplicate_count: number; skipped_count: number; status: string; created_at: string;
  }>;
}

export interface ImportResponse {
  statementId: string | null;
  imported: number;
  duplicates: number;
  skipped: number;
  uncategorised: number;
  totalExpense: number;
  totalIncome: number;
  issues: Array<{ line: number; message: string; sample?: string | null }>;
  meta: {
    format: string;
    rowsScanned: number;
    account?: string | null;
    periodFrom?: string | null;
    periodTo?: string | null;
  };
  preview: Array<{
    date: string;
    description: string;
    amount: number;
    merchant: string;
    category: string;
    subcategory: string;
    type: TransactionType;
  }>;
}

export interface TransactionListResponse {
  items: ApiTransaction[];
  total: number;
  totals: { income: number; expense: number; count: number };
  facets: {
    categories: Array<{ value: string; count: number }>;
    merchants: Array<{ value: string; count: number }>;
    accounts: Array<{ value: string; count: number }>;
    subcategories: Array<{ value: string; count: number }>;
    minDate: string | null;
    maxDate: string | null;
    amountRange: { min: number; max: number };
  };
  recurringMerchants: string[];
}

export interface BudgetListResponse {
  budgets: ApiBudget[];
  status: Array<{
    budgetId: string;
    category: string;
    name: string;
    color: string;
    limit: number;
    spent: number;
    remaining: number;
    percentUsed: number;
    status: 'healthy' | 'watch' | 'over';
    projected: number;
  }>;
  month: string;
  suggestions: Array<{ category: string; name: string; average: number; suggested: number }>;
}

export interface SyncStatus {
  enabled: boolean;
  localOnly: boolean;
  lastSyncAt: string | null;
  lastEventSeq: number;
}
