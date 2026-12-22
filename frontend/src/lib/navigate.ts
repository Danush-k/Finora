import { apiCache } from "./api-cache";

/**
 * Reliable navigation helper for Next.js static export on Firebase Hosting.
 * Shows the matching route skeleton immediately via "finora-navigating",
 * then performs a crisp full navigation with trailing-slash normalization
 * so pages never stall waiting for a manual browser reload.
 */

export function resolveRouteSkeletonId(pathname: string): string {
  const clean = (pathname || "/").replace(/\/+$/, "") || "/";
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
    // Leave non-root file extensions (e.g. .png, .csv, .pdf) untouched
    if (!/\.[a-z0-9]+$/i.test(url.pathname) && !url.pathname.endsWith("/")) {
      url.pathname = `${url.pathname}/`;
    }
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return rawHref;
  }
}

let navTimer: ReturnType<typeof setTimeout> | null = null;
let skelTimer: ReturnType<typeof setTimeout> | null = null;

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

  // Same exact page & query — nothing to navigate
  if (
    targetUrl.pathname === window.location.pathname &&
    targetUrl.search === window.location.search &&
    targetUrl.hash
  ) {
    return;
  }

  const skeletonId = resolveRouteSkeletonId(targetUrl.pathname);

  if (skelTimer) clearTimeout(skelTimer);
  if (navTimer) clearTimeout(navTimer);

  if (options?.immediate) {
    apiCache.flushNow();
    window.dispatchEvent(new CustomEvent("finora-navigating", { detail: { id: skeletonId } }));
    window.location.assign(href);
    return;
  }

  const delay = options?.delayMs ?? 120;
  apiCache.flushNow();
  window.dispatchEvent(new CustomEvent("finora-navigating", { detail: { id: skeletonId } }));
  navTimer = setTimeout(() => {
    apiCache.flushNow();
    window.location.assign(href);
  }, delay);
}
