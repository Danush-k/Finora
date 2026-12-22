import { CsvTransaction, CsvVerificationResult, MerchantRule, PaymentMethod, Transaction, TransactionType } from "@/types";
import { classifyCategory } from "./category-classifier";

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        row.push(cell.trim());
        cell = "";
      } else if (ch === "\n") {
        row.push(cell.trim());
        if (row.some((c) => c.length > 0)) rows.push(row);
        row = [];
        cell = "";
      } else if (ch === "\r") {
        // ignore CR
      } else {
        cell += ch;
      }
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some((c) => c.length > 0)) rows.push(row);
  }

  return rows;
}

function parseFlexibleDate(raw: string): Date | null {
  const s = raw.trim();
  if (!s) return null;

  // ISO yyyy-MM-dd
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 6, 30, 0));

  // dd/MM/yyyy or dd-MM-yyyy or dd/MM/yy
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
  if (m) {
    const yr = Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3]);
    return new Date(Date.UTC(yr, Number(m[2]) - 1, Number(m[1]), 6, 30, 0));
  }

  // dd-MMM-yyyy or dd MMM yyyy
  const parsed = Date.parse(s);
  if (!Number.isNaN(parsed)) return new Date(parsed);

  return null;
}

function parseAmount(raw?: string): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/[₹$,\s]/g, "").trim();
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) ? Math.round(Math.abs(n) * 100) / 100 : 0;
}

function formatDateKey(date: Date): string {
  // Format in IST (Asia/Kolkata = UTC+5:30)
  const ist = new Date(date.getTime() + 5.5 * 3600 * 1000);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, "0");
  const d = String(ist.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function findHeaderRowIndex(rows: string[][]): number {
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const lower = rows[i].map((c) => c.toLowerCase());
    const hasDate = lower.some((c) => c.includes("date"));
    const hasAmount = lower.some(
      (c) => c.includes("amount") || c.includes("withdrawal") || c.includes("debit") || c.includes("deposit") || c.includes("credit")
    );
    const hasDesc = lower.some((c) => c.includes("narration") || c.includes("description") || c.includes("merchant") || c.includes("particular"));
    if (hasDate && (hasAmount || hasDesc)) return i;
  }
  return -1;
}

function buildColumnMap(headers: string[]) {
  const lower = headers.map((h) => h.toLowerCase().trim());
  const find = (preds: string[]) => lower.findIndex((h) => preds.some((p) => h.includes(p)));

  return {
    date: find(["txn date", "transaction date", "date"]),
    narration: find(["narration", "description", "particulars", "details"]),
    merchant: find(["merchant", "payee", "title"]),
    ref: find(["chq", "ref", "utr", "reference"]),
    debit: find(["withdrawal", "debit"]),
    credit: find(["deposit", "credit"]),
    amount: find(["amount"]),
    type: find(["transaction type", "type", "dr/cr"]),
    category: find(["category"]),
    method: find(["payment method", "method", "mode"]),
    bank: find(["bank"]),
    account: find(["account"]),
  };
}

function inferMerchant(narration: string): string {
  if (!narration) return "Unknown";
  const upiMatch = narration.match(/UPI[-/]([^-/]+)/i);
  if (upiMatch && upiMatch[1]) return upiMatch[1].trim();
  return narration.split(/[-/]/)[0].trim().slice(0, 60) || narration.slice(0, 60);
}

function resolveRule(merchant: string, rules: MerchantRule[]) {
  const s = merchant.trim().toLowerCase();
  for (const r of rules) {
    const raw = (r.rawMerchant || "").toLowerCase();
    if (!raw) continue;
    const matched = r.matchType?.toUpperCase() === "EXACT" ? s === raw : s.includes(raw) || raw.includes(s);
    if (matched) return r;
  }
  return null;
}

