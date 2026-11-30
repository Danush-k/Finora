"use client";

import React from "react";
import { DebtLentRecord } from "@/types";
import { formatCurrency, cn } from "@/lib/utils";
import {
  ArrowUpRight,
  ArrowDownLeft,
  Calendar,
  ChevronRight,
  Layers,
  FileText,
} from "lucide-react";

interface CounterpartyGroupCardProps {
  counterpartyName: string;
  records: DebtLentRecord[];
  onClick: () => void;
}

export default function CounterpartyGroupCard({
  counterpartyName,
  records,
  onClick,
}: CounterpartyGroupCardProps) {
  const isLent = records[0]?.type === "LENT";

  const totalExpected = records.reduce(
    (sum, r) => sum + (r.totalExpectedAmount || r.principalAmount),
    0
  );
  const totalRepaid = records.reduce((sum, r) => sum + (r.totalRepaidAmount || 0), 0);
  const totalRemaining = records.reduce(
    (sum, r) =>
      sum +
      (r.remainingAmount !== undefined
        ? r.remainingAmount
        : (r.totalExpectedAmount || r.principalAmount) - (r.totalRepaidAmount || 0)),
    0
  );
  const totalPrincipal = records.reduce((sum, r) => sum + r.principalAmount, 0);
  const pct = totalExpected > 0 ? Math.min(100, Math.round((totalRepaid / totalExpected) * 100)) : 0;

  const settledCount = records.filter((r) => r.status === "SETTLED").length;
  const hasOverdue = records.some(
    (r) =>
      r.status !== "SETTLED" &&
      (r.status === "OVERDUE" || (r.dueDate && new Date(r.dueDate) < new Date()))
  );
  const allSettled = settledCount === records.length;
  const hasPartial = !allSettled && (totalRepaid > 0 || records.some((r) => r.status === "PARTIALLY_SETTLED"));

  const initials = counterpartyName
    .split(" ")
    .filter(Boolean)
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  // Earliest upcoming due date among non-settled records
  const upcomingDueDates = records
    .filter((r) => r.status !== "SETTLED" && r.dueDate)
    .map((r) => new Date(r.dueDate!).getTime())
    .filter((t) => !isNaN(t))
    .sort((a, b) => a - b);

  const nextDueFormatted =
    upcomingDueDates.length > 0
      ? new Date(upcomingDueDates[0]).toLocaleDateString("en-IN", {
          day: "numeric",
          month: "short",
          year: "numeric",
        })
      : null;

  // Preview up to 2 meaningful notes/descriptions
  const previewItems = records.slice(0, 2);
  const remainingPreviewCount = Math.max(0, records.length - 2);

  return (
    <div
      onClick={onClick}
      className="p-3.5 sm:p-5 rounded-2xl sm:rounded-3xl liquid-glass border border-slate-200/90 shadow-xs hover:border-[#6C3BFF]/45 hover:shadow-lg hover:shadow-[#6C3BFF]/8 hover:-translate-y-0.5 transition-all duration-200 cursor-pointer flex flex-col justify-between space-y-3 group select-none"
    >
      <div>
        {/* 1. Header: Avatar, Counterparty Name & Group Count */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={cn(
                "w-10 h-10 rounded-2xl flex items-center justify-center font-bold text-xs shadow-2xs border shrink-0",
                isLent
                  ? "bg-emerald-500/10 text-emerald-700 border-emerald-500/20"
                  : "bg-indigo-500/10 text-[#5228E0] border-indigo-500/20"
              )}
            >
              {initials}
            </div>

            <div className="min-w-0">
              <h4 className="text-sm font-extrabold text-slate-900 tracking-tight group-hover:text-[#6C3BFF] transition-colors truncate">
                {counterpartyName}
              </h4>
              <p className="text-[11px] text-slate-500 font-medium flex items-center gap-1">
                <Layers className="w-3 h-3 text-[#6C3BFF]" />
                <span>
                  {records.length} {isLent ? "lent records" : "debt records"} grouped
                </span>
              </p>
            </div>
          </div>

          {/* Badges */}
          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className={cn(
                "inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border",
                isLent
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-indigo-50 text-[#5228E0] border-indigo-200"
              )}
            >
              {isLent ? (
                <ArrowUpRight className="w-3 h-3 text-emerald-600" />
              ) : (
                <ArrowDownLeft className="w-3 h-3 text-[#6C3BFF]" />
              )}
              <span>{records.length}</span>
            </span>

            <span
              className={cn(
                "inline-flex items-center gap-1.5 text-[10px] font-bold px-2 py-0.5 rounded-full border",
                allSettled
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : hasOverdue
                  ? "bg-rose-50 text-rose-700 border-rose-200"
                  : hasPartial
                  ? "bg-indigo-50 text-indigo-700 border-indigo-200"
                  : "bg-slate-100 text-slate-600 border-slate-200"
              )}
            >
              <span
                className={cn(
                  "w-1.5 h-1.5 rounded-full",
                  allSettled
                    ? "bg-emerald-500"
                    : hasOverdue
                    ? "bg-rose-500 animate-pulse"
                    : hasPartial
                    ? "bg-indigo-500"
                    : "bg-slate-400"
                )}
              />
              <span>
                {allSettled ? "Settled" : hasOverdue ? "Overdue" : hasPartial ? "Partial" : "Active"}
              </span>
            </span>
          </div>
        </div>

        {/* 2. Hero Combined Balance */}
        <div className="mt-3 pt-3 border-t border-slate-100 flex items-baseline justify-between gap-3">
          <div>
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
              {isLent ? "Total to Collect" : "Total to Pay"}
            </span>
            <div className="flex items-baseline gap-2 mt-0.5">
              <span
                className={cn(
                  "text-xl sm:text-2xl font-extrabold tabular-nums tracking-tight",
                  totalRemaining <= 0
                    ? "text-slate-400"
                    : hasOverdue
                    ? "text-rose-600"
                    : isLent
                    ? "text-emerald-700"
                    : "text-slate-900"
                )}
              >
                {formatCurrency(totalRemaining)}
              </span>
            </div>
          </div>

          <div className="text-right">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
              {isLent ? "Total Lent" : "Total Borrowed"}
            </span>
            <span className="text-xs font-extrabold text-slate-700 tabular-nums">
              {formatCurrency(totalPrincipal)}
            </span>
          </div>
        </div>

        {/* 3. Compact Breakdown Preview */}
        <div className="mt-2.5 space-y-1.5">
          {previewItems.map((item) => {
            const itemRem =
              item.remainingAmount !== undefined
                ? item.remainingAmount
                : (item.totalExpectedAmount || item.principalAmount) - (item.totalRepaidAmount || 0);
            const label =
              item.description && item.description !== item.linkedTransactionDescription
                ? item.description
                : item.description || (isLent ? "Money Lent" : "Personal Debt");
            return (
              <div
                key={item.id}
                className={cn(
                  "flex items-center justify-between gap-2 text-[11px] px-2.5 py-1.5 rounded-xl border",
                  isLent
                    ? "bg-emerald-50/50 border-emerald-100 text-slate-800"
                    : "bg-indigo-50/60 border-indigo-100 text-slate-800"
                )}
              >
                <span className="flex items-center gap-1.5 truncate font-semibold">
                  <FileText
                    className={cn(
                      "w-3 h-3 shrink-0",
                      isLent ? "text-emerald-600" : "text-[#6C3BFF]"
                    )}
                  />
                  <span className="truncate">{label}</span>
                </span>
                <span className="font-extrabold tabular-nums shrink-0 text-slate-900">
                  {formatCurrency(itemRem)}
                </span>
              </div>
            );
          })}
          {remainingPreviewCount > 0 && (
            <p className="text-[10px] font-semibold text-slate-400 pl-1">
              +{remainingPreviewCount} more {remainingPreviewCount === 1 ? "entry" : "entries"} inside
            </p>
          )}
        </div>
      </div>

      {/* 4. Progress Bar & Footer */}
      <div className="space-y-1.5 pt-2.5 border-t border-slate-100">
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-semibold text-slate-500">
            {settledCount} of {records.length} entries settled
          </span>
          <span className="font-bold text-slate-700 tabular-nums">{pct}%</span>
        </div>

        <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
          <div
            className={cn(
              "h-full rounded-full transition-all duration-300",
              pct === 100
                ? "bg-emerald-500"
                : isLent
                ? "bg-emerald-500"
                : "bg-[#6C3BFF]"
            )}
            style={{ width: `${pct}%` }}
          />
        </div>

        <div className="flex items-center justify-between pt-1 text-[11px]">
          <span className="flex items-center gap-1.5 text-slate-400 font-medium">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            <span className={hasOverdue ? "text-rose-600 font-bold" : "text-slate-500"}>
              {nextDueFormatted ? `Next due ${nextDueFormatted}` : "No due date"}
            </span>
          </span>

          <span className="inline-flex items-center gap-0.5 text-[#6C3BFF] font-bold text-xs group-hover:translate-x-0.5 transition-transform">
            <span>View {records.length}</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </span>
        </div>
      </div>
    </div>
  );
}
