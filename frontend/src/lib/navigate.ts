import { apiCache } from "./api-cache";
import { emitRouteChange, getCoreTabId, normalizePath } from "./route-state";

/**
 * High-speed hybrid navigation for Finora static export on Firebase Hosting:
 *  - Between any of the 5 core tabs (Overview, Calendar, Txns, Debt, Settings):
 *    ZERO document reload! Uses history.pushState + instant directional GPU slide
 *    inside AppShell so LiquidGlassTabBar, Header & Firebase stay mounted at 60/120fps.
 *  - Sub-routes (e.g. /dashboard/expenses/categories/...):
 *    Uses reliable full navigation after flushing cache so static export never hangs.
 */

export function resolveRouteSkeletonId(pathname: string): string {
  const clean = normalizePath(pathname);
  if (clean === "/") return "overview";
  if (clean.startsWith("/calendar")) return "calendar";
  if (clean.startsWith("/transactions")) return "transactions";
  if (clean.startsWith("/debt-lent")) return "debt-lent";
  if (clean.startsWith("/settings")) return "settings";
  if (clean.startsWith("/dashboard/expenses") || clean.startsWith("/expenses")) return "transactions";
  return "overview";
}

export function normalizeStaticHref(rawHref: string): string {
  if (typeof window === "undefined") return rawHref;
  try {
    const url = new URL(rawHref, window.location.origin);
    if (!/\.[a-z0-9]+$/i.test(url.pathname) && !url.pathname.endsWith("/")) {
      url.pathname = `${url.pathname}/`;
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return rawHref;
  }
}

let navTimer: ReturnType<typeof setTimeout> | null = null;

export function navigateTo(rawHref: string, options?: { immediate?: boolean; delayMs?: number }) {
  if (typeof window === "undefined") return;
  const href = normalizeStaticHref(rawHref);

  let targetUrl: URL;
  try {
    targetUrl = new URL(href, window.location.origin);
  } catch {
    window.location.assign(rawHref);
    return;
  }

  const targetCoreTab = getCoreTabId(targetUrl.pathname);

  // Instant, zero-reload SPA tab switch for all 5 core routes!
  if (targetCoreTab !== null) {
    if (navTimer) {
      clearTimeout(navTimer);
      navTimer = null;
    }

    const currentFull = normalizeStaticHref(window.location.pathname + window.location.search);
    const nextFull = normalizeStaticHref(targetUrl.pathname + targetUrl.search);

    if (currentFull === nextFull) {
      if (targetUrl.hash) return;
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    emitRouteChange(href);
    window.scrollTo({ top: 0, behavior: "auto" });
    return;
  }

  // Non-core sub-routes: flush cache, show target skeleton, navigate reliably
  const skeletonId = resolveRouteSkeletonId(targetUrl.pathname);
  if (navTimer) clearTimeout(navTimer);

  apiCache.flushNow();
  window.dispatchEvent(new CustomEvent("finora-navigating", { detail: { id: skeletonId } }));

  if (options?.immediate) {
    window.location.assign(href);
    return;
  }

  const delay = options?.delayMs ?? 90;
  navTimer = setTimeout(() => {
    apiCache.flushNow();
    window.location.assign(href);
  }, delay);
}
