import {
  BudgetSummaryResponse,
  CalendarDaySummary,
  CategoryBudgetStatus,
  CsvTransaction,
  DashboardSummary,
  DebtLentRecord,
  DebtLentRequest,
  DebtLentStatus,
  DebtLentSummary,
  DebtLentType,
  GmailStatus,
  MerchantRule,
  MonthlyChartData,
  RepaymentInstallment,
  TransactionRequest,
} from "@/types";
import { apiCache, CacheScope } from "./api-cache";
import { firestoreService } from "./firestore-service";

const MIN = 60 * 1000;
const HOUR = 60 * MIN;

function isPastMonth(year?: number, month?: number): boolean {
  if (!year || !month) return false;
  // Compute current IST month
  const ist = new Date(Date.now() + 5.5 * 3600 * 1000);
  const curY = ist.getUTCFullYear();
  const curM = ist.getUTCMonth() + 1;
  return year < curY || (year === curY && month < curM);
}

function monthTtl(year?: number, month?: number): number {
  return isPastMonth(year, month) ? 24 * HOUR : 10 * MIN;
}

/**
 * True Stale-While-Revalidate (SWR) wrapper with in-flight deduplication:
 *  - Fresh cache hit  → return immediately, 0 Firestore reads
 *  - Stale cache hit  → return immediately (0ms UI), silently refresh in background
 *  - Cold cache miss  → deduplicated fetch (concurrent callers share 1 request)
 */
async function cached<T>(
  key: string,
  fetcher: () => Promise<T>,
  ttlMs: number = 10 * MIN
): Promise<T> {
  const existing = apiCache.get<T>(key);
  if (existing !== null && existing !== undefined) {
    if (!apiCache.isFresh(key)) {
      // Fire-and-forget background revalidation (never blocks navigation!)
      apiCache.dedupe(key, fetcher, ttlMs).catch(() => {
        // Keep stale value on transient network/quota errors
      });
    }
    return existing;
  }
  return apiCache.dedupe(key, fetcher, ttlMs);
}

function invalidateScopes(...scopes: CacheScope[]) {
  apiCache.invalidateScopes(...scopes);
}

function invalidateAll() {
  apiCache.invalidate();
}

