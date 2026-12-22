"use client";

import React, { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { LayoutDashboard, Calendar, Receipt, HandCoins, Settings } from "lucide-react";
import { LiquidGlassTabBar, LiquidGlassTabItem } from "@/components/ui/liquid-glass-tab-bar";
import { apiCache } from "@/lib/api-cache";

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

const SKELETON_AFTER_MS = 100;
const NAV_AFTER_MS = 230;

export default function NavigationDock() {
  const pathname = usePathname();
  const skelTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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
      if (skelTimerRef.current) clearTimeout(skelTimerRef.current);
      if (navTimerRef.current) clearTimeout(navTimerRef.current);
    };
  }, []);

  const handleChange = (id: string) => {
    const target = NAV_ROUTES.find((r) => r.id === id);
    if (!target) return;

    // 1. Slide & lift the LiquidGlassTabBar lens immediately at 60fps
    setVisualId(id);

    if (normalize(target.href) === currentPath) return;

    if (skelTimerRef.current) clearTimeout(skelTimerRef.current);
    if (navTimerRef.current) clearTimeout(navTimerRef.current);

    // 2. Morph old page into the target page's shimmer skeleton (zero blank flash!)
    skelTimerRef.current = setTimeout(() => {
      window.dispatchEvent(new CustomEvent("finora-navigating", { detail: { id: target.id } }));
    }, SKELETON_AFTER_MS);

    // 3. Flush cache & navigate reliably right as the lens & skeleton settle
    navTimerRef.current = setTimeout(() => {
      apiCache.flushNow();
      window.location.assign(target.href);
    }, NAV_AFTER_MS);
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
