"use client";

import React, { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { LayoutDashboard, Calendar, Receipt, HandCoins, Settings } from "lucide-react";
import { LiquidGlassTabBar, LiquidGlassTabItem } from "@/components/ui/liquid-glass-tab-bar";
import { useAuth } from "@/lib/auth-context";

const NAV_ROUTES = [
  { id: "overview", label: "Overview", href: "/", icon: <LayoutDashboard className="h-[20px] w-[20px]" strokeWidth={2.1} /> },
  { id: "calendar", label: "Calendar", href: "/calendar/", icon: <Calendar className="h-[20px] w-[20px]" strokeWidth={2.1} /> },
  { id: "transactions", label: "Txns", href: "/transactions/", icon: <Receipt className="h-[20px] w-[20px]" strokeWidth={2.1} /> },
  { id: "debt-lent", label: "Debt", href: "/debt-lent/", icon: <HandCoins className="h-[20px] w-[20px]" strokeWidth={2.1} /> },
  { id: "settings", label: "Settings", href: "/settings/", icon: <Settings className="h-[20px] w-[20px]" strokeWidth={2.1} /> },
];

const TAB_ITEMS: LiquidGlassTabItem[] = NAV_ROUTES.map((r) => ({
  id: r.id,
  label: r.label,
  icon: r.icon,
}));

function normalize(p: string) {
  return (p || "").replace(/\/+$/, "") || "/";
}

const SLIDE_BEFORE_NAV_MS = 150;
const FALLBACK_HARD_NAV_MS = 900;

export default function NavigationDock() {
  const pathname = usePathname();
  const router = useRouter();
  const { isAuthenticated } = useAuth();
  const navTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const currentPath = normalize(pathname);
  const routeId =
    NAV_ROUTES.find((r) => normalize(r.href) === currentPath)?.id ?? "overview";

  const [visualId, setVisualId] = useState(routeId);

  useEffect(() => {
    setVisualId(routeId);
    // Cancel hard-nav fallback once SPA route transition succeeds!
    if (fallbackTimerRef.current) {
      clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
  }, [routeId]);

  // Prefetch all 5 routes smoothly after initial paint so SPA switches feel instant
  useEffect(() => {
    if (!isAuthenticated) return;
    const t = setTimeout(() => {
      NAV_ROUTES.forEach((r) => {
        if (normalize(r.href) === currentPath) return;
        try {
          router.prefetch(r.href);
        } catch {
          // ignore prefetch errors
        }
      });
    }, 600);
    return () => clearTimeout(t);
  }, [router, currentPath, isAuthenticated]);

  useEffect(() => {
    return () => {
      if (navTimerRef.current) clearTimeout(navTimerRef.current);
      if (fallbackTimerRef.current) clearTimeout(fallbackTimerRef.current);
    };
  }, []);

  const handleChange = (id: string) => {
    const target = NAV_ROUTES.find((r) => r.id === id);
    if (!target) return;

    // 1. Launch the LiquidGlassTabBar lens smoothly at 60fps
    setVisualId(id);

    if (normalize(target.href) === currentPath) return;

    // 2. Smooth client-side SPA transition (keeps Header & TabBar permanently mounted!)
    if (navTimerRef.current) clearTimeout(navTimerRef.current);
    if (fallbackTimerRef.current) clearTimeout(fallbackTimerRef.current);

    navTimerRef.current = setTimeout(() => {
      router.push(target.href);

      // 3. Safety net only if a static-export RSC fetch ever stalls
      fallbackTimerRef.current = setTimeout(() => {
        if (normalize(window.location.pathname) !== normalize(target.href)) {
          window.location.assign(target.href);
        }
      }, FALLBACK_HARD_NAV_MS);
    }, SLIDE_BEFORE_NAV_MS);
  };

  return (
    <div className="fixed bottom-[calc(env(safe-area-inset-bottom)+12px)] md:bottom-5 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-24px)] max-w-[460px] flex justify-center">
      <LiquidGlassTabBar
        items={TAB_ITEMS}
        value={visualId}
        onChange={handleChange}
      />
    </div>
  );
}
