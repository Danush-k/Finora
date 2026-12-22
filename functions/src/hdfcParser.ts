import { classifyCategory, TransactionType } from "./categoryClassifier";

export type PaymentMethod = "UPI" | "DEBIT_CARD" | "CREDIT_CARD" | "NET_BANKING" | "MANUAL";

export interface ParsedTransaction {
  bank: string;
  accountNumber: string;
  amount: number;
  transactionType: TransactionType;
  merchant: string;
  description: string;
  transactionDate: Date;
  referenceNumber: string | null;
  category: string;
  paymentMethod: PaymentMethod;
}

const MONTH_MAP: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

// 1:1 port of HdfcEmailParser.java patterns
const UPI_DEBIT_2026_TOWARDS =
  /(?:Rs\.?|INR)\s*([0-9,]+(?:\.[0-9]{1,2})?)\s+(?:is|has been)\s+debited from (?:your\s+)?account\s+(?:ending\s+(?:in\s+)?|(?:\*+|xx)?)([0-9]{3,4})\s+towards\s+(?:VPA\s+)?(.+?)\s+on\s+([0-9]{1,2}-[a-zA-Z0-9]{2,3}-[0-9]{2,4})(?:\.|\s+).*?(?:UPI transaction reference no\.?|UPI txn|Ref(?:erence)?\s*(?:no|number)?)\s*[:]?\s*([a-zA-Z0-9]+)/is;

const UPI_DEBIT_REAL_PATTERN =
  /(?:Rs\.?|INR)\s*([0-9,]+(?:\.[0-9]{1,2})?)\s+(?:is|has been)\s+debited from (?:your\s+)?account\s+(?:ending\s+(?:in\s+)?|(?:\*+|xx)?)([0-9]{3,4})\s+to\s+(?:VPA\s+)?(.+?)\s+on\s+([0-9]{1,2}-[a-zA-Z0-9]{2,3}-[0-9]{2,4})(?:\.|\s+).*?(?:Your UPI transaction reference number is|UPI transaction reference no\.?|UPI txn|Ref(?:erence)?\s*(?:no|number)?)\s*[:]?\s*([a-zA-Z0-9]+)/is;