export async function verifyCsvClientSide(
  file: File,
  existingTransactions: Transaction[],
  rules: MerchantRule[]
): Promise<CsvVerificationResult> {
  const text = await file.text();
  const rows = parseCsvRows(text);
  if (rows.length === 0) {
    return {
      totalRows: 0,
      existingCount: 0,
      newCount: 0,
      newTransactions: [],
      existingTransactions: [],
      message: "No readable lines found in CSV.",
      allPresent: false,
    };
  }

  const headerIdx = findHeaderRowIndex(rows);
  if (headerIdx === -1) {
    return {
      totalRows: 0,
      existingCount: 0,
      newCount: 0,
      newTransactions: [],
      existingTransactions: [],
      message: "Could not recognize CSV format. Please ensure headers like Date, Narration/Description, and Amount/Withdrawal are present.",
      allPresent: false,
    };
  }

  const col = buildColumnMap(rows[headerIdx]);
  const existingRefs = new Set<string>();
  const existingKeys = new Set<string>();

  for (const t of existingTransactions) {
    if (t.referenceNumber && t.referenceNumber.trim()) {
      existingRefs.add(t.referenceNumber.trim().toLowerCase());
    }
    const dk = formatDateKey(new Date(t.transactionDate));
    existingKeys.add(`${dk}|${Number(t.amount).toFixed(2)}|${t.transactionType}`);
  }

  const batchRefs = new Set<string>();
  const batchKeys = new Set<string>();
  const newTxns: CsvTransaction[] = [];
  const existingTxns: CsvTransaction[] = [];

  for (let i = headerIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.every((c) => !c)) continue;

    const dateObj = col.date >= 0 ? parseFlexibleDate(row[col.date] || "") : null;
    if (!dateObj) continue;

    const debitAmt = col.debit >= 0 ? parseAmount(row[col.debit]) : 0;
    const creditAmt = col.credit >= 0 ? parseAmount(row[col.credit]) : 0;
    let amount = 0;
    let type: TransactionType = "EXPENSE";

    if (debitAmt > 0) {
      amount = debitAmt;
      type = "EXPENSE";
    } else if (creditAmt > 0) {
      amount = creditAmt;
      type = "INCOME";
    } else if (col.amount >= 0) {
      const rawAmt = row[col.amount] || "";
      amount = parseAmount(rawAmt);
      const typeStr = col.type >= 0 ? (row[col.type] || "").toUpperCase() : "";
      if (typeStr.includes("INCOME") || typeStr.includes("CREDIT") || typeStr === "CR") type = "INCOME";
      else if (typeStr.includes("REFUND")) type = "REFUND";
      else if (typeStr.includes("TRANSFER")) type = "TRANSFER";
      else if (rawAmt.includes("+")) type = "INCOME";
      else type = "EXPENSE";
    }

    if (amount <= 0) continue;

    const narration = col.narration >= 0 ? row[col.narration] || "" : "";
    let merchant = col.merchant >= 0 && row[col.merchant] ? row[col.merchant] : inferMerchant(narration);
    const ref = col.ref >= 0 ? (row[col.ref] || "").trim() : "";
    const formattedDate = formatDateKey(dateObj);

    const rule = resolveRule(merchant, rules);
    let category = col.category >= 0 && row[col.category] ? row[col.category] : "";
    if (rule) {
      merchant = rule.cleanMerchantName || merchant;
      category = rule.category || category;
    }
    if (!category) category = classifyCategory(merchant, narration, type);

    const rawMethod = col.method >= 0 ? (row[col.method] || "").toUpperCase() : "";
    let paymentMethod: PaymentMethod = "MANUAL";
    if (rawMethod.includes("UPI") || narration.toUpperCase().includes("UPI")) paymentMethod = "UPI";
    else if (rawMethod.includes("CREDIT")) paymentMethod = "CREDIT_CARD";
    else if (rawMethod.includes("DEBIT")) paymentMethod = "DEBIT_CARD";
    else if (rawMethod.includes("NET") || rawMethod.includes("NEFT") || rawMethod.includes("IMPS")) paymentMethod = "NET_BANKING";

    const compKey = `${formattedDate}|${amount.toFixed(2)}|${type}`;
    const refKey = ref.toLowerCase();

    if ((refKey && batchRefs.has(refKey)) || batchKeys.has(`${compKey}|${merchant}`)) continue;
    if (refKey) batchRefs.add(refKey);
    batchKeys.add(`${compKey}|${merchant}`);

    const candidate: CsvTransaction = {
      id: `csv_${i}_${Date.now()}`,
      bank: col.bank >= 0 && row[col.bank] ? row[col.bank] : "HDFC Bank",
      accountNumber: col.account >= 0 && row[col.account] ? row[col.account] : "XX0000",
      amount,
      transactionType: type,
      merchant,
      description: narration || merchant,
      transactionDate: dateObj.toISOString(),
      formattedDate,
      referenceNumber: ref || undefined,
      category,
      paymentMethod,
    };

    const exists = (refKey && existingRefs.has(refKey)) || existingKeys.has(compKey);
    if (exists) existingTxns.push(candidate);
    else newTxns.push(candidate);
  }

  const totalRows = newTxns.length + existingTxns.length;
  return {
    totalRows,
    existingCount: existingTxns.length,
    newCount: newTxns.length,
    newTransactions: newTxns,
    existingTransactions: existingTxns,
    allPresent: totalRows > 0 && newTxns.length === 0,
    message:
      totalRows === 0
        ? "No valid transaction rows found in CSV."
        : newTxns.length === 0
        ? `All ${existingTxns.length} transactions are already present in Finora.`
        : `Found ${newTxns.length} new transaction(s) and ${existingTxns.length} already existing.`,
  };
}

export function buildCsvTemplateBlobUrl(): string {
  const header = "Date,Description,Merchant,Reference Number,Amount,Type,Category,Payment Method,Bank,Account\n";
  const sample = "2026-12-22,UPI-SWIGGY-123456,Swiggy,123456789012,450.00,EXPENSE,Food & Dining,UPI,HDFC Bank,XX1234\n";
  const blob = new Blob([header + sample], { type: "text/csv;charset=utf-8;" });
  return URL.createObjectURL(blob);
}
