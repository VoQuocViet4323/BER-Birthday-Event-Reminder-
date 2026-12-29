"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  Eye,
  EyeOff,
  Lock,
  ShieldCheck,
  Target,
  Unlock,
  X,
} from "lucide-react";
import { SavingsSettings } from "@/types/savings";
import {
  formatMoneyInput,
  parseMoneyInput,
  readMoneyInVietnamese,
} from "@/lib/savings-utils";
import { LiquidGlassButton } from "@/components/ui/liquid-glass-button";
import { cn } from "@/lib/utils";

interface SavingsSecurityModalProps {
  open: boolean;
  settings: SavingsSettings;
  isSaving?: boolean;
  onClose: () => void;
  onEnableLock: (newPassword: string) => Promise<void>;
  onChangeLock: (currentPassword: string, newPassword: string) => Promise<void>;
  onDisableLock: (currentPassword: string) => Promise<void>;
  onUpdateYearlyGoal: (goalAmount: number) => Promise<void>;
}

export function SavingsSecurityModal({
  open,
  settings,
  isSaving = false,
  onClose,
  onEnableLock,
  onChangeLock,
  onDisableLock,
  onUpdateYearlyGoal,
}: SavingsSecurityModalProps) {
  const [mounted, setMounted] = useState(false);
  const [activeTab, setActiveTab] = useState<"password" | "goal">("password");
  const [passwordAction, setPasswordAction] = useState<"change" | "disable">("change");

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);

  const [goalRaw, setGoalRaw] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setErrorMsg(null);
    setPasswordAction("change");
    setGoalRaw(settings.yearly_goal > 0 ? formatMoneyInput(settings.yearly_goal) : "");
  }, [open, settings.yearly_goal]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting && !isSaving) onClose();
    };
    document.addEventListener("keydown", handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", handleKey);
    };
  }, [open, submitting, isSaving, onClose]);

  if (!mounted || typeof document === "undefined") return null;

  const busy = submitting || isSaving;
  const parsedGoal = parseMoneyInput(goalRaw);
  const goalText = readMoneyInVietnamese(parsedGoal);

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setErrorMsg(null);

    try {
      setSubmitting(true);
      if (!settings.lock_enabled) {
        if (newPassword.trim().length < 4) {
          throw new Error("Mật khẩu phải có ít nhất 4 ký tự.");
        }
        if (newPassword.trim() !== confirmPassword.trim()) {
          throw new Error("Xác nhận mật khẩu chưa trùng khớp.");
        }
        await onEnableLock(newPassword.trim());
      } else if (passwordAction === "change") {
        if (!currentPassword.trim()) {
          throw new Error("Vui lòng nhập mật khẩu hiện tại.");
        }
        if (newPassword.trim().length < 4) {
          throw new Error("Mật khẩu mới phải có ít nhất 4 ký tự.");
        }
        if (newPassword.trim() !== confirmPassword.trim()) {
          throw new Error("Xác nhận mật khẩu mới chưa trùng khớp.");
        }
        await onChangeLock(currentPassword.trim(), newPassword.trim());
      } else {
        if (!currentPassword.trim()) {
          throw new Error("Vui lòng nhập mật khẩu hiện tại để tắt khóa.");
        }
        await onDisableLock(currentPassword.trim());
      }

      setTimeout(() => {
        onClose();
      }, 450);
    } catch (err: any) {
      setErrorMsg(err?.message || "Không thể cập nhật mật khẩu bảo vệ.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setErrorMsg(null);
    try {
      setSubmitting(true);
      await onUpdateYearlyGoal(parsedGoal);
      setTimeout(() => {
        onClose();
      }, 450);
    } catch (err: any) {
      setErrorMsg(err?.message || "Không thể lưu mục tiêu tiết kiệm năm.");
    } finally {
      setSubmitting(false);
    }
  };

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="savings-security-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={() => {
            if (!busy) onClose();
          }}
          className="fixed inset-0 z-[125] bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <motion.div
            key="savings-security-panel"
            initial={{ opacity: 0, y: 24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.96 }}
            transition={{ type: "spring", damping: 28, stiffness: 360 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-card rounded-t-3xl sm:rounded-3xl border border-border shadow-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-border/70 bg-secondary/20">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-foreground leading-tight">
                    Cài đặt & Bảo mật tiết kiệm
                  </h2>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    {settings.lock_enabled
                      ? "Đang bật khóa mật khẩu riêng khi vào module"
                      : "Chưa bật khóa mật khẩu riêng"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className="w-8 h-8 rounded-full hover:bg-secondary flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Tabs chuyển Bảo mật mật khẩu / Mục tiêu năm */}
            <div className="px-5 pt-4">
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-secondary/60 border border-border/60">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab("password");
                    setErrorMsg(null);
                  }}
                  className={cn(
                    "py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer",
                    activeTab === "password"
                      ? "bg-card text-emerald-500 shadow-xs border border-border/70"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Khóa mật khẩu</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab("goal");
                    setErrorMsg(null);
                  }}
                  className={cn(
                    "py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer",
                    activeTab === "goal"
                      ? "bg-card text-primary shadow-xs border border-border/70"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <Target className="w-3.5 h-3.5" />
                  <span>Mục tiêu năm</span>
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="p-5">
              {activeTab === "password" ? (
                <form onSubmit={handlePasswordSubmit} className="space-y-4">
                  {settings.lock_enabled && (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setPasswordAction("change");
                          setErrorMsg(null);
                        }}
                        className={cn(
                          "py-2 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer",
                          passwordAction === "change"
                            ? "bg-emerald-500/12 border-emerald-500/40 text-emerald-500"
                            : "bg-secondary/30 border-border/70 text-muted-foreground hover:text-foreground"
                        )}
                      >
                        <Lock className="w-3.5 h-3.5" />
                        Đổi mật khẩu
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPasswordAction("disable");
                          setErrorMsg(null);
                        }}
                        className={cn(
                          "py-2 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer",
                          passwordAction === "disable"
                            ? "bg-rose-500/12 border-rose-500/40 text-rose-500"
                            : "bg-secondary/30 border-border/70 text-muted-foreground hover:text-foreground"
                        )}
                      >
                        <Unlock className="w-3.5 h-3.5" />
                        Tắt khóa
                      </button>
                    </div>
                  )}

                  {settings.lock_enabled && (
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                        Mật khẩu hiện tại <span className="text-rose-500">*</span>
                      </label>
                      <div className="relative">
                        <input
                          type={showPwd ? "text" : "password"}
                          value={currentPassword}
                          onChange={(e) => setCurrentPassword(e.target.value)}
                          placeholder="Nhập mật khẩu đang dùng..."
                          className="w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-secondary/40 focus:bg-background border border-border/80 focus:border-primary focus:outline-none text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPwd((v) => !v)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                  )}

                  {(!settings.lock_enabled || passwordAction === "change") && (
                    <>
                      <div className="space-y-1.5">
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                          {settings.lock_enabled ? "Mật khẩu mới" : "Đặt mật khẩu khóa"}{" "}
                          <span className="text-rose-500">*</span>
                        </label>
                        <div className="relative">
                          <input
                            type={showPwd ? "text" : "password"}
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder="Ít nhất 4 ký tự (PIN hoặc chữ)..."
                            className="w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-secondary/40 focus:bg-background border border-border/80 focus:border-emerald-500 focus:outline-none text-sm"
                          />
                          {!settings.lock_enabled && (
                            <button
                              type="button"
                              onClick={() => setShowPwd((v) => !v)}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground cursor-pointer"
                            >
                              {showPwd ? (
                                <EyeOff className="w-4 h-4" />
                              ) : (
                                <Eye className="w-4 h-4" />
                              )}
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                          Nhập lại mật khẩu <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type={showPwd ? "text" : "password"}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Nhập lại để xác nhận..."
                          className="w-full px-3.5 py-2.5 rounded-xl bg-secondary/40 focus:bg-background border border-border/80 focus:border-emerald-500 focus:outline-none text-sm"
                        />
                      </div>
                    </>
                  )}

                  {errorMsg && (
                    <div className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-rose-500/12 border border-rose-500/30 text-xs text-rose-500">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{errorMsg}</span>
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={onClose}
                      className="px-4 h-10 rounded-xl border border-border/80 bg-secondary/40 hover:bg-secondary text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                    >
                      Hủy
                    </button>
                    <LiquidGlassButton
                      type="submit"
                      variant={
                        settings.lock_enabled && passwordAction === "disable"
                          ? "default"
                          : "neon-green"
                      }
                      isSubmitting={busy}
                      disabled={busy}
                      idleText={
                        !settings.lock_enabled
                          ? "Bật khóa mật khẩu"
                          : passwordAction === "change"
                            ? "Lưu mật khẩu mới"
                            : "Tắt khóa bảo vệ"
                      }
                      loadingText="Đang lưu..."
                      successText="Đã lưu!"
                      btnWidth="178px"
                      btnHeight="42px"
                    />
                  </div>
                </form>
              ) : (
                <form onSubmit={handleGoalSubmit} className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                      Mục tiêu tiết kiệm cả năm (VNĐ)
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={goalRaw}
                        onChange={(e) => {
                          const parsed = parseMoneyInput(e.target.value);
                          setGoalRaw(parsed > 0 ? formatMoneyInput(parsed) : "");
                        }}
                        placeholder="VD: 100.000.000 (để trống nếu không đặt)"
                        className="w-full pl-3.5 pr-14 py-3 rounded-xl bg-secondary/40 focus:bg-background border border-border/80 focus:border-primary focus:outline-none text-base font-bold tabular-nums text-foreground"
                      />
                      <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-muted-foreground">
                        VNĐ
                      </span>
                    </div>
                    {goalText && (
                      <p className="text-[11px] text-emerald-500 font-medium pl-1">
                        ≈ {goalText}
                      </p>
                    )}

                    <div className="flex items-center gap-1.5 flex-wrap pt-1">
                      {[50_000_000, 100_000_000, 200_000_000, 500_000_000].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setGoalRaw(formatMoneyInput(preset))}
                          className="px-2.5 py-1 rounded-lg bg-secondary/70 hover:bg-primary/15 hover:text-primary border border-border/60 text-[11px] font-semibold transition-colors cursor-pointer"
                        >
                          {preset / 1_000_000} triệu
                        </button>
                      ))}
                    </div>
                  </div>

                  {errorMsg && (
                    <div className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-rose-500/12 border border-rose-500/30 text-xs text-rose-500">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{errorMsg}</span>
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={onClose}
                      className="px-4 h-10 rounded-xl border border-border/80 bg-secondary/40 hover:bg-secondary text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                    >
                      Hủy
                    </button>
                    <LiquidGlassButton
                      type="submit"
                      isSubmitting={busy}
                      disabled={busy}
                      idleText="Lưu mục tiêu"
                      loadingText="Đang lưu..."
                      successText="Đã lưu!"
                      btnWidth="156px"
                      btnHeight="42px"
                    />
                  </div>
                </form>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
