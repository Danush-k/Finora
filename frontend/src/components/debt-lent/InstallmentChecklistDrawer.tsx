"use client";

import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { api } from "@/lib/api";
import { DebtLentRecord, RepaymentInstallment, Transaction } from "@/types";
import { formatCurrency } from "@/lib/utils";
import {
  X,
  Calendar,
  Link2,
  Coins,
  Check,
  Search,
  Trash2,
  ExternalLink,
  Pencil,
  CheckCircle,
  AlertTriangle,
  CreditCard,
} from "lucide-react";

interface InstallmentChecklistDrawerProps {
  record: DebtLentRecord | null;
  onClose: () => void;
  onRecordUpdated: (updated: DebtLentRecord) => void;
  onDeleteRecord: (id: string) => void;
}

interface MappingSession {
  installment?: RepaymentInstallment;
  targetAmount: number;
  title: string;
}

export default function InstallmentChecklistDrawer({
  record,
  onClose,
  onRecordUpdated,
  onDeleteRecord,
}: InstallmentChecklistDrawerProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (record) {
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
  }, [record]);

  const [mappingSession, setMappingSession] = useState<MappingSession | null>(null);
  const [txnSearch, setTxnSearch] = useState("");
  const [candidates, setCandidates] = useState<Transaction[]>([]);
  const [loadingCandidates, setLoadingCandidates] = useState(false);
  const [selectedTxn, setSelectedTxn] = useState<Transaction | null>(null);

  const [appliedAmount, setAppliedAmount] = useState("");
  const [repaymentNotes, setRepaymentNotes] = useState("");
  const [autoCreateRemainingStep, setAutoCreateRemainingStep] = useState(true);
  const [remainingDueDate, setRemainingDueDate] = useState("");
  const [busy, setBusy] = useState(false);

  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");
  const [savingNote, setSavingNote] = useState(false);

  useEffect(() => {
    setEditingNote(false);
    setNoteDraft(record?.description || "");
  }, [record?.id, record?.description]);

  useEffect(() => {
    if (!mappingSession) return;
    const fetchCandidates = async () => {
      try {
        setLoadingCandidates(true);
        const res = await api.getDebtLentCandidates(txnSearch.trim() || undefined, 20);
        setCandidates(res);
      } catch (e) {
        console.error("Failed to load candidate transactions", e);
      } finally {
        setLoadingCandidates(false);
      }
    };
    const debounce = setTimeout(fetchCandidates, 250);
    return () => clearTimeout(debounce);
  }, [mappingSession, txnSearch]);

  if (!record || !mounted) return null;

  const isLent = record.type === "LENT";
  const totalExpected = record.totalExpectedAmount || record.principalAmount;
  const repaid = record.totalRepaidAmount || 0;
  const remaining = record.remainingAmount !== undefined ? record.remainingAmount : Math.max(0, totalExpected - repaid);
  const pct = totalExpected > 0 ? Math.min(100, Math.round((repaid / totalExpected) * 100)) : 0;
  const installments = record.installments || [];
  const clearedCount = installments.filter((i) => i.settled).length;

  const handleSaveNote = async () => {
    try {
      setSavingNote(true);
      const updated = await api.updateDebtLentRecord(record.id, {
        type: record.type,
        counterpartyName: record.counterpartyName,
        counterpartyPhone: record.counterpartyPhone,
        principalAmount: record.principalAmount,
        description: noteDraft.trim() || undefined,
        startDate: record.startDate,
        dueDate: record.dueDate,
        linkedTransactionId: record.linkedTransactionId,
        linkedTransactionDescription: record.linkedTransactionDescription,
        linkedTransactionAmount: record.linkedTransactionAmount,
        amountDifferenceReason: record.amountDifferenceReason,
        linkedTransactionIds: record.linkedTransactionIds,
        hasInterest: record.hasInterest,
        interestRate: record.interestRate,
        interestPeriodType: record.interestPeriodType,
        tenureMonths: record.tenureMonths,
        installments: record.installments,
      });
      onRecordUpdated(updated);
      setEditingNote(false);
    } catch (e) {
      console.error("Failed to save note", e);
    } finally {
      setSavingNote(false);
    }
  };

  const handleToggle = async (inst: RepaymentInstallment) => {
    try {
      setBusy(true);
      const nextSettled = !inst.settled;
      const updated = await api.toggleInstallment(record.id, inst.id, {
        settled: nextSettled,
        settledAmount: nextSettled ? inst.amount : 0,
        settledDate: nextSettled ? new Date().toISOString() : undefined,
      });
      onRecordUpdated(updated);
    } catch (e) {
      console.error("Failed to toggle installment", e);
    } finally {
      setBusy(false);
    }
  };

  const openMapping = (targetAmount: number, title: string, installment?: RepaymentInstallment) => {
    setMappingSession({ installment, targetAmount, title });
    setSelectedTxn(null);
    setAppliedAmount(targetAmount > 0 ? targetAmount.toString() : "");
    setTxnSearch(targetAmount > 0 ? targetAmount.toString() : "");
    setRepaymentNotes("");
    setAutoCreateRemainingStep(Boolean(installment));
    const nextMo = new Date();
    nextMo.setMonth(nextMo.getMonth() + 1);
    setRemainingDueDate(nextMo.toISOString().split("T")[0]);
  };

  const handleConfirmMapping = async () => {
    if (!mappingSession) return;
    const appliedNum = parseFloat(appliedAmount) || (selectedTxn ? selectedTxn.amount : 0);
    if (appliedNum <= 0) return;

    try {
      setBusy(true);
      const targetNum = mappingSession.targetAmount;
      const remainingAfter = Math.max(0, targetNum - appliedNum);
      const txnDesc = selectedTxn
        ? `${selectedTxn.bank || "Bank"} - ${selectedTxn.merchant || selectedTxn.description} (${formatCurrency(appliedNum)})`
        : undefined;

      let updatedRecord: DebtLentRecord;
      if (mappingSession.installment) {
        updatedRecord = await api.toggleInstallment(record.id, mappingSession.installment.id, {
          settled: true,
          settledAmount: appliedNum,
          settledDate: selectedTxn?.transactionDate || new Date().toISOString(),
          linkedTransactionId: selectedTxn?.id,
          linkedTransactionDescription: txnDesc,
          notes: repaymentNotes.trim() || undefined,
        });
        if (appliedNum < targetNum && autoCreateRemainingStep && remainingAfter > 0) {
          updatedRecord = await api.addInstallment(record.id, {
            id: "",
            title: `Remaining: ${mappingSession.installment.title}`,
            amount: remainingAfter,
            dueDate: remainingDueDate ? new Date(remainingDueDate).toISOString() : new Date().toISOString(),
            settled: false,
            settledAmount: 0,
          });
        }
      } else {
        updatedRecord = await api.recordQuickRepayment(
          record.id,
          appliedNum,
          selectedTxn?.id,
          txnDesc,
          repaymentNotes.trim() || undefined
        );
      }

      onRecordUpdated(updatedRecord);
      setMappingSession(null);
      setSelectedTxn(null);
    } catch (e) {
      console.error("Failed to record repayment", e);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteInstallment = async (installmentId: string) => {
    try {
      setBusy(true);
      const updated = await api.deleteInstallment(record.id, installmentId);
      onRecordUpdated(updated);
    } catch (e) {
      console.error("Failed to delete installment step", e);
    } finally {
      setBusy(false);
    }
  };

  const activeTargetNum = mappingSession ? mappingSession.targetAmount : 0;
  const activeAppliedNum = parseFloat(appliedAmount) || (selectedTxn ? selectedTxn.amount : 0) || 0;
  const activeRemainingNum = Math.max(0, activeTargetNum - activeAppliedNum);

  const initials = record.counterpartyName
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const statusBadgeClass =
    record.status === "SETTLED"
      ? "bg-emerald-50 text-emerald-700"
      : record.status === "PARTIALLY_SETTLED"
      ? "bg-indigo-50 text-indigo-700"
      : record.status === "OVERDUE"
      ? "bg-rose-50 text-rose-700"
      : "bg-slate-100 text-slate-600";

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] bg-slate-950/30 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-6 pt-[calc(env(safe-area-inset-top)+16px)]"
      onClick={onClose}
    >
      <div
        className="relative bg-white rounded-t-[28px] sm:rounded-3xl shadow-2xl w-full max-w-2xl max-h-[88dvh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle on mobile */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
          <span className="w-10 h-1 rounded-full bg-slate-200" />
        </div>

        {/* Clean Single-Row Header */}
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between shrink-0 bg-white">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${
                isLent ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
              }`}
            >
              {initials || (isLent ? "L" : "D")}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-slate-900 truncate">
                  {record.counterpartyName}
                </h3>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${statusBadgeClass}`}>
                  {record.status === "PARTIALLY_SETTLED" ? "PARTIAL" : record.status}
                </span>
              </div>
              <p className="text-xs text-slate-500 truncate">
                {isLent ? "Money Lent" : "Money Borrowed"}
                {record.counterpartyPhone ? ` · ${record.counterpartyPhone}` : ""}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <a
              href={`/debt-lent/?recordId=${record.id}`}
              title="Open full tracker"
              className="p-2 rounded-full text-slate-400 hover:text-indigo-600 hover:bg-slate-100 transition-colors"
            >
              <ExternalLink className="w-4 h-4" />
            </a>
            <button
              onClick={() => {
                if (confirm(`Delete record for ${record.counterpartyName}?`)) {
                  onDeleteRecord(record.id);
                  onClose();
                }
              }}
              title="Delete record"
              className="p-2 rounded-full text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
            <button
              onClick={onClose}
              title="Close"
              className="p-2 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Content (min-h-0 guarantees top NEVER clips!) */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 pb-[calc(env(safe-area-inset-bottom)+24px)] space-y-6">
          {/* 1. Simple Hero Balance + Single Primary CTA */}
          <div className="space-y-4">
            <div className="flex items-end justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-slate-500">
                  {remaining === 0 ? "All settled" : isLent ? "To receive" : "To repay"}
                </p>
                <p
                  className={`text-3xl font-extrabold tracking-tight tabular-nums mt-0.5 ${
                    remaining === 0 ? "text-emerald-600" : isLent ? "text-emerald-700" : "text-slate-900"
                  }`}
                >
                  {formatCurrency(remaining)}
                </p>
              </div>
              <div className="text-right pb-1">
                <p className="text-xs font-semibold text-slate-700 tabular-nums">
                  {formatCurrency(repaid)} <span className="text-slate-400 font-normal">of {formatCurrency(totalExpected)}</span>
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {record.hasInterest && record.interestRate ? `${record.interestRate}% interest` : "No interest"}
                  {record.tenureMonths ? ` · ${record.tenureMonths} mo` : ""}
                  {pct > 0 ? ` · ${pct}% paid` : ""}
                </p>
              </div>
            </div>

            {/* Slim Progress Bar */}
            <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  pct === 100 ? "bg-emerald-500" : isLent ? "bg-emerald-500" : "bg-[#6C3BFF]"
                }`}
                style={{ width: `${pct}%` }}
              />
            </div>

            {/* ONE Clear Primary Button */}
            {remaining > 0 && (
              <button
                type="button"
                onClick={() => openMapping(remaining, "Repayment Settlement")}
                className="btn-primary w-full h-11 rounded-2xl text-sm font-semibold text-white inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <Coins className="w-4 h-4 text-white shrink-0" />
                <span>Record Repayment</span>
              </button>
            )}
          </div>

          {/* 2. Clean Flat Details List (no nested card clutter!) */}
          <div className="divide-y divide-slate-100 border-y border-slate-100 text-xs">
            {record.linkedTransactionDescription && (
              <div className="py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Link2 className="w-4 h-4 text-slate-400 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-[11px] text-slate-400">Linked payment</p>
                    <p className="font-medium text-slate-800 truncate">{record.linkedTransactionDescription}</p>
                  </div>
                </div>
                {record.linkedTransactionAmount !== undefined && (
                  <span className="font-semibold text-slate-900 tabular-nums shrink-0">
                    {formatCurrency(record.linkedTransactionAmount)}
                  </span>
                )}
              </div>
            )}

            {record.amountDifferenceReason && (
              <div className="py-3 flex items-center justify-between gap-3">
                <span className="text-slate-500">Adjustment</span>
                <span className="font-medium text-amber-700 text-right">{record.amountDifferenceReason}</span>
              </div>
            )}

            <div className="py-3">
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-[11px] text-slate-400">Note</span>
                {!editingNote && (
                  <button
                    type="button"
                    onClick={() => {
                      setNoteDraft(record.description || "");
                      setEditingNote(true);
                    }}
                    className="text-[11px] font-semibold text-[#6C3BFF] hover:text-[#5228E0] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Pencil className="w-3 h-3" />
                    <span>{record.description ? "Edit" : "Add"}</span>
                  </button>
                )}
              </div>

              {editingNote ? (
                <div className="space-y-2 mt-1.5">
                  <textarea
                    rows={2}
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    placeholder="Add a note..."
                    className="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-[#6C3BFF] resize-none"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingNote(false)}
                      className="px-3 py-1 rounded-lg text-[11px] font-medium text-slate-500 hover:bg-slate-100 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveNote}
                      disabled={savingNote}
                      className="btn-primary px-3 py-1 rounded-lg text-[11px] font-semibold text-white cursor-pointer disabled:opacity-50"
                    >
                      {savingNote ? "Saving..." : "Save"}
                    </button>
                  </div>
                </div>
              ) : (
                <p className={`text-xs ${record.description ? "text-slate-700" : "text-slate-400"}`}>
                  {record.description || "No note added."}
                </p>
              )}
            </div>
          </div>

          {/* 3. Simple Repayments List (zero redundant giant box/button!) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Repayments {installments.length > 0 ? `(${clearedCount}/${installments.length})` : ""}
              </h4>
            </div>

            {installments.length === 0 ? (
              <p className="text-xs text-slate-400 py-4 text-center">
                No repayments recorded yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 rounded-2xl border border-slate-100 overflow-hidden">
                {installments.map((inst) => {
                  const isOverdue = !inst.settled && inst.dueDate && new Date(inst.dueDate) < new Date();
                  return (
                    <div
                      key={inst.id}
                      className="px-3.5 py-3 flex items-center justify-between gap-3 bg-white hover:bg-slate-50/70 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <button
                          type="button"
                          onClick={() => handleToggle(inst)}
                          disabled={busy}
                          className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                            inst.settled
                              ? "bg-emerald-500 text-white"
                              : "border-2 border-slate-300 hover:border-[#6C3BFF] bg-white"
                          }`}
                        >
                          {inst.settled && <Check className="w-3 h-3 stroke-[3]" />}
                        </button>

                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`text-xs font-semibold truncate ${
                                inst.settled ? "line-through text-slate-400" : "text-slate-900"
                              }`}
                            >
                              {inst.title}
                            </span>
                            {isOverdue && (
                              <span className="text-[10px] font-bold text-rose-600 shrink-0">Overdue</span>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mt-0.5">
                            <Calendar className="w-3 h-3 shrink-0" />
                            <span>{inst.dueDate ? inst.dueDate.split("T")[0] : "Flexible"}</span>
                            {inst.settled && inst.settledDate && (
                              <span className="text-emerald-600">· Paid {inst.settledDate.split("T")[0]}</span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-xs font-bold tabular-nums ${
                            inst.settled ? "text-slate-400 line-through" : "text-slate-900"
                          }`}
                        >
                          {formatCurrency(inst.settled && inst.settledAmount ? inst.settledAmount : inst.amount)}
                        </span>

                        {!inst.settled && (
                          <button
                            type="button"
                            onClick={() => openMapping(inst.amount, inst.title, inst)}
                            className="text-[11px] font-semibold text-[#6C3BFF] hover:bg-indigo-50 px-2 py-1 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                          >
                            Link
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handleDeleteInstallment(inst.id)}
                          title="Delete"
                          className="p-1 text-slate-300 hover:text-rose-500 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Clean Repayment Entry / Bank Link Overlay */}
        {mappingSession && (
          <div className="absolute inset-0 z-50 bg-white flex flex-col">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between shrink-0">
              <div>
                <h4 className="text-sm font-bold text-slate-900">Record Repayment</h4>
                <p className="text-[11px] text-slate-500">Enter an amount or pick a matching bank transaction</p>
              </div>
              <button
                onClick={() => setMappingSession(null)}
                className="p-2 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 space-y-4">
              {/* Amount Input */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block">
                  Amount Paid
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-sm">₹</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    value={appliedAmount}
                    onChange={(e) => setAppliedAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full h-11 pl-8 pr-3 rounded-xl bg-slate-50 border border-slate-200 text-base font-bold text-slate-900 tabular-nums focus:outline-none focus:border-[#6C3BFF] focus:bg-white"
                  />
                </div>
                <p className="text-[11px] text-slate-400">
                  Target: {formatCurrency(activeTargetNum)} · Remaining after:{" "}
                  <strong className={activeRemainingNum === 0 ? "text-emerald-600" : "text-slate-700"}>
                    {formatCurrency(activeRemainingNum)}
                  </strong>
                </p>
              </div>

              {/* Optional Bank Transaction Link */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    Link Bank Transaction (optional)
                  </label>
                  {selectedTxn && (
                    <button
                      type="button"
                      onClick={() => setSelectedTxn(null)}
                      className="text-[11px] font-semibold text-rose-500 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Search amount, name, or bank..."
                    value={txnSearch}
                    onChange={(e) => setTxnSearch(e.target.value)}
                    className="w-full pl-8 pr-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-[#6C3BFF]"
                  />
                </div>

                <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {loadingCandidates ? (
                    <div className="p-4 text-center text-xs text-slate-400">Searching...</div>
                  ) : candidates.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-400">
                      No matching bank transactions — you can still confirm as cash/manual.
                    </div>
                  ) : (
                    candidates.map((t) => {
                      const isPicked = selectedTxn?.id === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            setSelectedTxn(t);
                            setAppliedAmount(t.amount.toString());
                          }}
                          className={`w-full text-left px-3 py-2.5 flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                            isPicked ? "bg-indigo-50" : "hover:bg-slate-50"
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 truncate">
                              {t.merchant || t.description}
                            </p>
                            <p className="text-[10px] text-slate-400">
                              {t.transactionDate?.split("T")[0]} · {t.bank || "Bank"} {t.accountNumber ? `••${t.accountNumber.slice(-4)}` : ""}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="font-bold text-slate-900 tabular-nums">{formatCurrency(t.amount)}</span>
                            {isPicked && <CheckCircle className="w-4 h-4 text-[#6C3BFF]" />}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Partial payment helper */}
              {mappingSession.installment && activeAppliedNum > 0 && activeAppliedNum < activeTargetNum && (
                <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200/70 space-y-2 text-xs">
                  <div className="flex items-center gap-1.5 text-amber-800 font-medium">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>{formatCurrency(activeRemainingNum)} will remain unpaid.</span>
                  </div>
                  <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoCreateRemainingStep}
                      onChange={(e) => setAutoCreateRemainingStep(e.target.checked)}
                      className="rounded accent-[#6C3BFF]"
                    />
                    <span>Create follow-up step for remaining</span>
                  </label>
                  {autoCreateRemainingStep && (
                    <input
                      type="date"
                      value={remainingDueDate}
                      onChange={(e) => setRemainingDueDate(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs text-slate-900"
                    />
                  )}
                </div>
              )}

              {/* Optional note */}
              <input
                type="text"
                placeholder="Note (optional, e.g. GPay from HDFC)"
                value={repaymentNotes}
                onChange={(e) => setRepaymentNotes(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-[#6C3BFF]"
              />

              {selectedTxn && (
                <p className="text-[11px] text-emerald-700 flex items-center gap-1.5">
                  <CreditCard className="w-3.5 h-3.5 shrink-0" />
                  <span>Linked to {selectedTxn.merchant || selectedTxn.bank} ({formatCurrency(selectedTxn.amount)})</span>
                </p>
              )}
            </div>

            <div className="px-5 py-3.5 pb-[calc(env(safe-area-inset-bottom)+14px)] border-t border-slate-100 flex items-center gap-2 shrink-0 bg-white">
              <button
                type="button"
                onClick={() => setMappingSession(null)}
                className="btn-secondary px-4 h-11 rounded-2xl text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy || activeAppliedNum <= 0}
                onClick={handleConfirmMapping}
                className="btn-primary flex-1 h-11 rounded-2xl text-white text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                {busy ? "Saving..." : `Confirm ${formatCurrency(activeAppliedNum)}`}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
