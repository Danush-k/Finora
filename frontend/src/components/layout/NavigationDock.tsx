"use client";

import React, { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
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

const SLIDE_BEFORE_NAV_MS = 210;

export default function NavigationDock() {
  const pathname = usePathname();
  const { isAuthenticated } = useAuth();
  const navTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const currentPath = normalize(pathname);
  const routeId =
    NAV_ROUTES.find((r) => normalize(r.href) === currentPath)?.id ?? "overview";

  const [visualId, setVisualId] = useState(routeId);

  useEffect(() => {
    setVisualId(routeId);
  }, [routeId]);

  // Defer lightweight HTML prefetch until after initial paint so Safari's progress bar hits 100% instantly
  useEffect(() => {
    if (typeof window === "undefined") return;
    const timer = setTimeout(() => {
      NAV_ROUTES.forEach((r) => {
        if (normalize(r.href) === currentPath) return;
        const link = document.createElement("link");
        link.rel = "prefetch";
        link.as = "document";
        link.href = r.href;
        if (!document.head.querySelector(`link[rel="prefetch"][href="${r.href}"]`)) {
          document.head.appendChild(link);
        }
      });
    }, 1500);
    return () => clearTimeout(timer);
  }, [currentPath, isAuthenticated]);

  useEffect(() => {
    return () => {
      if (navTimerRef.current) clearTimeout(navTimerRef.current);
    };
  }, []);

  const handleChange = (id: string) => {
    const target = NAV_ROUTES.find((r) => r.id === id);
    if (!target) return;

    // 1. Slide & lift the liquid glass lens immediately at 60fps
    setVisualId(id);

    if (normalize(target.href) === currentPath) return;

    // 2. Navigate directly to the static route HTML right as the lens lands
    // (bypasses Next.js 16 static-export soft-nav RSC stall in Safari/PWA)
    if (navTimerRef.current) clearTimeout(navTimerRef.current);
    navTimerRef.current = setTimeout(() => {
      window.location.assign(target.href);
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
