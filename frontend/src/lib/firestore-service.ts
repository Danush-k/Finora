import {
  collection,
  doc,
  getDoc,
  getDocs,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit as fbLimit,
  orderBy,
  writeBatch,
  Timestamp,
  getCountFromServer,
} from "firebase/firestore";
import { db, auth } from "./firebase";
import { classifyCategory } from "./category-classifier";
import chartBaseline from "./chart-baseline.json";
import { buildCsvTemplateBlobUrl, verifyCsvClientSide } from "./csv-import";
import {
  BudgetSummaryResponse,
  CalendarDaySummary,
  CategoryBudgetStatus,
  CsvTransaction,
  CsvVerificationResult,
  DashboardSummary,
  DebtLentRecord,
  DebtLentRequest,
  DebtLentStatus,
  DebtLentSummary,
  DebtLentType,
  GmailStatus,
  MerchantRule,
  MonthlyChartData,
  MonthlyChartPoint,
  OverallBudgetInfo,
  PageResponse,
  RepaymentInstallment,
  Transaction,
  TransactionRequest,
  TransactionType,
} from "@/types";

const OVERALL_CATEGORY = "__OVERALL__";
const STANDARD_CATEGORIES = [
  "Food & Dining",
  "Shopping",
  "Groceries",
  "Travel & Fuel",
  "Utilities & Bills",
  "Entertainment",
  "Health & Medical",
  "Education & Fees",
  "Investment",
  "Other",
];

const IST_OFFSET_MS = 5.5 * 3600 * 1000;
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function toIso(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (typeof val === "string") return val;
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === "object" && val !== null && "toDate" in val && typeof (val as { toDate: () => Date }).toDate === "function") {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === "object" && val !== null && "seconds" in val) {
    return new Date((val as { seconds: number }).seconds * 1000).toISOString();
  }
  if (val instanceof Date) return val.toISOString();
  return new Date().toISOString();
}

function toOptionalIso(val: unknown): string | undefined {
  if (!val) return undefined;
  return toIso(val);
}

function toTimestamp(val?: string | Date | null): Timestamp | null {
  if (!val) return null;
  const d = val instanceof Date ? val : new Date(val);
  return Number.isNaN(d.getTime()) ? null : Timestamp.fromDate(d);
}

function toIstParts(iso: string) {
  const d = new Date(iso);
  const ist = new Date(d.getTime() + IST_OFFSET_MS);
  return {
    year: ist.getUTCFullYear(),
    month: ist.getUTCMonth() + 1, // 1..12
    day: ist.getUTCDate(),
    dateKey: `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, "0")}-${String(ist.getUTCDate()).padStart(2, "0")}`,
  };
}

function getCurrentIstYearMonth() {
  const nowIst = new Date(Date.now() + IST_OFFSET_MS);
  return { year: nowIst.getUTCFullYear(), month: nowIst.getUTCMonth() + 1 };
}

