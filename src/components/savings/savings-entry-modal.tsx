"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { PencilLine, X } from "lucide-react";
import { SavingsEntry, UpdateSavingsEntryInput } from "@/types/savings";
import {
  formatMoneyInput,
  parseMoneyInput,
  readMoneyInVietnamese,
} from "@/lib/savings-utils";
import { LiquidGlassButton } from "@/components/ui/liquid-glass-button";

interface SavingsEntryModalProps {
  entry: SavingsEntry | null;
  isSaving?: boolean;
  onClose: () => void;
  onSave: (id: string, input: UpdateSavingsEntryInput) => Promise<unknown>;
}

const QUICK_AMOUNTS = [
  { label: "+500k", value: 500_000 },
  { label: "+1 triệu", value: 1_000_000 },
  { label: "+2 triệu", value: 2_000_000 },
  { label: "+5 triệu", value: 5_000_000 },
];

export function SavingsEntryModal({
  entry,
  isSaving = false,
  onClose,
  onSave,
}: SavingsEntryModalProps) {
  const [mounted, setMounted] = useState(false);
  const [year, setYear] = useState(new Date().getFullYear());
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [amountRaw, setAmountRaw] = useState("");
  const [note, setNote] = useState("");
  const [savedDate, setSavedDate] = useState("");

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!entry) return;
    setYear(entry.year);
    setMonth(entry.month);
    setAmountRaw(formatMoneyInput(entry.amount));
    setNote(entry.note || "");
    setSavedDate(entry.saved_date || "");
  }, [entry]);

  useEffect(() => {
    if (!entry) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isSaving) onClose();
    };
    document.addEventListener("keydown", handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", handleKey);
    };
  }, [entry, isSaving, onClose]);

  if (!mounted || typeof document === "undefined") return null;

  const parsedAmount = parseMoneyInput(amountRaw);
  const amountText = readMoneyInVietnamese(parsedAmount);
  const currentYear = new Date().getFullYear();
  const yearOptions = Array.from({ length: 11 }, (_, idx) => currentYear - 5 + idx);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!entry || parsedAmount <= 0 || isSaving) return;
    try {
      await onSave(entry.id, {
        year,
        month,
        amount: parsedAmount,
        note: note.trim(),
        saved_date: savedDate || entry.saved_date,
      });
      setTimeout(() => {
        onClose();
      }, 450);
    } catch {
      // Toast lỗi xử lý tại useSavings
    }
  };

  return createPortal(
    <AnimatePresence>
      {entry && (
        <motion.div
          key="edit-savings-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={() => {
            if (!isSaving) onClose();
          }}
          className="fixed inset-0 z-[125] bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <motion.div
            key="edit-savings-panel"
            initial={{ opacity: 0, y: 24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.96 }}
            transition={{ type: "spring", damping: 28, stiffness: 360 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-card rounded-t-3xl sm:rounded-3xl border border-border shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-border/70 bg-secondary/20">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-primary/15 text-primary flex items-center justify-center">
                  <PencilLine className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-foreground leading-tight">
                    Chỉnh sửa khoản tiết kiệm
                  </h2>
                  <p className="text-[11px] text-muted-foreground">
                    Tháng {entry.month}/{entry.year}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isSaving}
                onClick={onClose}
                className="w-8 h-8 rounded-full hover:bg-secondary flex items-center justify-center text-muted-foreground hover:text-foreground cursor-pointer"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Tháng
                  </label>
                  <select
                    value={month}
                    onChange={(e) => setMonth(Number(e.target.value))}
                    className="w-full px-3 py-2.5 rounded-xl bg-secondary/45 border border-border/80 text-sm font-semibold text-foreground focus:outline-none focus:border-primary"
                  >
                    {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => (
                      <option key={m} value={m} className="bg-card text-foreground">
                        Tháng {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Năm
                  </label>
                  <select
                    value={year}
                    onChange={(e) => setYear(Number(e.target.value))}
                    className="w-full px-3 py-2.5 rounded-xl bg-secondary/45 border border-border/80 text-sm font-semibold text-foreground focus:outline-none focus:border-primary"
                  >
                    {yearOptions.map((y) => (
                      <option key={y} value={y} className="bg-card text-foreground">
                        Năm {y}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  Số tiền tiết kiệm (VNĐ) <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={amountRaw}
                    onChange={(e) => {
                      const val = parseMoneyInput(e.target.value);
                      setAmountRaw(val > 0 ? formatMoneyInput(val) : "");
                    }}
                    placeholder="0"
                    className="w-full pl-3.5 pr-14 py-3 rounded-xl bg-secondary/45 focus:bg-background border border-border/80 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none text-lg font-extrabold tabular-nums text-foreground"
                  />
                  <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">
                    VNĐ
                  </span>
                </div>
                {amountText && (
                  <p className="text-[11px] text-emerald-500 font-semibold pl-1">
                    ≈ {amountText}
                  </p>
                )}

                <div className="flex items-center gap-1.5 flex-wrap pt-1">
                  {QUICK_AMOUNTS.map((q) => (
                    <button
                      key={q.value}
                      type="button"
                      onClick={() => setAmountRaw(formatMoneyInput(parsedAmount + q.value))}
                      className="px-2.5 py-1 rounded-lg bg-secondary/70 hover:bg-emerald-500/15 hover:text-emerald-500 border border-border/60 text-[11px] font-semibold transition-colors cursor-pointer"
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
                <div className="space-y-1.5 min-w-0">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Ngày gửi
                  </label>
                  <div className="w-full min-w-0 overflow-hidden rounded-xl border border-border/80 bg-secondary/45 focus-within:bg-background focus-within:border-primary transition-colors">
                    <input
                      type="date"
                      value={savedDate}
                      onChange={(e) => setSavedDate(e.target.value)}
                      className="block w-full min-w-0 max-w-full box-border appearance-none bg-transparent px-3 py-2.5 text-sm sm:text-xs font-semibold text-foreground focus:outline-none text-left"
                    />
                  </div>
                </div>
                <div className="space-y-1.5 min-w-0">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Ghi chú
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="VD: Trích lương, thưởng..."
                    className="block w-full min-w-0 max-w-full box-border px-3 py-2.5 rounded-xl bg-secondary/45 border border-border/80 text-sm sm:text-xs text-foreground focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={onClose}
                  className="px-4 h-10 rounded-xl border border-border/80 bg-secondary/40 hover:bg-secondary text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  Hủy
                </button>
                <LiquidGlassButton
                  type="submit"
                  variant="neon-green"
                  isSubmitting={isSaving}
                  disabled={parsedAmount <= 0 || isSaving}
                  idleText="Lưu thay đổi"
                  loadingText="Đang lưu..."
                  successText="Đã lưu!"
                  btnWidth="156px"
                  btnHeight="42px"
                  className={parsedAmount <= 0 ? "opacity-55" : undefined}
                />
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
