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
import { apiCache } from "./api-cache";
import { firestoreService } from "./firestore-service";

async function cached<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const existing = apiCache.get<T>(key);
  if (existing && apiCache.isFresh(key)) {
    return existing;
  }
  const data = await fetcher();
  if (data !== undefined && data !== null) {
    apiCache.set(key, data);
  }
  return data;
}

function invalidateAll() {
  apiCache.invalidate();
}

export const api = {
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

  // Dashboard (Cloud Firestore — instant local cache + 1-pass chart!)
  getDashboardSummary: (year?: number, month?: number) => {
    const params = new URLSearchParams();
    if (year) params.append("year", year.toString());
    if (month) params.append("month", month.toString());
    const query = params.toString() ? `?${params.toString()}` : "";
    return cached(`/dashboard/summary${query}`, () => firestoreService.getDashboardSummary(year, month));
  },
  getMonthlyChart: () =>
    cached("/dashboard/monthly", () => firestoreService.getMonthlyChart()),
  getMonthlyCalendar: (year?: number, month?: number) => {
    const params = new URLSearchParams();
    if (year) params.append("year", year.toString());
    if (month) params.append("month", month.toString());
    const query = params.toString() ? `?${params.toString()}` : "";
    return cached(`/dashboard/calendar${query}`, () => firestoreService.getMonthlyCalendar(year, month));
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
    return cached(`/transactions?${q.toString()}`, () => firestoreService.getTransactions(params));
  },
  getTransactionById: (id: string) =>
    cached(`/transactions/${id}`, () => firestoreService.getTransactionById(id)),
  createTransaction: async (data: TransactionRequest) => {
    const res = await firestoreService.createTransaction(data);
    invalidateAll();
    return res;
  },
  updateTransaction: async (id: string, data: TransactionRequest) => {
    const res = await firestoreService.updateTransaction(id, data);
    invalidateAll();
    return res;
  },
  deleteTransaction: async (id: string) => {
    await firestoreService.deleteTransaction(id);
    invalidateAll();
  },

  // CSV Import (100% client-side)
  verifyCsv: (file: File) => firestoreService.verifyCsv(file),
  confirmCsvImport: async (transactions: CsvTransaction[]) => {
    const res = await firestoreService.confirmCsvImport(transactions);
    invalidateAll();
    return res;
  },
  getCsvTemplateUrl: () => firestoreService.getCsvTemplateUrl(),

  // Debt & Lent (Receivables & Payables)
  getDebtLentRecords: (type?: DebtLentType, status?: DebtLentStatus, search?: string) => {
    const params = new URLSearchParams();
    if (type) params.append("type", type);
    if (status) params.append("status", status);
    if (search) params.append("search", search);
    const q = params.toString() ? `?${params.toString()}` : "";
    return cached(`/debt-lent${q}`, () => firestoreService.getDebtLentRecords(type, status, search));
  },
  getDebtLentSummary: () =>
    cached("/debt-lent/summary", () => firestoreService.getDebtLentSummary()),
  getDebtLentById: (id: string) =>
    cached(`/debt-lent/${id}`, () => firestoreService.getDebtLentById(id)),
  createDebtLentRecord: async (data: DebtLentRequest) => {
    const res = await firestoreService.createDebtLentRecord(data);
    invalidateAll();
    return res;
  },
  updateDebtLentRecord: async (id: string, data: DebtLentRequest) => {
    const res = await firestoreService.updateDebtLentRecord(id, data);
    invalidateAll();
    return res;
  },
  deleteDebtLentRecord: async (id: string) => {
    await firestoreService.deleteDebtLentRecord(id);
    invalidateAll();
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
    invalidateAll();
    return res;
  },
  deleteInstallment: async (recordId: string, installmentId: string) => {
    const res = await firestoreService.deleteInstallment(recordId, installmentId);
    invalidateAll();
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
    invalidateAll();
    return res;
  },
  getDebtLentCandidates: (search?: string, limit?: number, transactionType?: string) =>
    firestoreService.getDebtLentCandidates(search, limit, transactionType),
  addInstallment: async (recordId: string, installment: Partial<RepaymentInstallment>) => {
    const res = await firestoreService.addInstallment(recordId, installment);
    invalidateAll();
    return res;
  },

  // Gmail OAuth & Sync (counts from Firestore; OAuth/sync bridged to Render until Step B)
  getGmailStatus: () =>
    cached("/settings/gmail-status", () => firestoreService.getGmailStatus()),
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
    cached("/merchant-rules", () => firestoreService.getMerchantRules()),
  saveMerchantRule: async (rule: {
    id?: string;
    rawMerchant: string;
    cleanMerchantName: string;
    category: string;
    matchType?: string;
    applyToExisting?: boolean;
  }): Promise<MerchantRule> => {
    const res = await firestoreService.saveMerchantRule(rule);
    invalidateAll();
    return res;
  },
  deleteMerchantRule: async (id: string) => {
    await firestoreService.deleteMerchantRule(id);
    invalidateAll();
  },
  applyMerchantRule: async (id: string) => {
    const res = await firestoreService.applyMerchantRule(id);
    invalidateAll();
    return res;
  },
  applyAllMerchantRules: async () => {
    const res = await firestoreService.applyAllMerchantRules();
    invalidateAll();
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
    return cached(`/budget/summary${q}`, () => firestoreService.getBudgetSummary(year, month));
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
    invalidateAll();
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
    invalidateAll();
    return res;
  },
  deleteCategoryBudget: async (category: string) => {
    await firestoreService.deleteCategoryBudget(category);
    invalidateAll();
  },
};
