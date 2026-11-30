"use client";

import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { api } from "@/lib/api";
import { DebtLentRecord, RepaymentInstallment, Transaction } from "@/types";
import { formatCurrency } from "@/lib/utils";
import {
  X,
  CheckCircle2,
  Calendar,
  Clock,
  Link2,
  Plus,
  Coins,
  ArrowUpRight,
  ArrowDownLeft,
  Check,
  Search,
  Percent,
  AlertTriangle,
  Receipt,
  User,
  Phone,
  Trash2,
  ArrowRight,
  CreditCard,
  Building2,
  CheckCircle,
  ExternalLink,
  Pencil,
  FileText,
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
  // Smart Repayment & Transaction Mapping Dialog Session
  const [mappingSession, setMappingSession] = useState<MappingSession | null>(null);
  const [txnSearch, setTxnSearch] = useState("");
  const [candidates, setCandidates] = useState<Transaction[]>([]);
  const [loadingCandidates, setLoadingCandidates] = useState(false);
  const [selectedTxn, setSelectedTxn] = useState<Transaction | null>(null);

  // Repayment parameters
  const [appliedAmount, setAppliedAmount] = useState("");
  const [repaymentNotes, setRepaymentNotes] = useState("");
  const [autoCreateRemainingStep, setAutoCreateRemainingStep] = useState(true);
  const [remainingDueDate, setRemainingDueDate] = useState("");

  const [busy, setBusy] = useState(false);

  // Editable notes state (works even after record creation)
  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");
  const [savingNote, setSavingNote] = useState(false);

  useEffect(() => {
    setEditingNote(false);
    setNoteDraft(record?.description || "");
  }, [record?.id, record?.description]);

  // Fetch candidates whenever txnSearch changes in the mapping modal
  useEffect(() => {
    if (mappingSession) {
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
    }
  }, [mappingSession, txnSearch]);

  if (!record) return null;

  const isLent = record.type === "LENT";
  const totalExpected = record.totalExpectedAmount || record.principalAmount;
  const repaid = record.totalRepaidAmount || 0;
  const remaining = record.remainingAmount !== undefined ? record.remainingAmount : totalExpected - repaid;
  const pct = totalExpected > 0 ? Math.min(100, Math.round((repaid / totalExpected) * 100)) : 0;

  const handleSaveNote = async () => {
    try {
      setSavingNote(true);
      const trimmed = noteDraft.trim();
      const updated = await api.updateDebtLentRecord(record.id, {
        type: record.type,
        counterpartyName: record.counterpartyName,
        counterpartyPhone: record.counterpartyPhone,
        principalAmount: record.principalAmount,
        description: trimmed || undefined,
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

  // Toggle checklist checkbox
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

  // Open Smart Repayment Mapping for a specific installment
  const handleOpenInstallmentMapping = (inst: RepaymentInstallment) => {
    setMappingSession({
      installment: inst,
      targetAmount: inst.amount,
      title: inst.title,
    });
    setSelectedTxn(null);
    setAppliedAmount(inst.amount.toString());
    setTxnSearch(inst.amount.toString());
    setRepaymentNotes("");
    setAutoCreateRemainingStep(true);

    const nextMo = new Date();
    nextMo.setMonth(nextMo.getMonth() + 1);
    setRemainingDueDate(nextMo.toISOString().split("T")[0]);
  };

  // Open Smart Repayment Mapping for general balance
  const handleOpenGeneralRepayMapping = () => {
    const targetAmt = remaining > 0 ? remaining : record.principalAmount;
    setMappingSession({
      targetAmount: targetAmt,
      title: "Repayment Settlement",
    });
    setSelectedTxn(null);
    setAppliedAmount(targetAmt.toString());
    setTxnSearch(targetAmt > 0 ? targetAmt.toString() : "");
    setRepaymentNotes("");
    setAutoCreateRemainingStep(true);

    const nextMo = new Date();
    nextMo.setMonth(nextMo.getMonth() + 1);
    setRemainingDueDate(nextMo.toISOString().split("T")[0]);
  };

  // When a candidate transaction is picked
  const handleSelectCandidateTxn = (txn: Transaction) => {
    setSelectedTxn(txn);
    // Auto-detect amount from bank transaction!
    setAppliedAmount(txn.amount.toString());
  };

  // Confirm and Apply Smart Repayment
  const handleConfirmMapping = async () => {
    if (!mappingSession) return;
    const appliedNum = parseFloat(appliedAmount) || (selectedTxn ? selectedTxn.amount : 0);
    if (appliedNum <= 0) return;

    try {
      setBusy(true);
      const targetNum = mappingSession.targetAmount;
      const remainingAmountAfter = Math.max(0, targetNum - appliedNum);
      const txnDesc = selectedTxn
        ? `${selectedTxn.bank || "Bank"} - ${selectedTxn.merchant || selectedTxn.description} (${formatCurrency(appliedNum)})`
        : undefined;

      let updatedRecord: DebtLentRecord;

      if (mappingSession.installment) {
        // Mapping a specific installment
        updatedRecord = await api.toggleInstallment(record.id, mappingSession.installment.id, {
          settled: true,
          settledAmount: appliedNum,
          settledDate: selectedTxn?.transactionDate || new Date().toISOString(),
          linkedTransactionId: selectedTxn?.id,
          linkedTransactionDescription: txnDesc,
          notes: repaymentNotes.trim() || undefined,
        });

        // If partial payment and user wants auto-created remaining milestone
        if (appliedNum < targetNum && autoCreateRemainingStep && remainingAmountAfter > 0) {
          const newInst: RepaymentInstallment = {
            id: "",
            title: `Remaining: ${mappingSession.installment.title}`,
            amount: remainingAmountAfter,
            dueDate: remainingDueDate ? new Date(remainingDueDate).toISOString() : new Date().toISOString(),
            settled: false,
            settledAmount: 0,
          };
          updatedRecord = await api.addInstallment(record.id, newInst);
        }
      } else {
        // General Quick Repayment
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
      console.error("Failed to map repayment transaction", e);
    } finally {
      setBusy(false);
    }
  };

  // Delete an installment checkpoint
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

  // Calculations for active modal preview
  const activeTargetNum = mappingSession ? mappingSession.targetAmount : 0;
  const activeAppliedNum = parseFloat(appliedAmount) || (selectedTxn ? selectedTxn.amount : 0) || 0;
  const activeRemainingNum = Math.max(0, activeTargetNum - activeAppliedNum);
  const activeSurplusNum = activeAppliedNum > activeTargetNum ? activeAppliedNum - activeTargetNum : 0;

  const initials = record.counterpartyName
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  const statusBadgeClass =
    record.status === "SETTLED"
      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
      : record.status === "PARTIALLY_SETTLED"
      ? "bg-indigo-50 text-indigo-700 border-indigo-200"
      : record.status === "OVERDUE"
      ? "bg-rose-50 text-rose-700 border-rose-200"
      : "bg-slate-100 text-slate-700 border-slate-200";

  if (!record || !mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-[9999] bg-indigo-950/15 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto animate-in fade-in duration-150">
      <div
        className="bg-white rounded-3xl shadow-2xl border border-slate-200/90 w-full max-w-4xl lg:max-w-5xl max-h-[92vh] flex flex-col overflow-hidden animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between shrink-0 bg-white">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-2xl flex items-center justify-center font-extrabold text-xs shadow-2xs border ${
                isLent
                  ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                  : "bg-amber-50 border-amber-200 text-amber-700"
              }`}
            >
              {initials || (isLent ? "L" : "D")}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base sm:text-lg font-extrabold text-slate-900 tracking-tight">
                  {record.counterpartyName}
                </h3>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${statusBadgeClass}`}>
                  {record.status.replace("_", " ")}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                {isLent ? "Money Lent (Receivable)" : "Money Borrowed (Debt)"}
                {record.counterpartyPhone && ` · ${record.counterpartyPhone}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <a
              href={`/debt-lent?recordId=${record.id}`}
              title="Open in Full Tracker"
              className="p-2 rounded-xl text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 transition-colors cursor-pointer"
            >
              <ExternalLink className="w-4 h-4" />
            </a>
            <button
              onClick={() => {
                if (
                  confirm(`Are you sure you want to delete this record for ${record.counterpartyName}?`)
                ) {
                  onDeleteRecord(record.id);
                  onClose();
                }
              }}
              title="Delete record"
              className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
            <button
              onClick={onClose}
              title="Close"
              className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 2-Column Desktop Grid / Stacked Mobile Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* LEFT COLUMN: Financial Summary & Origin Statement (5 cols) */}
            <div className="lg:col-span-5 space-y-4">
              {/* Financial Balance & Recovery Hero Card */}
              <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200/90 space-y-4 shadow-2xs">
                {/* Top Metric & Progress Row */}
                <div className="flex items-end justify-between">
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      {isLent ? "Recovery Progress" : "Repayment Progress"}
                    </span>
                    <div className="flex items-baseline gap-2 mt-0.5">
                      <h2 className="text-2xl font-black text-slate-900 tabular-nums">
                        {formatCurrency(repaid)}
                      </h2>
                      <span className="text-xs font-semibold text-slate-500">
                        of {formatCurrency(totalExpected)} ({pct}%)
                      </span>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Remaining
                    </span>
                    <p
                      className={`text-base font-extrabold tabular-nums ${
                        remaining > 0 ? (isLent ? "text-emerald-700" : "text-rose-600") : "text-slate-400"
                      }`}
                    >
                      {formatCurrency(remaining)}
                    </p>
                  </div>
                </div>

                {/* Progress Bar */}
                <div className="w-full h-2 bg-slate-200/80 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      pct === 100
                        ? "bg-emerald-500"
                        : isLent
                        ? "bg-emerald-600"
                        : "bg-amber-600"
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>

                {/* Metrics Breakdown Grid */}
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200/80 text-xs">
                  <div className="p-2.5 rounded-xl bg-white border border-slate-200/60 shadow-2xs">
                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">
                      Principal
                    </span>
                    <span className="font-extrabold text-slate-900 tabular-nums text-xs">
                      {formatCurrency(record.principalAmount)}
                    </span>
                  </div>

                  <div className="p-2.5 rounded-xl bg-white border border-slate-200/60 shadow-2xs">
                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block truncate">
                      Interest {record.hasInterest && record.interestRate ? `(${record.interestRate}%)` : ""}
                    </span>
                    <span className="font-extrabold text-indigo-700 tabular-nums text-xs">
                      {record.hasInterest && record.accruedInterest
                        ? `+${formatCurrency(record.accruedInterest)}`
                        : "0% Free"}
                    </span>
                  </div>

                  <div className="p-2.5 rounded-xl bg-white border border-slate-200/60 shadow-2xs">
                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block">
                      Tenure
                    </span>
                    <span className="font-extrabold text-slate-900 tabular-nums text-xs">
                      {record.tenureMonths || record.installments?.length || 1} Mo
                    </span>
                  </div>
                </div>

                {/* Origin Linked Statement Card (Unified, Zero Emojis) */}
                {(record.linkedTransactionDescription || record.amountDifferenceReason || record.description) && (
                  <div className="p-3.5 rounded-xl bg-white border border-slate-200/80 text-xs space-y-2 shadow-2xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                        <Link2 className="w-3 h-3 text-indigo-500" />
                        <span>Origin Bank Payment</span>
                      </span>
                      {record.linkedTransactionAmount && (
                        <span className="text-xs font-bold text-slate-900 tabular-nums">
                          {formatCurrency(record.linkedTransactionAmount)}
                        </span>
                      )}
                    </div>

                    {record.linkedTransactionDescription && (
                      <p className="font-semibold text-slate-800 text-[11px] truncate">
                        {record.linkedTransactionDescription}
                      </p>
                    )}

                    {record.amountDifferenceReason && (
                      <div className="flex items-center justify-between gap-1.5 text-[11px] text-amber-900 bg-amber-50/80 border border-amber-200/80 px-2.5 py-1 rounded-lg">
                        <div className="flex items-center gap-1.5 truncate">
                          <span className="font-semibold shrink-0">Adjustment:</span>
                          <span className="truncate">{record.amountDifferenceReason}</span>
                        </div>
                        {record.linkedTransactionAmount && (
                          <span className="text-slate-500 font-medium shrink-0 ml-1">
                            ({record.principalAmount > record.linkedTransactionAmount ? "+" : ""}
                            {formatCurrency(record.principalAmount - record.linkedTransactionAmount)})
                          </span>
                        )}
                      </div>
                    )}

                    {record.description && record.description !== record.linkedTransactionDescription && (
                      <p className="text-[10px] text-slate-400 italic">
                        Note: {record.description}
                      </p>
                    )}
                  </div>
                )}

                {/* Editable Notes Card (available anytime after creation) */}
                <div className="p-3.5 rounded-xl bg-white border border-slate-200/80 text-xs space-y-2 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                      <FileText className="w-3 h-3 text-indigo-500" />
                      <span>Notes</span>
                    </span>
                    {!editingNote && (
                      <button
                        type="button"
                        onClick={() => {
                          setNoteDraft(record.description || "");
                          setEditingNote(true);
                        }}
                        className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-700 flex items-center gap-1 cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" />
                        <span>{record.description ? "Edit" : "Add Note"}</span>
                      </button>
                    )}
                  </div>

                  {editingNote ? (
                    <div className="space-y-2">
                      <textarea
                        rows={3}
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        placeholder="Add a note or reminder for this record..."
                        className="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-indigo-500 resize-none"
                      />
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingNote(false);
                            setNoteDraft(record.description || "");
                          }}
                          disabled={savingNote}
                          className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={handleSaveNote}
                          disabled={savingNote}
                          className="btn-primary px-3 py-1 rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                        >
                          {savingNote ? "Saving..." : "Save Note"}
                        </button>
                      </div>
                    </div>
                  ) : record.description ? (
                    <p className="text-[11px] text-slate-700 whitespace-pre-wrap leading-relaxed">
                      {record.description}
                    </p>
                  ) : (
                    <p className="text-[11px] text-slate-400 italic">
                      No notes added yet. Click &ldquo;Add Note&rdquo; to add context.
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN: Interactive Milestone Checklist (7 cols) */}
            <div className="lg:col-span-7 space-y-3">
              <div className="flex items-center justify-between pb-1">
                <div>
                  <div className="flex items-center gap-2">
                    <h4 className="text-sm font-extrabold text-slate-900 tracking-tight">
                      {record.installments && record.installments.length > 0 ? "Repayment Checklist" : "Repayments & Settlement"}
                    </h4>
                    {record.installments && record.installments.length > 0 && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                        {record.installments.filter((i) => i.settled).length} of {record.installments.length} Cleared
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {record.installments && record.installments.length > 0
                      ? isLent
                        ? "Check off milestones as money is received back"
                        : "Check off milestones as money is repaid"
                      : isLent
                      ? "Flexible balance • Record repayments received anytime"
                      : "Flexible balance • Record repayments sent anytime"}
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    onClick={handleOpenGeneralRepayMapping}
                    className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold cursor-pointer"
                  >
                    <Coins className="w-3.5 h-3.5 text-white" />
                    <span className="text-white font-semibold">Record Repayment</span>
                  </button>
                </div>
              </div>

              {/* Checklist Items or Open Balance Repayment View */}
              {(!record.installments || record.installments.length === 0) ? (
                <div className="p-8 rounded-2xl bg-slate-50/80 border border-slate-200/90 text-center space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-indigo-50 border border-indigo-100 text-indigo-600 flex items-center justify-center mx-auto shadow-2xs">
                    <Receipt className="w-6 h-6" />
                  </div>
                  <div>
                    <h5 className="text-sm font-bold text-slate-900">
                      Open Balance (No Periodic Installments)
                    </h5>
                    <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1">
                      {isLent
                        ? "No fixed monthly schedule set. Whenever you receive money back, click Record Repayment to map it to a bank statement or log cash."
                        : "No fixed monthly schedule set. Whenever you send money back, click Record Repayment to map it to your bank transaction."}
                    </p>
                  </div>
                  <button
                    onClick={handleOpenGeneralRepayMapping}
                    className="btn-primary inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl text-xs font-semibold cursor-pointer"
                  >
                    <Coins className="w-4 h-4 text-white" />
                    <span className="text-white font-semibold">Record Repayment</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-2 max-h-[480px] overflow-y-auto pr-1">
                  {record.installments.map((inst) => {
                    const isOverdue = !inst.settled && inst.dueDate && new Date(inst.dueDate) < new Date();

                    return (
                      <div
                        key={inst.id}
                        className={`p-3 rounded-xl border transition-all flex items-center justify-between gap-3 ${
                          inst.settled
                            ? "bg-slate-50/70 border-slate-200/80"
                            : isOverdue
                            ? "bg-rose-50/30 border-rose-200/90 hover:border-rose-300"
                            : "bg-white border-slate-200 hover:border-indigo-300 shadow-2xs"
                        }`}
                      >
                        {/* Checkbox + Title + Date */}
                        <div className="flex items-center gap-3 min-w-0">
                          <button
                            type="button"
                            onClick={() => handleToggle(inst)}
                            disabled={busy}
                            className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                              inst.settled
                                ? "bg-emerald-600 text-white shadow-2xs"
                                : "border border-slate-300 hover:border-indigo-500 bg-white"
                            }`}
                          >
                            {inst.settled && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                          </button>

                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span
                                className={`text-xs font-bold truncate ${
                                  inst.settled ? "line-through text-slate-400" : "text-slate-900"
                                }`}
                              >
                                {inst.title}
                              </span>
                              {isOverdue && (
                                <span className="font-extrabold text-rose-700 bg-rose-100 text-[9px] px-1.5 py-0.2 rounded border border-rose-200">
                                  Overdue
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-400">
                              <span className="flex items-center gap-1">
                                <Calendar className="w-3 h-3 text-slate-400" />
                                <span>{inst.dueDate ? inst.dueDate.split("T")[0] : "No date"}</span>
                              </span>
                              {inst.settled && inst.settledDate && (
                                <span className="text-emerald-700 font-medium">
                                  · Cleared {inst.settledDate.split("T")[0]}
                                </span>
                              )}
                              {inst.linkedTransactionDescription && (
                                <span
                                  className="text-indigo-600 font-medium flex items-center gap-0.5 truncate max-w-[140px]"
                                  title={inst.linkedTransactionDescription}
                                >
                                  · <Link2 className="w-2.5 h-2.5 shrink-0" />
                                  <span className="truncate">{inst.linkedTransactionDescription}</span>
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Amount & Actions */}
                        <div className="flex items-center gap-2.5 shrink-0">
                          <span
                            className={`text-xs font-extrabold tabular-nums ${
                              inst.settled ? "text-slate-400 line-through" : "text-slate-900"
                            }`}
                          >
                            {formatCurrency(inst.settled && inst.settledAmount ? inst.settledAmount : inst.amount)}
                          </span>

                          {!inst.settled ? (
                            <button
                              type="button"
                              onClick={() => handleOpenInstallmentMapping(inst)}
                              className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200/80 px-2 py-1 rounded-lg transition-colors cursor-pointer"
                            >
                              <Link2 className="w-3 h-3" />
                              <span>Map Txn</span>
                            </button>
                          ) : (
                            <Check className="w-4 h-4 text-emerald-600" />
                          )}

                          <button
                            type="button"
                            onClick={() => handleDeleteInstallment(inst.id)}
                            title="Delete step"
                            className="p-1 rounded-lg text-slate-300 hover:text-rose-500 hover:bg-rose-50 transition-colors cursor-pointer"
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
        </div>

        {/* SMART REPAYMENT & TRANSACTION MAPPING MODAL OVERLAY */}
        {mappingSession && (
          <div className="absolute inset-0 z-50 bg-white/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-lg p-5 space-y-4 animate-in zoom-in-95 duration-150 flex flex-col max-h-[90vh]">
              {/* Modal Header */}
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <div>
                  <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                    <CreditCard className="w-4 h-4 text-indigo-600" />
                    <span>Map Bank Repayment Transaction</span>
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Repay from any account • Auto-detect amount & calculate remaining balance
                  </p>
                </div>
                <button
                  onClick={() => setMappingSession(null)}
                  className="text-slate-400 hover:text-slate-700 p-1.5 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Target Banner */}
              <div className="p-3.5 rounded-2xl bg-indigo-50/60 border border-indigo-100 flex items-center justify-between text-xs">
                <div>
                  <span className="text-[10px] font-bold text-indigo-600 uppercase tracking-wider block">
                    Target Milestone
                  </span>
                  <p className="font-extrabold text-slate-900">{mappingSession.title}</p>
                </div>
                <div className="text-right">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                    Target Due
                  </span>
                  <p className="text-sm font-extrabold text-indigo-900 tabular-nums">
                    {formatCurrency(activeTargetNum)}
                  </p>
                </div>
              </div>

              {/* Amount Proximity Search */}
              <div className="space-y-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Search amount (e.g. 51000), merchant, or bank..."
                    value={txnSearch}
                    onChange={(e) => setTxnSearch(e.target.value)}
                    className="w-full pl-8 pr-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-indigo-500"
                  />
                </div>

                {/* Quick chip to search exact installment amount */}
                <div className="flex items-center gap-1.5 overflow-x-auto text-[11px]">
                  <span className="text-slate-400 shrink-0">Suggestions:</span>
                  <button
                    type="button"
                    onClick={() => setTxnSearch(activeTargetNum.toString())}
                    className="px-2 py-0.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-semibold border border-indigo-200 transition-colors cursor-pointer shrink-0"
                  >
                    Near {formatCurrency(activeTargetNum)}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTxnSearch("")}
                    className="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 font-semibold transition-colors cursor-pointer shrink-0"
                  >
                    View All Accounts
                  </button>
                </div>
              </div>

              {/* Candidate Transactions List from ANY bank account */}
              <div className="flex-1 overflow-y-auto max-h-48 divide-y divide-slate-100 border border-slate-200 rounded-2xl bg-white shadow-2xs">
                {loadingCandidates ? (
                  <div className="p-4 text-center text-xs text-slate-400">Loading bank transactions...</div>
                ) : candidates.length === 0 ? (
                  <div className="p-4 text-center text-xs text-slate-400">
                    No matching transactions found near "{txnSearch}". Try another amount or merchant.
                  </div>
                ) : (
                  candidates.map((t) => {
                    const queryNum = parseFloat(txnSearch.replace(/[^0-9.]/g, "")) || activeTargetNum || 0;
                    const diff = queryNum > 0 ? Math.abs(t.amount - queryNum) : null;
                    const isExact = diff !== null && diff < 0.01;
                    const isPicked = selectedTxn?.id === t.id;

                    return (
                      <div
                        key={t.id}
                        onClick={() => handleSelectCandidateTxn(t)}
                        className={`p-3 flex items-center justify-between cursor-pointer text-xs transition-colors ${
                          isPicked
                            ? "bg-indigo-50 border-l-4 border-indigo-600"
                            : "hover:bg-slate-50"
                        }`}
                      >
                        <div className="truncate mr-2">
                          <div className="flex items-center gap-2">
                            <p className="font-bold text-slate-900 truncate">
                              {t.merchant || t.description}
                            </p>
                            <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-slate-100 text-slate-600">
                              {t.bank || "Bank"} {t.accountNumber ? `••${t.accountNumber.slice(-4)}` : ""}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 mt-0.5 text-[10px] text-slate-400">
                            <span>{t.transactionDate?.split("T")[0]}</span>
                            <span>•</span>
                            <span className={t.transactionType === "EXPENSE" ? "text-rose-600" : "text-emerald-600"}>
                              {t.transactionType === "EXPENSE" ? "Debit (Outflow)" : "Credit (Inflow)"}
                            </span>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <p className="font-extrabold text-slate-900 tabular-nums">
                            {formatCurrency(t.amount)}
                          </p>
                          {diff !== null && queryNum > 0 && (
                            <div className="mt-0.5">
                              {isExact ? (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                                  ✓ Exact Match
                                </span>
                              ) : (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700">
                                  {t.amount > queryNum ? `+${formatCurrency(diff)}` : `-${formatCurrency(diff)}`} nearby
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* AUTO-DETECTION & REMAINING CALCULATION BANNER */}
              {selectedTxn ? (
                <div className="p-4 rounded-2xl bg-gradient-to-br from-indigo-50/70 via-white to-slate-50 border border-indigo-100 shadow-2xs space-y-3 animate-in fade-in duration-150">
                  <div className="flex items-center justify-between text-xs pb-2.5 border-b border-indigo-100/80">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-xl bg-emerald-50 border border-emerald-200/80 flex items-center justify-center text-emerald-600 shrink-0">
                        <CreditCard className="w-4 h-4" />
                      </div>
                      <div>
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                          Detected Transaction
                        </span>
                        <strong className="text-slate-900 font-bold">
                          {selectedTxn.bank || "Bank"} •••• {selectedTxn.accountNumber?.slice(-4) || ""}
                        </strong>
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                        Detected Amount
                      </span>
                      <strong className="text-emerald-600 text-sm font-extrabold tabular-nums">
                        {formatCurrency(selectedTxn.amount)}
                      </strong>
                    </div>
                  </div>

                  {/* Remaining Breakdown Calculation */}
                  <div className="grid grid-cols-3 gap-2 text-center text-xs py-0.5">
                    <div className="p-2.5 rounded-xl bg-white border border-slate-200/80 shadow-2xs">
                      <span className="text-[10px] font-medium text-slate-400 block">Milestone Target</span>
                      <span className="font-extrabold text-slate-900 tabular-nums">
                        {formatCurrency(activeTargetNum)}
                      </span>
                    </div>

                    <div className="p-2.5 rounded-xl bg-white border border-slate-200/80 shadow-2xs">
                      <span className="text-[10px] font-medium text-slate-400 block">Applied Payment</span>
                      <span className="font-extrabold text-emerald-600 tabular-nums">
                        -{formatCurrency(activeAppliedNum)}
                      </span>
                    </div>

                    <div
                      className={`p-2.5 rounded-xl border shadow-2xs ${
                        activeRemainingNum === 0
                          ? "bg-emerald-50 border-emerald-200"
                          : "bg-amber-50 border-amber-200"
                      }`}
                    >
                      <span
                        className={`text-[10px] font-medium block ${
                          activeRemainingNum === 0 ? "text-emerald-700" : "text-amber-700"
                        }`}
                      >
                        Remaining to Repay
                      </span>
                      <span
                        className={`font-extrabold tabular-nums ${
                          activeRemainingNum === 0 ? "text-emerald-700" : "text-amber-700"
                        }`}
                      >
                        {formatCurrency(activeRemainingNum)}
                      </span>
                    </div>
                  </div>

                  {/* Feedback / Status guidance */}
                  {activeAppliedNum >= activeTargetNum ? (
                    <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-800 flex items-center gap-2">
                      <CheckCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>
                        ✓ This payment fully clears this milestone! Remaining balance: <strong>₹0.00</strong>
                        {activeSurplusNum > 0 && ` (Surplus of +${formatCurrency(activeSurplusNum)} reduces total balance)`}
                      </span>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-800 flex items-center gap-2">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span>
                          Partial Payment detected! <strong>{formatCurrency(activeRemainingNum)}</strong> remains to be repaid.
                        </span>
                      </div>

                      {/* Auto-create remaining installment option */}
                      <div className="p-3 rounded-xl bg-white border border-slate-200/90 space-y-2 text-xs">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={autoCreateRemainingStep}
                            onChange={(e) => setAutoCreateRemainingStep(e.target.checked)}
                            className="rounded text-indigo-600 focus:ring-indigo-500"
                          />
                          <span className="font-semibold text-slate-700">
                            Auto-create next checklist step for remaining {formatCurrency(activeRemainingNum)}
                          </span>
                        </label>

                        {autoCreateRemainingStep && (
                          <div className="flex items-center gap-2 pt-1">
                            <span className="text-[11px] text-slate-500">Target due date:</span>
                            <input
                              type="date"
                              value={remainingDueDate}
                              onChange={(e) => setRemainingDueDate(e.target.value)}
                              className="px-2 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-900"
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-500">
                  Select a bank transaction above. The app will auto-detect the payment amount and calculate how much remains to be repaid.
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setMappingSession(null)}
                  className="btn-secondary px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy || !selectedTxn || activeAppliedNum <= 0}
                  onClick={handleConfirmMapping}
                  className="btn-primary px-5 py-2.5 rounded-2xl text-white text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {busy
                    ? "Applying Payment..."
                    : `Confirm Payment of ${formatCurrency(activeAppliedNum)} (Remaining: ${formatCurrency(activeRemainingNum)})`}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
