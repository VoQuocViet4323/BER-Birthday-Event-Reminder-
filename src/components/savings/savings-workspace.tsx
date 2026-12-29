"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowUpRight,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Database,
  Eye,
  EyeOff,
  FileSpreadsheet,
  History,
  Lock,
  Pencil,
  PiggyBank,
  Plus,
  ShieldCheck,
  Table2,
  Target,
  Trash2,
  TrendingDown,
  TrendingUp,
  Trophy,
  Wallet,
  X,
} from "lucide-react";
import { useSavings } from "@/hooks/use-savings";
import { SavingsEntry } from "@/types/savings";
import {
  buildYearlySavingsSummaries,
  formatMoneyInput,
  formatVnd,
  getSavingsLockMode,
  parseMoneyInput,
  readMoneyInVietnamese,
} from "@/lib/savings-utils";
import { exportSavingsToExcel } from "@/lib/savings-excel";
import { SavingsLockScreen } from "./savings-lock-screen";
import { SavingsSecurityModal } from "./savings-security-modal";
import { SavingsEntryModal } from "./savings-entry-modal";
import { LiquidGlassButton } from "@/components/ui/liquid-glass-button";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";

type SavingsViewTab = "monthly" | "yearly" | "details";

const QUICK_ADD_PRESETS = [
  { label: "+500k", fullLabel: "+500k", value: 500_000 },
  { label: "+1tr", fullLabel: "+1 triệu", value: 1_000_000 },
  { label: "+2tr", fullLabel: "+2 triệu", value: 2_000_000 },
  { label: "+5tr", fullLabel: "+5 triệu", value: 5_000_000 },
  { label: "+10tr", fullLabel: "+10 triệu", value: 10_000_000 },
];

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function SavingsWorkspace() {
  const {
    currentUserId,
    currentUserEmail,
    entries,
    settings,
    isLoading,
    usingLocalFallback,
    createEntry,
    isCreating,
    updateEntry,
    isUpdating,
    deleteEntry,
    isSavingSettings,
    enablePasswordLock,
    changePasswordLock,
    disablePasswordLock,
    resetPasswordLockByAccount,
    updateYearlyGoal,
    verifyPassword,
  } = useSavings();
  const { toast } = useToast();

  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;

  // Trạng thái mở khóa phiên hiện tại (lưu trong sessionStorage theo userId)
  const unlockStorageKey = `ber-savings-unlocked:${currentUserId || "guest"}`;
  const [isUnlocked, setIsUnlocked] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      setIsUnlocked(sessionStorage.getItem(unlockStorageKey) === "true");
    } catch {
      setIsUnlocked(false);
    }
  }, [unlockStorageKey]);

  const handleMarkUnlocked = () => {
    setIsUnlocked(true);
    try {
      sessionStorage.setItem(unlockStorageKey, "true");
    } catch {}
  };

  const handleLockNow = () => {
    setIsUnlocked(false);
    try {
      sessionStorage.removeItem(unlockStorageKey);
    } catch {}
    toast({ title: "Đã khóa module Tiền tiết kiệm", variant: "default" });
  };

  // Trạng thái ẩn/hiện số tiền, năm xem, tab bảng, modal
  const [maskAmounts, setMaskAmounts] = useState(false);
  const [selectedYear, setSelectedYear] = useState(currentYear);
  const [activeTab, setActiveTab] = useState<SavingsViewTab>("monthly");
  const [detailMonthFilter, setDetailMonthFilter] = useState<number | "all">("all");
  const [isSecurityModalOpen, setIsSecurityModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<SavingsEntry | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [dismissFallbackHint, setDismissFallbackHint] = useState(false);

  // Form nhập tiền tiết kiệm hàng tháng
  const [formMonth, setFormMonth] = useState(currentMonth);
  const [formYear, setFormYear] = useState(currentYear);
  const [formAmountRaw, setFormAmountRaw] = useState("");
  const [formNote, setFormNote] = useState("");
  const [formDate, setFormDate] = useState(getTodayIso());
  const amountInputRef = useRef<HTMLInputElement>(null);

  const parsedFormAmount = parseMoneyInput(formAmountRaw);
  const amountVietnameseText = readMoneyInVietnamese(parsedFormAmount);

  // Đồng bộ năm của form khi người dùng đổi năm xem chính
  useEffect(() => {
    setFormYear(selectedYear);
  }, [selectedYear]);

  // Tổng hợp dữ liệu theo năm & 12 tháng
  const yearlySummaries = useMemo(
    () => buildYearlySavingsSummaries(entries, [currentYear, selectedYear]),
    [entries, currentYear, selectedYear]
  );

  const selectedSummary = useMemo(() => {
    return (
      yearlySummaries.find((s) => s.year === selectedYear) ||
      buildYearlySavingsSummaries([], [selectedYear])[0]
    );
  }, [yearlySummaries, selectedYear]);

  const grandTotalAllYears = useMemo(
    () => yearlySummaries.reduce((sum, y) => sum + y.totalAmount, 0),
    [yearlySummaries]
  );

  const activeYearsCount = useMemo(
    () => yearlySummaries.filter((y) => y.totalAmount > 0).length,
    [yearlySummaries]
  );

  const maxMonthAmount = useMemo(() => {
    return Math.max(1, ...selectedSummary.months.map((m) => m.totalAmount));
  }, [selectedSummary]);

  const yearEntriesFiltered = useMemo(() => {
    return entries
      .filter((e) => {
        if (e.year !== selectedYear) return false;
        if (detailMonthFilter !== "all" && e.month !== detailMonthFilter) return false;
        return true;
      })
      .sort((a, b) => (b.saved_date || b.created_at).localeCompare(a.saved_date || a.created_at));
  }, [entries, selectedYear, detailMonthFilter]);

  const yearOptions = useMemo(() => {
    const set = new Set<number>();
    for (let y = currentYear - 4; y <= currentYear + 2; y += 1) set.add(y);
    yearlySummaries.forEach((s) => set.add(s.year));
    return Array.from(set).sort((a, b) => b - a);
  }, [currentYear, yearlySummaries]);

  const goalPercent =
    settings.yearly_goal > 0
      ? Math.min(100, Math.round((selectedSummary.totalAmount / settings.yearly_goal) * 100))
      : 0;

  const handleQuickSelectMonth = (monthNum: number) => {
    setFormMonth(monthNum);
    setFormYear(selectedYear);
    const padMonth = String(monthNum).padStart(2, "0");
    if (selectedYear === currentYear && monthNum === currentMonth) {
      setFormDate(getTodayIso());
    } else {
      setFormDate(`${selectedYear}-${padMonth}-01`);
    }
    amountInputRef.current?.focus();
    amountInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const handleCreateEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedFormAmount <= 0 || isCreating) return;
    try {
      await createEntry({
        year: formYear,
        month: formMonth,
        amount: parsedFormAmount,
        note: formNote.trim(),
        saved_date: formDate,
      });
      setSelectedYear(formYear);
      setFormAmountRaw("");
      setFormNote("");
    } catch {
      // Toast lỗi đã được xử lý trong useSavings
    }
  };

  const handleExportExcel = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const fileName = await exportSavingsToExcel({
        entries,
        selectedYear,
      });
      toast({
        title: `Đã xuất file Excel "${fileName}" (3 sheet tổng hợp & đối chiếu)`,
        variant: "success",
      });
    } catch (err: any) {
      toast({
        title: err?.message || "Không thể xuất file Excel lúc này",
        variant: "error",
      });
    } finally {
      setIsExporting(false);
    }
  };

  // Khi đang tải cài đặt bảo mật -> hiện skeleton sạch (tuyệt đối không nháy lộ số tiền trước khi khóa)
  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-14 rounded-2xl bg-card border border-border/60 animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 rounded-2xl bg-card border border-border/60 animate-pulse" />
          ))}
        </div>
        <div className="h-96 rounded-2xl bg-card border border-border/60 animate-pulse" />
      </div>
    );
  }

  // Màn hình khóa mật khẩu nếu người dùng đã bật bảo vệ riêng cho module Tiền tiết kiệm
  if (settings.lock_enabled && !isUnlocked) {
    return (
      <SavingsLockScreen
        userEmail={currentUserEmail}
        lockMode={getSavingsLockMode(settings.password_salt)}
        onVerify={verifyPassword}
        onUnlocked={handleMarkUnlocked}
        onResetLock={resetPasswordLockByAccount}
      />
    );
  }

  return (
    <div className="space-y-5">
      {/* Header tiêu đề + Bộ chọn năm + Nút Ẩn số tiền, Xuất Excel, Cài đặt mật khẩu */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-500 text-white flex items-center justify-center shadow-lg shadow-emerald-500/20 shrink-0">
            <PiggyBank className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-2xl sm:text-[26px] font-bold tracking-tight text-foreground leading-none">
                Tiền tiết kiệm
              </h1>
              {settings.lock_enabled && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/12 border border-emerald-500/25 text-emerald-500 text-[10.5px] font-bold">
                  <ShieldCheck className="w-3 h-3" />
                  Đã khóa mật khẩu
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Ghi nhận tiền tiết kiệm từng tháng, tổng hợp đối chiếu theo năm & xuất báo cáo Excel
            </p>
          </div>
        </div>

        {/* Cụm điều khiển: Chọn năm + Ẩn/Hiện số tiền + Xuất Excel + Bảo mật */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Chọn năm nhanh */}
          <div className="inline-flex items-center rounded-xl bg-card border border-border/80 p-1 shadow-xs">
            <button
              type="button"
              onClick={() => setSelectedYear((y) => Math.max(2000, y - 1))}
              className="w-8 h-8 rounded-lg hover:bg-secondary flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              aria-label="Năm trước"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              aria-label="Chọn năm đối chiếu"
              className="bg-transparent px-2 text-xs sm:text-sm font-bold text-foreground focus:outline-none cursor-pointer tabular-nums"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y} className="bg-card text-foreground">
                  Năm {y}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setSelectedYear((y) => Math.min(2100, y + 1))}
              className="w-8 h-8 rounded-lg hover:bg-secondary flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              aria-label="Năm sau"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Ẩn/Hiện số tiền nhanh */}
          <button
            type="button"
            onClick={() => setMaskAmounts((v) => !v)}
            className="h-10 px-3 rounded-xl bg-card hover:bg-secondary border border-border/80 text-xs font-semibold text-foreground/85 flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
            title={maskAmounts ? "Hiện số tiền" : "Ẩn số tiền để đảm bảo riêng tư"}
          >
            {maskAmounts ? <Eye className="w-4 h-4 text-primary" /> : <EyeOff className="w-4 h-4 text-muted-foreground" />}
            <span className="hidden sm:inline">{maskAmounts ? "Hiện số" : "Ẩn số"}</span>
          </button>

          {/* Xuất Excel (.xlsx) */}
          <button
            type="button"
            disabled={isExporting}
            onClick={handleExportExcel}
            className="h-10 px-3.5 rounded-xl bg-emerald-500/12 hover:bg-emerald-500 text-emerald-600 dark:text-emerald-400 hover:text-white border border-emerald-500/30 hover:border-emerald-500 text-xs font-bold flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer shadow-xs disabled:opacity-50"
            title="Xuất bảng tổng hợp 12 tháng, đối chiếu các năm & chi tiết ra file Excel (.xlsx)"
          >
            <FileSpreadsheet className="w-4 h-4 shrink-0" />
            <span>{isExporting ? "Đang xuất..." : "Xuất Excel"}</span>
          </button>

          {/* Cài đặt mật khẩu & mục tiêu */}
          <button
            type="button"
            onClick={() => setIsSecurityModalOpen(true)}
            className={cn(
              "h-10 px-3.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer shadow-xs",
              settings.lock_enabled
                ? "bg-primary/12 hover:bg-primary/20 border-primary/30 text-primary"
                : "bg-card hover:bg-secondary border-border/80 text-foreground"
            )}
            title="Cài đặt mật khẩu khóa module & mục tiêu tiết kiệm năm"
          >
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>Mật khẩu</span>
          </button>

          {/* Khóa ngay nếu đang bật khóa */}
          {settings.lock_enabled && (
            <button
              type="button"
              onClick={handleLockNow}
              className="h-10 w-10 rounded-xl bg-amber-500/12 hover:bg-amber-500 text-amber-600 dark:text-amber-400 hover:text-white border border-amber-500/30 flex items-center justify-center transition-all active:scale-95 cursor-pointer shadow-xs"
              title="Khóa ngay màn hình Tiền tiết kiệm"
              aria-label="Khóa ngay"
            >
              <Lock className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Gợi ý chạy SQL migration nếu đang chạy chế độ lưu cục bộ */}
      {usingLocalFallback && !dismissFallbackHint && (
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-700 dark:text-amber-300">
          <div className="flex items-center gap-2 min-w-0">
            <Database className="w-4 h-4 shrink-0" />
            <span className="leading-snug">
              Dữ liệu Tiền tiết kiệm đang được lưu tự động trên thiết bị này. Chạy file{" "}
              <code className="font-mono font-semibold">20261229_031_savings_module.sql</code> trên
              Supabase để đồng bộ đám mây đa thiết bị.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setDismissFallbackHint(true)}
            className="p-1 rounded-lg hover:bg-amber-500/15 shrink-0 cursor-pointer"
            aria-label="Ẩn thông báo"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 4 Thẻ KPI Tổng quan */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {/* KPI 1: Tổng năm đang chọn */}
        <div className="rounded-2xl bg-card border border-emerald-500/25 p-4 shadow-xs space-y-2 relative overflow-hidden">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Tổng năm {selectedYear}
            </span>
            <div className="w-8 h-8 rounded-xl bg-emerald-500/12 text-emerald-500 flex items-center justify-center">
              <Wallet className="w-4 h-4" />
            </div>
          </div>
          <p className="text-xl sm:text-2xl font-extrabold text-emerald-500 tabular-nums tracking-tight">
            {formatVnd(selectedSummary.totalAmount, { masked: maskAmounts })}
          </p>
          <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span>
              {selectedSummary.activeMonths}/12 tháng có góp ({selectedSummary.entryCount} lượt)
            </span>
            {selectedSummary.growthPercent !== null && (
              <span
                className={cn(
                  "inline-flex items-center gap-0.5 font-bold tabular-nums",
                  selectedSummary.growthPercent >= 0 ? "text-emerald-500" : "text-rose-500"
                )}
              >
                {selectedSummary.growthPercent >= 0 ? (
                  <TrendingUp className="w-3 h-3" />
                ) : (
                  <TrendingDown className="w-3 h-3" />
                )}
                {selectedSummary.growthPercent >= 0 ? "+" : ""}
                {selectedSummary.growthPercent}%
              </span>
            )}
          </div>
          {settings.yearly_goal > 0 && (
            <div className="pt-1 space-y-1">
              <div className="flex items-center justify-between text-[10.5px]">
                <span className="text-muted-foreground inline-flex items-center gap-1">
                  <Target className="w-3 h-3 text-primary" />
                  Mục tiêu: {formatVnd(settings.yearly_goal, { masked: maskAmounts, compact: true })}
                </span>
                <span className="font-bold text-primary tabular-nums">{goalPercent}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden">
                <motion.div
                  initial={false}
                  animate={{ width: `${goalPercent}%` }}
                  transition={{ duration: 0.4, ease: "easeOut" }}
                  className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400"
                />
              </div>
            </div>
          )}
        </div>

        {/* KPI 2: Trung bình / tháng */}
        <div className="rounded-2xl bg-card border border-border/80 p-4 shadow-xs space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Trung bình / tháng
            </span>
            <div className="w-8 h-8 rounded-xl bg-sky-500/12 text-sky-500 flex items-center justify-center">
              <Calendar className="w-4 h-4" />
            </div>
          </div>
          <p className="text-xl sm:text-2xl font-extrabold text-foreground tabular-nums tracking-tight">
            {formatVnd(selectedSummary.averagePerMonth, { masked: maskAmounts })}
          </p>
          <p className="text-[11px] text-muted-foreground tabular-nums">
            TB tháng có góp:{" "}
            <strong className="text-foreground/90">
              {formatVnd(selectedSummary.averagePerActiveMonth, { masked: maskAmounts })}
            </strong>
          </p>
        </div>

        {/* KPI 3: Tháng cao nhất */}
        <div className="rounded-2xl bg-card border border-border/80 p-4 shadow-xs space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Tháng góp cao nhất
            </span>
            <div className="w-8 h-8 rounded-xl bg-amber-500/12 text-amber-500 flex items-center justify-center">
              <Trophy className="w-4 h-4" />
            </div>
          </div>
          <p className="text-xl sm:text-2xl font-extrabold text-foreground tabular-nums tracking-tight">
            {selectedSummary.bestMonth
              ? formatVnd(selectedSummary.bestMonth.amount, { masked: maskAmounts })
              : formatVnd(0, { masked: maskAmounts })}
          </p>
          <p className="text-[11px] text-muted-foreground">
            {selectedSummary.bestMonth
              ? `Đạt đỉnh vào Tháng ${selectedSummary.bestMonth.month}/${selectedYear}`
              : `Chưa có khoản góp nào trong năm ${selectedYear}`}
          </p>
        </div>

        {/* KPI 4: Tổng tích lũy mọi năm */}
        <div className="rounded-2xl bg-card border border-primary/25 p-4 shadow-xs space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Tổng tích lũy mọi năm
            </span>
            <div className="w-8 h-8 rounded-xl bg-primary/12 text-primary flex items-center justify-center">
              <PiggyBank className="w-4 h-4" />
            </div>
          </div>
          <p className="text-xl sm:text-2xl font-extrabold text-primary tabular-nums tracking-tight">
            {formatVnd(grandTotalAllYears, { masked: maskAmounts })}
          </p>
          <p className="text-[11px] text-muted-foreground">
            Gộp qua <strong className="text-foreground/90">{activeYearsCount}</strong> năm •{" "}
            <strong className="text-foreground/90">{entries.length}</strong> khoản tiết kiệm
          </p>
        </div>
      </div>

      {/* Bố cục chính 2 cột trên PC: Trái = Panel Nhập tiền tiết kiệm | Phải = Bảng tổng hợp 12 tháng & Đối chiếu các năm */}
      <div className="grid grid-cols-1 xl:grid-cols-[380px_minmax(0,1fr)] gap-5 items-start">
        {/* Cột trái: Form nhập tiền tiết kiệm theo tháng */}
        <section className="bg-card rounded-3xl border border-border/80 p-4 sm:p-5 shadow-xs space-y-4 xl:sticky xl:top-20 overflow-hidden min-w-0">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-border/60">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
                <Plus className="w-5 h-5 stroke-[2.5]" />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-bold text-foreground leading-tight">
                  Nhập tiền tiết kiệm
                </h2>
                <p className="text-[11px] text-muted-foreground">
                  Ghi nhận số tiền bạn để dành trong tháng
                </p>
              </div>
            </div>
          </div>

          <form onSubmit={handleCreateEntry} className="space-y-4">
            {/* Chọn Tháng & Năm */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1.5">
                <label
                  htmlFor="savings-form-month"
                  className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground"
                >
                  Tháng
                </label>
                <select
                  id="savings-form-month"
                  value={formMonth}
                  onChange={(e) => {
                    const m = Number(e.target.value);
                    setFormMonth(m);
                    if (formYear === currentYear && m === currentMonth) {
                      setFormDate(getTodayIso());
                    } else {
                      setFormDate(`${formYear}-${String(m).padStart(2, "0")}-01`);
                    }
                  }}
                  className="w-full px-3 py-2.5 rounded-xl bg-secondary/45 hover:bg-secondary/65 border border-border/80 text-sm font-semibold text-foreground focus:outline-none focus:border-emerald-500 cursor-pointer"
                >
                  {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => (
                    <option key={m} value={m} className="bg-card text-foreground">
                      Tháng {m}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="savings-form-year"
                  className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground"
                >
                  Năm
                </label>
                <select
                  id="savings-form-year"
                  value={formYear}
                  onChange={(e) => setFormYear(Number(e.target.value))}
                  className="w-full px-3 py-2.5 rounded-xl bg-secondary/45 hover:bg-secondary/65 border border-border/80 text-sm font-semibold text-foreground focus:outline-none focus:border-emerald-500 cursor-pointer"
                >
                  {yearOptions.map((y) => (
                    <option key={y} value={y} className="bg-card text-foreground">
                      Năm {y}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Ô nhập số tiền nổi bật có tự động format 1.000.000 & đọc tiếng Việt */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="savings-form-amount"
                  className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground"
                >
                  Số tiền tiết kiệm (VNĐ) <span className="text-rose-500">*</span>
                </label>
                {parsedFormAmount > 0 && (
                  <button
                    type="button"
                    onClick={() => setFormAmountRaw("")}
                    className="text-[11px] font-semibold text-muted-foreground hover:text-rose-500 cursor-pointer"
                  >
                    Xóa số
                  </button>
                )}
              </div>

              <div className="relative">
                <input
                  ref={amountInputRef}
                  id="savings-form-amount"
                  type="text"
                  inputMode="numeric"
                  value={formAmountRaw}
                  onChange={(e) => {
                    const parsed = parseMoneyInput(e.target.value);
                    setFormAmountRaw(parsed > 0 ? formatMoneyInput(parsed) : "");
                  }}
                  placeholder="VD: 5.000.000"
                  className="w-full pl-4 pr-14 py-3.5 rounded-2xl bg-secondary/45 hover:bg-secondary/60 focus:bg-background border border-border/80 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none text-xl font-extrabold tabular-nums text-foreground placeholder:text-muted-foreground/50 transition-all"
                />
                <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-extrabold text-emerald-500">
                  VNĐ
                </span>
              </div>

              {amountVietnameseText ? (
                <p className="text-xs text-emerald-500 font-semibold pl-1">
                  ≈ {amountVietnameseText}
                </p>
              ) : (
                <p className="text-[11px] text-muted-foreground pl-1">
                  Nhập số tiền hoặc bấm nhanh các mốc bên dưới để cộng dồn
                </p>
              )}

              {/* Các nút cộng nhanh số tiền (1 hàng gọn đều trên Mobile & PC) */}
              <div className="grid grid-cols-5 sm:flex sm:flex-wrap items-center gap-1.5 pt-0.5">
                {QUICK_ADD_PRESETS.map((preset) => (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() =>
                      setFormAmountRaw(formatMoneyInput(parsedFormAmount + preset.value))
                    }
                    className="px-1.5 sm:px-2.5 py-2 sm:py-1.5 rounded-xl bg-secondary/70 hover:bg-emerald-500/15 hover:text-emerald-500 border border-border/60 hover:border-emerald-500/35 text-[11px] font-bold transition-all active:scale-95 cursor-pointer touch-manipulation text-center whitespace-nowrap"
                  >
                    <span className="sm:hidden">{preset.label}</span>
                    <span className="hidden sm:inline">{preset.fullLabel}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Ngày gửi & Ghi chú */}
            <div className="space-y-3 min-w-0">
              <div className="space-y-1.5 min-w-0">
                <label
                  htmlFor="savings-form-date"
                  className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground"
                >
                  Ngày gửi tiết kiệm
                </label>
                <div className="w-full min-w-0 overflow-hidden rounded-xl border border-border/80 bg-secondary/45 focus-within:bg-background focus-within:border-emerald-500 transition-colors">
                  <input
                    id="savings-form-date"
                    type="date"
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className="block w-full min-w-0 max-w-full box-border appearance-none bg-transparent px-3.5 py-2.5 text-sm sm:text-xs font-semibold text-foreground focus:outline-none text-left"
                  />
                </div>
              </div>

              <div className="space-y-1.5 min-w-0">
                <label
                  htmlFor="savings-form-note"
                  className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground"
                >
                  Ghi chú (tùy chọn)
                </label>
                <input
                  id="savings-form-note"
                  type="text"
                  maxLength={120}
                  value={formNote}
                  onChange={(e) => setFormNote(e.target.value)}
                  placeholder="VD: Trích lương tháng, thưởng dự án, gửi sổ..."
                  className="block w-full min-w-0 max-w-full box-border px-3.5 py-2.5 rounded-xl bg-secondary/45 focus:bg-background border border-border/80 focus:border-emerald-500 focus:outline-none text-sm sm:text-xs text-foreground placeholder:text-muted-foreground/60"
                />
              </div>
            </div>

            {/* Nút hành động chính đồng bộ LiquidGlassButton theo quy tắc GEMINI.md */}
            <div className="pt-1">
              <LiquidGlassButton
                type="submit"
                id="btn-save-savings-entry"
                variant="neon-green"
                isSubmitting={isCreating}
                disabled={parsedFormAmount <= 0 || isCreating}
                idleText="Lưu khoản tiết kiệm"
                loadingText="Đang lưu..."
                successText="Đã lưu!"
                btnWidth="100%"
                btnHeight="44px"
                className={parsedFormAmount <= 0 ? "opacity-55" : undefined}
              />
            </div>
          </form>
        </section>

        {/* Cột phải: Bảng tổng hợp 12 tháng, Đối chiếu các năm & Chi tiết giao dịch */}
        <section className="bg-card rounded-3xl border border-border/80 shadow-xs overflow-hidden min-w-0">
          {/* Thanh Tab chuyển bảng */}
          <div className="p-3.5 sm:p-4 border-b border-border/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="Chế độ xem bảng tiết kiệm"
              className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-secondary/60 border border-border/60 w-full sm:w-auto"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "monthly"}
                onClick={() => setActiveTab("monthly")}
                className={cn(
                  "min-w-0 py-2 px-1.5 sm:px-3 rounded-lg text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 sm:gap-1.5 transition-all cursor-pointer whitespace-nowrap overflow-hidden",
                  activeTab === "monthly"
                    ? "bg-card text-emerald-500 shadow-xs border border-border/70"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Table2 className="w-3.5 h-3.5 shrink-0 hidden sm:block" />
                <span className="sm:hidden truncate">12 tháng</span>
                <span className="hidden sm:inline">12 tháng ({selectedYear})</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "yearly"}
                onClick={() => setActiveTab("yearly")}
                className={cn(
                  "min-w-0 py-2 px-1.5 sm:px-3 rounded-lg text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 sm:gap-1.5 transition-all cursor-pointer whitespace-nowrap overflow-hidden",
                  activeTab === "yearly"
                    ? "bg-card text-primary shadow-xs border border-border/70"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <TrendingUp className="w-3.5 h-3.5 shrink-0 hidden sm:block" />
                <span className="sm:hidden truncate">Các năm</span>
                <span className="hidden sm:inline">Đối chiếu năm</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "details"}
                onClick={() => setActiveTab("details")}
                className={cn(
                  "min-w-0 py-2 px-1.5 sm:px-3 rounded-lg text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 sm:gap-1.5 transition-all cursor-pointer whitespace-nowrap overflow-hidden",
                  activeTab === "details"
                    ? "bg-card text-foreground shadow-xs border border-border/70"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <History className="w-3.5 h-3.5 shrink-0 hidden sm:block" />
                <span className="truncate">Chi tiết ({selectedSummary.entryCount})</span>
              </button>
            </div>

            {activeTab === "details" && (
              <select
                value={detailMonthFilter}
                onChange={(e) =>
                  setDetailMonthFilter(e.target.value === "all" ? "all" : Number(e.target.value))
                }
                aria-label="Lọc chi tiết theo tháng"
                className="px-3 py-2 rounded-xl bg-secondary/50 border border-border/80 text-xs font-semibold text-foreground focus:outline-none focus:border-primary cursor-pointer"
              >
                <option value="all" className="bg-card text-foreground">
                  Tất cả tháng ({selectedYear})
                </option>
                {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => (
                  <option key={m} value={m} className="bg-card text-foreground">
                    Chỉ Tháng {m}/{selectedYear}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* TAB 1: Bảng tổng hợp 12 tháng của năm đang chọn */}
          {activeTab === "monthly" && (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[560px]">
                <thead>
                  <tr className="border-b border-border/70 bg-secondary/30 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    <th className="py-3 px-4">Tháng</th>
                    <th className="py-3 px-3 text-center">Lượt góp</th>
                    <th className="py-3 px-4 text-right">Tổng tiết kiệm</th>
                    <th className="py-3 px-4 w-36 hidden md:table-cell">Tỷ trọng</th>
                    <th className="py-3 px-4">Ghi chú</th>
                    <th className="py-3 px-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50 text-xs sm:text-[13px]">
                  {selectedSummary.months.map((row) => {
                    const isCurrentMonthRow =
                      selectedYear === currentYear && row.month === currentMonth;
                    const barWidth =
                      row.totalAmount > 0
                        ? Math.max(6, Math.round((row.totalAmount / maxMonthAmount) * 100))
                        : 0;
                    const sharePct =
                      selectedSummary.totalAmount > 0
                        ? ((row.totalAmount / selectedSummary.totalAmount) * 100).toFixed(1)
                        : "0.0";

                    return (
                      <tr
                        key={row.month}
                        className={cn(
                          "transition-colors hover:bg-secondary/35",
                          isCurrentMonthRow && "bg-emerald-500/[0.05]"
                        )}
                      >
                        <td className="py-3 px-4 whitespace-nowrap font-semibold text-foreground">
                          <div className="flex items-center gap-2">
                            <span>Tháng {row.month}</span>
                            {isCurrentMonthRow && (
                              <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 text-[10px] font-bold">
                                Hiện tại
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-center tabular-nums text-muted-foreground">
                          {row.entryCount > 0 ? (
                            <span className="px-2 py-0.5 rounded-full bg-secondary text-foreground font-bold text-[11px]">
                              {row.entryCount}
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap tabular-nums font-bold">
                          {row.totalAmount > 0 ? (
                            <span className="text-emerald-600 dark:text-emerald-400">
                              {formatVnd(row.totalAmount, { masked: maskAmounts })}
                            </span>
                          ) : (
                            <span className="text-muted-foreground/50 font-normal">0 ₫</span>
                          )}
                        </td>
                        <td className="py-3 px-4 hidden md:table-cell">
                          <div className="flex items-center gap-2">
                            <div className="flex-1 h-1.5 rounded-full bg-secondary overflow-hidden">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-300"
                                style={{ width: `${barWidth}%` }}
                              />
                            </div>
                            <span className="text-[10.5px] text-muted-foreground tabular-nums w-9 text-right">
                              {sharePct}%
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-4 max-w-[220px]">
                          <p
                            className="text-xs text-muted-foreground truncate"
                            title={row.notesPreview}
                          >
                            {row.notesPreview || "—"}
                          </p>
                        </td>
                        <td className="py-3 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleQuickSelectMonth(row.month)}
                              className="px-2 py-1 rounded-lg bg-emerald-500/10 hover:bg-emerald-500 text-emerald-600 dark:text-emerald-400 hover:text-white text-[11px] font-bold transition-colors cursor-pointer"
                              title={`Thêm tiền tiết kiệm cho Tháng ${row.month}/${selectedYear}`}
                            >
                              + Nhập
                            </button>
                            {row.entryCount > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setDetailMonthFilter(row.month);
                                  setActiveTab("details");
                                }}
                                className="px-2 py-1 rounded-lg bg-secondary/70 hover:bg-secondary text-muted-foreground hover:text-foreground text-[11px] font-semibold transition-colors cursor-pointer"
                                title={`Xem chi tiết các khoản Tháng ${row.month}`}
                              >
                                Xem
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-emerald-500/30 bg-emerald-500/[0.08] font-extrabold text-sm">
                    <td className="py-3.5 px-4 text-foreground">
                      TỔNG NĂM {selectedYear}
                    </td>
                    <td className="py-3.5 px-3 text-center tabular-nums text-foreground">
                      {selectedSummary.entryCount}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap tabular-nums text-emerald-500 text-base">
                      {formatVnd(selectedSummary.totalAmount, { masked: maskAmounts })}
                    </td>
                    <td className="py-3.5 px-4 hidden md:table-cell text-xs text-emerald-500 font-bold">
                      100%
                    </td>
                    <td colSpan={2} className="py-3.5 px-4 text-xs font-semibold text-muted-foreground">
                      TB {formatVnd(selectedSummary.averagePerMonth, { masked: maskAmounts })}/tháng
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          {/* TAB 2: Bảng đối chiếu tổng hợp theo từng năm */}
          {activeTab === "yearly" && (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[540px]">
                <thead>
                  <tr className="border-b border-border/70 bg-secondary/30 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    <th className="py-3 px-4">Năm</th>
                    <th className="py-3 px-3 text-center">Tháng có góp</th>
                    <th className="py-3 px-4 text-right">TB / tháng</th>
                    <th className="py-3 px-4 text-right">Tổng cả năm</th>
                    <th className="py-3 px-4 text-center">So với năm trước</th>
                    <th className="py-3 px-4 text-right">Xem chi tiết</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/50 text-xs sm:text-[13px]">
                  {yearlySummaries.map((summary) => {
                    const isSelected = summary.year === selectedYear;
                    return (
                      <tr
                        key={summary.year}
                        className={cn(
                          "transition-colors hover:bg-secondary/35",
                          isSelected && "bg-primary/[0.06]"
                        )}
                      >
                        <td className="py-3.5 px-4 font-extrabold text-foreground whitespace-nowrap">
                          <div className="flex items-center gap-2">
                            <span>Năm {summary.year}</span>
                            {summary.year === currentYear && (
                              <span className="px-1.5 py-0.5 rounded-full bg-primary/15 text-primary text-[10px] font-bold">
                                Năm nay
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-center tabular-nums text-muted-foreground">
                          <strong className="text-foreground">{summary.activeMonths}</strong>/12 tháng
                        </td>
                        <td className="py-3.5 px-4 text-right tabular-nums text-muted-foreground whitespace-nowrap">
                          {formatVnd(summary.averagePerMonth, { masked: maskAmounts })}
                        </td>
                        <td className="py-3.5 px-4 text-right tabular-nums font-extrabold whitespace-nowrap">
                          <span
                            className={
                              summary.totalAmount > 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-muted-foreground/50 font-normal"
                            }
                          >
                            {formatVnd(summary.totalAmount, { masked: maskAmounts })}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-center whitespace-nowrap">
                          {summary.growthPercent === null ? (
                            <span className="text-muted-foreground/60">—</span>
                          ) : (
                            <span
                              className={cn(
                                "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums",
                                summary.growthPercent >= 0
                                  ? "bg-emerald-500/12 text-emerald-500"
                                  : "bg-rose-500/12 text-rose-500"
                              )}
                            >
                              {summary.growthPercent >= 0 ? (
                                <TrendingUp className="w-3 h-3" />
                              ) : (
                                <TrendingDown className="w-3 h-3" />
                              )}
                              {summary.growthPercent >= 0 ? "+" : ""}
                              {summary.growthPercent}%
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedYear(summary.year);
                              setActiveTab("monthly");
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-secondary/70 hover:bg-primary hover:text-white text-xs font-semibold transition-colors cursor-pointer"
                          >
                            <span>Mở bảng</span>
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-primary/30 bg-primary/[0.08] font-extrabold text-sm">
                    <td className="py-3.5 px-4 text-foreground">TỔNG TÍCH LŨY</td>
                    <td className="py-3.5 px-3 text-center text-xs text-muted-foreground">
                      {activeYearsCount} năm có góp
                    </td>
                    <td className="py-3.5 px-4 text-right text-xs text-muted-foreground">
                      {entries.length} lượt góp
                    </td>
                    <td className="py-3.5 px-4 text-right tabular-nums text-primary text-base whitespace-nowrap">
                      {formatVnd(grandTotalAllYears, { masked: maskAmounts })}
                    </td>
                    <td colSpan={2} className="py-3.5 px-4 text-right text-xs text-muted-foreground">
                      Xuất Excel để xem ma trận 12 tháng × nhiều năm
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          {/* TAB 3: Danh sách chi tiết từng khoản tiết kiệm */}
          {activeTab === "details" && (
            <div className="p-4 space-y-2.5">
              {yearEntriesFiltered.length === 0 ? (
                <div className="py-12 text-center space-y-2">
                  <div className="w-12 h-12 rounded-2xl bg-secondary/70 text-muted-foreground flex items-center justify-center mx-auto">
                    <PiggyBank className="w-6 h-6" />
                  </div>
                  <p className="text-sm font-bold text-foreground">
                    Chưa có khoản tiết kiệm nào
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {detailMonthFilter === "all"
                      ? `Hãy nhập khoản tiết kiệm đầu tiên cho năm ${selectedYear} ở khung bên trái.`
                      : `Chưa có khoản nào trong Tháng ${detailMonthFilter}/${selectedYear}.`}
                  </p>
                </div>
              ) : (
                yearEntriesFiltered.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-3 p-3.5 rounded-2xl border border-border/75 bg-secondary/20 hover:bg-secondary/40 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-11 h-11 rounded-xl bg-emerald-500/12 border border-emerald-500/25 text-emerald-500 flex flex-col items-center justify-center shrink-0">
                        <span className="text-[9.5px] font-bold uppercase leading-none">
                          Tháng
                        </span>
                        <span className="text-sm font-extrabold leading-tight tabular-nums">
                          {entry.month}
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm sm:text-base font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">
                            {formatVnd(entry.amount, { masked: maskAmounts })}
                          </span>
                          <span
                            className="text-[11px] text-muted-foreground tabular-nums"
                            suppressHydrationWarning
                          >
                            • Ngày {entry.saved_date}
                          </span>
                        </div>
                        <p className="text-xs text-muted-foreground truncate mt-0.5">
                          {entry.note || `Tiết kiệm tháng ${entry.month}/${entry.year}`}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {confirmDeleteId === entry.id ? (
                        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-rose-500/10 border border-rose-500/30">
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteEntry(entry.id);
                              setConfirmDeleteId(null);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-rose-500 hover:bg-rose-600 text-white text-[11px] font-bold cursor-pointer"
                          >
                            Xóa
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 rounded-lg hover:bg-secondary text-muted-foreground text-[11px] font-semibold cursor-pointer"
                          >
                            Hủy
                          </button>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => setEditingEntry(entry)}
                            className="w-8 h-8 rounded-xl hover:bg-primary/12 text-muted-foreground hover:text-primary flex items-center justify-center transition-colors cursor-pointer"
                            title="Chỉnh sửa khoản này"
                            aria-label="Chỉnh sửa"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(entry.id)}
                            className="w-8 h-8 rounded-xl hover:bg-rose-500/12 text-muted-foreground hover:text-rose-500 flex items-center justify-center transition-colors cursor-pointer"
                            title="Xóa khoản này"
                            aria-label="Xóa"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </section>
      </div>

      {/* Modal Cài đặt Mật khẩu & Mục tiêu năm */}
      <SavingsSecurityModal
        open={isSecurityModalOpen}
        settings={settings}
        isSaving={isSavingSettings}
        onClose={() => setIsSecurityModalOpen(false)}
        onEnableLock={async (pwd, mode) => {
          await enablePasswordLock(pwd, mode);
          // Đánh dấu đã mở khóa cho phiên vừa cài để không bị đẩy ra ngay lập tức
          handleMarkUnlocked();
        }}
        onChangeLock={changePasswordLock}
        onDisableLock={disablePasswordLock}
        onUpdateYearlyGoal={updateYearlyGoal}
      />

      {/* Modal Chỉnh sửa khoản tiết kiệm */}
      <SavingsEntryModal
        entry={editingEntry}
        isSaving={isUpdating}
        onClose={() => setEditingEntry(null)}
        onSave={updateEntry}
      />
    </div>
  );
}
