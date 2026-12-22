/**
 * Finora Multi-Tier High-Performance Client Cache (Memory + localStorage SWR)
 *
 * Goals:
 *  - 0ms Frame-1 paint across reloads, tab closes, and iOS/macOS PWA reopens
 *  - True Stale-While-Revalidate (never blocks UI when cached data exists)
 *  - In-flight request deduplication (prevents duplicate Firestore reads)
 *  - Smart per-route TTLs (past months stay warm 24h; current month 10m)
 *  - Scoped invalidation (editing a debt record doesn't wipe dashboard/txns)
 *  - Guaranteed flush on `pagehide` / `visibilitychange` (critical for MPA nav)
 */

interface CacheEntry<T> {
  data: T;
  timestamp: number;
  ttlMs: number;
}

const STORAGE_KEY = "finora_api_cache_v3";
const OLD_STORAGE_KEYS = ["finora_api_cache_v1", "finora_api_cache_v2"];
const MAX_LOCAL_ENTRIES = 48;
const MAX_STALE_MS = 48 * 60 * 60 * 1000; // Keep stale SWR entries up to 48h
const MAX_STORAGE_BYTES = 2 * 1024 * 1024; // Safety cap (~2MB)

export type CacheScope =
  | "dashboard"
  | "chart"
  | "calendar"
  | "transactions"
  | "debt-lent"
  | "budget"
  | "rules"
  | "settings";

function getCacheKeyScopes(key: string): CacheScope[] {
  const scopes: CacheScope[] = [];
  if (key.startsWith("/dashboard/monthly")) scopes.push("chart", "dashboard");
  else if (key.startsWith("/dashboard/calendar")) scopes.push("calendar", "dashboard");
  else if (key.startsWith("/dashboard/summary")) scopes.push("dashboard");
  else if (key.startsWith("/transactions")) scopes.push("transactions");
  else if (key.startsWith("/debt-lent")) scopes.push("debt-lent");
  else if (key.startsWith("/budget")) scopes.push("budget");
  else if (key.startsWith("/merchant-rules")) scopes.push("rules");
  else if (key.startsWith("/settings")) scopes.push("settings");
  return scopes;
}

function shouldPersistKey(key: string): boolean {
  return (
    key.startsWith("/dashboard/") ||
    key.startsWith("/budget/") ||
    key.startsWith("/debt-lent") ||
    key.startsWith("/settings/") ||
    key.startsWith("/merchant-rules") ||
    (key.startsWith("/transactions?") && (key.includes("size=15") || key.includes("size=50"))) ||
    /^\/transactions\/[^/?]+$/.test(key)
  );
}

class ApiCache {
  private memory = new Map<string, CacheEntry<unknown>>();
  private inflight = new Map<string, Promise<unknown>>();
  private dirty = false;
  private persistTimeout: ReturnType<typeof setTimeout> | null = null;
  private readonly defaultTtlMs = 10 * 60 * 1000; // 10 minutes fresh

  constructor() {
    if (typeof window === "undefined") return;
    try {
      // Clean up legacy cache buckets once
      for (const oldKey of OLD_STORAGE_KEYS) {
        try {
          sessionStorage.removeItem(oldKey);
          localStorage.removeItem(oldKey);
        } catch {
          // ignore
        }
      }

      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, CacheEntry<unknown>>;
        const now = Date.now();
        for (const [k, v] of Object.entries(parsed)) {
          if (v && typeof v.timestamp === "number" && now - v.timestamp < MAX_STALE_MS) {
            this.memory.set(k, v);
          }
        }
      }
    } catch {
      // Ignore storage read errors
    }

