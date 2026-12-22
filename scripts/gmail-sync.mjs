/**
 * Direct Gmail -> Cloud Firestore Sync (runs free on GitHub Actions every 10 min or locally)
 * Zero Render, Zero MongoDB, Zero Blaze required.
 *
 * Required env vars:
 *   GOOGLE_CLIENT_ID
 *   GOOGLE_CLIENT_SECRET
 *   FIREBASE_SERVICE_ACCOUNT_JSON  (raw JSON string of Firebase Admin service account key)
 */
import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";

const IST_OFFSET_MS = 5.5 * 3600 * 1000;
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_MAP = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

const CAT_PATTERNS = [
  ["Food & Dining", /\b(swiggy|zomato|mcdonalds|starbucks|dominos|pizza|kfc|burger|restaurant|cafe|eatclub|subway|blinkit|zepto|dunzo|food|court|mess|canteen|bites|bakery|tea|chai|coffee|hotel|dhaba|snacks|jigarthanda|sweets|tiffin|truck|track|kitchen|bhavan|beverage|juice|shawarma|biryani|parotta|dosa|idli|chats|samosa|mithai)\b/i],
  ["Groceries", /\b(grofers|bigbasket|dmart|spencer|supermarket|nature basket|reliance retail|kirana|provision|vegetables|fruits|dairy|milk|nandini|amul|heritage)\b/i],
  ["Travel & Fuel", /\b(uber|ola|rapido|makemytrip|goibibo|irctc|cleartrip|indigo|air india|fuel|petrol|hpcl|bpcl|ioc|shell|travels|transport|metro|toll|fastag)\b/i],
  ["Utilities & Bills", /\b(airtel|jio|vi|vodafone|bescom|electricity|billdesk|cred|recharge|dth|tata sky|gas|broadband|wifi|water board)\b/i],
  ["Entertainment", /\b(netflix|spotify|prime video|hotstar|pvr|inox|bookmyshow|youtube|playstation|steam|apple)\b/i],
  ["Health & Medical", /\b(apollo|pharmeasy|netmeds|1mg|practo|hospital|pharmacy|clinic|medplus|diagnostic|dental|doctor)\b/i],
  ["Investment", /\b(zerodha|groww|upstox|kuvera|coin|indmoney|angel|mutual fund|sip|etmoney|cleartax)\b/i],
  ["Education & Fees", /\b(ssn college|ssn university|college|university|school|academy|fees|tuition|institute|exam fee|admission|course)\b/i],
  ["Shopping", /\b(amazon|flipkart|myntra|zara|h&m|ajio|meesho|nykaa|reliancedigital|croma|tata cliq|ikea|decathlon|store|mart|retail|fashion|clothing)\b/i],
];

const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

function cleanHtml(h) {
  return (h || "")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

function cleanMerchant(raw) {
  if (!raw?.trim()) return "HDFC Merchant";
  const t = raw.trim();
  const bm = t.match(/\(([^)]+)\)/);
  if (bm && bm[1] && !bm[1].toLowerCase().startsWith("vpa")) {
    return bm[1].replace(/[^a-zA-Z0-9 ._-]/g, " ").replace(/\s+/g, " ").trim();
  }
  if (t.includes("@")) {
    const sp = t.indexOf(" ", t.indexOf("@"));
    if (sp !== -1) {
      const n = t
        .slice(sp + 1)
        .replace(/\b(on\s+\d{1,2}-[a-zA-Z0-9]{2,3}-\d{2,4}|via|ref|upi|txn).*$/i, "")
        .replace(/[^a-zA-Z0-9 ._-]/g, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (n.length >= 2) return n;
    }
  }
  return t.replace(/\b(via|on|ref|upi|txn|towards)\b.*/i, "").replace(/[^a-zA-Z0-9 @._-]/g, " ").replace(/\s+/g, " ").trim() || "HDFC Merchant";
}

function classify(m, d, type) {
  const c = `${m} ${d}`.toLowerCase();
  if (type === "INCOME") {
    if (c.includes("salary") || c.includes("payroll") || c.includes("wages")) return "Salary & Income";
    if (c.includes("dividend") || c.includes("interest")) return "Investment Return";
    return "Income";
  }
  if (type === "REFUND") return "Refund";
  if (type === "TRANSFER") return "Transfer";
  for (const [k, r] of CAT_PATTERNS) if (r.test(`${m} ${d}`)) return k;
  return "Other";
}

function parseDate(s) {
  if (!s) return new Date();
  let m = s.trim().match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/);
  if (m) return new Date(Date.UTC(+m[3] < 100 ? 2000 + +m[3] : +m[3], +m[2] - 1, +m[1], -5, -30, 0));
  m = s.trim().match(/^(\d{1,2})[-/\s]+([a-zA-Z]{3}),?\s*[-/\s]*(\d{2,4})$/);
  if (m && MONTH_MAP[m[2].toLowerCase()] !== undefined) {
    return new Date(Date.UTC(+m[3] < 100 ? 2000 + +m[3] : +m[3], MONTH_MAP[m[2].toLowerCase()], +m[1], -5, -30, 0));
  }
  const p = Date.parse(s);
  return Number.isNaN(p) ? new Date() : new Date(p);
}