const UPI_CREDIT_2026_INFORM =
  /(?:Rs\.?|INR)\s*([0-9,]+(?:\.[0-9]{1,2})?)\s+has been successfully credited to (?:your\s+)?(?:HDFC Bank\s+)?account\s+(?:ending\s+(?:in\s+)?|(?:\*+|xx)?)([0-9]{3,4}).*?Date:\s*([0-9]{1,2}-[a-zA-Z0-9]{2,3}-[0-9]{2,4}).*?Sender:\s*([^\n\r(]+?)(?:\s*\(VPA:|\s+c\.|\s+on|\s*$).*?(?:UPI Reference No\.?|Ref(?:erence)?\s*(?:no|number)?)\s*[:]?\s*([a-zA-Z0-9]+)/is;

const UPI_CREDIT_REAL_PATTERN =
  /(?:Rs\.?|INR)\s*([0-9,]+(?:\.[0-9]{1,2})?)\s+(?:is successfully|has been)\s+credited to (?:your\s+)?(?:HDFC Bank\s+)?account\s+(?:ending\s+(?:in\s+)?|(?:\*+|xx)?)([0-9]{3,4})\s+by\s+(?:VPA\s+)?(.+?)\s+on\s+([0-9]{1,2}-[a-zA-Z0-9]{2,3}-[0-9]{2,4})(?:\.|\s+).*?(?:Your UPI transaction reference number is|UPI Ref(?:erence)?(?:\s*no)?|Ref(?:erence)?\s*(?:no|number)?)\s*[:]?\s*([a-zA-Z0-9]+)/is;

const DEBIT_CARD_PATTERN =
  /(?:Rs\.?|INR)\s*([0-9,]+(?:\.[0-9]{1,2})?)\s+(?:is|has been)\s+debited from (?:your\s+)?HDFC Bank Debit Card ending\s+([0-9]{4})\s+at\s+([^.\n\r]+?)\s+on\s+([0-9]{1,2}\s+[a-zA-Z]{3},?\s+[0-9]{2,4})/is;

const ACCOUNT_CREDITED_DIRECT =
  /(?:Your\s+)?account\s+(?:ending\s+(?:in\s+)?|(?:\*+|xx)?)([0-9]{3,4})\s+is credited with\s+(?:INR|Rs\.?)\s*([0-9,]+(?:\.[0-9]{1,2})?)\s+on\s+([0-9]{1,2}[/-][a-zA-Z0-9]{2,3}[/-][0-9]{2,4}).*?(?:at|towards|by)\s+([^.\n\r]+)/is;

const CREDIT_CARD_PATTERN =
  /(?:Rs\.?|INR)\s*([0-9,]+(?:\.[0-9]{1,2})?)\s+(?:has been\s+)?spent on (?:your\s+)?HDFC Bank (?:Credit\s+)?Card ending\s+([0-9]{4})\s+at\s+([^\n\r]+?)\s+on\s+([0-9]{1,2}-[a-zA-Z0-9]{2,3}-[0-9]{2,4}).*?(?:Auth(?:\s*code)?|Ref(?:\s*no)?)\s*[:]?\s*([a-zA-Z0-9]+)/is;

const CREDIT_PATTERN =
  /(?:Rs\.?|INR)\s*([0-9,]+(?:\.[0-9]{1,2})?)\s+has been credited to your (?:HDFC Bank\s+)?account\s+(?:ending\s+(?:in\s+)?|(?:\*+|xx)?)([0-9]{3,4})\s+on\s+([0-9]{1,2}-[a-zA-Z0-9]{2,3}-[0-9]{2,4})\s+by\s+([^\n\r]+?)(?:\.\s*|\s+)(?:UPI Ref(?:\s*no)?|Ref(?:\s*no)?)\s*[:.]?\s*([a-zA-Z0-9]+)/is;

const REFUND_PATTERN =
  /(?:Rs\.?|INR)\s*([0-9,]+(?:\.[0-9]{1,2})?)\s+has been refunded to (?:your\s+)?HDFC Bank account\s+(?:ending\s+(?:in\s+)?|(?:\*+|xx)?)([0-9]{3,4})\s+from\s+([^\n\r.]+?)\s+on\s+([0-9]{1,2}-[a-zA-Z0-9]{2,3}-[0-9]{2,4}).*?(?:Ref(?:\s*no)?)\s*[:]?\s*([a-zA-Z0-9]+)/is;

export function cleanHtml(html?: string | null): string {
  if (!html) return "";
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

export function cleanMerchant(raw?: string | null): string {
  if (!raw || !raw.trim()) return "HDFC Merchant";
  const trimmed = raw.trim();

  const bracketMatch = trimmed.match(/\(([^)]+)\)/);
  if (bracketMatch && bracketMatch[1]) {
    const candidate = bracketMatch[1].trim();
    if (!candidate.toLowerCase().startsWith("vpa")) {
      return candidate.replace(/[^a-zA-Z0-9 ._-]/g, " ").replace(/\s+/g, " ").trim();
    }
  }

  if (trimmed.includes("@")) {
    const atIdx = trimmed.indexOf("@");
    const spaceAfterAt = trimmed.indexOf(" ", atIdx);
    if (spaceAfterAt !== -1 && spaceAfterAt + 1 < trimmed.length) {
      let nameAfter = trimmed.slice(spaceAfterAt + 1).trim();
      nameAfter = nameAfter.replace(/\b(on\s+\d{1,2}-[a-zA-Z0-9]{2,3}-\d{2,4}|via|ref|upi|txn).*$/i, "").trim();
      if (nameAfter.length >= 2) {
        return nameAfter.replace(/[^a-zA-Z0-9 ._-]/g, " ").replace(/\s+/g, " ").trim();
      }
    }
  }

  const clean = trimmed
    .replace(/\b(via|on|ref|upi|txn|towards)\b.*/i, "")
    .replace(/[^a-zA-Z0-9 @._-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return clean || "HDFC Merchant";
}

function parseAmount(raw: string): number {
  const num = Number(raw.replace(/[^0-9.]/g, ""));
  return Number.isFinite(num) ? Math.round((num + Number.EPSILON) * 100) / 100 : 0;
}

function parseDate(dateStr?: string | null): Date {
  if (!dateStr) return new Date();
  const trimmed = dateStr.trim();

  // dd-MM-yy, dd-MM-yyyy, dd/MM/yy, dd/MM/yyyy
  let m = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (m) {
    const day = Number(m[1]);
    const month = Number(m[2]) - 1;
    const year = Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3]);
    // Midnight IST = previous day 18:30 UTC
    return new Date(Date.UTC(year, month, day, -5, -30, 0));
  }

  // dd-MMM-yy or dd-MMM-yyyy
  m = trimmed.match(/^(\d{1,2})[-/\s]+([a-zA-Z]{3}),?\s*[-/\s]*(\d{2,4})$/);
  if (m) {
    const day = Number(m[1]);
    const month = MONTH_MAP[m[2].toLowerCase()];
    const year = Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3]);
    if (month !== undefined) {
      return new Date(Date.UTC(year, month, day, -5, -30, 0));
    }
  }

  const parsed = Date.parse(trimmed);
  return Number.isNaN(parsed) ? new Date() : new Date(parsed);
}

