"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  Eye,
  EyeOff,
  Hash,
  Keyboard,
  Lock,
  ShieldCheck,
  Target,
  Unlock,
  X,
} from "lucide-react";
import { SavingsSettings } from "@/types/savings";
import {
  formatMoneyInput,
  getSavingsLockMode,
  parseMoneyInput,
  readMoneyInVietnamese,
  SavingsLockMode,
} from "@/lib/savings-utils";
import { LiquidGlassButton } from "@/components/ui/liquid-glass-button";
import { cn } from "@/lib/utils";

interface SavingsSecurityModalProps {
  open: boolean;
  settings: SavingsSettings;
  isSaving?: boolean;
  onClose: () => void;
  onEnableLock: (newPassword: string, mode: SavingsLockMode) => Promise<void>;
  onChangeLock: (
    currentPassword: string,
    newPassword: string,
    mode: SavingsLockMode
  ) => Promise<void>;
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
  const [selectedLockMode, setSelectedLockMode] = useState<SavingsLockMode>("pin");

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);

  const [goalRaw, setGoalRaw] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const currentLockMode = getSavingsLockMode(settings.password_salt);

  // Kiểm tra trình duyệt hỗ trợ -webkit-text-security (Safari iOS / Chrome / Edge)
  // giúp dùng type="tel" + inputMode="numeric" để iPhone CHỈ bật bàn phím số 0-9 mà vẫn ẩn thành chấm tròn!
  const supportsWebkitTextSecurity = useMemo(() => {
    if (!mounted || typeof window === "undefined" || typeof CSS === "undefined") return false;
    try {
      return CSS.supports("-webkit-text-security", "disc");
    } catch {
      return false;
    }
  }, [mounted]);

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
    setSelectedLockMode(settings.lock_enabled ? currentLockMode : "pin");
    setGoalRaw(settings.yearly_goal > 0 ? formatMoneyInput(settings.yearly_goal) : "");
  }, [open, settings.yearly_goal, settings.lock_enabled, currentLockMode]);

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

  const getPinOrPasswordInputProps = (isNumericOnly: boolean) => {
    if (!isNumericOnly) {
      return {
        type: showPwd ? "text" : "password",
        inputMode: "text" as const,
        pattern: undefined,
        style: undefined,
      };
    }
    // Trên iOS Safari / Chrome Android: type="tel" + inputMode="numeric" + pattern="[0-9]*" ép mở bàn phím số 0-9
    // kết hợp WebkitTextSecurity: "disc" để che số PIN thành chấm tròn an toàn
    if (supportsWebkitTextSecurity) {
      return {
        type: "tel",
        inputMode: "numeric" as const,
        pattern: "[0-9]*",
        style: !showPwd
          ? ({ WebkitTextSecurity: "disc" } as React.CSSProperties)
          : undefined,
      };
    }
    return {
      type: showPwd ? "text" : "password",
      inputMode: "numeric" as const,
      pattern: "[0-9]*",
      style: undefined,
    };
  };

  const currentInputProps = getPinOrPasswordInputProps(currentLockMode === "pin");
  const newInputProps = getPinOrPasswordInputProps(selectedLockMode === "pin");

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setErrorMsg(null);

    try {
      setSubmitting(true);
      if (!settings.lock_enabled) {
        if (selectedLockMode === "pin") {
          if (!/^\d{4,12}$/.test(newPassword.trim())) {
            throw new Error("Mã PIN phải gồm từ 4 đến 12 chữ số (0–9).");
          }
        } else if (newPassword.trim().length < 4) {
          throw new Error("Mật khẩu phải có ít nhất 4 ký tự.");
        }
        if (newPassword.trim() !== confirmPassword.trim()) {
          throw new Error("Xác nhận mật khẩu chưa trùng khớp.");
        }
        await onEnableLock(newPassword.trim(), selectedLockMode);
      } else if (passwordAction === "change") {
        if (!currentPassword.trim()) {
          throw new Error("Vui lòng nhập mật khẩu/mã PIN hiện tại.");
        }
        if (selectedLockMode === "pin") {
          if (!/^\d{4,12}$/.test(newPassword.trim())) {
            throw new Error("Mã PIN mới phải gồm từ 4 đến 12 chữ số (0–9).");
          }
        } else if (newPassword.trim().length < 4) {
          throw new Error("Mật khẩu mới phải có ít nhất 4 ký tự.");
        }
        if (newPassword.trim() !== confirmPassword.trim()) {
          throw new Error("Xác nhận mật khẩu mới chưa trùng khớp.");
        }
        await onChangeLock(currentPassword.trim(), newPassword.trim(), selectedLockMode);
      } else {
        if (!currentPassword.trim()) {
          throw new Error("Vui lòng nhập mật khẩu/mã PIN hiện tại để tắt khóa.");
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
            className="w-full max-w-md bg-card rounded-t-3xl sm:rounded-3xl border border-border shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-border/70 bg-secondary/20 shrink-0">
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
                      ? currentLockMode === "pin"
                        ? "Đang bật khóa bằng Mã PIN số (bàn phím số Mobile)"
                        : "Đang bật khóa bằng Mật khẩu chữ & số"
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
            <div className="px-5 pt-4 shrink-0">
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
            <div className="p-5 overflow-y-auto">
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

                  {/* Chọn kiểu khóa: Mã PIN số (bàn phím số iPhone) vs Mật khẩu chữ & số */}
                  {(!settings.lock_enabled || passwordAction === "change") && (
                    <div className="space-y-1.5">
                      <span className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                        Kiểu bảo mật
                      </span>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedLockMode("pin");
                            setNewPassword((v) => v.replace(/\D/g, ""));
                            setConfirmPassword((v) => v.replace(/\D/g, ""));
                            setErrorMsg(null);
                          }}
                          className={cn(
                            "py-2.5 px-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer",
                            selectedLockMode === "pin"
                              ? "bg-emerald-500/12 border-emerald-500/45 text-emerald-500"
                              : "bg-secondary/30 border-border/70 text-muted-foreground hover:text-foreground"
                          )}
                        >
                          <Hash className="w-3.5 h-3.5 shrink-0" />
                          <span>Mã PIN (chỉ số)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedLockMode("password");
                            setErrorMsg(null);
                          }}
                          className={cn(
                            "py-2.5 px-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer",
                            selectedLockMode === "password"
                              ? "bg-primary/12 border-primary/45 text-primary"
                              : "bg-secondary/30 border-border/70 text-muted-foreground hover:text-foreground"
                          )}
                        >
                          <Keyboard className="w-3.5 h-3.5 shrink-0" />
                          <span>Chữ & số</span>
                        </button>
                      </div>
                      {selectedLockMode === "pin" && (
                        <p className="text-[11px] text-emerald-500/90 pl-0.5">
                          Trên Mobile sẽ hiển thị bàn phím số tròn kiểu iPhone (không hiện bàn phím chữ).
                        </p>
                      )}
                    </div>
                  )}

                  {settings.lock_enabled && (
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                        {currentLockMode === "pin" ? "Mã PIN hiện tại" : "Mật khẩu hiện tại"}{" "}
                        <span className="text-rose-500">*</span>
                      </label>
                      <div className="relative">
                        <input
                          {...currentInputProps}
                          maxLength={currentLockMode === "pin" ? 12 : 64}
                          value={currentPassword}
                          onChange={(e) => {
                            const raw = e.target.value;
                            setCurrentPassword(
                              currentLockMode === "pin" ? raw.replace(/\D/g, "") : raw
                            );
                          }}
                          placeholder={
                            currentLockMode === "pin"
                              ? "Nhập mã PIN đang dùng..."
                              : "Nhập mật khẩu đang dùng..."
                          }
                          className={cn(
                            "w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-secondary/40 focus:bg-background border border-border/80 focus:border-primary focus:outline-none text-sm",
                            currentLockMode === "pin" && "font-bold tracking-[0.2em] tabular-nums"
                          )}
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
                          {selectedLockMode === "pin"
                            ? settings.lock_enabled
                              ? "Mã PIN mới (4–12 chữ số)"
                              : "Đặt mã PIN (4–12 chữ số)"
                            : settings.lock_enabled
                              ? "Mật khẩu mới"
                              : "Đặt mật khẩu khóa"}{" "}
                          <span className="text-rose-500">*</span>
                        </label>
                        <div className="relative">
                          <input
                            {...newInputProps}
                            maxLength={selectedLockMode === "pin" ? 12 : 64}
                            value={newPassword}
                            onChange={(e) => {
                              const raw = e.target.value;
                              setNewPassword(
                                selectedLockMode === "pin" ? raw.replace(/\D/g, "") : raw
                              );
                            }}
                            placeholder={
                              selectedLockMode === "pin"
                                ? "VD: 2468 hoặc 123456..."
                                : "Ít nhất 4 ký tự..."
                            }
                            className={cn(
                              "w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-secondary/40 focus:bg-background border border-border/80 focus:border-emerald-500 focus:outline-none text-sm",
                              selectedLockMode === "pin" && "font-bold tracking-[0.2em] tabular-nums"
                            )}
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
                          {selectedLockMode === "pin" ? "Nhập lại mã PIN" : "Nhập lại mật khẩu"}{" "}
                          <span className="text-rose-500">*</span>
                        </label>
                        <input
                          {...newInputProps}
                          maxLength={selectedLockMode === "pin" ? 12 : 64}
                          value={confirmPassword}
                          onChange={(e) => {
                            const raw = e.target.value;
                            setConfirmPassword(
                              selectedLockMode === "pin" ? raw.replace(/\D/g, "") : raw
                            );
                          }}
                          placeholder="Nhập lại để xác nhận..."
                          className={cn(
                            "w-full px-3.5 py-2.5 rounded-xl bg-secondary/40 focus:bg-background border border-border/80 focus:border-emerald-500 focus:outline-none text-sm",
                            selectedLockMode === "pin" && "font-bold tracking-[0.2em] tabular-nums"
                          )}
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
                          ? selectedLockMode === "pin"
                            ? "Bật khóa mã PIN"
                            : "Bật khóa mật khẩu"
                          : passwordAction === "change"
                            ? selectedLockMode === "pin"
                              ? "Lưu mã PIN mới"
                              : "Lưu mật khẩu mới"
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