    // Flush pending writes synchronously before full-page navigation or tab hide
    const handleFlush = () => this.flushNow();
    window.addEventListener("pagehide", handleFlush);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") handleFlush();
    });
  }

  private schedulePersist() {
    if (typeof window === "undefined") return;
    this.dirty = true;
    if (this.persistTimeout) return;
    this.persistTimeout = setTimeout(() => {
      this.persistTimeout = null;
      this.flushNow();
    }, 40);
  }

  flushNow() {
    if (typeof window === "undefined" || !this.dirty) return;
    this.dirty = false;
    if (this.persistTimeout) {
      clearTimeout(this.persistTimeout);
      this.persistTimeout = null;
    }

    try {
      const now = Date.now();
      const entries = Array.from(this.memory.entries())
        .filter(([k, v]) => shouldPersistKey(k) && now - v.timestamp < MAX_STALE_MS)
        .sort((a, b) => (b[1].timestamp || 0) - (a[1].timestamp || 0));

      const obj: Record<string, CacheEntry<unknown>> = {};
      let count = 0;
      for (const [k, v] of entries) {
        if (count >= MAX_LOCAL_ENTRIES) break;
        obj[k] = v;
        count++;
      }

      let serialized = JSON.stringify(obj);
      // Trim oldest entries if payload exceeds safety budget
      while (serialized.length > MAX_STORAGE_BYTES && count > 4) {
        const oldestKey = Object.keys(obj).pop();
        if (!oldestKey) break;
        delete obj[oldestKey];
        count--;
        serialized = JSON.stringify(obj);
      }

      localStorage.setItem(STORAGE_KEY, serialized);
    } catch {
      // Ignore quota errors (Safari private mode / full storage)
    }
  }

  get<T>(key: string): T | null {
    const entry = this.memory.get(key);
    if (!entry) return null;
    if (Date.now() - entry.timestamp >= MAX_STALE_MS) {
      this.memory.delete(key);
      return null;
    }
    return entry.data as T;
  }

  isFresh(key: string): boolean {
    const entry = this.memory.get(key);
    if (!entry) return false;
    return Date.now() - entry.timestamp < entry.ttlMs;
  }

  getAgeMs(key: string): number {
    const entry = this.memory.get(key);
    if (!entry) return Infinity;
    return Date.now() - entry.timestamp;
  }

  set<T>(key: string, data: T, ttlMs: number = this.defaultTtlMs): void {
    if (data === undefined || data === null) return;
    this.memory.set(key, {
      data,
      timestamp: Date.now(),
      ttlMs,
    });
    this.schedulePersist();
  }

  /**
   * Deduplicated fetch wrapper: ensures concurrent callers share a single
   * Firestore request instead of multiplying read quota usage.
   */
  dedupe<T>(key: string, fetcher: () => Promise<T>, ttlMs: number = this.defaultTtlMs): Promise<T> {
    const active = this.inflight.get(key) as Promise<T> | undefined;
    if (active) return active;

    const promise = fetcher()
      .then((data) => {
        if (data !== undefined && data !== null) {
          this.set(key, data, ttlMs);
          if (typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("finora-cache-updated", { detail: { key } }));
          }
        }
        return data;
      })
      .finally(() => {
        this.inflight.delete(key);
      });

    this.inflight.set(key, promise);
    return promise;
  }

  /**
   * Invalidate only the specified cache scopes (e.g. "debt-lent" or "budget"),
   * preserving warm caches for unrelated routes so navigation stays 0ms.
   */
  invalidateScopes(...scopes: CacheScope[]): void {
    if (scopes.length === 0) {
      this.invalidate();
      return;
    }
    const target = new Set<CacheScope>(scopes);
    for (const key of Array.from(this.memory.keys())) {
      const keyScopes = getCacheKeyScopes(key);
      if (keyScopes.some((s) => target.has(s))) {
        this.memory.delete(key);
      }
    }
    this.schedulePersist();
  }

  invalidate(pattern?: string | RegExp): void {
    if (!pattern) {
      this.memory.clear();
      this.inflight.clear();
      if (typeof window !== "undefined") {
        try {
          localStorage.removeItem(STORAGE_KEY);
        } catch {
          // ignore
        }
      }
      return;
    }
    for (const k of Array.from(this.memory.keys())) {
      if (typeof pattern === "string" ? k.startsWith(pattern) || k.includes(pattern) : pattern.test(k)) {
        this.memory.delete(k);
      }
    }
    this.schedulePersist();
  }

  getStats() {
    let bytes = 0;
    if (typeof window !== "undefined") {
      try {
        bytes = (localStorage.getItem(STORAGE_KEY) || "").length * 2;
      } catch {
        bytes = 0;
      }
    }
    return {
      entries: this.memory.size,
      approxKb: Math.round(bytes / 1024),
    };
  }
}

export const apiCache = new ApiCache();
