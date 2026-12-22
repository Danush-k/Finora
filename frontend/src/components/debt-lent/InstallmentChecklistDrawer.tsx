"use client";

import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { api } from "@/lib/api";
import { DebtLentRecord, RepaymentInstallment, Transaction } from "@/types";
import { formatCurrency } from "@/lib/utils";
import { navigateTo } from "@/lib/navigate";
import {
  X,
  Calendar,
  Link2,
  Coins,
  Check,
  Search,
  Trash2,
  ExternalLink,
  CheckCircle,
  AlertTriangle,
  CreditCard,
  Banknote,
  Landmark,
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
  const [paymentMode, setPaymentMode] = useState<"BANK" | "CASH">("BANK");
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
    if (!mappingSession || paymentMode !== "BANK") return;
    const fetchCandidates = async () => {
      try {
        setLoadingCandidates(true);
        const res = await api.getDebtLentCandidates(txnSearch.trim() || undefined, 25);
        // Defensive client-side filter for any IDs linked on the active record
        const localLinked = new Set<string>();
        if (record?.linkedTransactionId) localLinked.add(record.linkedTransactionId);
        (record?.linkedTransactionIds || []).forEach((id) => id && localLinked.add(id));
        (record?.installments || []).forEach((i) => i.linkedTransactionId && localLinked.add(i.linkedTransactionId));
        setCandidates(res.filter((t) => !localLinked.has(t.id)));
      } catch (e) {
        console.error("Failed to load candidate transactions", e);
      } finally {
        setLoadingCandidates(false);
      }
    };
    const debounce = setTimeout(fetchCandidates, 220);
    return () => clearTimeout(debounce);
  }, [mappingSession, paymentMode, txnSearch, record]);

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
    // Clicking an unchecked circle opens the repayment sheet so user records Bank vs Cash, amount & note
    if (!inst.settled) {
      openMapping(inst.amount, inst.title, inst);
      return;
    }
    // Clicking a checked circle unchecks it
    try {
      setBusy(true);
      const updated = await api.toggleInstallment(record.id, inst.id, {
        settled: false,
        settledAmount: 0,
      });
      onRecordUpdated(updated);
    } catch (e) {
      console.error("Failed to uncheck installment", e);
    } finally {
      setBusy(false);
    }
  };

  const openMapping = (targetAmount: number, title: string, installment?: RepaymentInstallment) => {
    setMappingSession({ installment, targetAmount, title });
    setPaymentMode("BANK");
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
    const appliedNum = parseFloat(appliedAmount) || (paymentMode === "BANK" && selectedTxn ? selectedTxn.amount : 0);
    if (appliedNum <= 0) return;

    try {
      setBusy(true);
      const targetNum = mappingSession.targetAmount;
      const remainingAfter = Math.max(0, targetNum - appliedNum);
      const isCash = paymentMode === "CASH";
      const txnDesc = isCash
        ? "Cash"
        : selectedTxn
        ? `${selectedTxn.bank || "Bank"} - ${selectedTxn.merchant || selectedTxn.description}`
        : undefined;
      const finalNote = repaymentNotes.trim() || (isCash ? "Paid in cash" : undefined);

      let updatedRecord: DebtLentRecord;
      if (mappingSession.installment) {
        updatedRecord = await api.toggleInstallment(record.id, mappingSession.installment.id, {
          settled: true,
          settledAmount: appliedNum,
          settledDate: !isCash && selectedTxn?.transactionDate ? selectedTxn.transactionDate : new Date().toISOString(),
          linkedTransactionId: isCash ? undefined : selectedTxn?.id,
          linkedTransactionDescription: txnDesc,
          notes: finalNote,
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
          isCash ? undefined : selectedTxn?.id,
          txnDesc,
          finalNote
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

  // Hide redundant auto-generated bank boilerplate in Note & duplicate amount in Linked payment
  const cleanNote =
    record.description && !/^(EXPENSE|INCOME|REFUND|TRANSFER) via /i.test(record.description.trim())
      ? record.description.trim()
      : "";
  const cleanLinkedDesc = record.linkedTransactionDescription
    ? record.linkedTransactionDescription.replace(/\s*\(₹[\d,]+(?:\.\d{1,2})?\)\s*$/, "").trim()
    : "";

  const statusMeta =
    record.status === "SETTLED"
      ? { label: "Settled", dot: "bg-emerald-500", text: "text-emerald-600" }
      : record.status === "PARTIALLY_SETTLED"
      ? { label: "Partial", dot: "bg-indigo-500", text: "text-indigo-600" }
      : record.status === "OVERDUE"
      ? { label: "Overdue", dot: "bg-rose-500", text: "text-rose-600" }
      : { label: "Active", dot: "bg-emerald-500", text: "text-slate-500" };

  const initials = record.counterpartyName
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] bg-slate-950/18 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-6 pt-[calc(env(safe-area-inset-top)+16px)]"
      onClick={onClose}
    >
      <div
        className="relative bg-white rounded-t-[28px] sm:rounded-3xl shadow-[0_24px_60px_-16px_rgba(15,23,42,0.22)] w-full max-w-md sm:max-w-lg max-h-[86dvh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle on mobile */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-0.5 shrink-0">
          <span className="w-9 h-1 rounded-full bg-slate-200/90" />
        </div>

        {/* Minimal Single-Row Header */}
        <div className="px-5 py-3.5 flex items-center justify-between shrink-0 bg-white">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${
                isLent ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
              }`}
            >
              {initials || (isLent ? "L" : "D")}
            </div>
            <div className="min-w-0">
              <h3 className="text-[16px] font-bold text-slate-900 truncate leading-tight">
                {record.counterpartyName}
              </h3>
              <p className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5 truncate">
                <span>{isLent ? "Lent" : "Borrowed"}</span>
                <span className="text-slate-300">·</span>
                <span className={`inline-flex items-center gap-1 font-medium ${statusMeta.text}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dot}`} />
                  {statusMeta.label}
                </span>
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
              title="Delete"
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

        {/* Scrollable Content */}
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-5 pt-2 pb-[calc(env(safe-area-inset-bottom)+24px)] space-y-5">
          {/* 1. Calm Hero Balance + One Action */}
          <div className="space-y-3.5">
            <div className="flex items-baseline justify-between gap-4">
              <div>
                <p className="text-[11px] font-medium text-slate-400">
                  {remaining === 0 ? "Settled" : isLent ? "To receive" : "To repay"}
                </p>
                <p
                  className={`text-[32px] font-extrabold tracking-tight tabular-nums leading-tight ${
                    remaining === 0 ? "text-emerald-600" : isLent ? "text-emerald-700" : "text-slate-900"
                  }`}
                >
                  {formatCurrency(remaining)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs font-semibold text-slate-700 tabular-nums">
                  {formatCurrency(repaid)} <span className="text-slate-400 font-normal">/ {formatCurrency(totalExpected)}</span>
                </p>
                {record.hasInterest && record.interestRate ? (
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {record.interestRate}%{record.tenureMonths ? ` · ${record.tenureMonths} mo` : ""}
                  </p>
                ) : null}
              </div>
            </div>

            {/* Minimal Progress Bar */}
            <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  pct === 100 ? "bg-emerald-500" : isLent ? "bg-emerald-500" : "bg-[#6C3BFF]"
                }`}
                style={{ width: `${pct}%` }}
              />
            </div>

            {remaining > 0 && (
              <button
                type="button"
                onClick={() => openMapping(remaining, "Repayment")}
                className="btn-primary w-full h-11 rounded-2xl text-sm font-semibold text-white inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <Coins className="w-4 h-4 text-white shrink-0" />
                <span>Record Repayment</span>
              </button>
            )}
          </div>

          {/* 2. Only Meaningful Details (subtle hairlines, zero right-edge clipping) */}
          <div className="divide-y divide-slate-100/90 border-t border-slate-100/90 text-xs min-w-0">
            {cleanLinkedDesc && (
              record.linkedTransactionId ? (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    navigateTo(`/transactions/?highlight=${encodeURIComponent(record.linkedTransactionId!)}`);
                  }}
                  title="View this transaction in ledger"
                  className="w-full py-3 flex items-center justify-between gap-3 min-w-0 text-left group cursor-pointer hover:bg-purple-50/50 -mx-1 px-1 rounded-xl transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <Link2 className="w-3.5 h-3.5 text-[#6C3BFF] shrink-0" />
                    <span className="font-semibold text-[#5228E0] group-hover:underline truncate">
                      {cleanLinkedDesc}
                    </span>
                    <ExternalLink className="w-3 h-3 text-[#6C3BFF]/70 shrink-0 group-hover:translate-x-0.5 transition-transform" />
                  </div>
                  {record.linkedTransactionAmount !== undefined && (
                    <span className="font-semibold text-slate-900 tabular-nums shrink-0 whitespace-nowrap">
                      {formatCurrency(record.linkedTransactionAmount)}
                    </span>
                  )}
                </button>
              ) : (
                <div className="py-3 flex items-center justify-between gap-3 min-w-0">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <Link2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="font-medium text-slate-700 truncate">{cleanLinkedDesc}</span>
                  </div>
                  {record.linkedTransactionAmount !== undefined && (
                    <span className="font-semibold text-slate-900 tabular-nums shrink-0 whitespace-nowrap">
                      {formatCurrency(record.linkedTransactionAmount)}
                    </span>
                  )}
                </div>
              )
            )}

            {record.amountDifferenceReason && (
              <div className="py-3 space-y-1.5 min-w-0">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                  Adjustment
                </span>
                <p className="text-xs font-medium text-amber-900 bg-amber-50/80 border border-amber-200/70 rounded-xl px-3 py-2 leading-relaxed break-words whitespace-normal">
                  {record.amountDifferenceReason}
                </p>
              </div>
            )}

            <div className="py-3 min-w-0">
              {editingNote ? (
                <div className="space-y-2">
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
                <div className="flex items-start justify-between gap-3 min-w-0">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                      Note
                    </span>
                    <p
                      className={`text-xs leading-relaxed break-words whitespace-normal ${
                        cleanNote ? "text-slate-700 font-medium" : "text-slate-400"
                      }`}
                    >
                      {cleanNote || "No note added"}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setNoteDraft(cleanNote);
                      setEditingNote(true);
                    }}
                    className="text-[11px] font-semibold text-[#6C3BFF] hover:text-[#5228E0] shrink-0 whitespace-nowrap pt-0.5 cursor-pointer"
                  >
                    {cleanNote ? "Edit" : "Add"}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* 3. Ultra-Minimal Repayment History */}
          {installments.length === 0 ? (
            <p className="text-[11px] text-slate-400 text-center pt-1">
              No repayments yet
            </p>
          ) : (
            <div className="space-y-2 min-w-0">
              <div className="flex items-center justify-between px-0.5">
                <h4 className="text-[11px] font-semibold text-slate-400">
                  Repayments · {clearedCount}/{installments.length}
                </h4>
              </div>
              <div className="divide-y divide-slate-100 rounded-2xl border border-slate-100 overflow-hidden">
                {installments.map((inst) => {
                  const isOverdue = !inst.settled && inst.dueDate && new Date(inst.dueDate) < new Date();
                  const isCash =
                    inst.settled &&
                    (inst.linkedTransactionDescription?.toLowerCase() === "cash" ||
                      (!inst.linkedTransactionId && /cash/i.test(inst.notes || "")));
                  const instLinkedLabel =
                    inst.linkedTransactionDescription && inst.linkedTransactionDescription.toLowerCase() !== "cash"
                      ? inst.linkedTransactionDescription.replace(/\s*\(₹[\d,]+(?:\.\d{1,2})?\)\s*$/, "").trim()
                      : "";
                  const instNote =
                    inst.notes && !(isCash && /^paid in cash$/i.test(inst.notes.trim()))
                      ? inst.notes.trim()
                      : "";

                  return (
                    <div
                      key={inst.id}
                      onClick={() => {
                        if (!inst.settled && !busy) {
                          openMapping(inst.amount, inst.title, inst);
                        }
                      }}
                      className={`px-3.5 py-3 flex items-start justify-between gap-2.5 bg-white transition-colors min-w-0 ${
                        !inst.settled
                          ? "cursor-pointer hover:bg-purple-50/40 active:bg-purple-50/70"
                          : "hover:bg-slate-50/70"
                      }`}
                    >
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggle(inst);
                          }}
                          disabled={busy}
                          title={inst.settled ? "Mark unpaid" : "Record repayment"}
                          className={`mt-0.5 w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                            inst.settled
                              ? "bg-emerald-500 text-white"
                              : "border-2 border-slate-300 hover:border-[#6C3BFF] bg-white"
                          }`}
                        >
                          {inst.settled && <Check className="w-3 h-3 stroke-[3]" />}
                        </button>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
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
                          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-slate-400 mt-0.5">
                            <Calendar className="w-3 h-3 shrink-0" />
                            <span>{inst.dueDate ? inst.dueDate.split("T")[0] : "Flexible"}</span>
                            {inst.settled && inst.settledDate && (
                              <span className="text-emerald-600 font-medium">
                                · Paid {inst.settledDate.split("T")[0]}
                              </span>
                            )}
                            {isCash && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/70 px-1.5 py-0.2 rounded-md">
                                <Banknote className="w-2.5 h-2.5" />
                                Cash
                              </span>
                            )}
                          </div>
                          {(instLinkedLabel || instNote) && (
                            <div className="text-[11px] text-slate-500 mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 leading-snug">
                              {instLinkedLabel && (
                                inst.linkedTransactionId ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onClose();
                                      navigateTo(`/transactions/?highlight=${encodeURIComponent(inst.linkedTransactionId!)}`);
                                    }}
                                    title="View linked bank transaction"
                                    className="inline-flex items-center gap-1 font-semibold text-[#5228E0] hover:underline cursor-pointer text-left break-words max-w-full"
                                  >
                                    <Link2 className="w-3 h-3 shrink-0" />
                                    <span className="truncate">{instLinkedLabel}</span>
                                    <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-75" />
                                  </button>
                                ) : (
                                  <span className="font-medium text-slate-600 break-words">{instLinkedLabel}</span>
                                )
                              )}
                              {instLinkedLabel && instNote && <span className="text-slate-300">·</span>}
                              {instNote && <span className="break-words">{instNote}</span>}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                        <span
                          className={`text-xs font-bold tabular-nums whitespace-nowrap ${
                            inst.settled ? "text-slate-400 line-through" : "text-slate-900"
                          }`}
                        >
                          {formatCurrency(inst.settled && inst.settledAmount ? inst.settledAmount : inst.amount)}
                        </span>

                        {!inst.settled && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openMapping(inst.amount, inst.title, inst);
                            }}
                            className="text-[11px] font-semibold text-[#6C3BFF] hover:bg-indigo-50 px-2 py-1 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                          >
                            Pay
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteInstallment(inst.id);
                          }}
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
            </div>
          )}
        </div>

        {/* Clean Repayment Entry / Bank Link / Cash Overlay */}
        {mappingSession && (
          <div className="absolute inset-0 z-50 bg-white flex flex-col">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between shrink-0">
              <div className="min-w-0">
                <h4 className="text-sm font-bold text-slate-900 truncate">Record Repayment</h4>
                <p className="text-[11px] text-slate-500 truncate">{mappingSession.title}</p>
              </div>
              <button
                onClick={() => setMappingSession(null)}
                className="p-2 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-5 py-4 space-y-4">
              {/* Payment Method Segmented Toggle: Bank Transfer | Cash */}
              <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-slate-100/90 border border-slate-200/70">
                <button
                  type="button"
                  onClick={() => {
                    setPaymentMode("BANK");
                  }}
                  className={`h-9 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    paymentMode === "BANK"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  <Landmark className="w-3.5 h-3.5" />
                  <span>Bank Transfer</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPaymentMode("CASH");
                    setSelectedTxn(null);
                  }}
                  className={`h-9 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    paymentMode === "CASH"
                      ? "bg-white text-emerald-700 shadow-xs"
                      : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  <Banknote className="w-3.5 h-3.5" />
                  <span>Cash</span>
                </button>
              </div>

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

              {/* Bank Transaction Link (only in Bank Transfer mode) */}
              {paymentMode === "BANK" ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                      Link Unlinked Bank Txn (optional)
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
                        No unlinked transactions found. You can still confirm or switch to Cash.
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
                                {t.transactionDate?.split("T")[0]} · {t.bank || "Bank"}{" "}
                                {t.accountNumber ? `••${t.accountNumber.slice(-4)}` : ""}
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
              ) : (
                <div className="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200/70 flex items-start gap-2.5">
                  <Banknote className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="text-xs text-emerald-900 leading-relaxed">
                    <p className="font-semibold">Recorded as Cash payment</p>
                    <p className="text-[11px] text-emerald-700/90 mt-0.5">
                      No bank alert linked. Marked with a Cash tag in repayment history.
                    </p>
                  </div>
                </div>
              )}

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
                placeholder={
                  paymentMode === "CASH"
                    ? "Note (optional, e.g. Handed over at college)"
                    : "Note (optional, e.g. GPay from HDFC)"
                }
                value={repaymentNotes}
                onChange={(e) => setRepaymentNotes(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-[#6C3BFF]"
              />

              {paymentMode === "BANK" && selectedTxn && (
                <p className="text-[11px] text-emerald-700 flex items-center gap-1.5 break-words">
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
                {busy
                  ? "Saving..."
                  : paymentMode === "CASH"
                  ? `Record Cash ${formatCurrency(activeAppliedNum)}`
                  : `Confirm ${formatCurrency(activeAppliedNum)}`}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
