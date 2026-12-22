"use client";

import { useEffect, useState } from "react";

export type CoreTabId = "overview" | "calendar" | "transactions" | "debt-lent" | "settings";

export const CORE_TAB_PATHS: Record<CoreTabId, string> = {
  overview: "/",
  calendar: "/calendar/",
  transactions: "/transactions/",
  "debt-lent": "/debt-lent/",
  settings: "/settings/",
};

export const CORE_TAB_ORDER: CoreTabId[] = [
  "overview",
  "calendar",
  "transactions",
  "debt-lent",
  "settings",
];

export function normalizePath(path: string): string {
  const clean = (path || "/").split("?")[0].split("#")[0].replace(/\/+$/, "");
  return clean || "/";
}

export function getCoreTabId(pathname: string): CoreTabId | null {
  const clean = normalizePath(pathname);
  if (clean === "/") return "overview";
  if (clean === "/calendar") return "calendar";
  if (clean === "/transactions") return "transactions";
  if (clean === "/debt-lent") return "debt-lent";
  if (clean === "/settings") return "settings";
  return null;
}

export function getTabIndex(tabId: CoreTabId | null): number {
  if (!tabId) return -1;
  return CORE_TAB_ORDER.indexOf(tabId);
}

export interface RouteState {
  pathname: string;
  search: string;
  fullPath: string;
  coreTab: CoreTabId | null;
  direction: 1 | -1 | 0;
}

let lastTabIndex = -1;
let lastDirection: 1 | -1 | 0 = 0;

function readCurrentState(): RouteState {
  if (typeof window === "undefined") {
    return { pathname: "/", search: "", fullPath: "/", coreTab: "overview", direction: 0 };
  }
  const pathname = normalizePath(window.location.pathname);
  const search = window.location.search || "";
  const coreTab = getCoreTabId(pathname);
  const nextIndex = getTabIndex(coreTab);
  if (nextIndex !== -1 && lastTabIndex !== -1 && nextIndex !== lastTabIndex) {
    lastDirection = nextIndex > lastTabIndex ? 1 : -1;
  }
  if (nextIndex !== -1) lastTabIndex = nextIndex;
  return {
    pathname,
    search,
    fullPath: `${pathname}${search}`,
    coreTab,
    direction: lastDirection,
  };
}

export const ROUTE_CHANGED_EVENT = "finora-route-changed";

export function emitRouteChange(nextFullHref?: string) {
  if (typeof window === "undefined") return;
  if (nextFullHref) {
    const url = new URL(nextFullHref, window.location.origin);
    const nextTab = getCoreTabId(url.pathname);
    const nextIdx = getTabIndex(nextTab);
    if (nextIdx !== -1 && lastTabIndex !== -1 && nextIdx !== lastTabIndex) {
      lastDirection = nextIdx > lastTabIndex ? 1 : -1;
    }
    if (nextIdx !== -1) lastTabIndex = nextIdx;
    window.history.pushState({}, "", `${url.pathname}${url.search}${url.hash}`);
  }
  window.dispatchEvent(new CustomEvent(ROUTE_CHANGED_EVENT));
}

export function useFinoraRoute(fallbackPathname: string): RouteState {
  const [state, setState] = useState<RouteState>(() => {
    const norm = normalizePath(fallbackPathname);
    const coreTab = getCoreTabId(norm);
    return {
      pathname: norm,
      search: "",
      fullPath: norm,
      coreTab,
      direction: 0,
    };
  });

  useEffect(() => {
    const sync = () => setState(readCurrentState());
    sync();
    window.addEventListener("popstate", sync);
    window.addEventListener(ROUTE_CHANGED_EVENT, sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener(ROUTE_CHANGED_EVENT, sync);
    };
  }, []);

  return state;
}
