import express from "express";
import { onRequest } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { defineSecret } from "firebase-functions/params";
import { initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp, FieldValue } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { google, gmail_v1 } from "googleapis";
import { parseHdfcEmail, ParsedTransaction } from "./hdfcParser";

initializeApp();
const db = getFirestore();
db.settings({ ignoreUndefinedProperties: true });

const GOOGLE_CLIENT_ID = defineSecret("GOOGLE_CLIENT_ID");
const GOOGLE_CLIENT_SECRET = defineSecret("GOOGLE_CLIENT_SECRET");

const REGION = "asia-south1";
const OWNER_EMAIL = "idanusu.k2006@gmail.com";
const APP_ORIGIN = "https://finora-app-13673.web.app";
const REDIRECT_URI = `${APP_ORIGIN}/api/gmail/callback`;
const FRONTEND_REDIRECT = `${APP_ORIGIN}/settings`;
const GMAIL_SCOPES = ["https://www.googleapis.com/auth/gmail.readonly"];
const HDFC_QUERY =
  "(from:hdfcbank.bank.in OR from:hdfcbank.net OR from:hdfcbank.com OR from:alerts@hdfcbank.net OR from:instaalerts@hdfcbank.net OR from:alerts@hdfcbank.bank.in OR from:instaalerts@hdfcbank.bank.in)";
const IST_OFFSET_MS = 5.5 * 3600 * 1000;

let isSyncingFlag = false;

function getOAuthClient() {
  return new google.auth.OAuth2(
    GOOGLE_CLIENT_ID.value().trim(),
    GOOGLE_CLIENT_SECRET.value().trim(),
    REDIRECT_URI
  );
}

function extractBody(part?: gmail_v1.Schema$MessagePart | null): string {
  if (!part) return "";
  if (part.body?.data) {
    return Buffer.from(part.body.data, "base64url").toString("utf8");
  }
  if (part.parts?.length) {
    return part.parts.map((sub) => extractBody(sub)).filter(Boolean).join(" ");
  }
  return "";
}

function istDateKey(d: Date): string {
  const ist = new Date(d.getTime() + IST_OFFSET_MS);
  return `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, "0")}-${String(ist.getUTCDate()).padStart(2, "0")}`;
}

interface MerchantRuleDoc {
  rawMerchant?: string;
  cleanMerchantName?: string;
  category?: string;
  matchType?: string;
}

function resolveMerchantRule(rawMerchant: string, rules: MerchantRuleDoc[]) {
  if (!rawMerchant?.trim()) return null;
  const s = rawMerchant.trim().toLowerCase();
  for (const r of rules) {
    const raw = (r.rawMerchant || "").toLowerCase();
    if (!raw) continue;
    const matched = r.matchType?.toUpperCase() === "EXACT" ? s === raw : s.includes(raw) || raw.includes(s);
    if (matched) return r;
  }
  return null;
}

async function saveExtractedTransaction(
  parsed: ParsedTransaction,
  gmailMessageId: string,
  rules: MerchantRuleDoc[]
): Promise<string | null> {
  // Duplicate check 1: gmailMessageId
  const dupMsg = await db
    .collection("transactions")
    .where("gmailMessageId", "==", gmailMessageId)
    .limit(1)
    .get();
  if (!dupMsg.empty) return null;

  // Duplicate check 2: (bank, accountNumber, referenceNumber)
  if (parsed.referenceNumber) {
    const dupRef = await db
      .collection("transactions")
      .where("bank", "==", parsed.bank)
      .where("accountNumber", "==", parsed.accountNumber)
      .where("referenceNumber", "==", parsed.referenceNumber)
      .limit(1)
      .get();
    if (!dupRef.empty) return null;
  }

  let finalMerchant = parsed.merchant;
  let finalCategory = parsed.category;
  const matched = resolveMerchantRule(parsed.merchant, rules);
  if (matched) {
    if (matched.cleanMerchantName) finalMerchant = matched.cleanMerchantName;
    if (matched.category) finalCategory = matched.category;
  }

  const now = Timestamp.now();
  const ref = db.collection("transactions").doc();
  await ref.set({
    id: ref.id,
    bank: parsed.bank,
    accountNumber: parsed.accountNumber,
    amount: parsed.amount,
    transactionType: parsed.transactionType,
    merchant: finalMerchant,
    description: parsed.description,
    transactionDate: Timestamp.fromDate(parsed.transactionDate),
    referenceNumber: parsed.referenceNumber,
    category: finalCategory,
    paymentMethod: parsed.paymentMethod,
    source: "GMAIL_AUTOMATED",
    gmailMessageId,
    createdAt: now,
    updatedAt: now,
  });

  return ref.id;
}

