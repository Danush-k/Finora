"use client";

import React, { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { LayoutDashboard, Calendar, Receipt, HandCoins, Settings } from "lucide-react";
import { LiquidGlassTabBar, LiquidGlassTabItem } from "@/components/ui/liquid-glass-tab-bar";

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

const SLIDE_BEFORE_NAV_MS = 180;

export default function NavigationDock() {
  const pathname = usePathname();
  const navTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const currentPath = normalize(pathname);
  const routeId =
    NAV_ROUTES.find((r) => normalize(r.href) === currentPath)?.id ?? "overview";

  const [visualId, setVisualId] = useState(routeId);

  useEffect(() => {
    setVisualId(routeId);
  }, [routeId]);

  useEffect(() => {
    return () => {
      if (navTimerRef.current) clearTimeout(navTimerRef.current);
    };
  }, []);

  const handleChange = (id: string) => {
    const target = NAV_ROUTES.find((r) => r.id === id);
    if (!target) return;

    // 1. Slide & lift the LiquidGlassTabBar lens immediately at 60fps
    setVisualId(id);

    if (normalize(target.href) === currentPath) return;

    // 2. Smoothly cross-fade current page content out, keeping header & tab bar crisp
    const main = document.querySelector("main");
    if (main) {
      main.style.transition = "opacity 160ms cubic-bezier(0.22, 1, 0.36, 1), transform 160ms cubic-bezier(0.22, 1, 0.36, 1)";
      main.style.opacity = "0";
      main.style.transform = "translateY(4px)";
    }

    // 3. Guaranteed navigation right as the lens lands (100% reliable on Safari/PWA/iOS/Chrome)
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
