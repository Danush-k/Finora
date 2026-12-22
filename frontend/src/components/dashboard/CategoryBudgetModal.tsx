"use client";

import React, { useState, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { OverallBudgetInfo, BudgetSummaryResponse } from "@/types";
import { api } from "@/lib/api";
import { formatCurrency, cn } from "@/lib/utils";
import { getCategoryTheme } from "@/lib/category-theme";
import {
  X,
  Check,
  Wallet,
  Target,
  AlertTriangle,
  CheckCircle2,
  Lock,
  ChevronLeft,
  ChevronRight,
  Trash2,
  Pencil,
  Info,
  ArrowRight,
} from "lucide-react";

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const PRESET_OVERALL_BUDGETS = [15000, 25000, 50000, 75000];

interface CategoryBudgetModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUpdated?: () => void;
  year?: number;
  month?: number;
  monthName?: string;
  totalExpenses?: number;
}

interface LocalLimit {
  category: string;
  limitType: "RUPEES" | "PERCENTAGE";
  limitValue: string;
  hasLimit: boolean;
  currentSpend: number;
  inherited?: boolean;
}

export default function CategoryBudgetModal({
  isOpen,
  onClose,
  onUpdated,
  year: propYear,
  month: propMonth,
  totalExpenses = 0,
}: CategoryBudgetModalProps) {
  const [mounted, setMounted] = useState(false);

  const [activeYear, setActiveYear] = useState<number>(propYear || 2026);
  const [activeMonth, setActiveMonth] = useState<number>(propMonth || 12);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [overallBudgetInput, setOverallBudgetInput] = useState<string>("");
  const [overallBudget, setOverallBudget] = useState<OverallBudgetInfo | null>(null);
  const [limits, setLimits] = useState<LocalLimit[]>([]);
  const [isPastMonth, setIsPastMonth] = useState(false);
  const [applyToUpcoming, setApplyToUpcoming] = useState(true);

  const [categoryFilter, setCategoryFilter] = useState<"ALL" | "ACTIVE" | "INACTIVE">("ALL");
  const [editingTotal, setEditingTotal] = useState(false);
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (isOpen) {
      document.body.classList.add("modal-open");
      document.body.style.overflow = "hidden";
    } else {
      document.body.classList.remove("modal-open");
      document.body.style.overflow = "";
    }
    return () => {
      document.body.classList.remove("modal-open");
      document.body.style.overflow = "";
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      setEditingTotal(false);
      setExpandedCategory(null);
      if (propYear && propMonth) {
        setActiveYear(propYear);
        setActiveMonth(propMonth);
      } else {
        const d = new Date();
        setActiveYear(d.getFullYear());
        setActiveMonth(d.getMonth() + 1);
      }
    }
  }, [isOpen, propYear, propMonth]);

  const loadBudgetsForMonth = (y: number, m: number) => {
    setLoading(true);
    setError(null);
    setSuccessMsg(null);

    api
      .getBudgetSummary(y, m)
      .then((summary: BudgetSummaryResponse) => {
        const past =
          summary.overallBudget?.pastMonth ||
          (summary.categories.length > 0 && summary.categories[0].pastMonth);
        setIsPastMonth(!!past);

        if (summary.overallBudget && summary.overallBudget.hasLimit && summary.overallBudget.limitValue > 0) {
          setOverallBudgetInput(summary.overallBudget.limitValue.toString());
          setOverallBudget(summary.overallBudget);
        } else {
          setOverallBudgetInput("");
          setOverallBudget(summary.overallBudget || null);
        }

        const localList: LocalLimit[] = summary.categories.map((b) => ({
          category: b.category,
          limitType: (b.limitType as "RUPEES" | "PERCENTAGE") || "RUPEES",
          limitValue: b.hasLimit && b.limitValue ? b.limitValue.toString() : "",
          hasLimit: b.hasLimit,
          currentSpend: b.currentSpend || 0,
          inherited: !!b.inherited,
        }));
        // Sort active limits first, then by current spend descending
        localList.sort((a, b) => {
          if (a.hasLimit !== b.hasLimit) return a.hasLimit ? -1 : 1;
          return b.currentSpend - a.currentSpend;
        });
        setLimits(localList);
      })
      .catch((err) => {
        setError(err.message || "Failed to load budget limits");
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (!isOpen) return;
    loadBudgetsForMonth(activeYear, activeMonth);
  }, [isOpen, activeYear, activeMonth]);

  const totalAllocatedRupees = useMemo(() => {
    return limits.reduce((acc, item) => {
      if (item.limitType === "RUPEES" && item.limitValue.trim()) {
        return acc + (parseFloat(item.limitValue) || 0);
      }
      return acc;
    }, 0);
  }, [limits]);

  const totalSpentFromCategories = useMemo(() => {
    const sum = limits.reduce((acc, item) => acc + (item.currentSpend || 0), 0);
    return sum > 0 ? sum : overallBudget?.totalExpenses || totalExpenses || 0;
  }, [limits, overallBudget?.totalExpenses, totalExpenses]);

  const numOverall = parseFloat(overallBudgetInput) || 0;
  const isMismatch = numOverall > 0 && totalAllocatedRupees > numOverall;
  const mismatchAmount = totalAllocatedRupees - numOverall;
  const spentPercent = numOverall > 0 ? Math.min(100, Math.round((totalSpentFromCategories / numOverall) * 100)) : 0;
  const remainingBudget = numOverall - totalSpentFromCategories;

  if (!isOpen || !mounted) return null;

  const displayMonthName =
    activeMonth >= 1 && activeMonth <= 12
      ? `${MONTH_NAMES[activeMonth - 1]} ${activeYear}`
      : `${activeYear}-${activeMonth}`;

  const handlePrevMonth = () => {
    setExpandedCategory(null);
    if (activeMonth === 1) {
      setActiveYear((prev) => prev - 1);
      setActiveMonth(12);
    } else {
      setActiveMonth((prev) => prev - 1);
    }
  };

  const handleNextMonth = () => {
    setExpandedCategory(null);
    if (activeMonth === 12) {
      setActiveYear((prev) => prev + 1);
      setActiveMonth(1);
    } else {
      setActiveMonth((prev) => prev + 1);
    }
  };

  const handleJumpToCurrentMonth = () => {
    const d = new Date();
    setActiveYear(propYear || d.getFullYear());
    setActiveMonth(propMonth || d.getMonth() + 1);
  };

  const handleAutoAdjustOverall = () => {
    setOverallBudgetInput(totalAllocatedRupees.toString());
  };

  const handleLimitTypeChange = (category: string, type: "RUPEES" | "PERCENTAGE") => {
    if (isPastMonth) return;
    setLimits((prev) =>
      prev.map((item) => (item.category === category ? { ...item, limitType: type } : item))
    );
  };

  const handleLimitValueChange = (category: string, val: string) => {
    if (isPastMonth) return;
    setLimits((prev) =>
      prev.map((item) => {
        if (item.category !== category) return item;
        const hasVal = val.trim().length > 0 && parseFloat(val) > 0;
        return { ...item, limitValue: val, hasLimit: hasVal, inherited: false };
      })
    );
  };

  const handleRemoveLimit = (category: string) => {
    if (isPastMonth) return;
    setLimits((prev) =>
      prev.map((item) =>
        item.category === category ? { ...item, limitValue: "", hasLimit: false, inherited: false } : item
      )
    );
  };

  const handleSave = async () => {
    if (isPastMonth) return;

    if (numOverall > 0 && totalAllocatedRupees > numOverall) {
      setError(
        `Total budget (${formatCurrency(numOverall)}) cannot be less than category limits (${formatCurrency(
          totalAllocatedRupees
        )}).`
      );
      return;
    }

    try {
      setSaving(true);
      setError(null);

      await api.saveCategoryBudgetsBulk({
        year: activeYear,
        month: activeMonth,
        applyToUpcoming,
        overallLimit: numOverall,
        budgets: limits.map((l) => ({
          category: l.category,
          limitType: l.limitType,
          limitValue: l.hasLimit && l.limitValue ? parseFloat(l.limitValue) : 0,
        })),
      });

      setSuccessMsg(
        applyToUpcoming
          ? `Saved for ${displayMonthName} & upcoming months.`
          : `Saved for ${displayMonthName}.`
      );
      onUpdated?.();
      setTimeout(() => onClose(), 650);
    } catch (err: any) {
      setError(err.message || "Failed to save budget limits");
    } finally {
      setSaving(false);
    }
  };

  const activeCount = limits.filter((l) => l.hasLimit).length;
  const inactiveCount = limits.length - activeCount;

  const filteredLimits = limits.filter((l) => {
    if (categoryFilter === "ACTIVE") return l.hasLimit;
    if (categoryFilter === "INACTIVE") return !l.hasLimit;
    return true;
  });

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] bg-slate-950/18 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-5 pt-[calc(env(safe-area-inset-top)+16px)] animate-fadeIn"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[540px] max-h-[88dvh] rounded-t-[28px] sm:rounded-[28px] bg-white border border-slate-200/70 shadow-[0_24px_60px_-16px_rgba(15,23,42,0.22)] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile grab bar */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-0.5 shrink-0">
          <span className="w-9 h-1 rounded-full bg-slate-200/90" />
        </div>

        {/* Header */}
        <div className="px-5 pt-4 pb-3 flex items-start justify-between gap-3 shrink-0 bg-white">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-[#F2EEFF] text-[#6C3BFF] flex items-center justify-center shrink-0">
              <Wallet className="w-5 h-5" strokeWidth={2.2} />
            </div>
            <div className="min-w-0">
              <h3 className="text-[18px] font-extrabold text-slate-900 tracking-tight leading-tight truncate">
                Monthly Budget Limits
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                Set how much you want to spend this month
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 -mr-1 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
            title="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Subtle Month Switcher */}
        <div className="px-5 pb-3 flex items-center justify-between gap-2 shrink-0">
          <div className="inline-flex items-center gap-1 rounded-full bg-slate-100/80 px-1.5 py-1">
            <button
              type="button"
              onClick={handlePrevMonth}
              className="p-1 rounded-full hover:bg-white text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
              title="Previous month"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="text-xs font-bold text-slate-700 px-2 min-w-[104px] text-center select-none">
              {displayMonthName}
            </span>
            <button
              type="button"
              onClick={handleNextMonth}
              className="p-1 rounded-full hover:bg-white text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
              title="Next month"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {totalAllocatedRupees > 0 && (
            <span className="text-[11px] font-medium text-slate-400 tabular-nums">
              Allocated {formatCurrency(totalAllocatedRupees)}
            </span>
          )}
        </div>

        {/* Alerts */}
        {isPastMonth && (
          <div className="mx-5 mb-2.5 px-3 py-2.5 rounded-2xl bg-amber-50 border border-amber-200/80 text-amber-900 text-xs flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span className="truncate font-medium">Past month is read-only.</span>
            </div>
            <button
              type="button"
              onClick={handleJumpToCurrentMonth}
              className="text-[11px] font-bold text-[#6C3BFF] hover:underline flex items-center gap-0.5 cursor-pointer shrink-0"
            >
              Current <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        )}

        {error && (
          <div className="mx-5 mb-2.5 px-3 py-2.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium flex items-center gap-2 shrink-0">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-500" />
            <span className="break-words">{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="mx-5 mb-2.5 px-3 py-2.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2 shrink-0">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-500" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* Scrollable Content */}
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-5 pb-4 space-y-4 overscroll-contain">
          {/* HERO CARD: Total Monthly Budget */}
          <div className="rounded-[22px] bg-[#F3EFFF] border border-[#E4DBFF] p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-white text-[#6C3BFF] flex items-center justify-center shadow-2xs shrink-0">
                  <Target className="w-5 h-5" strokeWidth={2.2} />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-slate-500 leading-tight">
                    Total Monthly Budget
                  </p>
                  <p className="text-[22px] sm:text-[24px] font-black text-slate-900 tracking-tight tabular-nums leading-tight mt-0.5 truncate">
                    {numOverall > 0 ? formatCurrency(numOverall) : "Not set"}
                    {numOverall > 0 && (
                      <span className="text-xs font-medium text-slate-500 ml-1">/ month</span>
                    )}
                  </p>
                </div>
              </div>

              {!isPastMonth && (
                <button
                  type="button"
                  onClick={() => setEditingTotal((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white hover:bg-purple-50 text-slate-800 text-xs font-bold shadow-2xs border border-purple-100 transition-colors cursor-pointer shrink-0"
                >
                  {editingTotal ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#6C3BFF]" />
                      <span>Done</span>
                    </>
                  ) : (
                    <>
                      <Pencil className="w-3 h-3 text-slate-600" />
                      <span>{numOverall > 0 ? "Edit Total" : "Set Total"}</span>
                    </>
                  )}
                </button>
              )}
            </div>

            {/* Inline Editor for Total Budget */}
            {editingTotal && !isPastMonth && (
              <div className="pt-2 border-t border-purple-200/60 space-y-2.5">
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-sm">
                    ₹
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="500"
                    autoFocus
                    placeholder="e.g. 25000"
                    value={overallBudgetInput}
                    onChange={(e) => setOverallBudgetInput(e.target.value)}
                    className="w-full h-10 pl-8 pr-9 rounded-xl bg-white border border-purple-200 text-sm font-extrabold text-slate-900 tabular-nums focus:outline-none focus:border-[#6C3BFF] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  />
                  {overallBudgetInput && (
                    <button
                      type="button"
                      onClick={() => setOverallBudgetInput("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {PRESET_OVERALL_BUDGETS.map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => setOverallBudgetInput(amt.toString())}
                      className={cn(
                        "px-2.5 py-1 rounded-full text-[11px] font-bold transition-colors cursor-pointer",
                        numOverall === amt
                          ? "bg-[#6C3BFF] text-white"
                          : "bg-white/90 text-slate-700 hover:bg-white border border-purple-100"
                      )}
                    >
                      ₹{(amt / 1000).toLocaleString()}k
                    </button>
                  ))}
                  {totalAllocatedRupees > 0 && numOverall !== totalAllocatedRupees && (
                    <button
                      type="button"
                      onClick={handleAutoAdjustOverall}
                      className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#6C3BFF]/10 text-[#5228E0] hover:bg-[#6C3BFF]/20 cursor-pointer ml-auto"
                    >
                      Use {formatCurrency(totalAllocatedRupees)}
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Slim Spending Progress Bar */}
            {numOverall > 0 && (
              <div className="space-y-1.5">
                <div className="w-full h-2 rounded-full bg-white/90 overflow-hidden">
                  <div
                    className={cn(
                      "h-full rounded-full transition-all duration-300",
                      remainingBudget < 0 ? "bg-rose-500" : "bg-[#6C3BFF]"
                    )}
                    style={{ width: `${spentPercent}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] font-semibold tabular-nums">
                  <span className="text-slate-700">{formatCurrency(totalSpentFromCategories)} spent</span>
                  <span className={remainingBudget < 0 ? "text-rose-600 font-bold" : "text-slate-700"}>
                    {remainingBudget < 0
                      ? `${formatCurrency(Math.abs(remainingBudget))} over`
                      : `${formatCurrency(remainingBudget)} remaining`}
                  </span>
                </div>
              </div>
            )}

            {isMismatch && (
              <div className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200/80 text-rose-800 text-[11px] flex items-center justify-between gap-2">
                <span>
                  Category caps exceed total by <strong>{formatCurrency(mismatchAmount)}</strong>.
                </span>
                <button
                  type="button"
                  onClick={handleAutoAdjustOverall}
                  className="px-2 py-0.5 rounded-lg bg-rose-600 text-white font-bold cursor-pointer shrink-0"
                >
                  Fix
                </button>
              </div>
            )}
          </div>

          {/* Segmented Filter Tabs: All | Active | Inactive */}
          <div className="inline-flex items-center p-1 rounded-full bg-slate-100/90 text-xs gap-0.5">
            {(
              [
                { id: "ALL", label: `All (${limits.length})` },
                { id: "ACTIVE", label: `Active (${activeCount})` },
                { id: "INACTIVE", label: `Inactive (${inactiveCount})` },
              ] as const
            ).map((tab) => {
              const isActive = categoryFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCategoryFilter(tab.id)}
                  className={cn(
                    "px-3.5 py-1.5 rounded-full font-bold transition-all cursor-pointer",
                    isActive
                      ? "bg-white text-[#6C3BFF] shadow-2xs"
                      : "text-slate-500 hover:text-slate-800"
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Category Rows (Clean reference layout + Finora category icons) */}
          <div className="space-y-2">
            {loading ? (
              <div className="py-10 flex flex-col items-center justify-center gap-2 text-xs text-slate-400">
                <div className="w-6 h-6 border-2 border-[#6C3BFF] border-t-transparent rounded-full animate-spin" />
                <span>Loading budgets...</span>
              </div>
            ) : filteredLimits.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400 bg-slate-50/70 rounded-2xl border border-dashed border-slate-200">
                {categoryFilter === "ACTIVE"
                  ? "No active category limits yet."
                  : "Every category has a limit set."}
              </div>
            ) : (
              filteredLimits.map((item) => {
                const theme = getCategoryTheme(item.category);
                const CategoryIcon = theme.icon;
                const isExpanded = expandedCategory === item.category;

                const numVal = parseFloat(item.limitValue) || 0;
                const computedLimit =
                  item.limitType === "PERCENTAGE"
                    ? numOverall > 0
                      ? Math.round((numOverall * numVal) / 100)
                      : totalSpentFromCategories > 0
                      ? Math.round((totalSpentFromCategories * numVal) / 100)
                      : 0
                    : numVal;

                const pctUsed =
                  computedLimit > 0
                    ? Math.min(100, Math.round((item.currentSpend / computedLimit) * 100))
                    : 0;
                const isOver = item.hasLimit && computedLimit > 0 && item.currentSpend > computedLimit;
                const isWarning = item.hasLimit && !isOver && pctUsed >= 80;

                const barColor = isOver
                  ? "#F43F5E"
                  : isWarning
                  ? "#F59E0B"
                  : theme.hexColor || "#6C3BFF";

                return (
                  <div
                    key={item.category}
                    className={cn(
                      "rounded-2xl border transition-all overflow-hidden bg-white",
                      isExpanded
                        ? "border-purple-200 shadow-xs"
                        : "border-slate-100 hover:border-slate-200"
                    )}
                  >
                    {/* Main Minimal Row */}
                    <button
                      type="button"
                      onClick={() => {
                        if (isPastMonth) return;
                        setExpandedCategory(isExpanded ? null : item.category);
                      }}
                      className={cn(
                        "w-full px-3.5 py-3 flex items-center gap-3 text-left transition-colors",
                        isPastMonth ? "cursor-default" : "cursor-pointer hover:bg-slate-50/60"
                      )}
                    >
                      {/* Finora Category Logo */}
                      <div
                        className={cn(
                          "w-10 h-10 rounded-xl flex items-center justify-center shrink-0",
                          theme.bgLight,
                          theme.iconClass
                        )}
                      >
                        <CategoryIcon className="w-[18px] h-[18px]" strokeWidth={2.1} />
                      </div>

                      {/* Name + Spent + Slim Progress Bar */}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[14px] font-bold text-slate-900 truncate">
                            {item.category}
                          </span>
                          {item.inherited && item.hasLimit && (
                            <span
                              className="w-1.5 h-1.5 rounded-full bg-[#6C3BFF]/60 shrink-0"
                              title="Inherited from previous month"
                            />
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 truncate tabular-nums">
                          Spent: {formatCurrency(item.currentSpend)}
                          {item.hasLimit && computedLimit > 0 ? ` · ${pctUsed}% of budget` : " · No limit"}
                        </p>
                        <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${item.hasLimit && computedLimit > 0 ? Math.max(item.currentSpend > 0 ? 4 : 0, pctUsed) : 0}%`,
                              backgroundColor: barColor,
                            }}
                          />
                        </div>
                      </div>

                      {/* Right Pill Value + Chevron */}
                      <div className="flex items-center gap-1.5 shrink-0">
                        <div
                          className={cn(
                            "px-2.5 py-1.5 rounded-xl border text-center min-w-[82px]",
                            item.hasLimit
                              ? isOver
                                ? "bg-rose-50/70 border-rose-200/80"
                                : "bg-slate-50/80 border-slate-200/80"
                              : "bg-slate-50/50 border-dashed border-slate-200"
                          )}
                        >
                          {item.hasLimit && numVal > 0 ? (
                            <>
                              <p
                                className={cn(
                                  "text-[12.5px] font-extrabold leading-tight tabular-nums whitespace-nowrap",
                                  isOver ? "text-rose-600" : "text-slate-900"
                                )}
                              >
                                {item.limitType === "PERCENTAGE"
                                  ? `${numVal}%`
                                  : `₹ ${numVal.toLocaleString("en-IN")}`}
                              </p>
                              <p className="text-[9.5px] font-medium text-slate-400 leading-tight mt-0.5">
                                {item.limitType === "PERCENTAGE" ? "of budget" : "/ month"}
                              </p>
                            </>
                          ) : (
                            <p className="text-[11px] font-semibold text-slate-400 whitespace-nowrap py-0.5">
                              Set limit
                            </p>
                          )}
                        </div>
                        {!isPastMonth && (
                          <ChevronRight
                            className={cn(
                              "w-4 h-4 text-slate-300 transition-transform",
                              isExpanded && "rotate-90 text-[#6C3BFF]"
                            )}
                          />
                        )}
                      </div>
                    </button>

                    {/* Clean Inline Limit Editor */}
                    {isExpanded && !isPastMonth && (
                      <div className="px-3.5 pb-3.5 pt-2.5 border-t border-slate-100 bg-slate-50/60 flex items-center gap-2 flex-wrap sm:flex-nowrap">
                        <div className="flex items-center p-0.5 rounded-xl bg-white border border-slate-200 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleLimitTypeChange(item.category, "RUPEES")}
                            className={cn(
                              "px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer",
                              item.limitType === "RUPEES"
                                ? "bg-[#F2EEFF] text-[#6C3BFF]"
                                : "text-slate-500 hover:text-slate-800"
                            )}
                          >
                            ₹ Max
                          </button>
                          <button
                            type="button"
                            onClick={() => handleLimitTypeChange(item.category, "PERCENTAGE")}
                            className={cn(
                              "px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer",
                              item.limitType === "PERCENTAGE"
                                ? "bg-[#F2EEFF] text-[#6C3BFF]"
                                : "text-slate-500 hover:text-slate-800"
                            )}
                          >
                            % Cap
                          </button>
                        </div>

                        <div className="relative flex-1 min-w-[110px]">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-xs">
                            {item.limitType === "PERCENTAGE" ? "%" : "₹"}
                          </span>
                          <input
                            type="number"
                            inputMode="decimal"
                            autoFocus
                            step={item.limitType === "PERCENTAGE" ? "1" : "100"}
                            min="0"
                            max={item.limitType === "PERCENTAGE" ? "100" : undefined}
                            placeholder={item.limitType === "PERCENTAGE" ? "e.g. 15" : "e.g. 3000"}
                            value={item.limitValue}
                            onChange={(e) => handleLimitValueChange(item.category, e.target.value)}
                            className="w-full h-9 pl-7 pr-3 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-900 tabular-nums focus:outline-none focus:border-[#6C3BFF] [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                        </div>

                        {item.hasLimit && (
                          <button
                            type="button"
                            onClick={() => handleRemoveLimit(item.category)}
                            title="Remove limit"
                            className="h-9 w-9 rounded-xl flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-slate-200 bg-white transition-colors cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setExpandedCategory(null)}
                          className="h-9 px-3 rounded-xl text-[11px] font-bold bg-[#6C3BFF] text-white cursor-pointer shrink-0"
                        >
                          Done
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Calm Info Hint */}
          <div className="flex items-center gap-2 px-3 py-2.5 rounded-2xl bg-slate-50/90 border border-slate-100 text-[11px] text-slate-500">
            <Info className="w-3.5 h-3.5 text-[#6C3BFF] shrink-0" />
            <span>You can update any category limit anytime.</span>
          </div>
        </div>

        {/* Sticky Minimal Footer */}
        <div className="px-5 py-3.5 pb-[calc(env(safe-area-inset-bottom)+14px)] border-t border-slate-100 bg-white flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shrink-0">
          <label
            htmlFor="applyToUpcomingCheckbox"
            className={cn(
              "flex items-center gap-2.5 text-xs select-none",
              isPastMonth ? "text-slate-400 cursor-not-allowed" : "text-slate-700 cursor-pointer"
            )}
          >
            <input
              type="checkbox"
              id="applyToUpcomingCheckbox"
              disabled={isPastMonth}
              checked={applyToUpcoming}
              onChange={(e) => setApplyToUpcoming(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 accent-[#6C3BFF] cursor-pointer disabled:cursor-not-allowed"
            />
            <span>
              <span className="font-bold text-slate-800 block leading-tight">
                Apply to upcoming months as well
              </span>
              <span className="text-[10.5px] text-slate-400 block leading-tight mt-0.5">
                {applyToUpcoming
                  ? "Limits will cascade to future months"
                  : `Applies only to ${displayMonthName}`}
              </span>
            </span>
          </label>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <button
              type="button"
              onClick={onClose}
              className="btn-secondary px-4 h-10 rounded-2xl text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving || isPastMonth || isMismatch}
              className="btn-primary flex-1 sm:flex-initial px-5 h-10 rounded-2xl text-xs font-semibold text-white cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
            >
              {saving ? "Saving..." : isPastMonth ? "Locked" : "Save Limits"}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