function buildTxn(amt, acc, merch, date, ref, type, method) {
  const merchant = cleanMerchant(merch);
  const description = `${type} via ${method} to ${merchant}`;
  return {
    bank: "HDFC",
    accountNumber: "XX" + String(acc || "0000").replace(/[^0-9]/g, ""),
    amount: round2(Number(String(amt).replace(/[^0-9.]/g, ""))),
    transactionType: type,
    merchant,
    description,
    transactionDate: parseDate(date),
    referenceNumber: ref ? ref.trim() : null,
    category: classify(merchant, description, type),
    paymentMethod: method,
  };
}

function parseEmail(subject, body) {
  const full = `${subject || ""} ${cleanHtml(body)}`;
  let m = full.match(/(?:Rs\.?|INR)\s*([0-9,]+(?:\.[0-9]{1,2})?)\s+(?:is|has been)\s+debited from (?:your\s+)?account\s+(?:ending\s+(?:in\s+)?|(?:\*+|xx)?)([0-9]{3,4})\s+towards\s+(?:VPA\s+)?(.+?)\s+on\s+([0-9]{1,2}-[a-zA-Z0-9]{2,3}-[0-9]{2,4})(?:\.|\s+).*?(?:UPI transaction reference no\.?|UPI txn|Ref(?:erence)?\s*(?:no|number)?)\s*[:]?\s*([a-zA-Z0-9]+)/is);
  if (m) return buildTxn(m[1], m[2], m[3], m[4], m[5], "EXPENSE", "UPI");
  m = full.match(/(?:Rs\.?|INR)\s*([0-9,]+(?:\.[0-9]{1,2})?)\s+(?:is|has been)\s+debited from (?:your\s+)?account\s+(?:ending\s+(?:in\s+)?|(?:\*+|xx)?)([0-9]{3,4})\s+to\s+(?:VPA\s+)?(.+?)\s+on\s+([0-9]{1,2}-[a-zA-Z0-9]{2,3}-[0-9]{2,4})(?:\.|\s+).*?(?:Your UPI transaction reference number is|UPI transaction reference no\.?|UPI txn|Ref(?:erence)?\s*(?:no|number)?)\s*[:]?\s*([a-zA-Z0-9]+)/is);
  if (m) return buildTxn(m[1], m[2], m[3], m[4], m[5], "EXPENSE", "UPI");
  m = full.match(/(?:Rs\.?|INR)\s*([0-9,]+(?:\.[0-9]{1,2})?)\s+has been successfully credited to (?:your\s+)?(?:HDFC Bank\s+)?account\s+(?:ending\s+(?:in\s+)?|(?:\*+|xx)?)([0-9]{3,4}).*?Date:\s*([0-9]{1,2}-[a-zA-Z0-9]{2,3}-[0-9]{2,4}).*?Sender:\s*([^\n\r(]+?)(?:\s*\(VPA:|\s+c\.|\s+on|\s*$).*?(?:UPI Reference No\.?|Ref(?:erence)?\s*(?:no|number)?)\s*[:]?\s*([a-zA-Z0-9]+)/is);
  if (m) return buildTxn(m[1], m[2], m[4], m[3], m[5], "INCOME", "UPI");
  m = full.match(/(?:Rs\.?|INR)\s*([0-9,]+(?:\.[0-9]{1,2})?)\s+(?:is successfully|has been)\s+credited to (?:your\s+)?(?:HDFC Bank\s+)?account\s+(?:ending\s+(?:in\s+)?|(?:\*+|xx)?)([0-9]{3,4})\s+by\s+(?:VPA\s+)?(.+?)\s+on\s+([0-9]{1,2}-[a-zA-Z0-9]{2,3}-[0-9]{2,4})(?:\.|\s+).*?(?:Your UPI transaction reference number is|UPI Ref(?:erence)?(?:\s*no)?|Ref(?:erence)?\s*(?:no|number)?)\s*[:]?\s*([a-zA-Z0-9]+)/is);
  if (m) return buildTxn(m[1], m[2], m[3], m[4], m[5], "INCOME", "UPI");
  m = full.match(/(?:Rs\.?|INR)\s*([0-9,]+(?:\.[0-9]{1,2})?)\s+(?:is|has been)\s+debited from (?:your\s+)?HDFC Bank Debit Card ending\s+([0-9]{4})\s+at\s+([^.\n\r]+?)\s+on\s+([0-9]{1,2}\s+[a-zA-Z]{3},?\s+[0-9]{2,4})/is);
  if (m) return buildTxn(m[1], m[2], m[3], m[4], null, "EXPENSE", "DEBIT_CARD");
  m = full.match(/(?:Your\s+)?account\s+(?:ending\s+(?:in\s+)?|(?:\*+|xx)?)([0-9]{3,4})\s+is credited with\s+(?:INR|Rs\.?)\s*([0-9,]+(?:\.[0-9]{1,2})?)\s+on\s+([0-9]{1,2}[/-][a-zA-Z0-9]{2,3}[/-][0-9]{2,4}).*?(?:at|towards|by)\s+([^.\n\r]+)/is);
  if (m) return buildTxn(m[2], m[1], m[4], m[3], null, "INCOME", "NET_BANKING");
  m = full.match(/(?:Rs\.?|INR)\s*([0-9,]+(?:\.[0-9]{1,2})?)\s+(?:has been\s+)?spent on (?:your\s+)?HDFC Bank (?:Credit\s+)?Card ending\s+([0-9]{4})\s+at\s+([^\n\r]+?)\s+on\s+([0-9]{1,2}-[a-zA-Z0-9]{2,3}-[0-9]{2,4}).*?(?:Auth(?:\s*code)?|Ref(?:\s*no)?)\s*[:]?\s*([a-zA-Z0-9]+)/is);
  if (m) return buildTxn(m[1], m[2], m[3], m[4], m[5], "EXPENSE", "CREDIT_CARD");
  m = full.match(/(?:Rs\.?|INR)\s*([0-9,]+(?:\.[0-9]{1,2})?)\s+has been refunded to (?:your\s+)?HDFC Bank account\s+(?:ending\s+(?:in\s+)?|(?:\*+|xx)?)([0-9]{3,4})\s+from\s+([^\n\r.]+?)\s+on\s+([0-9]{1,2}-[a-zA-Z0-9]{2,3}-[0-9]{2,4}).*?(?:Ref(?:\s*no)?)\s*[:]?\s*([a-zA-Z0-9]+)/is);
  if (m) return buildTxn(m[1], m[2], m[3], m[4], m[5], "REFUND", "NET_BANKING");
  m = full.match(/(?:Rs\.?|INR)\s*([0-9,]+(?:\.[0-9]{1,2})?)\s+has been credited to your (?:HDFC Bank\s+)?account\s+(?:ending\s+(?:in\s+)?|(?:\*+|xx)?)([0-9]{3,4})\s+on\s+([0-9]{1,2}-[a-zA-Z0-9]{2,3}-[0-9]{2,4})\s+by\s+([^\n\r]+?)(?:\.\s*|\s+)(?:UPI Ref(?:\s*no)?|Ref(?:\s*no)?)\s*[:.]?\s*([a-zA-Z0-9]+)/is);
  if (m) return buildTxn(m[1], m[2], m[4], m[3], m[5], "INCOME", "NET_BANKING");
  return null;
}

function extractBody(part) {
  if (!part) return "";
  if (part.body?.data) return Buffer.from(part.body.data, "base64url").toString("utf8");
  if (part.parts?.length) return part.parts.map(extractBody).filter(Boolean).join(" ");
  return "";
}

function istKey(d) {
  const ist = new Date(d.getTime() + IST_OFFSET_MS);
  return `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, "0")}-${String(ist.getUTCDate()).padStart(2, "0")}`;
}

async function rebuildMonthlyChart(db) {
  const snap = await db
    .collection("transactions")
    .select("transactionDate", "amount", "transactionType")
    .orderBy("transactionDate", "desc")
    .get();
  const buckets = new Map();
  let minY = 2026, minM = 1;
  const nowIst = new Date(Date.now() + IST_OFFSET_MS);
  const maxY = nowIst.getUTCFullYear();
  const maxM = nowIst.getUTCMonth() + 1;

  snap.forEach((docSnap) => {
    const t = docSnap.data();
    const dt = t.transactionDate?.toDate ? t.transactionDate.toDate() : new Date(t.transactionDate);
    const ist = new Date(dt.getTime() + IST_OFFSET_MS);
    const y = ist.getUTCFullYear();
    const m = ist.getUTCMonth() + 1;
    if (y < minY || (y === minY && m < minM)) { minY = y; minM = m; }
    const k = `${y}-${String(m).padStart(2, "0")}`;
    const b = buckets.get(k) || { exp: 0, inc: 0 };
    const amt = Number(t.amount || 0);
    if (t.transactionType === "EXPENSE") b.exp += amt;
    else if (t.transactionType === "INCOME" || t.transactionType === "REFUND") b.inc += amt;
    buckets.set(k, b);
  });

  const points = [];
  let y = minY, m = minM;
  while (y < maxY || (y === maxY && m <= maxM)) {
    const k = `${y}-${String(m).padStart(2, "0")}`;
    const b = buckets.get(k) || { exp: 0, inc: 0 };
    const exp = round2(b.exp);
    const inc = round2(b.inc);
    points.push({ month: MONTH_SHORT[m - 1], fullMonth: k, year: y, monthNumber: m, expenses: exp, income: inc, savings: round2(inc - exp) });
    m++;
    if (m > 12) { m = 1; y++; }
  }

  await db.collection("meta").doc("monthly_chart").set({
    points,
    totalTransactions: snap.size,
    updatedAt: Timestamp.now(),
  });
  console.log(`Updated meta/monthly_chart (${points.length} months, ${snap.size} txns)`);
}

async function main() {
  const mode = process.argv[2] || "sync"; // "sync" | "seed-chart"
  const saRaw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!saRaw) throw new Error("Missing FIREBASE_SERVICE_ACCOUNT_JSON env var");
  initializeApp({ credential: cert(JSON.parse(saRaw)) });
  const db = getFirestore();

  if (mode === "seed-chart") {
    await rebuildMonthlyChart(db);
    return;
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new Error("Missing GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET env vars");

  const credRef = db.collection("googleCredentials").doc("primary_account");
  const cred = (await credRef.get()).data();
  if (!cred?.refreshToken) throw new Error("No refreshToken in googleCredentials/primary_account");

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: cred.refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const tokenJson = await tokenRes.json();
  if (!tokenJson.access_token) throw new Error(`OAuth refresh failed: ${JSON.stringify(tokenJson)}`);
  const accessToken = tokenJson.access_token;

  const q = encodeURIComponent("(from:hdfcbank.bank.in OR from:hdfcbank.net OR from:hdfcbank.com) newer_than:7d");
  const listRes = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${q}&maxResults=50`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const msgs = (await listRes.json()).messages || [];
  console.log(`Found ${msgs.length} HDFC emails in last 7 days`);

  // Check existing emailProcessing docs in 1 single batch read!
  const epRefs = msgs.map((m) => db.collection("emailProcessing").doc(m.id.replace(/\//g, "_")));
  const epSnaps = epRefs.length ? await db.getAll(...epRefs) : [];
  const newMsgs = msgs.filter((_m, idx) => !epSnaps[idx].exists);

  if (!newMsgs.length) {
    await credRef.update({ lastSyncAt: Timestamp.now() });
    console.log("Up to date — 0 new emails to process.");
    return;
  }

  const rules = (await db.collection("merchant_rules").get()).docs.map((d) => d.data());
  let saved = 0, dups = 0, review = 0;

  for (const m of newMsgs) {
    const docId = m.id.replace(/\//g, "_");
    const epRef = db.collection("emailProcessing").doc(docId);
    const full = await (await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${m.id}?format=full`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    })).json();
    const headers = full.payload?.headers || [];
    const subject = headers.find((h) => h.name?.toLowerCase() === "subject")?.value || "";
    const sender = headers.find((h) => h.name?.toLowerCase() === "from")?.value || "";
    const body = extractBody(full.payload) || full.snippet || "";
    const receivedAt = full.internalDate ? new Date(Number(full.internalDate)) : new Date();
    const ep = { id: docId, messageId: m.id, sender, subject, receivedAt: Timestamp.fromDate(receivedAt), processedAt: Timestamp.now() };

    const parsed = parseEmail(subject, body);
    if (!parsed) {
      await epRef.set({ ...ep, processingStatus: "NEEDS_REVIEW", errorMessage: "Unrecognized HDFC format" });
      review++;
      continue;
    }

    if (istKey(parsed.transactionDate) === istKey(receivedAt)) parsed.transactionDate = receivedAt;

    const dupMsg = await db.collection("transactions").where("gmailMessageId", "==", m.id).limit(1).get();
    let isDup = !dupMsg.empty;
    if (!isDup && parsed.referenceNumber) {
      const dupRef = await db.collection("transactions")
        .where("bank", "==", parsed.bank)
        .where("accountNumber", "==", parsed.accountNumber)
        .where("referenceNumber", "==", parsed.referenceNumber)
        .limit(1)
        .get();
      isDup = !dupRef.empty;
    }

    if (isDup) {
      await epRef.set({ ...ep, processingStatus: "DUPLICATE" });
      dups++;
      continue;
    }

    const s = parsed.merchant.toLowerCase();
    for (const r of rules) {
      const rw = (r.rawMerchant || "").toLowerCase();
      if (rw && (r.matchType === "EXACT" ? s === rw : s.includes(rw) || rw.includes(s))) {
        if (r.cleanMerchantName) parsed.merchant = r.cleanMerchantName;
        if (r.category) parsed.category = r.category;
        break;
      }
    }

    const ref = db.collection("transactions").doc();
    const now = Timestamp.now();
    await ref.set({
      id: ref.id,
      ...parsed,
      transactionDate: Timestamp.fromDate(parsed.transactionDate),
      source: "GMAIL_AUTOMATED",
      gmailMessageId: m.id,
      createdAt: now,
      updatedAt: now,
    });
    await epRef.set({ ...ep, processingStatus: "PROCESSED", extractedTransactionId: ref.id });
    saved++;
    console.log(`SAVED: ${parsed.transactionType} ₹${parsed.amount} ${parsed.merchant}`);
  }

  await credRef.update({ lastSyncAt: Timestamp.now() });
  if (saved > 0) {
    await rebuildMonthlyChart(db);
  }
  console.log({ saved, dups, review });
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