export const api = {
  // Cache utilities
  clearCache: () => apiCache.invalidate(),
  getCacheStats: () => apiCache.getStats(),

  // Synchronous cache access for Frame 1 stability
  getCachedDashboardSummary: (year?: number, month?: number) => {
    const params = new URLSearchParams();
    if (year) params.append("year", year.toString());
    if (month) params.append("month", month.toString());
    const query = params.toString() ? `?${params.toString()}` : "";
    return apiCache.get<DashboardSummary>(`/dashboard/summary${query}`);
  },
  getCachedMonthlyChart: () => apiCache.get<MonthlyChartData>("/dashboard/monthly"),
  getCachedBudgetSummary: (year?: number, month?: number) => {
    const params = new URLSearchParams();
    if (year) params.append("year", year.toString());
    if (month) params.append("month", month.toString());
    const query = params.toString() ? `?${params.toString()}` : "";
    return apiCache.get<BudgetSummaryResponse>(`/budget/summary${query}`);
  },
  getCachedMonthlyCalendar: (year?: number, month?: number) => {
    const params = new URLSearchParams();
    if (year) params.append("year", year.toString());
    if (month) params.append("month", month.toString());
    const query = params.toString() ? `?${params.toString()}` : "";
    return apiCache.get<CalendarDaySummary[]>(`/dashboard/calendar${query}`);
  },
  getCachedDebtLentRecords: (type?: DebtLentType, status?: DebtLentStatus, search?: string) => {
    const params = new URLSearchParams();
    if (type) params.append("type", type);
    if (status) params.append("status", status);
    if (search) params.append("search", search);
    const query = params.toString() ? `?${params.toString()}` : "";
    return apiCache.get<DebtLentRecord[]>(`/debt-lent${query}`);
  },
  getCachedDebtLentSummary: () => apiCache.get<DebtLentSummary>("/debt-lent/summary"),
  getCachedGmailStatus: () => apiCache.get<GmailStatus>("/settings/gmail-status"),

  // Dashboard (Cloud Firestore — SWR local cache + smart TTLs!)
  getDashboardSummary: (year?: number, month?: number) => {
    const params = new URLSearchParams();
    if (year) params.append("year", year.toString());
    if (month) params.append("month", month.toString());
    const query = params.toString() ? `?${params.toString()}` : "";
    return cached(
      `/dashboard/summary${query}`,
      () => firestoreService.getDashboardSummary(year, month),
      monthTtl(year, month)
    );
  },
  getMonthlyChart: () =>
    cached("/dashboard/monthly", () => firestoreService.getMonthlyChart(), 30 * MIN),
  getMonthlyCalendar: (year?: number, month?: number) => {
    const params = new URLSearchParams();
    if (year) params.append("year", year.toString());
    if (month) params.append("month", month.toString());
    const query = params.toString() ? `?${params.toString()}` : "";
    return cached(
      `/dashboard/calendar${query}`,
      () => firestoreService.getMonthlyCalendar(year, month),
      monthTtl(year, month)
    );
  },

  // Transactions
  getTransactions: (params?: {
    type?: string;
    category?: string;
    search?: string;
    startDate?: string;
    endDate?: string;
    page?: number;
    size?: number;
  }) => {
    const q = new URLSearchParams();
    if (params?.type && params.type !== "ALL") q.append("type", params.type);
    if (params?.category && params.category !== "ALL") q.append("category", params.category);
    if (params?.search) q.append("search", params.search);
    if (params?.startDate) q.append("startDate", params.startDate);
    if (params?.endDate) q.append("endDate", params.endDate);
    if (params?.page !== undefined) q.append("page", params.page.toString());
    if (params?.size !== undefined) q.append("size", params.size.toString());
    return cached(`/transactions?${q.toString()}`, () => firestoreService.getTransactions(params), 10 * MIN);
  },
  getTransactionById: (id: string) =>
    cached(`/transactions/${id}`, () => firestoreService.getTransactionById(id), 6 * HOUR),
  createTransaction: async (data: TransactionRequest) => {
    const res = await firestoreService.createTransaction(data);
    invalidateScopes("transactions", "dashboard", "chart", "calendar", "budget");
    return res;
  },
  updateTransaction: async (id: string, data: TransactionRequest) => {
    const res = await firestoreService.updateTransaction(id, data);
    invalidateScopes("transactions", "dashboard", "chart", "calendar", "budget");
    return res;
  },
  deleteTransaction: async (id: string) => {
    await firestoreService.deleteTransaction(id);
    invalidateScopes("transactions", "dashboard", "chart", "calendar", "budget");
  },

  // CSV Import (100% client-side)
  verifyCsv: (file: File) => firestoreService.verifyCsv(file),
  confirmCsvImport: async (transactions: CsvTransaction[]) => {
    const res = await firestoreService.confirmCsvImport(transactions);
    invalidateScopes("transactions", "dashboard", "chart", "calendar", "budget");
    return res;
  },
  getCsvTemplateUrl: () => firestoreService.getCsvTemplateUrl(),

  // Debt & Lent (Receivables & Payables — scoped cache invalidation!)
  getDebtLentRecords: (type?: DebtLentType, status?: DebtLentStatus, search?: string) => {
    const params = new URLSearchParams();
    if (type) params.append("type", type);
    if (status) params.append("status", status);
    if (search) params.append("search", search);
    const q = params.toString() ? `?${params.toString()}` : "";
    return cached(`/debt-lent${q}`, () => firestoreService.getDebtLentRecords(type, status, search), 15 * MIN);
  },
  getDebtLentSummary: () =>
    cached("/debt-lent/summary", () => firestoreService.getDebtLentSummary(), 15 * MIN),
  getDebtLentById: (id: string) =>
    cached(`/debt-lent/${id}`, () => firestoreService.getDebtLentById(id), 15 * MIN),
  createDebtLentRecord: async (data: DebtLentRequest) => {
    const res = await firestoreService.createDebtLentRecord(data);
    invalidateScopes("debt-lent");
    return res;
  },
  updateDebtLentRecord: async (id: string, data: DebtLentRequest) => {
    const res = await firestoreService.updateDebtLentRecord(id, data);
    invalidateScopes("debt-lent");
    return res;
  },
  deleteDebtLentRecord: async (id: string) => {
    await firestoreService.deleteDebtLentRecord(id);
    invalidateScopes("debt-lent");
  },
  toggleInstallment: async (
    recordId: string,
    installmentId: string,
    data: {
      settled: boolean;
      settledAmount?: number;
      settledDate?: string;
      linkedTransactionId?: string;
      linkedTransactionDescription?: string;
      notes?: string;
    }
  ) => {
    const res = await firestoreService.toggleInstallment(recordId, installmentId, data);
    invalidateScopes("debt-lent");
    return res;
  },
  deleteInstallment: async (recordId: string, installmentId: string) => {
    const res = await firestoreService.deleteInstallment(recordId, installmentId);
    invalidateScopes("debt-lent");
    return res;
  },
  recordQuickRepayment: async (
    recordId: string,
    amount: number,
    linkedTxnId?: string,
    linkedTxnDesc?: string,
    notes?: string
  ) => {
    const res = await firestoreService.recordQuickRepayment(recordId, amount, linkedTxnId, linkedTxnDesc, notes);
    invalidateScopes("debt-lent");
    return res;
  },
  getDebtLentCandidates: (search?: string, limit?: number, transactionType?: string) =>
    firestoreService.getDebtLentCandidates(search, limit, transactionType),
  addInstallment: async (recordId: string, installment: Partial<RepaymentInstallment>) => {
    const res = await firestoreService.addInstallment(recordId, installment);
    invalidateScopes("debt-lent");
    return res;
  },

  // Gmail OAuth & Sync
  getGmailStatus: () =>
    cached("/settings/gmail-status", () => firestoreService.getGmailStatus(), 15 * MIN),
  getGmailConnectUrl: () => firestoreService.getGmailConnectUrl(),
  triggerSync: async () => {
    const res = await firestoreService.triggerSync();
    invalidateAll();
    return res;
  },
  pullLatestSilent: async () => 0,
  disconnectGmail: () => firestoreService.disconnectGmail(),
  simulateEmailSync: (data: { sender?: string; subject?: string; body: string; messageId?: string }) =>
    firestoreService.simulateEmailSync(data),

  // Merchant Rules & Aliases
  getMerchantRules: () =>
    cached("/merchant-rules", () => firestoreService.getMerchantRules(), 15 * MIN),
  saveMerchantRule: async (rule: {
    id?: string;
    rawMerchant: string;
    cleanMerchantName: string;
    category: string;
    matchType?: string;
    applyToExisting?: boolean;
  }): Promise<MerchantRule> => {
    const res = await firestoreService.saveMerchantRule(rule);
    invalidateScopes("rules", "transactions", "dashboard", "calendar", "budget");
    return res;
  },
  deleteMerchantRule: async (id: string) => {
    await firestoreService.deleteMerchantRule(id);
    invalidateScopes("rules");
  },
  applyMerchantRule: async (id: string) => {
    const res = await firestoreService.applyMerchantRule(id);
    invalidateScopes("rules", "transactions", "dashboard", "calendar", "budget");
    return res;
  },
  applyAllMerchantRules: async () => {
    const res = await firestoreService.applyAllMerchantRules();
    invalidateScopes("rules", "transactions", "dashboard", "calendar", "budget");
    return res;
  },
  previewMerchantCount: (merchant: string, matchType = "CONTAINS") =>
    firestoreService.previewMerchantCount(merchant, matchType),

  // Category Budgets & Limits
  getBudgetSummary: (year?: number, month?: number) => {
    const params = new URLSearchParams();
    if (year) params.append("year", year.toString());
    if (month) params.append("month", month.toString());
    const q = params.toString() ? `?${params.toString()}` : "";
    return cached(
      `/budget/summary${q}`,
      () => firestoreService.getBudgetSummary(year, month),
      monthTtl(year, month)
    );
  },
  getCategoryBudgets: async (year?: number, month?: number): Promise<CategoryBudgetStatus[]> => {
    const res = await api.getBudgetSummary(year, month);
    return res?.categories || [];
  },
  saveCategoryBudget: async (
    category: string,
    limitType: string,
    limitValue: number,
    year?: number,
    month?: number,
    applyToUpcoming?: boolean
  ) => {
    await firestoreService.saveCategoryBudget(category, limitType, limitValue, year, month, applyToUpcoming);
    invalidateScopes("budget", "dashboard");
  },
  saveCategoryBudgetsBulk: async (
    data:
      | { category: string; limitType: string; limitValue: number }[]
      | {
          year?: number;
          month?: number;
          applyToUpcoming?: boolean;
          overallLimit?: number;
          budgets: { category: string; limitType: string; limitValue: number }[];
        }
  ) => {
    const res = await firestoreService.saveCategoryBudgetsBulk(data);
    invalidateScopes("budget", "dashboard");
    return res;
  },
  deleteCategoryBudget: async (category: string) => {
    await firestoreService.deleteCategoryBudget(category);
    invalidateScopes("budget", "dashboard");
  },
};
