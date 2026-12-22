"use client";

import React, { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { GmailStatus } from "@/types";
import { RefreshCw, AlertCircle, ArrowUpRight, Lock, LogOut, Shield } from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { useFinoraRoute } from "@/lib/route-state";
import GlassSurface from "@/components/ui/GlassSurface";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/lib/toast-context";
import { cn } from "@/lib/utils";

export default function Header() {
  const nextPathname = usePathname();
  const route = useFinoraRoute(nextPathname);
  const pathname = route.pathname;
  const { user, lock, logout } = useAuth();
  const { success, error: toastError } = useToast();
  const [status, setStatus] = useState<GmailStatus | null>(() => api.getCachedGmailStatus() || null);
  const [syncing, setSyncing] = useState(false);

  const fetchStatus = async () => {
    try {
      const data = await api.getGmailStatus();
      setStatus(data);
    } catch {
      // Backend might be offline during initial load
    }
  };

  useEffect(() => {
    fetchStatus();
  }, []);

  const handleQuickSync = async () => {
    try {
      setSyncing(true);
      const res = await api.triggerSync();
      await fetchStatus();
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("finora-sync-completed"));
      }
      success(
        res && res.processed > 0 ? "Transactions Synced" : "Sync Checked",
        res?.message || "Checked Gmail for new HDFC bank alerts."
      );
    } catch (e: any) {
      console.error(e);
      const msg = e?.message || "Could not synchronize with Gmail.";
      if (msg.includes("expired") || msg.includes("reconnect") || msg.includes("connected") || msg.includes("invalid_grant") || msg.includes("revoked")) {
        toastError("Gmail Reconnect Required", "Google authorization has expired. Please click 'Reconnect Gmail' to re-authorize.");
      } else {
        toastError("Sync Failed", msg);
      }
    } finally {
      setTimeout(() => setSyncing(false), 800);
    }
  };

  const handleConnectGmail = async () => {
    try {
      const { authorizationUrl } = await api.getGmailConnectUrl();
      if (authorizationUrl) {
        const effectiveUrl = authorizationUrl.replace(
          "finora-backend.onrender.com",
          "finora-11dp.onrender.com"
        );
        window.location.href = effectiveUrl;
      }
    } catch (err: any) {
      toastError("OAuth Setup", err?.message || "Could not generate authorization URL.");
    }
  };

  return (
    <GlassSurface
      as="header"
      variant="toolbar"
      className={cn(
        "sticky top-0 z-40 w-full px-4 sm:px-8 py-[11px] pt-[calc(env(safe-area-inset-top)+11px)]",
        pathname === "/" && "hidden md:block"
      )}
    >
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
        {/* Brand Logo - Fixed Dimensions: Height: 33px, Width: 128px */}
        <Link href="/" className="flex items-center gap-3 group shrink-0">
          <div className="relative flex items-center" style={{ width: "128px", height: "33px" }}>
            <Image
              src="/finora-logo-transparent.png"
              alt="Finora by PayTrace"
              width={128}
              height={33}
              priority
              style={{ width: "128px", height: "33px", objectFit: "contain" }}
              className="select-none transition-transform duration-200 group-hover:scale-[1.02]"
            />
          </div>

          <div className="hidden lg:block pl-3 border-l border-slate-200/80">
            <p className="text-[11px] text-slate-500 font-medium leading-tight">
              Automated HDFC Expense Tracking
            </p>
          </div>
        </Link>

        {/* Sync Status Badge & Quick Actions */}
        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          {status?.connected ? (
            <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-50/90 border border-emerald-200 text-emerald-700 text-xs font-semibold shadow-2xs">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>Gmail Linked</span>
              <span className="text-slate-500 font-normal text-[11px]">({status.email})</span>
            </div>
          ) : status?.errorMessage === "FUNCTIONS_PENDING" ? (
            <div
              className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-50/90 border border-emerald-200 text-emerald-700 text-xs font-semibold shadow-2xs"
              title="Cloud Firestore live • Automated Gmail sync awaits Blaze upgrade"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              <span>Firestore Live</span>
              <span className="text-slate-500 font-normal text-[11px]">({status.totalTransactionsExtracted.toLocaleString()} txns)</span>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleConnectGmail}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-700 text-xs font-bold hover:bg-amber-500/20 transition-all shadow-2xs animate-pulse cursor-pointer"
              title="Click to reconnect your Gmail account"
            >
              <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
              <span>Reconnect Gmail</span>
              <ArrowUpRight className="w-3 h-3 opacity-70" />
            </button>
          )}

          {/* Quick Sync Button */}
          <button
            onClick={handleQuickSync}
            disabled={syncing}
            title="Trigger Instant Gmail Synchronisation"
            className="btn-secondary flex items-center justify-center w-8.5 h-8.5 sm:w-auto p-0 sm:px-3.5 sm:py-1.5 rounded-full text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#5228E0] ${syncing ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline sm:ml-1.5">Sync Now</span>
          </button>

          {/* Profile & Lock Screen Toggle */}
          <div className="flex items-center gap-1.5 pl-1.5 border-l border-slate-200/80">
            <button
              type="button"
              onClick={lock}
              title="Lock Screen with Face ID"
              className="flex items-center justify-center w-8.5 h-8.5 sm:w-auto p-0 sm:px-2.5 sm:py-1.5 rounded-full bg-white/80 hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold cursor-pointer transition-all active:scale-95 shadow-2xs"
            >
              <Lock className="w-3.5 h-3.5 text-[#6C3BFF]" />
              <span className="hidden sm:inline sm:ml-1.5">Lock</span>
            </button>

            {/* User Avatar */}
            <div
              className="w-8 h-8 rounded-full bg-gradient-to-tr from-[#6C3BFF] to-[#A78BFA] p-0.5 shadow-2xs cursor-pointer"
              title={`${user?.name || "Danush"} (${user?.role || "Owner"}) - Click to sign out`}
              onClick={logout}
            >
              <div className="w-full h-full rounded-full bg-white flex items-center justify-center overflow-hidden text-[10px] font-extrabold text-[#6C3BFF]">
                {user?.name ? user.name.slice(0, 2).toUpperCase() : "DA"}
              </div>
            </div>
          </div>
        </div>
      </div>
    </GlassSurface>
  );
}