interface SyncResult {
  processed: number;
  duplicates: number;
  needsReview: number;
  errors: number;
  message: string;
}

async function runGmailSync(maxFetch = 150): Promise<SyncResult> {
  if (isSyncingFlag) {
    return { processed: 0, duplicates: 0, needsReview: 0, errors: 0, message: "Sync already in progress" };
  }
  isSyncingFlag = true;
  try {
    const credRef = db.collection("googleCredentials").doc("primary_account");
    const credSnap = await credRef.get();
    const cred = credSnap.data();

    if (!credSnap.exists || !cred?.connected || !cred?.refreshToken) {
      return { processed: 0, duplicates: 0, needsReview: 0, errors: 0, message: "No Gmail account connected" };
    }

    const oauth = getOAuthClient();
    oauth.setCredentials({ refresh_token: cred.refreshToken });

    try {
      const { credentials } = await oauth.refreshAccessToken();
      await credRef.update({
        accessToken: credentials.access_token || cred.accessToken || null,
        tokenExpiry: credentials.expiry_date ? Timestamp.fromMillis(credentials.expiry_date) : null,
        errorMessage: null,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      await credRef.update({
        connected: false,
        accessToken: null,
        refreshToken: null,
        errorMessage: "Google authorization expired or revoked. Please reconnect Gmail in Settings.",
      });
      throw new Error(`Gmail authorization expired: ${msg}`);
    }

    const gmail = google.gmail({ version: "v1", auth: oauth });

    // Gather message IDs (latest first)
    const messageIds: string[] = [];
    let pageToken: string | undefined;
    do {
      const resp = await gmail.users.messages.list({
        userId: "me",
        q: HDFC_QUERY,
        maxResults: 500,
        pageToken,
      });
      for (const m of resp.data.messages || []) {
        if (m.id) messageIds.push(m.id);
      }
      pageToken = resp.data.nextPageToken || undefined;
    } while (pageToken && messageIds.length < 2500);

    if (!messageIds.length) {
      await credRef.update({ lastSyncAt: Timestamp.now() });
      return { processed: 0, duplicates: 0, needsReview: 0, errors: 0, message: "No emails found" };
    }

    // Batch-check existing emailProcessing docs by ID (super fast & cheap!)
    const newIds: string[] = [];
    for (let i = 0; i < messageIds.length; i += 200) {
      const chunk = messageIds.slice(i, i + 200);
      const refs = chunk.map((id) => db.collection("emailProcessing").doc(id.replace(/\//g, "_")));
      const snaps = await db.getAll(...refs);
      snaps.forEach((snap, idx) => {
        if (!snap.exists) newIds.push(chunk[idx]);
      });
      if (newIds.length >= maxFetch) break;
    }

    const toProcess = newIds.slice(0, maxFetch);
    if (!toProcess.length) {
      await credRef.update({ lastSyncAt: Timestamp.now() });
      return { processed: 0, duplicates: messageIds.length, needsReview: 0, errors: 0, message: "All emails already synced" };
    }

    const rulesSnap = await db.collection("merchant_rules").get();
    const rules = rulesSnap.docs.map((d) => d.data() as MerchantRuleDoc);

    let processed = 0;
    let duplicates = 0;
    let needsReview = 0;
    let errors = 0;

    for (const msgId of toProcess) {
      const docId = msgId.replace(/\//g, "_");
      try {
        const full = await gmail.users.messages.get({ userId: "me", id: msgId, format: "full" });
        const headers = full.data.payload?.headers || [];
        const subject = headers.find((h) => h.name?.toLowerCase() === "subject")?.value || "";
        const sender = headers.find((h) => h.name?.toLowerCase() === "from")?.value || "";
        const body = extractBody(full.data.payload) || full.data.snippet || "";
        const receivedAt = full.data.internalDate ? new Date(Number(full.data.internalDate)) : new Date();

        const parsed = parseHdfcEmail(subject, body);
        const record: Record<string, unknown> = {
          id: docId,
          messageId: msgId,
          sender,
          subject,
          receivedAt: Timestamp.fromDate(receivedAt),
          processedAt: Timestamp.now(),
        };

        if (parsed) {
          if (istDateKey(parsed.transactionDate) === istDateKey(receivedAt)) {
            parsed.transactionDate = receivedAt;
          }
          const savedTxnId = await saveExtractedTransaction(parsed, msgId, rules);
          if (savedTxnId) {
            record.processingStatus = "PROCESSED";
            record.extractedTransactionId = savedTxnId;
            processed++;
          } else {
            record.processingStatus = "DUPLICATE";
            duplicates++;
          }
        } else {
          record.processingStatus = "NEEDS_REVIEW";
          record.errorMessage = "Email format not recognized by HDFC rules";
          needsReview++;
        }

        await db.collection("emailProcessing").doc(docId).set(record);
      } catch (e: unknown) {
        errors++;
        const msg = e instanceof Error ? e.message : String(e);
        await db.collection("emailProcessing").doc(docId).set({
          id: docId,
          messageId: msgId,
          processingStatus: "FAILED",
          errorMessage: msg,
          processedAt: Timestamp.now(),
        });
      }
    }

    await credRef.update({
      lastSyncAt: Timestamp.now(),
      totalEmailsProcessed: FieldValue.increment(toProcess.length),
    });

    return { processed, duplicates, needsReview, errors, message: "Sync completed successfully" };
  } finally {
    isSyncingFlag = false;
  }
}

async function requireOwner(req: express.Request, res: express.Response, next: express.NextFunction) {
  try {
    const authHeader = req.headers.authorization || "";
    if (!authHeader.startsWith("Bearer ")) {
      res.status(401).json({ success: false, message: "Missing authorization token", data: null });
      return;
    }
    const token = authHeader.slice(7).trim();
    const decoded = await getAuth().verifyIdToken(token);
    if (!decoded.email_verified || decoded.email !== OWNER_EMAIL) {
      res.status(403).json({ success: false, message: "Forbidden", data: null });
      return;
    }
    next();
  } catch {
    res.status(401).json({ success: false, message: "Invalid or expired session token", data: null });
  }
}

function ok<T>(res: express.Response, data: T, message?: string) {
  res.json({ success: true, message, data, timestamp: new Date().toISOString() });
}

const app = express();
app.use(express.json());

// Allow Firebase Hosting origin & local dev
app.use((req, res, next) => {
  res.set("Access-Control-Allow-Origin", req.headers.origin || APP_ORIGIN);
  res.set("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS");
  res.set("Access-Control-Allow-Headers", "Content-Type,Authorization");
  res.set("Access-Control-Allow-Credentials", "true");
  if (req.method === "OPTIONS") {
    res.status(204).send("");
    return;
  }
  next();
});

app.get("/api/health", (_req, res) => {
  res.json({ status: "UP", service: "finora-firebase-functions", region: REGION, timestamp: new Date().toISOString() });
});

app.get("/api/gmail/status", requireOwner, async (_req, res) => {
  try {
    const [credSnap, txnCount, reviewCount, dupCount] = await Promise.all([
      db.collection("googleCredentials").doc("primary_account").get(),
      db.collection("transactions").count().get(),
      db.collection("emailProcessing").where("processingStatus", "==", "NEEDS_REVIEW").count().get(),
      db.collection("emailProcessing").where("processingStatus", "==", "DUPLICATE").count().get(),
    ]);
    const cred = credSnap.data();
    ok(res, {
      connected: Boolean(credSnap.exists && cred?.connected),
      email: cred?.email || null,
      lastSyncAt: cred?.lastSyncAt?.toDate ? cred.lastSyncAt.toDate().toISOString() : null,
      totalEmailsProcessed: Number(cred?.totalEmailsProcessed || 0),
      totalTransactionsExtracted: txnCount.data().count,
      needsReviewCount: reviewCount.data().count,
      duplicateCount: dupCount.data().count,
      senderFilter: "alerts@hdfcbank.bank.in,instaalerts@hdfcbank.bank.in,alerts@hdfcbank.net,instaalerts@hdfcbank.net",
      syncIntervalSeconds: 600,
      isSyncing: isSyncingFlag,
      errorMessage: cred?.errorMessage || null,
    });
  } catch (err: unknown) {
    res.status(500).json({ success: false, message: err instanceof Error ? err.message : String(err), data: null });
  }
});

app.get("/api/gmail/connect", requireOwner, (_req, res) => {
  const oauth = getOAuthClient();
  const authorizationUrl = oauth.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: GMAIL_SCOPES,
    redirect_uri: REDIRECT_URI,
  });
  ok(res, { authorizationUrl });
});

// Public browser redirect target from Google OAuth
app.get("/api/gmail/callback", async (req, res) => {
  const code = typeof req.query.code === "string" ? req.query.code : "";
  if (!code) {
    res.status(400).send("Missing OAuth authorization code.");
    return;
  }
  try {
    const oauth = getOAuthClient();
    const { tokens } = await oauth.getToken(code);
    oauth.setCredentials(tokens);

    const gmail = google.gmail({ version: "v1", auth: oauth });
    const profile = await gmail.users.getProfile({ userId: "me" });

    const credRef = db.collection("googleCredentials").doc("primary_account");
    const existing = (await credRef.get()).data();

    await credRef.set(
      {
        id: "primary_account",
        email: profile.data.emailAddress || existing?.email || null,
        accessToken: tokens.access_token || null,
        refreshToken: tokens.refresh_token || existing?.refreshToken || null,
        tokenExpiry: tokens.expiry_date ? Timestamp.fromMillis(tokens.expiry_date) : null,
        connected: true,
        connectedAt: Timestamp.now(),
        errorMessage: null,
        totalEmailsProcessed: existing?.totalEmailsProcessed || 0,
      },
      { merge: true }
    );

    // Kick off first sync non-blocking (fire & forget capped at 50)
    runGmailSync(50).catch((e) => console.error("Initial post-OAuth sync failed:", e));

    res.set("Content-Type", "text/html; charset=utf-8").send(`<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <meta http-equiv="refresh" content="1;url=${FRONTEND_REDIRECT}?oauth=success">
  <title>Finora - Gmail Connected</title>
  <style>
    body{margin:0;background:#0B071E;color:#fff;font-family:-apple-system,BlinkMacSystemFont,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;text-align:center}
    .card{background:rgba(255,255,255,.06);padding:40px;border-radius:24px;border:1px solid rgba(255,255,255,.12);max-width:400px}
    h2{color:#4ADE80;margin-bottom:10px}p{color:#94A3B8;font-size:14px}
  </style>
</head>
<body>
  <div class="card"><h2>✓ Gmail Connected!</h2><p>Syncing your HDFC transactions... Redirecting back to Finora.</p></div>
  <script>setTimeout(()=>location.href="${FRONTEND_REDIRECT}?oauth=success",1000)</script>
</body>
</html>`);
  } catch (err: unknown) {
    const safeMsg = (err instanceof Error ? err.message : String(err)).replace(/[<>]/g, "");
    res.status(500).set("Content-Type", "text/html; charset=utf-8").send(`<!DOCTYPE html>
<html><body style="background:#0B071E;color:#fff;font-family:sans-serif;padding:40px;text-align:center">
<h2 style="color:#F87171">Connection Failed</h2><p>${safeMsg}</p>
<a href="${FRONTEND_REDIRECT}" style="color:#A78BFA">Return to Settings</a></body></html>`);
  }
});

app.post("/api/gmail/sync", requireOwner, async (_req, res) => {
  try {
    const result = await runGmailSync(150);
    ok(res, result, result.message);
  } catch (err: unknown) {
    res.status(500).json({ success: false, message: err instanceof Error ? err.message : String(err), data: null });
  }
});

app.post("/api/gmail/disconnect", requireOwner, async (_req, res) => {
  await db.collection("googleCredentials").doc("primary_account").set(
    { connected: false, accessToken: null, refreshToken: null },
    { merge: true }
  );
  ok(res, null, "Gmail account disconnected successfully");
});

app.post("/api/gmail/simulate-sync", requireOwner, async (req, res) => {
  const { messageId, sender, subject, body } = req.body || {};
  const msgId = messageId || `sim_${Date.now()}`;
  const docId = msgId.replace(/\//g, "_");
  const existing = await db.collection("emailProcessing").doc(docId).get();
  if (existing.exists) {
    ok(res, existing.data(), "Message already processed");
    return;
  }

  const parsed = parseHdfcEmail(subject || "Alert: HDFC Transaction", body || "");
  const record: Record<string, unknown> = {
    id: docId,
    messageId: msgId,
    sender: sender || "alerts@hdfcbank.net",
    subject: subject || "Alert: HDFC Transaction",
    receivedAt: Timestamp.now(),
    processedAt: Timestamp.now(),
  };

  if (parsed) {
    const rulesSnap = await db.collection("merchant_rules").get();
    const rules = rulesSnap.docs.map((d) => d.data() as MerchantRuleDoc);
    const savedId = await saveExtractedTransaction(parsed, msgId, rules);
    if (savedId) {
      record.processingStatus = "PROCESSED";
      record.extractedTransactionId = savedId;
    } else {
      record.processingStatus = "DUPLICATE";
    }
  } else {
    record.processingStatus = "NEEDS_REVIEW";
    record.errorMessage = "Email format not recognized by HDFC rules";
  }

  await db.collection("emailProcessing").doc(docId).set(record);
  ok(res, record, `Simulated email processed with status: ${record.processingStatus}`);
});

export const api = onRequest(
  {
    region: REGION,
    memory: "512MiB",
    timeoutSeconds: 300,
    secrets: [GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET],
  },
  app
);

export const gmailScheduledSync = onSchedule(
  {
    region: REGION,
    schedule: "every 10 minutes",
    timeZone: "Asia/Kolkata",
    memory: "512MiB",
    timeoutSeconds: 300,
    secrets: [GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET],
  },
  async () => {
    const res = await runGmailSync(150);
    console.log("Scheduled Gmail sync result:", res);
  }
);