function buildTransaction(
  amountStr: string,
  accountSuffix: string,
  merchantRaw: string,
  dateStr: string,
  refNumber: string | null,
  type: TransactionType,
  method: PaymentMethod
): ParsedTransaction {
  const amount = parseAmount(amountStr);
  const merchant = cleanMerchant(merchantRaw);
  const accountNumber = "XX" + (accountSuffix || "0000").replace(/[^0-9]/g, "");
  const transactionDate = parseDate(dateStr);
  const referenceNumber = refNumber ? refNumber.trim() : null;
  const description = `${type} via ${method} to ${merchant}`;
  const category = classifyCategory(merchant, description, type);

  return {
    bank: "HDFC",
    accountNumber,
    amount,
    transactionType: type,
    merchant,
    description,
    transactionDate,
    referenceNumber,
    category,
    paymentMethod: method,
  };
}

export function parseHdfcEmail(subject?: string, body?: string): ParsedTransaction | null {
  const fullContent = `${(subject || "").trim()} ${cleanHtml(body)}`;

  let m = fullContent.match(UPI_DEBIT_2026_TOWARDS);
  if (m) return buildTransaction(m[1], m[2], m[3], m[4], m[5], "EXPENSE", "UPI");

  m = fullContent.match(UPI_DEBIT_REAL_PATTERN);
  if (m) return buildTransaction(m[1], m[2], m[3], m[4], m[5], "EXPENSE", "UPI");

  m = fullContent.match(UPI_CREDIT_2026_INFORM);
  if (m) return buildTransaction(m[1], m[2], m[4], m[3], m[5], "INCOME", "UPI");

  m = fullContent.match(UPI_CREDIT_REAL_PATTERN);
  if (m) return buildTransaction(m[1], m[2], m[3], m[4], m[5], "INCOME", "UPI");

  m = fullContent.match(DEBIT_CARD_PATTERN);
  if (m) return buildTransaction(m[1], m[2], m[3], m[4], null, "EXPENSE", "DEBIT_CARD");

  m = fullContent.match(ACCOUNT_CREDITED_DIRECT);
  if (m) return buildTransaction(m[2], m[1], m[4], m[3], null, "INCOME", "NET_BANKING");

  m = fullContent.match(CREDIT_CARD_PATTERN);
  if (m) return buildTransaction(m[1], m[2], m[3], m[4], m[5], "EXPENSE", "CREDIT_CARD");

  m = fullContent.match(REFUND_PATTERN);
  if (m) return buildTransaction(m[1], m[2], m[3], m[4], m[5], "REFUND", "NET_BANKING");

  m = fullContent.match(CREDIT_PATTERN);
  if (m) return buildTransaction(m[1], m[2], m[4], m[3], m[5], "INCOME", "NET_BANKING");

  return null;
}
