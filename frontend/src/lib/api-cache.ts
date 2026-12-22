/**
 * Finora High-Performance Client Cache (localStorage-backed SWR)
 *
 * Persists non-sensitive dashboard/chart/budget/transaction views across
 * tab closes & macOS/iOS PWA reopens so Frame 1 renders REAL data in 0ms
 * with zero skeleton stalls, while revalidating silently in the background.
 */

interface CacheEntry<T> {
  data: T;
  timestamp: number;
  ttlMs: number;
}

const STORAGE_KEY = "finora_api_cache_v2";
const MAX_LOCAL_ENTRIES = 24;

class ApiCache {
  private memory = new Map<string, CacheEntry<any>>();
  private readonly defaultTtlMs = 5 * 60 * 1000; // 5 minutes fresh

  constructor() {
    if (typeof window !== "undefined") {
      try {
        // Clean up old sessionStorage key
        sessionStorage.removeItem("finora_api_cache_v1");

        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          const now = Date.now();
          Object.entries(parsed).forEach(([k, v]: [string, any]) => {
            // Keep stale data up to 24h for instant SWR paint while background refreshes
            if (v && v.timestamp && now - v.timestamp < 24 * 60 * 60 * 1000) {
              this.memory.set(k, v);
            }
          });
        }
      } catch {
        // Ignore storage read error
      }
    }
  }

  private persistTimeout: ReturnType<typeof setTimeout> | null = null;

  private persistStorage() {
    if (typeof window === "undefined") return;
    if (this.persistTimeout) return;
    this.persistTimeout = setTimeout(() => {
      this.persistTimeout = null;
      try {
        const obj: Record<string, any> = {};
        const now = Date.now();
        let count = 0;
        // Sort newest first so we stay safely within localStorage quota
        const entries = Array.from(this.memory.entries()).sort(
          (a, b) => (b[1].timestamp || 0) - (a[1].timestamp || 0)
        );
        for (const [k, v] of entries) {
          if (count >= MAX_LOCAL_ENTRIES) break;
          if (
            (k.includes("dashboard") ||
              k.includes("calendar") ||
              k.includes("budget") ||
              k.includes("debt-lent") ||
              k.includes("settings") ||
              k.includes("rules") ||
              (k.includes("transactions") && k.includes("size=15"))) &&
            now - v.timestamp < 24 * 60 * 60 * 1000
          ) {
            obj[k] = v;
            count++;
          }
        }
        localStorage.setItem(STORAGE_KEY, JSON.stringify(obj));
      } catch {
        // Ignore quota errors
      }
    }, 80);
  }

  get<T>(key: string): T | null {
    const entry = this.memory.get(key);
    if (!entry) return null;
    return entry.data as T;
  }

  isFresh(key: string): boolean {
    const entry = this.memory.get(key);
    if (!entry) return false;
    return Date.now() - entry.timestamp < entry.ttlMs;
  }

  set<T>(key: string, data: T, ttlMs: number = this.defaultTtlMs): void {
    if (data === undefined || data === null) return;
    this.memory.set(key, {
      data,
      timestamp: Date.now(),
      ttlMs,
    });
    this.persistStorage();
  }

  invalidate(pattern?: string | RegExp): void {
    if (!pattern) {
      this.memory.clear();
      if (typeof window !== "undefined") {
        try {
          localStorage.removeItem(STORAGE_KEY);
        } catch {
          // ignore
        }
      }
      return;
    } else if (typeof pattern === "string") {
      Array.from(this.memory.keys()).forEach((k) => {
        if (k.startsWith(pattern) || k.includes(pattern)) {
          this.memory.delete(k);
        }
      });
    } else if (pattern instanceof RegExp) {
      Array.from(this.memory.keys()).forEach((k) => {
        if (pattern.test(k)) {
          this.memory.delete(k);
        }
      });
    }
    this.persistStorage();
  }
}

export const apiCache = new ApiCache();