function isPastYearMonth(year: number, month: number): boolean {
  const cur = getCurrentIstYearMonth();
  return year < cur.year || (year === cur.year && month < cur.month);
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function mapTransaction(id: string, d: Record<string, unknown>): Transaction {
  return {
    id,
    bank: (d.bank as string) || "HDFC Bank",
    accountNumber: (d.accountNumber as string) || "XX0000",
    amount: typeof d.amount === "number" ? round2(d.amount) : Number(d.amount || 0),
    transactionType: ((d.transactionType as string) || "EXPENSE") as TransactionType,
    merchant: (d.merchant as string) || "Unknown",
    description: d.description as string | undefined,
    transactionDate: toIso(d.transactionDate),
    referenceNumber: d.referenceNumber as string | undefined,
    category: (d.category as string) || "Other",
    paymentMethod: ((d.paymentMethod as string) || "MANUAL") as Transaction["paymentMethod"],
    source: ((d.source as string) || "MANUAL") as Transaction["source"],
    gmailMessageId: d.gmailMessageId as string | undefined,
    createdAt: toIso(d.createdAt),
    updatedAt: toOptionalIso(d.updatedAt),
  };
}

function mapInstallment(raw: Record<string, unknown>): RepaymentInstallment {
  return {
    id: (raw.id as string) || crypto.randomUUID(),
    title: (raw.title as string) || "Installment",
    dueDate: toIso(raw.dueDate),
    amount: typeof raw.amount === "number" ? round2(raw.amount) : Number(raw.amount || 0),
    settled: Boolean(raw.settled),
    settledDate: toOptionalIso(raw.settledDate),
    settledAmount: raw.settledAmount !== undefined && raw.settledAmount !== null ? round2(Number(raw.settledAmount)) : 0,
    linkedTransactionId: raw.linkedTransactionId as string | undefined,
    linkedTransactionDescription: raw.linkedTransactionDescription as string | undefined,
    notes: raw.notes as string | undefined,
  };
}

function mapDebtLent(id: string, d: Record<string, unknown>): DebtLentRecord {
  const installments = Array.isArray(d.installments)
    ? d.installments.map((item) => mapInstallment(item as Record<string, unknown>))
    : [];
  return {
    id,
    type: ((d.type as string) || "LENT") as DebtLentType,
    counterpartyName: (d.counterpartyName as string) || "",
    counterpartyPhone: d.counterpartyPhone as string | undefined,
    principalAmount: round2(Number(d.principalAmount || 0)),
    description: d.description as string | undefined,
    startDate: toIso(d.startDate),
    dueDate: toOptionalIso(d.dueDate),
    linkedTransactionId: d.linkedTransactionId as string | undefined,
    linkedTransactionDescription: d.linkedTransactionDescription as string | undefined,
    linkedTransactionAmount:
      d.linkedTransactionAmount !== undefined && d.linkedTransactionAmount !== null
        ? round2(Number(d.linkedTransactionAmount))
        : undefined,
    amountDifferenceReason: d.amountDifferenceReason as string | undefined,
    linkedTransactionIds: Array.isArray(d.linkedTransactionIds) ? (d.linkedTransactionIds as string[]) : [],
    hasInterest: Boolean(d.hasInterest),
    interestRate: d.interestRate !== undefined && d.interestRate !== null ? Number(d.interestRate) : undefined,
    interestPeriodType: ((d.interestPeriodType as string) || "YEARLY") as DebtLentRecord["interestPeriodType"],
    tenureMonths: typeof d.tenureMonths === "number" ? d.tenureMonths : undefined,
    accruedInterest: d.accruedInterest !== undefined && d.accruedInterest !== null ? round2(Number(d.accruedInterest)) : 0,
    totalExpectedAmount: round2(Number(d.totalExpectedAmount ?? d.principalAmount ?? 0)),
    installments,
    totalRepaidAmount: round2(Number(d.totalRepaidAmount || 0)),
    remainingAmount: round2(Number(d.remainingAmount ?? d.totalExpectedAmount ?? d.principalAmount ?? 0)),
    status: ((d.status as string) || "ACTIVE") as DebtLentStatus,
    createdAt: toIso(d.createdAt),
    updatedAt: toOptionalIso(d.updatedAt),
  };
}

interface RawCategoryBudget {
  id: string;
  category: string;
  year: number | null;
  month: number | null;
  applyToUpcoming: boolean;
  limitType: "RUPEES" | "PERCENTAGE";
  limitValue: number;
  period: string;
  createdAt?: string;
  updatedAt?: string;
}

function mapBudget(id: string, d: Record<string, unknown>): RawCategoryBudget {
  return {
    id,
    category: (d.category as string) || "",
    year: typeof d.year === "number" ? d.year : null,
    month: typeof d.month === "number" ? d.month : null,
    applyToUpcoming: Boolean(d.applyToUpcoming),
    limitType: ((d.limitType as string) || "RUPEES").toUpperCase() === "PERCENTAGE" ? "PERCENTAGE" : "RUPEES",
    limitValue: round2(Number(d.limitValue || 0)),
    period: (d.period as string) || "MONTHLY",
    createdAt: toOptionalIso(d.createdAt),
    updatedAt: toOptionalIso(d.updatedAt),
  };
}

function mapMerchantRule(id: string, d: Record<string, unknown>): MerchantRule {
  return {
    id,
    rawMerchant: (d.rawMerchant as string) || "",
    cleanMerchantName: (d.cleanMerchantName as string) || "",
    category: (d.category as string) || "Other",
    matchType: (d.matchType as string) || "CONTAINS",
    createdAt: toOptionalIso(d.createdAt),
    updatedAt: toOptionalIso(d.updatedAt),
  };
}

// =========================================================================
// Fast in-memory snapshot cache (backed by Firestore persistentLocalCache)
// Makes Dashboard, Chart, Calendar, Search, Budgets instant (<10ms)!
// =========================================================================
let txnCache: Transaction[] | null = null;
let txnPromise: Promise<Transaction[]> | null = null;
let txnCacheAt = 0;
const TXN_TTL_MS = 3 * 60 * 1000;

let rulesCache: MerchantRule[] | null = null;
let budgetsCache: RawCategoryBudget[] | null = null;

// Wait until Firebase Auth finishes restoring session before issuing Firestore queries
// (prevents permission-denied errors when UI renders optimistically from localStorage)
async function waitForAuth() {
  if (typeof window === "undefined") return;
  try {
    await auth.authStateReady();
  } catch {
    // ignore
  }
}

export function invalidateFirestoreCache() {
  txnCache = null;
  txnPromise = null;
  txnCacheAt = 0;
  rulesCache = null;
  budgetsCache = null;
}

let warmupStarted = false;
export function warmupFirestoreCache() {
  // No-op heavy full-collection preload on initial mount so the current month
  // query finishes in ~150ms without competing for bandwidth on Safari/mobile.
  if (warmupStarted || typeof window === "undefined") return;
  warmupStarted = true;
}

async function fetchMonthTransactionsFast(year: number, month: number): Promise<Transaction[]> {
  // If full cache is already in RAM, slice in 0ms!
  if (txnCache && Date.now() - txnCacheAt < TXN_TTL_MS) {
    return filterTransactionsForMonth(txnCache, year, month);
  }
  await waitForAuth();
  // IST month boundaries in UTC (00:00:00 IST = -05:30 UTC)
  const startUtcMs = Date.UTC(year, month - 1, 1, 0, 0, 0) - IST_OFFSET_MS;
  const endUtcMs = Date.UTC(year, month, 1, 0, 0, 0) - IST_OFFSET_MS - 1;
  const q = query(
    collection(db, "transactions"),
    where("transactionDate", ">=", Timestamp.fromMillis(startUtcMs)),
    where("transactionDate", "<=", Timestamp.fromMillis(endUtcMs)),
    orderBy("transactionDate", "desc")
  );
  const snap = await getDocs(q);
  return snap.docs.map((docSnap) => mapTransaction(docSnap.id, docSnap.data()));
}

async function loadAllTransactions(force = false): Promise<Transaction[]> {
  if (!force && txnCache && Date.now() - txnCacheAt < TXN_TTL_MS) {
    return txnCache;
  }
  if (!force && txnPromise) {
    return txnPromise;
  }
  txnPromise = (async () => {
    await waitForAuth();
    const q = query(collection(db, "transactions"), orderBy("transactionDate", "desc"));
    const snap = await getDocs(q);
    const items = snap.docs.map((docSnap) => mapTransaction(docSnap.id, docSnap.data()));
    txnCache = items;
    txnCacheAt = Date.now();
    txnPromise = null;
    return items;
  })();
  try {
    return await txnPromise;
  } catch (err) {
    txnPromise = null;
    throw err;
  }
}

async function loadAllRules(force = false): Promise<MerchantRule[]> {
  if (!force && rulesCache) return rulesCache;
  await waitForAuth();
  const q = query(collection(db, "merchant_rules"), orderBy("createdAt", "desc"));
  const snap = await getDocs(q);
  rulesCache = snap.docs.map((d) => mapMerchantRule(d.id, d.data()));
  return rulesCache;
}

async function loadAllBudgets(force = false): Promise<RawCategoryBudget[]> {
  if (!force && budgetsCache) return budgetsCache;
  await waitForAuth();
  const snap = await getDocs(collection(db, "category_budgets"));
  budgetsCache = snap.docs.map((d) => mapBudget(d.id, d.data()));
  return budgetsCache;
}

function resolveMerchantRule(rawMerchant: string, rules: MerchantRule[]) {
  if (!rawMerchant || !rawMerchant.trim()) return null;
  const search = rawMerchant.trim().toLowerCase();
  for (const rule of rules) {
    const ruleRaw = (rule.rawMerchant || "").toLowerCase();
    if (!ruleRaw) continue;
    const matched =
      rule.matchType?.toUpperCase() === "EXACT"
        ? search === ruleRaw
        : search.includes(ruleRaw) || ruleRaw.includes(search);
    if (matched) return rule;
  }
  return null;
}

function matchesCategory(txnCat: string, filterCat: string): boolean {
  const c = filterCat.trim().toLowerCase();
  const t = (txnCat || "").trim().toLowerCase();
  if (c === "food & dining" || c === "food" || c === "food-dining") {
    return ["food & dining", "food", "food and dining"].includes(t);
  }
  if (c === "travel & fuel" || c === "travel" || c === "travel-fuel") {
    return ["travel & fuel", "travel", "fuel"].includes(t);
  }
  if (c === "utilities & bills" || c === "bills" || c === "utilities-bills") {
    return ["utilities & bills", "bills & utilities", "bills", "utilities"].includes(t);
  }
  if (c === "health & medical" || c === "health" || c === "health-medical") {
    return ["health & medical", "health", "medical"].includes(t);
  }
  if (c === "education & fees" || c === "education" || c === "education-fees") {
    return ["education & fees", "education"].includes(t);
  }
  return t === c;
}

function escapeRegex(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function filterTransactionsForMonth(txns: Transaction[], year: number, month: number): Transaction[] {
  return txns.filter((t) => {
    const p = toIstParts(t.transactionDate);
    return p.year === year && p.month === month;
  });
}

const LEGACY_RENDER_API = "https://finora-11dp.onrender.com/api";

// Helper: fetch JSON from Render bridge (used strictly for Gmail sync while on free Spark plan)
async function renderBridgeFetch<T>(endpoint: string, options?: RequestInit): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45000);
  try {
    const res = await fetch(`${LEGACY_RENDER_API}${endpoint}`, {
      ...options,
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        ...(options?.headers || {}),
      },
    });
    if (!res.ok) {
      let msg = `Request failed (${res.status})`;
      try {
        const errData = await res.json();
        msg = errData.message || msg;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
    const json = await res.json();
    return json.data as T;
  } finally {
    clearTimeout(timeout);
  }
}

// Pull the latest transactions from Render MongoDB and insert ONLY missing ones into Firestore
async function pullNewTransactionsFromRender(maxScan = 50): Promise<number> {
  await waitForAuth();
  if (!auth.currentUser) return 0;

  const page = await renderBridgeFetch<{ content?: Array<Record<string, unknown>> }>(
    `/transactions?page=0&size=${maxScan}`
  );
  const items = page?.content || [];
  if (!items.length) return 0;

  // Check which IDs already exist in Firestore (1 batched read of recent docs — super fast!)
  const existingSnap = await getDocs(
    query(collection(db, "transactions"), orderBy("transactionDate", "desc"), fbLimit(Math.max(maxScan * 2, 100)))
  );
  const existingIds = new Set<string>();
  const existingMsgIds = new Set<string>();
  const existingRefs = new Set<string>();
  existingSnap.forEach((d) => {
    existingIds.add(d.id);
    const data = d.data();
    if (typeof data.gmailMessageId === "string" && data.gmailMessageId) existingMsgIds.add(data.gmailMessageId);
    if (typeof data.referenceNumber === "string" && data.referenceNumber) {
      existingRefs.add(`${data.bank || "HDFC"}|${data.accountNumber || ""}|${data.referenceNumber}`);
    }
  });

  const missing = items.filter((raw) => {
    const id = String(raw.id || "");
    if (!id || existingIds.has(id)) return false;
    const msgId = typeof raw.gmailMessageId === "string" ? raw.gmailMessageId : "";
    if (msgId && existingMsgIds.has(msgId)) return false;
    const ref = typeof raw.referenceNumber === "string" ? raw.referenceNumber : "";
    if (ref && existingRefs.has(`${raw.bank || "HDFC"}|${raw.accountNumber || ""}|${ref}`)) return false;
    return true;
  });

  if (!missing.length) return 0;

  const now = Timestamp.now();
  let added = 0;
  for (let i = 0; i < missing.length; i += 400) {
    const batch = writeBatch(db);
    for (const raw of missing.slice(i, i + 400)) {
      const id = String(raw.id);
      const docRef = doc(db, "transactions", id);
      const amtNum = typeof raw.amount === "number" ? round2(raw.amount) : round2(Number(raw.amount || 0));
      batch.set(docRef, {
        id,
        bank: (raw.bank as string) || "HDFC",
        accountNumber: (raw.accountNumber as string) || "XX0000",
        amount: amtNum,
        transactionType: (raw.transactionType as string) || "EXPENSE",
        merchant: (raw.merchant as string) || "Unknown",
        description: (raw.description as string) || null,
        transactionDate: toTimestamp(raw.transactionDate as string) || now,
        referenceNumber: (raw.referenceNumber as string) || null,
        category: (raw.category as string) || "Other",
        paymentMethod: (raw.paymentMethod as string) || "UPI",
        source: (raw.source as string) || "GMAIL_AUTOMATED",
        gmailMessageId: (raw.gmailMessageId as string) || null,
        createdAt: toTimestamp(raw.createdAt as string) || now,
        updatedAt: toTimestamp(raw.updatedAt as string) || now,
      });
      added++;
    }
    await batch.commit();
  }

  invalidateFirestoreCache();
  return added;
}

// Same-origin Firebase Cloud Functions URL (used automatically once Blaze Cloud Functions deploy)
async function functionsFetch<T>(endpoint: string, options?: RequestInit): Promise<T> {
  const token = auth.currentUser ? await auth.currentUser.getIdToken() : null;
  const base =
    typeof window !== "undefined" && window.location.hostname === "localhost"
      ? process.env.NEXT_PUBLIC_API_URL || "/api"
      : "/api";

  const res = await fetch(`${base}${endpoint}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options?.headers || {}),
    },
  });
  if (!res.ok) {
    let msg = `Request failed: ${res.statusText}`;
    try {
      const errData = await res.json();
      msg = errData.message || msg;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  const json = await res.json();
  return json.data as T;
}

export const firestoreService = {
  // ---------------- DASHBOARD ----------------
  async getDashboardSummary(year?: number, month?: number): Promise<DashboardSummary> {
    const cur = getCurrentIstYearMonth();
    const activeYear = year ?? cur.year;
    const activeMonth = month ?? cur.month;

    // Fast path: fetch ONLY the selected month (~50 docs = ~150ms!) + total count in parallel
    const [monthlyTxns, totalCount] = await Promise.all([
      fetchMonthTransactionsFast(activeYear, activeMonth),
      txnCache
        ? Promise.resolve(txnCache.length)
        : waitForAuth().then(() =>
            getCountFromServer(collection(db, "transactions"))
              .then((s) => s.data().count)
              .catch(() => 0)
          ),
    ]);

    let totalExpenses = 0;
    let totalIncome = 0;
    let expenseCount = 0;
    let incomeCount = 0;
    const categoryBreakdown: Record<string, number> = {};

    for (const t of monthlyTxns) {
      const amt = Number(t.amount || 0);
      if (t.transactionType === "EXPENSE") {
        totalExpenses += amt;
        expenseCount++;
        const cat = t.category || "Other";
        categoryBreakdown[cat] = round2((categoryBreakdown[cat] || 0) + amt);
      } else if (t.transactionType === "INCOME") {
        totalIncome += amt;
        incomeCount++;
      } else if (t.transactionType === "REFUND") {
        totalIncome += amt;
      }
    }

    let recent = monthlyTxns.slice(0, 10);
    if (recent.length === 0 && (year === undefined || month === undefined)) {
      await waitForAuth();
      const topSnap = await getDocs(
        query(collection(db, "transactions"), orderBy("transactionDate", "desc"), fbLimit(10))
      );
      recent = topSnap.docs.map((d) => mapTransaction(d.id, d.data()));
    }

    totalExpenses = round2(totalExpenses);
    totalIncome = round2(totalIncome);

    return {
      totalExpensesThisMonth: totalExpenses,
      totalIncomeThisMonth: totalIncome,
      netSavingsThisMonth: round2(totalIncome - totalExpenses),
      totalTransactionsCount: totalCount || monthlyTxns.length,
      expensesCountThisMonth: expenseCount,
      incomeCountThisMonth: incomeCount,
      recentTransactions: recent,
      categoryBreakdown,
      activeMonthName: `${MONTH_NAMES[activeMonth - 1]} ${activeYear}`,
      activeMonthKey: `${activeYear}-${String(activeMonth).padStart(2, "0")}`,
    };
  },

  async getMonthlyChart(): Promise<MonthlyChartData> {
    // 1. If full transactions are already in memory, compute fresh in 0ms
    if (txnCache && Date.now() - txnCacheAt < TXN_TTL_MS) {
      const { year: anchorY, month: anchorM } = getCurrentIstYearMonth();
      const buckets = new Map<string, { exp: number; inc: number }>();
      let earliestY = anchorY;
      let earliestM = anchorM - 11;
      while (earliestM < 1) { earliestM += 12; earliestY -= 1; }
      for (const t of txnCache) {
        const p = toIstParts(t.transactionDate);
        if (p.year < earliestY || (p.year === earliestY && p.month < earliestM)) {
          earliestY = p.year;
          earliestM = p.month;
        }
        const key = `${p.year}-${String(p.month).padStart(2, "0")}`;
        const b = buckets.get(key) || { exp: 0, inc: 0 };
        const amt = Number(t.amount || 0);
        if (t.transactionType === "EXPENSE") b.exp += amt;
        else if (t.transactionType === "INCOME" || t.transactionType === "REFUND") b.inc += amt;
        buckets.set(key, b);
      }
      const points: MonthlyChartPoint[] = [];
      let y = earliestY, m = earliestM;
      while (y < anchorY || (y === anchorY && m <= anchorM)) {
        const key = `${y}-${String(m).padStart(2, "0")}`;
        const b = buckets.get(key) || { exp: 0, inc: 0 };
        const exp = round2(b.exp), inc = round2(b.inc);
        points.push({ month: MONTH_SHORT[m - 1], fullMonth: key, year: y, monthNumber: m, expenses: exp, income: inc, savings: round2(inc - exp) });
        m++; if (m > 12) { m = 1; y++; }
      }
      return { points };
    }

    // 2. FAST 1-READ PATH: read precomputed meta/monthly_chart (1 read instead of 2,456!)
    try {
      await waitForAuth();
      const metaSnap = await getDoc(doc(db, "meta", "monthly_chart"));
      if (metaSnap.exists()) {
        const data = metaSnap.data();
        if (Array.isArray(data?.points) && data.points.length > 0) {
          return { points: data.points as MonthlyChartPoint[] };
        }
      }
    } catch {
      // fall through to verified baseline (0 reads!)
    }

    // 3. Verified 21-month baseline fallback (Apr 2025 – Dec 2026, zero Firestore reads!)
    return chartBaseline as MonthlyChartData;
  },

  async getMonthlyCalendar(year?: number, month?: number): Promise<CalendarDaySummary[]> {
    const cur = getCurrentIstYearMonth();
    const y = year ?? cur.year;
    const m = month ?? cur.month;

    const monthlyTxns = await fetchMonthTransactionsFast(y, m);
    const byDay = new Map<number, Transaction[]>();
    for (const t of monthlyTxns) {
      const { day } = toIstParts(t.transactionDate);
      const list = byDay.get(day) || [];
      list.push(t);
      byDay.set(day, list);
    }

    const count = daysInMonth(y, m);
    const days: CalendarDaySummary[] = [];
    for (let day = 1; day <= count; day++) {
      const dayTxns = byDay.get(day) || [];
      let exp = 0;
      let inc = 0;
      for (const t of dayTxns) {
        const amt = Number(t.amount || 0);
        if (t.transactionType === "EXPENSE") exp += amt;
        else if (t.transactionType === "INCOME" || t.transactionType === "REFUND") inc += amt;
      }
      days.push({
        date: `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
        dayOfMonth: day,
        totalExpense: round2(exp),
        totalIncome: round2(inc),
        transactionCount: dayTxns.length,
        transactions: dayTxns,
      });
    }
    return days;
  },

  // ---------------- TRANSACTIONS ----------------
  async getTransactions(params?: {
    type?: string;
    category?: string;
    search?: string;
    startDate?: string;
    endDate?: string;
    page?: number;
    size?: number;
  }): Promise<PageResponse<Transaction>> {
    const page = params?.page ?? 0;
    const size = params?.size ?? 20;
    const hasType = Boolean(params?.type && params.type !== "ALL");
    const hasCategory = Boolean(params?.category && params.category !== "ALL");
    const hasSearch = Boolean(params?.search && params.search.trim());
    const hasDateRange = Boolean(params?.startDate || params?.endDate);

    // FAST PATH 1: date-range-only query (Overview page — ~56 reads instead of 2,456!)
    if (!txnCache && hasDateRange && !hasType && !hasCategory && !hasSearch && page === 0) {
      await waitForAuth();
      const constraints: any[] = [];
      if (params?.startDate) {
        const s = params.startDate.includes("T") ? params.startDate : `${params.startDate}T00:00:00Z`;
        const ts = toTimestamp(s);
        if (ts) constraints.push(where("transactionDate", ">=", ts));
      }
      if (params?.endDate) {
        const e = params.endDate.includes("T") ? params.endDate : `${params.endDate}T23:59:59Z`;
        const ts = toTimestamp(e);
        if (ts) constraints.push(where("transactionDate", "<=", ts));
      }
      constraints.push(orderBy("transactionDate", "desc"));
      constraints.push(fbLimit(Math.min(size, 500)));
      const snap = await getDocs(query(collection(db, "transactions"), ...constraints));
      const slice = snap.docs.map((d) => mapTransaction(d.id, d.data()));
      return {
        content: slice,
        totalElements: slice.length,
        totalPages: 1,
        size,
        number: 0,
        first: true,
        last: true,
        empty: slice.length === 0,
      };
    }

    // FAST PATH 2: default first page (no filters — 15 reads instead of 2,456!)
    if (!txnCache && !hasDateRange && !hasType && !hasCategory && !hasSearch && page === 0 && size <= 150) {
      await waitForAuth();
      const [snap, countSnap] = await Promise.all([
        getDocs(query(collection(db, "transactions"), orderBy("transactionDate", "desc"), fbLimit(size))),
        getCountFromServer(collection(db, "transactions")).catch(() => null),
      ]);
      const slice = snap.docs.map((d) => mapTransaction(d.id, d.data()));
      const totalElements = countSnap ? countSnap.data().count : slice.length;
      const totalPages = Math.max(1, Math.ceil(totalElements / size));
      return {
        content: slice,
        totalElements,
        totalPages,
        size,
        number: 0,
        first: true,
        last: totalPages <= 1,
        empty: slice.length === 0,
      };
    }

    const all = await loadAllTransactions();
    let filtered = all;

    if (params?.type && params.type !== "ALL") {
      filtered = filtered.filter((t) => t.transactionType === params.type);
    }

    if (params?.category && params.category !== "ALL") {
      filtered = filtered.filter((t) => matchesCategory(t.category, params.category!));
    }

    if (params?.startDate) {
      const s = params.startDate.includes("T") ? params.startDate : `${params.startDate}T00:00:00Z`;
      const startMs = Date.parse(s);
      if (!Number.isNaN(startMs)) {
        filtered = filtered.filter((t) => Date.parse(t.transactionDate) >= startMs);
      }
    }

    if (params?.endDate) {
      const e = params.endDate.includes("T") ? params.endDate : `${params.endDate}T23:59:59Z`;
      const endMs = Date.parse(e);
      if (!Number.isNaN(endMs)) {
        filtered = filtered.filter((t) => Date.parse(t.transactionDate) <= endMs);
      }
    }

    if (params?.search && params.search.trim()) {
      const tokens = params.search.trim().toLowerCase().split(/\s+/).filter(Boolean);
      filtered = filtered.filter((t) => {
        return tokens.every((tok) => {
          const hay = [
            t.merchant,
            t.description,
            t.referenceNumber,
            t.category,
            t.paymentMethod,
            t.bank,
            t.accountNumber,
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          if (hay.includes(tok)) return true;

          const cleanNum = tok.replace(/[^0-9.]/g, "");
          if (cleanNum && /^\d+(\.\d+)?$/.test(cleanNum)) {
            const amt = Number(cleanNum);
            if (Math.abs(Number(t.amount) - amt) <= 0.01) return true;
          }
          return false;
        });
      });
    }

    const totalElements = filtered.length;
    const totalPages = Math.max(1, Math.ceil(totalElements / size));
    const slice = filtered.slice(page * size, page * size + size);

    return {
      content: slice,
      totalElements,
      totalPages,
      size,
      number: page,
      first: page === 0,
      last: page >= totalPages - 1,
      empty: slice.length === 0,
    };
  },

  async getTransactionById(id: string): Promise<Transaction> {
    const snap = await getDoc(doc(db, "transactions", id));
    if (!snap.exists()) throw new Error(`Transaction not found with ID: ${id}`);
    return mapTransaction(snap.id, snap.data());
  },

  async createTransaction(data: TransactionRequest): Promise<Transaction> {
    const rules = await loadAllRules();
    let merchant = (data.merchant || "Unknown").trim();
    let category = data.category;

    if (!category || !category.trim() || category.toLowerCase() === "other") {
      const rule = resolveMerchantRule(merchant, rules);
      if (rule) {
        if (rule.cleanMerchantName) merchant = rule.cleanMerchantName;
        category = rule.category;
      }
    }
    if (!category || !category.trim()) {
      category = classifyCategory(merchant, data.description, data.transactionType);
    }

    const now = Timestamp.now();
    const docRef = doc(collection(db, "transactions"));
    const payload: Record<string, unknown> = {
      id: docRef.id,
      bank: data.bank && data.bank.trim() ? data.bank.trim() : "MANUAL",
      accountNumber: data.accountNumber || "XX0000",
      amount: round2(Number(data.amount)),
      transactionType: data.transactionType,
      merchant,
      description: data.description || null,
      transactionDate: toTimestamp(data.transactionDate) || now,
      referenceNumber: data.referenceNumber || null,
      category,
      paymentMethod: data.paymentMethod || "MANUAL",
      source: "MANUAL",
      createdAt: now,
      updatedAt: now,
    };

    await setDoc(docRef, payload);
    txnCache = null;
    txnCacheAt = 0;
    return mapTransaction(docRef.id, payload);
  },

  async updateTransaction(id: string, data: TransactionRequest): Promise<Transaction> {
    const docRef = doc(db, "transactions", id);
    const existingSnap = await getDoc(docRef);
    if (!existingSnap.exists()) throw new Error(`Transaction not found with ID: ${id}`);
    const oldData = existingSnap.data();
    const oldMerchant = (oldData.merchant as string) || "";

    const now = Timestamp.now();
    const updates: Record<string, unknown> = {
      bank: data.bank ?? oldData.bank,
      accountNumber: data.accountNumber ?? oldData.accountNumber,
      amount: round2(Number(data.amount)),
      transactionType: data.transactionType,
      merchant: data.merchant,
      description: data.description ?? null,
      transactionDate: toTimestamp(data.transactionDate) || oldData.transactionDate,
      referenceNumber: data.referenceNumber ?? null,
      category: data.category || oldData.category,
      paymentMethod: data.paymentMethod,
      updatedAt: now,
    };

    await updateDoc(docRef, updates);

    if (data.createMerchantRule) {
      const rawPattern = (data.originalMerchant || oldMerchant).trim();
      if (rawPattern) {
        await firestoreService.saveMerchantRule({
          rawMerchant: rawPattern,
          cleanMerchantName: data.merchant.trim(),
          category: (data.category || (oldData.category as string) || "Other").trim(),
          matchType: "CONTAINS",
          applyToExisting: Boolean(data.applyToAllMatching),
        });
      }
    }

    txnCache = null;
    txnCacheAt = 0;
    const merged = { ...oldData, ...updates };
    return mapTransaction(id, merged);
  },

  async deleteTransaction(id: string): Promise<void> {
    await deleteDoc(doc(db, "transactions", id));
    txnCache = null;
    txnCacheAt = 0;
  },

  // ---------------- CSV IMPORT ----------------
  async verifyCsv(file: File): Promise<CsvVerificationResult> {
    const [existing, rules] = await Promise.all([loadAllTransactions(), loadAllRules()]);
    return verifyCsvClientSide(file, existing, rules);
  },

  async confirmCsvImport(transactions: CsvTransaction[]): Promise<number> {
    if (!transactions.length) return 0;
    const now = Timestamp.now();
    let count = 0;
    for (let i = 0; i < transactions.length; i += 400) {
      const batch = writeBatch(db);
      for (const t of transactions.slice(i, i + 400)) {
        const ref = doc(collection(db, "transactions"));
        batch.set(ref, {
          id: ref.id,
          bank: t.bank || "HDFC Bank",
          accountNumber: t.accountNumber || "XX0000",
          amount: round2(Number(t.amount)),
          transactionType: t.transactionType,
          merchant: t.merchant,
          description: t.description || t.merchant,
          transactionDate: toTimestamp(t.transactionDate) || now,
          referenceNumber: t.referenceNumber || null,
          category: t.category || "Other",
          paymentMethod: t.paymentMethod || "MANUAL",
          source: "CSV_IMPORT",
          createdAt: now,
          updatedAt: now,
        });
        count++;
      }
      await batch.commit();
    }
    txnCache = null;
    txnCacheAt = 0;
    return count;
  },

  getCsvTemplateUrl: () => buildCsvTemplateBlobUrl(),

  // ---------------- DEBT & LENT ----------------
  async getDebtLentRecords(type?: DebtLentType, status?: DebtLentStatus, search?: string): Promise<DebtLentRecord[]> {
    await waitForAuth();
    const q = query(collection(db, "debt_lent_records"), orderBy("createdAt", "desc"));
    const snap = await getDocs(q);
    let records = snap.docs.map((d) => mapDebtLent(d.id, d.data()));

    // Auto-mark overdue in UI + persist if needed
    const nowMs = Date.now();
    const updates: Promise<void>[] = [];
    for (const r of records) {
      if (r.status !== "SETTLED" && r.dueDate && Date.parse(r.dueDate) < nowMs && r.status !== "OVERDUE") {
        r.status = "OVERDUE";
        updates.push(updateDoc(doc(db, "debt_lent_records", r.id), { status: "OVERDUE", updatedAt: Timestamp.now() }));
      }
    }
    if (updates.length) Promise.allSettled(updates);

    if (type) records = records.filter((r) => r.type === type);
    if (status) records = records.filter((r) => r.status === status);
    if (search && search.trim()) {
      const s = search.trim().toLowerCase();
      records = records.filter(
        (r) =>
          (r.counterpartyName || "").toLowerCase().includes(s) ||
          (r.description || "").toLowerCase().includes(s)
      );
    }
    return records;
  },

  async getDebtLentSummary(): Promise<DebtLentSummary> {
    await waitForAuth();
    const snap = await getDocs(collection(db, "debt_lent_records"));
    const records = snap.docs.map((d) => mapDebtLent(d.id, d.data()));
    let lentPrincipal = 0, lentRemaining = 0, lentRecovered = 0, lentActiveCount = 0;
    let debtPrincipal = 0, debtRemaining = 0, debtRepaid = 0, debtActiveCount = 0;
    let overdueCount = 0;
    const nowMs = Date.now();

    for (const r of records) {
      if (r.status !== "SETTLED" && r.dueDate && Date.parse(r.dueDate) < nowMs) overdueCount++;
      if (r.type === "LENT") {
        lentPrincipal += r.principalAmount;
        lentRemaining += r.remainingAmount;
        lentRecovered += r.totalRepaidAmount;
        if (r.status !== "SETTLED") lentActiveCount++;
      } else {
        debtPrincipal += r.principalAmount;
        debtRemaining += r.remainingAmount;
        debtRepaid += r.totalRepaidAmount;
        if (r.status !== "SETTLED") debtActiveCount++;
      }
    }

    return {
      totalLentPrincipal: round2(lentPrincipal),
      totalLentRemaining: round2(lentRemaining),
      totalLentRecovered: round2(lentRecovered),
      lentActiveCount,
      totalDebtPrincipal: round2(debtPrincipal),
      totalDebtRemaining: round2(debtRemaining),
      totalDebtRepaid: round2(debtRepaid),
      debtActiveCount,
      netStanding: round2(lentRemaining - debtRemaining),
      overdueCount,
    };
  },

  async getDebtLentById(id: string): Promise<DebtLentRecord> {
    const snap = await getDoc(doc(db, "debt_lent_records", id));
    if (!snap.exists()) throw new Error(`Debt/Lent record not found with id: ${id}`);
    return mapDebtLent(snap.id, snap.data());
  },

  async createDebtLentRecord(data: DebtLentRequest): Promise<DebtLentRecord> {
    const principal = round2(Number(data.principalAmount));
    const months = data.tenureMonths && data.tenureMonths > 0 ? data.tenureMonths : 1;
    let accruedInterest = 0;
    let totalExpected = principal;

    if (data.hasInterest && data.interestRate && data.interestRate > 0) {
      const rate = data.interestRate / 100;
      accruedInterest =
        data.interestPeriodType === "MONTHLY"
          ? round2(principal * rate * months)
          : round2((principal * rate * months) / 12);
      totalExpected = round2(principal + accruedInterest);
    }

    const installments: RepaymentInstallment[] = [];
    if (data.installments && data.installments.length > 0) {
      installments.push(...data.installments);
    } else if (data.hasInterest && data.tenureMonths && data.tenureMonths > 1) {
      const monthlyAmount = round2(totalExpected / months);
      const start = new Date(data.startDate);
      for (let i = 1; i <= months; i++) {
        const d = new Date(start);
        d.setMonth(d.getMonth() + i);
        installments.push({
          id: crypto.randomUUID(),
          title: `Month ${i} Installment`,
          dueDate: d.toISOString(),
          amount: monthlyAmount,
          settled: false,
          settledAmount: 0,
        });
      }
    }

    const effectiveDueDate =
      data.dueDate || (installments.length ? installments[installments.length - 1].dueDate : undefined);

    const now = Timestamp.now();
    const docRef = doc(collection(db, "debt_lent_records"));
    const payload: Record<string, unknown> = {
      id: docRef.id,
      type: data.type,
      counterpartyName: data.counterpartyName.trim(),
      counterpartyPhone: data.counterpartyPhone || null,
      principalAmount: principal,
      description: data.description || null,
      startDate: toTimestamp(data.startDate) || now,
      dueDate: toTimestamp(effectiveDueDate) || null,
      linkedTransactionId: data.linkedTransactionId || null,
      linkedTransactionDescription: data.linkedTransactionDescription || null,
      linkedTransactionAmount: data.linkedTransactionAmount ?? null,
      amountDifferenceReason: data.amountDifferenceReason || null,
      linkedTransactionIds: data.linkedTransactionIds || [],
      hasInterest: data.hasInterest,
      interestRate: data.interestRate ?? null,
      interestPeriodType: data.interestPeriodType || "YEARLY",
      tenureMonths: months,
      accruedInterest,
      totalExpectedAmount: totalExpected,
      installments: installments.map((inst) => ({
        ...inst,
        dueDate: toTimestamp(inst.dueDate) || now,
        settledDate: inst.settledDate ? toTimestamp(inst.settledDate) : null,
      })),
      totalRepaidAmount: 0,
      remainingAmount: totalExpected,
      status: "ACTIVE",
      createdAt: now,
      updatedAt: now,
    };

    await setDoc(docRef, payload);
    return mapDebtLent(docRef.id, payload);
  },

  async updateDebtLentRecord(id: string, data: DebtLentRequest): Promise<DebtLentRecord> {
    const docRef = doc(db, "debt_lent_records", id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error(`Debt/Lent record not found with id: ${id}`);
    const existing = snap.data();
    const updates: Record<string, unknown> = {
      counterpartyName: data.counterpartyName.trim(),
      counterpartyPhone: data.counterpartyPhone || null,
      description: data.description || null,
      startDate: toTimestamp(data.startDate) || existing.startDate,
      linkedTransactionId: data.linkedTransactionId || null,
      linkedTransactionDescription: data.linkedTransactionDescription || null,
      linkedTransactionAmount: data.linkedTransactionAmount ?? null,
      amountDifferenceReason: data.amountDifferenceReason || null,
      updatedAt: Timestamp.now(),
    };
    if (data.dueDate) updates.dueDate = toTimestamp(data.dueDate);
    if (data.linkedTransactionIds) updates.linkedTransactionIds = data.linkedTransactionIds;

    await updateDoc(docRef, updates);
    return mapDebtLent(id, { ...existing, ...updates });
  },

  async deleteDebtLentRecord(id: string): Promise<void> {
    await deleteDoc(doc(db, "debt_lent_records", id));
  },

  async toggleInstallment(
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
  ): Promise<DebtLentRecord> {
    const record = await firestoreService.getDebtLentById(recordId);
    const target = record.installments.find((i) => i.id === installmentId);
    if (!target) throw new Error(`Installment checklist item not found: ${installmentId}`);

    target.settled = data.settled;
    if (data.settled) {
      target.settledDate = data.settledDate || new Date().toISOString();
      target.settledAmount = round2(data.settledAmount ?? target.amount);
      if (data.linkedTransactionId) {
        target.linkedTransactionId = data.linkedTransactionId;
      }
      if (data.linkedTransactionDescription !== undefined) {
        target.linkedTransactionDescription = data.linkedTransactionDescription;
      }
      if (data.notes !== undefined) target.notes = data.notes;
    } else {
      target.settledDate = undefined;
      target.settledAmount = 0;
      target.linkedTransactionId = undefined;
      target.linkedTransactionDescription = undefined;
    }

    return saveRecalculatedDebtLent(record);
  },

  async addInstallment(recordId: string, installment: Partial<RepaymentInstallment>): Promise<DebtLentRecord> {
    const record = await firestoreService.getDebtLentById(recordId);
    record.installments.push({
      id: installment.id || crypto.randomUUID(),
      title: installment.title || "Installment",
      dueDate: installment.dueDate || new Date().toISOString(),
      amount: round2(Number(installment.amount || 0)),
      settled: Boolean(installment.settled),
      settledDate: installment.settledDate,
      settledAmount: round2(Number(installment.settledAmount || 0)),
      linkedTransactionId: installment.linkedTransactionId,
      linkedTransactionDescription: installment.linkedTransactionDescription,
      notes: installment.notes,
    });
    return saveRecalculatedDebtLent(record);
  },

  async deleteInstallment(recordId: string, installmentId: string): Promise<DebtLentRecord> {
    const record = await firestoreService.getDebtLentById(recordId);
    record.installments = record.installments.filter((i) => i.id !== installmentId);
    return saveRecalculatedDebtLent(record);
  },

  async recordQuickRepayment(
    recordId: string,
    amount: number,
    linkedTxnId?: string,
    linkedTxnDesc?: string,
    notes?: string
  ): Promise<DebtLentRecord> {
    const record = await firestoreService.getDebtLentById(recordId);
    const nowIst = new Date(Date.now() + IST_OFFSET_MS);
    const dateLabel = `${String(nowIst.getUTCDate()).padStart(2, "0")} ${MONTH_SHORT[nowIst.getUTCMonth()]} ${nowIst.getUTCFullYear()}`;
    record.installments.push({
      id: crypto.randomUUID(),
      title: `Repayment on ${dateLabel}`,
      dueDate: new Date().toISOString(),
      amount: round2(amount),
      settled: true,
      settledDate: new Date().toISOString(),
      settledAmount: round2(amount),
      linkedTransactionId: linkedTxnId,
      linkedTransactionDescription: linkedTxnDesc,
      notes,
    });
    return saveRecalculatedDebtLent(record);
  },

  async getDebtLentCandidates(search?: string, limit?: number, transactionType?: string): Promise<Transaction[]> {
    const max = limit && limit > 0 ? limit : 25;
    await waitForAuth();
    const [allTxns, debtSnap] = await Promise.all([
      loadAllTransactions(),
      getDocs(collection(db, "debt_lent_records")),
    ]);

    // Exclude every transaction already linked as origin or repayment on any Debt/Lent record
    const linkedIds = new Set<string>();
    for (const d of debtSnap.docs) {
      const rec = d.data();
      if (typeof rec.linkedTransactionId === "string" && rec.linkedTransactionId) {
        linkedIds.add(rec.linkedTransactionId);
      }
      if (Array.isArray(rec.linkedTransactionIds)) {
        for (const lid of rec.linkedTransactionIds) {
          if (typeof lid === "string" && lid) linkedIds.add(lid);
        }
      }
      if (Array.isArray(rec.installments)) {
        for (const inst of rec.installments) {
          if (inst && typeof inst.linkedTransactionId === "string" && inst.linkedTransactionId) {
            linkedIds.add(inst.linkedTransactionId);
          }
        }
      }
    }

    let list = allTxns.filter((t) => !linkedIds.has(t.id));
    if (transactionType) {
      list = list.filter((t) => t.transactionType === transactionType);
    }

    let targetAmount: number | null = null;
    if (search && search.trim()) {
      const raw = search.trim();
      const numericCandidate = raw.replace(/[₹$,\s]/g, "");
      if (numericCandidate.toLowerCase().endsWith("k") && /^\d+(\.\d+)?$/.test(numericCandidate.slice(0, -1))) {
        targetAmount = Number(numericCandidate.slice(0, -1)) * 1000;
      } else if (/^\d+(\.\d+)?$/.test(numericCandidate)) {
        targetAmount = Number(numericCandidate);
      }

      const lower = raw.toLowerCase();
      list = list.filter((t) => {
        const hay = [t.merchant, t.description, t.referenceNumber, t.bank, t.accountNumber]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (hay.includes(lower)) return true;
        if (targetAmount !== null && targetAmount > 0) {
          const delta = Math.max(targetAmount * 0.4, 2000);
          return t.amount >= Math.max(0, targetAmount - delta) && t.amount <= targetAmount + delta;
        }
        return false;
      });
    }

    if (targetAmount !== null) {
      const tgt = targetAmount;
      list = [...list].sort((a, b) => {
        const da = Math.abs(a.amount - tgt);
        const db = Math.abs(b.amount - tgt);
        if (da !== db) return da - db;
        return Date.parse(b.transactionDate) - Date.parse(a.transactionDate);
      });
    }

    return list.slice(0, max);
  },

  // ---------------- MERCHANT RULES ----------------
  async getMerchantRules(): Promise<MerchantRule[]> {
    return loadAllRules(true);
  },

  async saveMerchantRule(rule: {
    id?: string;
    rawMerchant: string;
    cleanMerchantName: string;
    category: string;
    matchType?: string;
    applyToExisting?: boolean;
  }): Promise<MerchantRule> {
    const rawMerchant = rule.rawMerchant.trim();
    const cleanMerchantName = rule.cleanMerchantName.trim();
    const category = rule.category.trim();
    const matchType = (rule.matchType || "CONTAINS").toUpperCase();

    const rules = await loadAllRules(true);
    const existing = rules.find((r) => r.rawMerchant.toLowerCase() === rawMerchant.toLowerCase());
    const now = Timestamp.now();
    let saved: MerchantRule;

    if (existing?.id && (!rule.id || rule.id !== existing.id)) {
      await updateDoc(doc(db, "merchant_rules", existing.id), {
        cleanMerchantName,
        category,
        matchType,
        updatedAt: now,
      });
      saved = { ...existing, cleanMerchantName, category, matchType, updatedAt: now.toDate().toISOString() };
    } else if (rule.id) {
      await updateDoc(doc(db, "merchant_rules", rule.id), {
        rawMerchant,
        cleanMerchantName,
        category,
        matchType,
        updatedAt: now,
      });
      saved = { id: rule.id, rawMerchant, cleanMerchantName, category, matchType, updatedAt: now.toDate().toISOString() };
    } else {
      const ref = await addDoc(collection(db, "merchant_rules"), {
        rawMerchant,
        cleanMerchantName,
        category,
        matchType,
        createdAt: now,
        updatedAt: now,
      });
      await updateDoc(ref, { id: ref.id });
      saved = { id: ref.id, rawMerchant, cleanMerchantName, category, matchType, createdAt: now.toDate().toISOString(), updatedAt: now.toDate().toISOString() };
    }

    rulesCache = null;
    if (rule.applyToExisting && saved.id) {
      await firestoreService.applyMerchantRule(saved.id);
    }
    return saved;
  },

  async deleteMerchantRule(id: string): Promise<void> {
    await deleteDoc(doc(db, "merchant_rules", id));
    rulesCache = null;
  },

  async applyMerchantRule(id: string): Promise<{ ruleId: string; modifiedCount: number }> {
    const snap = await getDoc(doc(db, "merchant_rules", id));
    if (!snap.exists()) return { ruleId: id, modifiedCount: 0 };
    const rule = mapMerchantRule(snap.id, snap.data());
    const count = await applyRuleToAllTransactions(rule);
    return { ruleId: id, modifiedCount: count };
  },

  async applyAllMerchantRules(): Promise<{ totalModifiedCount: number }> {
    const rules = await loadAllRules(true);
    let total = 0;
    for (const r of rules) {
      total += await applyRuleToAllTransactions(r);
    }
    return { totalModifiedCount: total };
  },

  async previewMerchantCount(merchant: string, matchType = "CONTAINS"): Promise<{ merchant: string; matchingCount: number }> {
    const all = await loadAllTransactions();
    const pattern =
      matchType.toUpperCase() === "EXACT"
        ? new RegExp(`^\\s*${escapeRegex(merchant.trim())}\\s*$`, "i")
        : new RegExp(escapeRegex(merchant.trim()), "i");
    const matchingCount = all.filter((t) => pattern.test(t.merchant || "")).length;
    return { merchant, matchingCount };
  },

  // ---------------- CATEGORY BUDGETS ----------------
  async getBudgetSummary(year?: number, month?: number): Promise<BudgetSummaryResponse> {
    const cur = getCurrentIstYearMonth();
    const activeYear = year ?? cur.year;
    const activeMonth = month ?? cur.month;
    const [monthlyTxns, allBudgets] = await Promise.all([
      fetchMonthTransactionsFast(activeYear, activeMonth),
      loadAllBudgets(true),
    ]);
    const isPast = isPastYearMonth(activeYear, activeMonth);
    let totalExpenses = 0;
    const spendMap: Record<string, number> = {};
    for (const t of monthlyTxns) {
      if (t.transactionType === "EXPENSE") {
        const amt = Number(t.amount || 0);
        totalExpenses += amt;
        const cat = (t.category || "Other").trim();
        spendMap[cat] = round2((spendMap[cat] || 0) + amt);
      }
    }
    totalExpenses = round2(totalExpenses);

    const allCats = new Set<string>(STANDARD_CATEGORIES);
    Object.keys(spendMap).forEach((c) => allCats.add(c));
    allBudgets.forEach((b) => {
      if (b.category && b.category !== OVERALL_CATEGORY) allCats.add(b.category);
    });

    let totalAllocated = 0;
    const categories: CategoryBudgetStatus[] = [];

    for (const cat of allCats) {
      if (cat === OVERALL_CATEGORY) continue;
      const spend = round2(spendMap[cat] || 0);
      const { budget, inherited } = resolveBudgetFromList(allBudgets, cat, activeYear, activeMonth);

      if (!budget || budget.limitValue <= 0) {
        categories.push({
          category: cat,
          year: activeYear,
          month: activeMonth,
          hasLimit: false,
          currentSpend: spend,
          percentageUsed: 0,
          remainingAmount: 0,
          status: "NORMAL",
          applyToUpcoming: false,
          inherited: false,
          pastMonth: isPast,
        });
      } else {
        let computedLimit = 0;
        if (budget.limitType === "PERCENTAGE") {
          computedLimit = totalExpenses > 0 ? round2((totalExpenses * budget.limitValue) / 100) : 0;
        } else {
          computedLimit = round2(budget.limitValue);
          totalAllocated += budget.limitValue;
        }
        const pctUsed = computedLimit > 0 ? Math.round((spend / computedLimit) * 1000) / 10 : 0;
        const status: CategoryBudgetStatus["status"] =
          pctUsed >= 100 ? "EXCEEDED" : pctUsed >= 80 ? "WARNING" : "NORMAL";

        categories.push({
          category: cat,
          year: activeYear,
          month: activeMonth,
          hasLimit: true,
          limitType: budget.limitType,
          limitValue: budget.limitValue,
          computedLimitAmount: computedLimit,
          currentSpend: spend,
          percentageUsed: pctUsed,
          remainingAmount: round2(computedLimit - spend),
          status,
          applyToUpcoming: budget.applyToUpcoming,
          inherited,
          pastMonth: isPast,
        });
      }
    }

    categories.sort((a, b) => {
      if (a.hasLimit && !b.hasLimit) return -1;
      if (!a.hasLimit && b.hasLimit) return 1;
      return b.currentSpend - a.currentSpend;
    });

    totalAllocated = round2(totalAllocated);
    const { budget: overallB, inherited: overallInherited } = resolveBudgetFromList(
      allBudgets,
      OVERALL_CATEGORY,
      activeYear,
      activeMonth
    );

    const overallBudget: OverallBudgetInfo =
      overallB && overallB.limitValue > 0
        ? (() => {
            const pct = Math.round((totalExpenses / overallB.limitValue) * 1000) / 10;
            return {
              hasLimit: true,
              limitValue: overallB.limitValue,
              totalExpenses,
              totalAllocated,
              remainingBuffer: round2(overallB.limitValue - totalAllocated),
              percentageUsed: pct,
              applyToUpcoming: overallB.applyToUpcoming,
              inherited: overallInherited,
              pastMonth: isPast,
              status: pct >= 100 ? "EXCEEDED" : pct >= 80 ? "WARNING" : "NORMAL",
            };
          })()
        : {
            hasLimit: false,
            limitValue: 0,
            totalExpenses,
            totalAllocated,
            remainingBuffer: 0,
            percentageUsed: 0,
            applyToUpcoming: false,
            inherited: false,
            pastMonth: isPast,
            status: "NORMAL",
          };

    return { overallBudget, categories };
  },

  async saveCategoryBudget(
    category: string,
    limitType: string,
    limitValue: number,
    year?: number,
    month?: number,
    applyToUpcoming?: boolean
  ): Promise<void> {
    const cur = getCurrentIstYearMonth();
    const targetYear = year ?? cur.year;
    const targetMonth = month ?? cur.month;
    if (isPastYearMonth(targetYear, targetMonth)) {
      throw new Error(
        `Spending limits can only be set for the current month or future months. ${targetYear}-${String(targetMonth).padStart(2, "0")} is a past month and cannot be modified.`
      );
    }

    const all = await loadAllBudgets(true);
    const cat = category.trim();
    const willApply = Boolean(applyToUpcoming);
    const now = Timestamp.now();

    if (!limitValue || limitValue <= 0) {
      const exact = all.find((b) => b.category === cat && b.year === targetYear && b.month === targetMonth);
      if (exact) await deleteDoc(doc(db, "category_budgets", exact.id));
      const legacy = all.find((b) => b.category === cat && b.year === null);
      if (legacy) await deleteDoc(doc(db, "category_budgets", legacy.id));
      if (willApply) {
        const futures = all.filter(
          (b) =>
            b.category === cat &&
            b.year !== null &&
            b.month !== null &&
            (b.year > targetYear || (b.year === targetYear && b.month > targetMonth))
        );
        await Promise.all(futures.map((b) => deleteDoc(doc(db, "category_budgets", b.id))));
      }
      budgetsCache = null;
      return;
    }

    const normType = limitType?.toUpperCase() === "PERCENTAGE" ? "PERCENTAGE" : "RUPEES";
    const exact = all.find((b) => b.category === cat && b.year === targetYear && b.month === targetMonth);
    if (exact) {
      await updateDoc(doc(db, "category_budgets", exact.id), {
        limitType: normType,
        limitValue: round2(limitValue),
        applyToUpcoming: willApply,
        updatedAt: now,
      });
    } else {
      const ref = doc(collection(db, "category_budgets"));
      await setDoc(ref, {
        id: ref.id,
        category: cat,
        year: targetYear,
        month: targetMonth,
        applyToUpcoming: willApply,
        limitType: normType,
        limitValue: round2(limitValue),
        period: "MONTHLY",
        createdAt: now,
        updatedAt: now,
      });
    }

    if (willApply) {
      const futures = all.filter(
        (b) =>
          b.category === cat &&
          b.year !== null &&
          b.month !== null &&
          (b.year > targetYear || (b.year === targetYear && b.month > targetMonth))
      );
      await Promise.all(futures.map((b) => deleteDoc(doc(db, "category_budgets", b.id))));
    }
    budgetsCache = null;
  },

  async saveCategoryBudgetsBulk(
    data:
      | { category: string; limitType: string; limitValue: number }[]
      | {
          year?: number;
          month?: number;
          applyToUpcoming?: boolean;
          overallLimit?: number;
          budgets: { category: string; limitType: string; limitValue: number }[];
        }
  ): Promise<string> {
    const items = Array.isArray(data) ? data : data.budgets || [];
    const targetYear = Array.isArray(data) ? undefined : data.year;
    const targetMonth = Array.isArray(data) ? undefined : data.month;
    const applyToUpcoming = Array.isArray(data) ? false : Boolean(data.applyToUpcoming);
    const overallLimit = Array.isArray(data) ? undefined : data.overallLimit;

    const totalAllocated = items.reduce((sum, item) => {
      if (item.limitValue > 0 && (!item.limitType || item.limitType.toUpperCase() === "RUPEES")) {
        return sum + item.limitValue;
      }
      return sum;
    }, 0);

    if (overallLimit !== undefined && overallLimit > 0 && totalAllocated > overallLimit) {
      throw new Error(
        `Overall monthly budget (₹${overallLimit}) cannot be less than total category allocations (₹${round2(totalAllocated)}). Please increase the overall budget or reduce category allocations.`
      );
    }

    if (overallLimit !== undefined) {
      await firestoreService.saveCategoryBudget(
        OVERALL_CATEGORY,
        "RUPEES",
        overallLimit > 0 ? overallLimit : 0,
        targetYear,
        targetMonth,
        applyToUpcoming
      );
    }

    for (const item of items) {
      await firestoreService.saveCategoryBudget(
        item.category,
        item.limitType,
        item.limitValue,
        targetYear,
        targetMonth,
        applyToUpcoming
      );
    }

    budgetsCache = null;
    return "OK";
  },

  async deleteCategoryBudget(category: string): Promise<void> {
    const all = await loadAllBudgets(true);
    const matching = all.filter((b) => b.category === category);
    await Promise.all(matching.map((b) => deleteDoc(doc(db, "category_budgets", b.id))));
    budgetsCache = null;
  },

  // ---------------- GMAIL OAUTH & SYNC (Cloud Functions on Blaze, or Free Render->Firestore Bridge on Spark) ----------------
  async getGmailStatus(): Promise<GmailStatus> {
    await waitForAuth();
    if (process.env.NEXT_PUBLIC_FUNCTIONS_ENABLED === "true") {
      try {
        return await functionsFetch<GmailStatus>("/gmail/status");
      } catch {
        // fall through to Firestore counts
      }
    }

    let txnCount = txnCache ? txnCache.length : 0;
    let emailCount = 0;
    if (auth.currentUser) {
      try {
        const [txnSnap, emailSnap] = await Promise.all([
          txnCount ? Promise.resolve(null) : getCountFromServer(collection(db, "transactions")),
          getCountFromServer(collection(db, "emailProcessing")),
        ]);
        if (txnSnap) txnCount = txnSnap.data().count;
        emailCount = emailSnap.data().count;
      } catch {
        // ignore if offline
      }
    }

    return {
      connected: false,
      email: auth.currentUser?.email || "idanusu.k2006@gmail.com",
      totalEmailsProcessed: emailCount,
      totalTransactionsExtracted: txnCount,
      needsReviewCount: 0,
      duplicateCount: 0,
      senderFilter: "alerts@hdfcbank.bank.in,instaalerts@hdfcbank.bank.in,alerts@hdfcbank.net,instaalerts@hdfcbank.net",
      syncIntervalSeconds: 120,
      isSyncing: false,
      errorMessage: "FUNCTIONS_PENDING",
    };
  },
  getGmailConnectUrl: () =>
    process.env.NEXT_PUBLIC_FUNCTIONS_ENABLED === "true"
      ? functionsFetch<{ authorizationUrl: string }>("/gmail/connect")
      : renderBridgeFetch<{ authorizationUrl: string }>("/gmail/connect"),
  triggerSync: async () => {
    if (process.env.NEXT_PUBLIC_FUNCTIONS_ENABLED === "true") {
      return functionsFetch<{ processed: number; duplicates: number; needsReview: number; errors: number; message: string }>(
        "/gmail/sync",
        { method: "POST" }
      );
    }

    // 100% direct Firestore mode (synced directly by Google Apps Script every 5 min — zero Render!)
    invalidateFirestoreCache();
    await waitForAuth();
    let count = 0;
    if (auth.currentUser) {
      try {
        const snap = await getCountFromServer(collection(db, "transactions"));
        count = snap.data().count;
      } catch {
        // ignore offline
      }
    }
    return {
      processed: 0,
      duplicates: 0,
      needsReview: 0,
      errors: 0,
      message: `Refreshed directly from Firestore (${count.toLocaleString()} transactions). Gmail auto-sync runs directly via Google Apps Script every 5 minutes.`,
    };
  },
  pullLatestSilent: async (): Promise<number> => {
    // No Render polling — Gmail writes directly to Firestore via Google Apps Script!
    return 0;
  },
  disconnectGmail: () =>
    process.env.NEXT_PUBLIC_FUNCTIONS_ENABLED === "true"
      ? functionsFetch<void>("/gmail/disconnect", { method: "POST" })
      : renderBridgeFetch<void>("/gmail/disconnect", { method: "POST" }),
  simulateEmailSync: (data: { sender?: string; subject?: string; body: string; messageId?: string }) =>
    process.env.NEXT_PUBLIC_FUNCTIONS_ENABLED === "true"
      ? functionsFetch<unknown>("/gmail/simulate-sync", {
          method: "POST",
          body: JSON.stringify(data),
        })
      : renderBridgeFetch<unknown>("/gmail/simulate-sync", {
          method: "POST",
          body: JSON.stringify(data),
        }),
};

// ---------------- INTERNAL HELPERS ----------------
function resolveBudgetFromList(
  all: RawCategoryBudget[],
  category: string,
  year: number,
  month: number
): { budget: RawCategoryBudget | null; inherited: boolean } {
  const exact = all.find((b) => b.category === category && b.year === year && b.month === month);
  if (exact) return { budget: exact, inherited: false };

  const earlierUpcoming = all
    .filter(
      (b) =>
        b.category === category &&
        b.applyToUpcoming &&
        b.year !== null &&
        b.month !== null &&
        (b.year < year || (b.year === year && b.month < month))
    )
    .sort((a, b) => (b.year! - a.year!) || (b.month! - a.month!));

  if (earlierUpcoming.length > 0) return { budget: earlierUpcoming[0], inherited: true };

  const legacy = all.find((b) => b.category === category && b.year === null);
  if (legacy) return { budget: legacy, inherited: true };

  return { budget: null, inherited: false };
}

async function applyRuleToAllTransactions(rule: MerchantRule): Promise<number> {
  if (!rule.rawMerchant) return 0;
  const all = await loadAllTransactions(true);
  const pattern =
    rule.matchType?.toUpperCase() === "EXACT"
      ? new RegExp(`^\\s*${escapeRegex(rule.rawMerchant)}\\s*$`, "i")
      : new RegExp(escapeRegex(rule.rawMerchant), "i");

  const targets = all.filter((t) => pattern.test(t.merchant || ""));
  if (!targets.length) return 0;

  const now = Timestamp.now();
  let modified = 0;
  for (let i = 0; i < targets.length; i += 400) {
    const batch = writeBatch(db);
    for (const t of targets.slice(i, i + 400)) {
      const updates: Record<string, unknown> = { updatedAt: now };
      if (rule.cleanMerchantName) updates.merchant = rule.cleanMerchantName;
      if (rule.category) updates.category = rule.category;
      batch.update(doc(db, "transactions", t.id), updates);
      modified++;
    }
    await batch.commit();
  }
  txnCache = null;
  txnCacheAt = 0;
  return modified;
}

async function saveRecalculatedDebtLent(record: DebtLentRecord): Promise<DebtLentRecord> {
  let totalRepaid = 0;
  for (const inst of record.installments) {
    if (inst.settled) totalRepaid += inst.settledAmount ?? inst.amount ?? 0;
  }
  totalRepaid = round2(totalRepaid);
  const expected = record.totalExpectedAmount || record.principalAmount;
  const remaining = Math.max(0, round2(expected - totalRepaid));

  let status: DebtLentStatus;
  if (remaining === 0) status = "SETTLED";
  else if (totalRepaid > 0) status = "PARTIALLY_SETTLED";
  else if (record.dueDate && Date.parse(record.dueDate) < Date.now()) status = "OVERDUE";
  else status = "ACTIVE";

  const now = Timestamp.now();
  const payload = {
    installments: record.installments.map((inst) => ({
      ...inst,
      dueDate: toTimestamp(inst.dueDate) || now,
      settledDate: inst.settledDate ? toTimestamp(inst.settledDate) : null,
      linkedTransactionId: inst.linkedTransactionId || null,
      linkedTransactionDescription: inst.linkedTransactionDescription || null,
      notes: inst.notes || null,
    })),
    totalRepaidAmount: totalRepaid,
    remainingAmount: remaining,
    status,
    updatedAt: now,
  };

  await updateDoc(doc(db, "debt_lent_records", record.id), payload);
  return {
    ...record,
    totalRepaidAmount: totalRepaid,
    remainingAmount: remaining,
    status,
    updatedAt: now.toDate().toISOString(),
  };
}
