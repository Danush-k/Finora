"use client";

import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { DebtLentRecord } from "@/types";
import { formatCurrency, cn } from "@/lib/utils";
import DebtLentCard from "./DebtLentCard";
import {
  X,
  Layers,
  ArrowUpRight,
  ArrowDownLeft,
  PlusCircle,
} from "lucide-react";

interface CounterpartyGroupModalProps {
  isOpen: boolean;
  counterpartyName: string;
  records: DebtLentRecord[];
  onClose: () => void;
  onSelectRecord: (record: DebtLentRecord) => void;
  onAddNewForCounterparty?: (counterpartyName: string) => void;
}

export default function CounterpartyGroupModal({
  isOpen,
  counterpartyName,
  records,
  onClose,
  onSelectRecord,
  onAddNewForCounterparty,
}: CounterpartyGroupModalProps) {
  const [mounted, setMounted] = useState(false);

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

  if (!mounted) return null;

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
  const pct = totalExpected > 0 ? Math.min(100, Math.round((totalRepaid / totalExpected) * 100)) : 0;

  const initials = counterpartyName
    .split(" ")
    .filter(Boolean)
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return createPortal(
    <AnimatePresence>
      {isOpen && records.length > 0 && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={onClose}
          className="fixed inset-0 z-[9990] bg-slate-950/18 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ type: "spring", stiffness: 360, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
            className="bg-white/95 backdrop-blur-2xl rounded-3xl shadow-2xl border border-slate-200/90 w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div className="px-5 sm:px-6 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 shrink-0 bg-white">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={cn(
                    "w-11 h-11 rounded-2xl flex items-center justify-center font-bold text-sm border shrink-0",
                    isLent
                      ? "bg-emerald-500/10 text-emerald-700 border-emerald-500/20"
                      : "bg-indigo-500/10 text-[#5228E0] border-indigo-500/20"
                  )}
                >
                  {initials}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight truncate">
                      {counterpartyName}
                    </h3>
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-0.5 rounded-full border",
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
                      <span>
                        {records.length} {isLent ? "Lent Entries" : "Debt Entries"}
                      </span>
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
                    <Layers className="w-3.5 h-3.5 text-[#6C3BFF]" />
                    <span>Grouped counterparty ledger • Click any card to view checklist & repay</span>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {onAddNewForCounterparty && (
                  <button
                    type="button"
                    onClick={() => onAddNewForCounterparty(counterpartyName)}
                    className="btn-primary px-3.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <PlusCircle className="w-3.5 h-3.5" />
                    <span>Add Entry</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Combined Summary Bar */}
            <div className="px-5 sm:px-6 py-3.5 bg-gradient-to-r from-indigo-50/60 via-white to-slate-50 border-b border-slate-100 flex flex-wrap items-center justify-between gap-4 shrink-0">
              <div className="flex items-center gap-6 flex-wrap">
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                    {isLent ? "Total Remaining to Collect" : "Total Remaining to Pay"}
                  </span>
                  <span
                    className={cn(
                      "text-xl font-black tabular-nums",
                      totalRemaining > 0
                        ? isLent
                          ? "text-emerald-700"
                          : "text-slate-900"
                        : "text-slate-400"
                    )}
                  >
                    {formatCurrency(totalRemaining)}
                  </span>
                </div>

                <div className="h-8 w-px bg-slate-200 hidden sm:block" />

                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                    {isLent ? "Total Expected" : "Total Borrowed"}
                  </span>
                  <span className="text-sm font-extrabold text-slate-700 tabular-nums">
                    {formatCurrency(totalExpected)}
                  </span>
                </div>

                <div className="h-8 w-px bg-slate-200 hidden sm:block" />

                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                    {isLent ? "Collected So Far" : "Paid So Far"}
                  </span>
                  <span className="text-sm font-extrabold text-emerald-600 tabular-nums">
                    {formatCurrency(totalRepaid)} ({pct}%)
                  </span>
                </div>
              </div>

              <div className="w-full sm:w-44">
                <div className="w-full h-2 bg-slate-200/80 rounded-full overflow-hidden">
                  <div
                    className={cn(
                      "h-full rounded-full transition-all duration-300",
                      isLent ? "bg-emerald-500" : "bg-[#6C3BFF]"
                    )}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Individual Cards Grid */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6 bg-[#F8F9FE]/60">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {records.map((rec, idx) => (
                  <motion.div
                    key={rec.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: idx * 0.04, duration: 0.2 }}
                  >
                    <DebtLentCard
                      record={rec}
                      onClick={() => onSelectRecord(rec)}
                    />
                  </motion.div>
                ))}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
