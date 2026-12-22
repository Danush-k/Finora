"use client";

import React, { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import Header from "./Header";
import NavigationDock from "./NavigationDock";
import { AuthProvider, useAuth } from "@/lib/auth-context";
import LoginPage from "@/app/login/page";
import FinoraFoxCompanion from "@/components/common/FinoraFoxCompanion";
import PageTransition from "@/components/ui/PageTransition";
import { ToastProvider } from "@/lib/toast-context";
import {
  TopProgressBar,
  DashboardSkeleton,
  CalendarSkeleton,
  TransactionsSkeleton,
  DebtLentSkeleton,
  SettingsSkeleton,
} from "@/components/common/LoadingSkeletons";
import { cn } from "@/lib/utils";
import { navigateTo, normalizeStaticHref } from "@/lib/navigate";
import { CoreTabId, useFinoraRoute } from "@/lib/route-state";

const OverviewTab = dynamic(() => import("@/app/page"), {
  ssr: false,
  loading: () => <DashboardSkeleton />,
});
const CalendarTab = dynamic(() => import("@/app/calendar/page"), {
  ssr: false,
  loading: () => <CalendarSkeleton />,
});
const TransactionsTab = dynamic(() => import("@/app/transactions/page"), {
  ssr: false,
  loading: () => <TransactionsSkeleton />,
});
const DebtLentTab = dynamic(() => import("@/app/debt-lent/page"), {
  ssr: false,
  loading: () => <DebtLentSkeleton />,
});
const SettingsTab = dynamic(() => import("@/app/settings/page"), {
  ssr: false,
  loading: () => <SettingsSkeleton />,
});

function renderRouteSkeleton(routeId: string) {
  switch (routeId) {
    case "calendar":
      return <CalendarSkeleton />;
    case "transactions":
      return <TransactionsSkeleton />;
    case "debt-lent":
      return <DebtLentSkeleton />;
    case "settings":
      return <SettingsSkeleton />;
    default:
      return <DashboardSkeleton />;
  }
}

function renderCoreTab(tab: CoreTabId) {
  switch (tab) {
    case "overview":
      return <OverviewTab />;
    case "calendar":
      return <CalendarTab />;
    case "transactions":
      return <TransactionsTab />;
    case "debt-lent":
      return <DebtLentTab />;
    case "settings":
      return <SettingsTab />;
  }
}

function AuthenticatedApp({ children }: { children: React.ReactNode }) {
  const nextPathname = usePathname();
  const route = useFinoraRoute(nextPathname);
  const shouldReduceMotion = useReducedMotion();
  const { isAuthenticated, isLocked, isLoading } = useAuth();
  const [navTargetId, setNavTargetId] = useState<string | null>(null);
  const [isMobileViewport, setIsMobileViewport] = useState(false);

  useEffect(() => {
    const syncViewport = () => setIsMobileViewport(window.innerWidth < 768);
    syncViewport();
    window.addEventListener("resize", syncViewport);
    return () => window.removeEventListener("resize", syncViewport);
  }, []);

  // Clear any sub-route skeleton state when route updates
  useEffect(() => {
    setNavTargetId(null);
  }, [route.fullPath, nextPathname]);

  // Listen for non-core sub-route navigation skeleton trigger
  useEffect(() => {
    const onNavigating = (e: Event) => {
      const detail = (e as CustomEvent<{ id?: string }>).detail;
      if (detail?.id) setNavTargetId(detail.id);
    };
    window.addEventListener("finora-navigating", onNavigating);
    return () => window.removeEventListener("finora-navigating", onNavigating);
  }, []);

  // Preload all 5 tab JS chunks while idle so every mobile/desktop switch is instant
  useEffect(() => {
    if (!isAuthenticated || isLocked) return;
    const warm = () => {
      void import("@/app/page");
      void import("@/app/calendar/page");
      void import("@/app/transactions/page");
      void import("@/app/debt-lent/page");
      void import("@/app/settings/page");
    };
    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
    if (typeof ric === "function") {
      const id = ric(warm, { timeout: 1500 });
      return () => {
        const cancel = (window as unknown as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
        cancel?.(id);
      };
    }
    const timer = window.setTimeout(warm, 500);
    return () => window.clearTimeout(timer);
  }, [isAuthenticated, isLocked]);

  // Global interceptor for all internal <Link>/<a> clicks
  useEffect(() => {
    const handleDocumentClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;

      const target = e.target as HTMLElement | null;
      const anchor = target?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.hasAttribute("download")) return;
      const targetAttr = anchor.getAttribute("target");
      if (targetAttr && targetAttr !== "_self") return;

      const rawHref = anchor.getAttribute("href");
      if (
        !rawHref ||
        rawHref.startsWith("#") ||
        rawHref.startsWith("mailto:") ||
        rawHref.startsWith("tel:") ||
        rawHref.startsWith("javascript:")
      ) {
        return;
      }

      let url: URL;
      try {
        url = new URL(anchor.href, window.location.origin);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      if (/\.(png|jpe?g|svg|webp|ico|pdf|csv|json|zip)$/i.test(url.pathname)) return;

      const currentFull = normalizeStaticHref(window.location.pathname + window.location.search);
      const nextFull = normalizeStaticHref(url.pathname + url.search);
      if (currentFull === nextFull) {
        if (url.hash) return;
        e.preventDefault();
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }

      e.preventDefault();
      navigateTo(url.pathname + url.search + url.hash, { delayMs: 80 });
    };

    document.addEventListener("click", handleDocumentClick, true);
    return () => document.removeEventListener("click", handleDocumentClick, true);
  }, []);

  // Sync mobile status bar theme color cleanly on route changes
  useEffect(() => {
    const updateThemeForScreen = () => {
      const isMobile = window.innerWidth < 768;
      const isOverview = route.pathname === "/" || route.pathname === "";
      const shouldBePurple = isMobile && isOverview && !navTargetId;
      const targetColor = shouldBePurple ? "#230348" : "#F5F6FF";

      document.querySelectorAll('meta[name="theme-color"]').forEach((el) => el.remove());
      const meta = document.createElement("meta");
      meta.name = "theme-color";
      meta.content = targetColor;
      document.head.appendChild(meta);

      if (typeof document !== "undefined") {
        document.documentElement.style.backgroundColor = targetColor;
        document.body.style.backgroundColor = targetColor;
      }
    };
    updateThemeForScreen();
    window.addEventListener("resize", updateThemeForScreen);
    return () => window.removeEventListener("resize", updateThemeForScreen);
  }, [route.pathname, navTargetId]);

  const isAuthRoute = route.pathname === "/login" || route.pathname === "/register";
  const isMobileOverviewSurface = navTargetId
    ? navTargetId === "overview"
    : route.pathname === "/";

  // GPU-composited directional horizontal slide (slightly slower & silkier on phone view)
  const slideOffset = useMemo(() => {
    if (shouldReduceMotion || route.direction === 0) return 0;
    const distance = isMobileViewport ? 26 : 18;
    return route.direction > 0 ? distance : -distance;
  }, [route.direction, shouldReduceMotion, isMobileViewport]);

  const enterDuration = isMobileViewport ? 0.36 : 0.24;
  const exitDuration = isMobileViewport ? 0.2 : 0.14;

  if (isLoading) {
    return null;
  }

  if (!isAuthenticated || isLocked) {
    return <LoginPage />;
  }

  if (isAuthRoute) {
    return <main className="min-h-screen w-full">{children}</main>;
  }

  return (
    <>
      {navTargetId && <TopProgressBar />}
      <Header />
      <main
        className={cn(
          "max-w-7xl mx-auto pb-28 sm:pb-28 w-full flex-1 overflow-x-clip",
          isMobileOverviewSurface
            ? "px-0 pt-0 sm:px-8 sm:pt-9"
            : "px-3.5 sm:px-8 pt-4 sm:pt-9"
        )}
      >
        <AnimatePresence mode="wait" initial={false}>
          {navTargetId ? (
            <motion.div
              key={`skeleton-${navTargetId}`}
              initial={{ opacity: 0.25 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="w-full"
            >
              {renderRouteSkeleton(navTargetId)}
            </motion.div>
          ) : route.coreTab ? (
            <motion.div
              key={`tab-${route.coreTab}`}
              initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0.15, x: slideOffset }}
              animate={{ opacity: 1, x: 0, transition: { duration: enterDuration, ease: [0.22, 1, 0.36, 1] } }}
              exit={
                shouldReduceMotion
                  ? { opacity: 1 }
                  : { opacity: 0, x: slideOffset * -0.4, transition: { duration: exitDuration, ease: [0.25, 0.1, 0.25, 1] } }
              }
              style={{ willChange: "transform, opacity" }}
              className="w-full"
            >
              {renderCoreTab(route.coreTab)}
            </motion.div>
          ) : (
            <PageTransition key={nextPathname}>
              {children}
            </PageTransition>
          )}
        </AnimatePresence>
      </main>
      <NavigationDock />
      <FinoraFoxCompanion />
    </>
  );
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <ToastProvider>
        <AuthenticatedApp>{children}</AuthenticatedApp>
      </ToastProvider>
    </AuthProvider>
  );
}
