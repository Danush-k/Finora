"use client";

import React, { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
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

function AuthenticatedApp({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { isAuthenticated, isLocked, isLoading } = useAuth();
  const [navTargetId, setNavTargetId] = useState<string | null>(null);

  // Reset skeleton when route finishes mounting
  useEffect(() => {
    setNavTargetId(null);
  }, [pathname]);

  // Listen for smooth page transition trigger from NavigationDock / links
  useEffect(() => {
    const onNavigating = (e: Event) => {
      const detail = (e as CustomEvent<{ id?: string }>).detail;
      if (detail?.id) setNavTargetId(detail.id);
    };
    window.addEventListener("finora-navigating", onNavigating);
    return () => window.removeEventListener("finora-navigating", onNavigating);
  }, []);

  // Global interceptor for all internal <Link>/<a> clicks so static-export
  // navigation (e.g. "Back to Dashboard", category cards, view-all links)
  // never gets stuck waiting for a manual browser reload.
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
      if (!rawHref || rawHref.startsWith("#") || rawHref.startsWith("mailto:") || rawHref.startsWith("tel:") || rawHref.startsWith("javascript:")) {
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
        return;
      }

      e.preventDefault();
      navigateTo(url.pathname + url.search + url.hash, { delayMs: 90 });
    };

    document.addEventListener("click", handleDocumentClick, true);
    return () => document.removeEventListener("click", handleDocumentClick, true);
  }, []);

  React.useEffect(() => {
    const updateThemeForScreen = () => {
      const isMobile = window.innerWidth < 768;
      const isOverview = pathname === "/" || pathname === "";
      const shouldBePurple = isMobile && isOverview;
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
  }, [pathname]);

  const isAuthRoute = pathname === "/login" || pathname === "/register";

  if (isLoading) {
    return null;
  }

  if (!isAuthenticated || isLocked) {
    return <LoginPage />;
  }

  if (isAuthRoute) {
    return <main className="min-h-screen w-full">{children}</main>;
  }

  const isMobileOverviewSurface =
    (navTargetId ? navTargetId === "overview" : pathname === "/");

  return (
    <>
      {navTargetId && <TopProgressBar />}
      <Header />
      <main
        className={cn(
          "max-w-7xl mx-auto pb-28 sm:pb-28 w-full flex-1",
          isMobileOverviewSurface
            ? "px-0 pt-0 sm:px-8 sm:pt-9"
            : "px-3.5 sm:px-8 pt-4 sm:pt-9"
        )}
      >
        <AnimatePresence mode="wait" initial={false}>
          {navTargetId ? (
            <motion.div
              key={`skeleton-${navTargetId}`}
              initial={{ opacity: 0.2 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
              className="w-full"
            >
              {renderRouteSkeleton(navTargetId)}
            </motion.div>
          ) : (
            <PageTransition key={pathname}>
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
