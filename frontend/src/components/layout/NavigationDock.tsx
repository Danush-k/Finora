"use client";

import React, { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { LayoutDashboard, Calendar, Receipt, HandCoins, Settings } from "lucide-react";
import { LiquidGlassTabBar, LiquidGlassTabItem } from "@/components/ui/liquid-glass-tab-bar";
import { CORE_TAB_PATHS, CoreTabId, useFinoraRoute } from "@/lib/route-state";
import { navigateTo } from "@/lib/navigate";

const TAB_ITEMS: LiquidGlassTabItem[] = [
  { id: "overview", label: "Overview", icon: <LayoutDashboard className="h-[20px] w-[20px]" strokeWidth={2.1} /> },
  { id: "calendar", label: "Calendar", icon: <Calendar className="h-[20px] w-[20px]" strokeWidth={2.1} /> },
  { id: "transactions", label: "Txns", icon: <Receipt className="h-[20px] w-[20px]" strokeWidth={2.1} /> },
  { id: "debt-lent", label: "Debt", icon: <HandCoins className="h-[20px] w-[20px]" strokeWidth={2.1} /> },
  { id: "settings", label: "Settings", icon: <Settings className="h-[20px] w-[20px]" strokeWidth={2.1} /> },
];

export default function NavigationDock() {
  const nextPathname = usePathname();
  const route = useFinoraRoute(nextPathname);
  const currentTabId: CoreTabId = route.coreTab ?? "overview";
  const [visualId, setVisualId] = useState<string>(currentTabId);

  useEffect(() => {
    setVisualId(currentTabId);
  }, [currentTabId]);

  const handleChange = (id: string) => {
    const tabId = id as CoreTabId;
    const targetHref = CORE_TAB_PATHS[tabId];
    if (!targetHref) return;

    // 1. Glide the LiquidGlassTabBar lens immediately with uninterrupted 60/120fps physics
    setVisualId(tabId);

    // 2. Instant zero-reload SPA transition (tab bar stays mounted permanently!)
    navigateTo(targetHref);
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
