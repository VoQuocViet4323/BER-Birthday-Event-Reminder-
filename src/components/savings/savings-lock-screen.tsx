"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  AlertCircle,
  ArrowLeft,
  Delete,
  Eye,
  EyeOff,
  Keyboard,
  KeyRound,
  Lock,
  ShieldCheck,
} from "lucide-react";
import { SavingsLockMode } from "@/lib/savings-utils";
import { LiquidGlassButton } from "@/components/ui/liquid-glass-button";
import { cn } from "@/lib/utils";

interface SavingsLockScreenProps {
  userEmail: string | null;
  lockMode?: SavingsLockMode;
  onVerify: (password: string) => Promise<boolean>;
  onUnlocked: () => void;
  onResetLock: () => Promise<void>;
}

const IPHONE_KEYPAD_KEYS: { digit: string; letters: string }[] = [
  { digit: "1", letters: "" },
  { digit: "2", letters: "ABC" },
  { digit: "3", letters: "DEF" },
  { digit: "4", letters: "GHI" },
  { digit: "5", letters: "JKL" },
  { digit: "6", letters: "MNO" },
  { digit: "7", letters: "PQRS" },
  { digit: "8", letters: "TUV" },
  { digit: "9", letters: "WXYZ" },
];

export function SavingsLockScreen({
  userEmail,
  lockMode = "pin",
  onVerify,
  onUnlocked,
  onResetLock,
}: SavingsLockScreenProps) {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [forceTextMode, setForceTextMode] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [shakeCount, setShakeCount] = useState(0);

  // Luồng khôi phục khi quên mật khẩu module (xác minh bằng email tài khoản đang đăng nhập)
  const [showForgotMode, setShowForgotMode] = useState(false);
  const [confirmEmail, setConfirmEmail] = useState("");
  const [isResetting, setIsResetting] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const isPinUi = lockMode === "pin" && !forceTextMode;

  useEffect(() => {
    setMounted(true);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  useEffect(() => {
    // Trên PC tự focus ô nhập; trên Mobile ở chế độ PIN dùng bàn phím số tròn iPhone nên không bật bàn phím hệ thống
    const isDesktop =
      typeof window !== "undefined" && window.matchMedia("(min-width: 640px)").matches;
    if (showForgotMode || !isPinUi || isDesktop) {
      const t = setTimeout(() => inputRef.current?.focus(), 80);
      return () => clearTimeout(t);
    }
  }, [showForgotMode, isPinUi]);

  const handleDigitPress = (digit: string) => {
    if (isVerifying) return;
    if (password.length >= 12) return;
    setErrorMsg(null);
    setPassword((prev) => prev + digit);
  };

  const handleBackspace = () => {
    if (isVerifying || password.length === 0) return;
    setErrorMsg(null);
    setPassword((prev) => prev.slice(0, -1));
  };

  const handleClearAll = () => {
    if (isVerifying || password.length === 0) return;
    setErrorMsg(null);
    setPassword("");
  };

  const handleUnlock = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!password.trim() || isVerifying) return;

    setIsVerifying(true);
    setErrorMsg(null);
    try {
      const ok = await onVerify(password);
      if (ok) {
        setTimeout(() => {
          onUnlocked();
        }, 320);
      } else {
        setErrorMsg(
          isPinUi
            ? "Mã PIN không chính xác. Vui lòng thử lại."
            : "Mật khẩu không chính xác. Vui lòng thử lại."
        );
        setShakeCount((c) => c + 1);
        setPassword("");
        const isDesktop =
          typeof window !== "undefined" && window.matchMedia("(min-width: 640px)").matches;
        if (!isPinUi || isDesktop) {
          inputRef.current?.focus();
        }
      }
    } catch {
      setErrorMsg("Không thể xác thực mật khẩu lúc này.");
    } finally {
      setIsVerifying(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isResetting) return;

    if (userEmail) {
      if (confirmEmail.trim().toLowerCase() !== userEmail.trim().toLowerCase()) {
        setErrorMsg("Email xác nhận chưa khớp với tài khoản đang đăng nhập.");
        return;
      }
    }

    setIsResetting(true);
    setErrorMsg(null);
    try {
      await onResetLock();
      onUnlocked();
    } catch (err: any) {
      setErrorMsg(err?.message || "Không thể gỡ khóa mật khẩu.");
    } finally {
      setIsResetting(false);
    }
  };

  const pinDotSlots = Math.max(4, Math.min(12, password.length || 4));

  if (!mounted || typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[120] bg-background/95 backdrop-blur-xl overflow-y-auto overscroll-contain flex flex-col items-center justify-center p-3 sm:p-6 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))]">
      <motion.div
        key={shakeCount}
        initial={{ opacity: 0, y: 18, scale: 0.96, x: shakeCount > 0 ? -8 : 0 }}
        animate={{ opacity: 1, y: 0, scale: 1, x: 0 }}
        transition={{ type: "spring", stiffness: 420, damping: 26 }}
        className="relative w-full max-w-[390px] sm:max-w-md bg-card rounded-3xl border border-border/80 shadow-2xl overflow-hidden my-auto"
      >
        {/* Nút Quay lại gọn ở góc trái trên để thoát khỏi màn hình khóa bất cứ lúc nào */}
        <button
          type="button"
          onClick={() => {
            if (typeof window !== "undefined" && window.history.length > 1) {
              router.back();
            } else {
              router.push("/dashboard");
            }
          }}
          className="absolute left-3.5 top-3.5 z-10 inline-flex items-center gap-1 px-2.5 h-8 rounded-full bg-secondary/75 hover:bg-secondary border border-border/60 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors cursor-pointer touch-manipulation"
          aria-label="Quay lại"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Quay lại</span>
        </button>

        <div className="px-5 sm:px-6 pt-11 sm:pt-12 pb-3.5 sm:pb-5 text-center bg-gradient-to-b from-emerald-500/[0.12] via-teal-500/[0.04] to-transparent">
          <div className="w-11 h-11 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-500 text-white flex items-center justify-center mx-auto shadow-lg shadow-emerald-500/20 mb-2.5 sm:mb-4">
            {showForgotMode ? (
              <KeyRound className="w-5 h-5 sm:w-7 sm:h-7" />
            ) : (
              <Lock className="w-5 h-5 sm:w-7 sm:h-7" />
            )}
          </div>
          <h1 className="text-lg sm:text-xl font-bold text-foreground tracking-tight">
            {showForgotMode
              ? "Gỡ khóa mật khẩu tiết kiệm"
              : "Tiền tiết kiệm đang được khóa"}
          </h1>
          <p className="text-[11.5px] sm:text-xs text-muted-foreground mt-1 leading-relaxed">
            {showForgotMode
              ? userEmail
                ? "Nhập đúng địa chỉ email tài khoản đang đăng nhập để xác nhận gỡ khóa bảo vệ."
                : "Xác nhận gỡ bỏ mật khẩu khóa để vào lại module Tiền tiết kiệm."
              : isPinUi
                ? "Nhập mã PIN bảo vệ để xem số dư, lịch sử và bảng tổng hợp tiết kiệm."
                : "Nhập mật khẩu bảo vệ riêng để xem số dư, lịch sử và bảng tổng hợp tiết kiệm."}
          </p>
        </div>

        <div className="px-5 sm:px-6 pb-5 sm:pb-6">
          {!showForgotMode ? (
            <form onSubmit={handleUnlock} className="space-y-3.5 sm:space-y-4">
              {/* GIAO DIỆN MOBILE CHẾ ĐỘ MÃ PIN: Chấm tròn PIN + Bàn phím số tròn chuẩn iPhone (không bật bàn phím chữ) */}
              {isPinUi && (
                <div className="sm:hidden space-y-3.5">
                  {/* Khung hiển thị chấm tròn PIN / số PIN */}
                  <div className="relative flex items-center justify-center min-h-[48px] px-10 py-2 rounded-2xl bg-secondary/45 border border-border/80">
                    {password.length === 0 ? (
                      <div className="flex items-center gap-3">
                        {[0, 1, 2, 3].map((idx) => (
                          <span
                            key={idx}
                            className="w-3 h-3 rounded-full border-2 border-muted-foreground/40"
                          />
                        ))}
                      </div>
                    ) : showPassword ? (
                      <span className="text-xl font-extrabold tracking-[0.28em] text-foreground tabular-nums">
                        {password}
                      </span>
                    ) : (
                      <div className="flex items-center gap-2.5 flex-wrap justify-center">
                        {Array.from({ length: pinDotSlots }).map((_, idx) => {
                          const filled = idx < password.length;
                          return (
                            <span
                              key={idx}
                              className={cn(
                                "w-3 h-3 rounded-full transition-all duration-150",
                                filled
                                  ? "bg-emerald-500 scale-110 shadow-[0_0_10px_rgba(16,185,129,0.55)]"
                                  : "border-2 border-muted-foreground/35"
                              )}
                            />
                          );
                        })}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg hover:bg-secondary text-muted-foreground hover:text-foreground flex items-center justify-center transition-colors cursor-pointer touch-manipulation"
                      aria-label={showPassword ? "Ẩn mã PIN" : "Hiện mã PIN"}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  {errorMsg && (
                    <div className="flex items-start gap-2 px-3 py-2 rounded-xl bg-rose-500/12 border border-rose-500/30 text-xs text-rose-500">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{errorMsg}</span>
                    </div>
                  )}

                  {/* Bàn phím số tròn chuẩn iPhone (1..9, Xóa, 0, Backspace) */}
                  <div className="grid grid-cols-3 gap-2.5 max-w-[244px] mx-auto pt-0.5 select-none">
                    {IPHONE_KEYPAD_KEYS.map((k) => (
                      <button
                        key={k.digit}
                        type="button"
                        disabled={isVerifying}
                        onClick={() => handleDigitPress(k.digit)}
                        className="w-[68px] h-[68px] mx-auto rounded-full bg-secondary/80 dark:bg-white/[0.08] hover:bg-secondary dark:hover:bg-white/[0.14] active:bg-emerald-500/25 active:scale-90 border border-border/75 dark:border-white/10 shadow-sm flex flex-col items-center justify-center transition-all duration-100 cursor-pointer touch-manipulation"
                      >
                        <span className="text-[24px] font-semibold leading-none text-foreground tabular-nums">
                          {k.digit}
                        </span>
                        <span className="text-[8.5px] font-bold tracking-[0.16em] text-muted-foreground mt-1 min-h-[10px]">
                          {k.letters}
                        </span>
                      </button>
                    ))}

                    {/* Hàng 4: Xóa hết | Số 0 | Xóa 1 số */}
                    <button
                      type="button"
                      disabled={isVerifying || password.length === 0}
                      onClick={handleClearAll}
                      className="w-[68px] h-[68px] mx-auto rounded-full hover:bg-secondary/60 active:scale-90 text-xs font-bold text-muted-foreground hover:text-foreground disabled:opacity-30 flex items-center justify-center transition-all cursor-pointer touch-manipulation"
                      aria-label="Xóa toàn bộ mã PIN"
                    >
                      Xóa
                    </button>

                    <button
                      type="button"
                      disabled={isVerifying}
                      onClick={() => handleDigitPress("0")}
                      className="w-[68px] h-[68px] mx-auto rounded-full bg-secondary/80 dark:bg-white/[0.08] hover:bg-secondary dark:hover:bg-white/[0.14] active:bg-emerald-500/25 active:scale-90 border border-border/75 dark:border-white/10 shadow-sm flex flex-col items-center justify-center transition-all duration-100 cursor-pointer touch-manipulation"
                    >
                      <span className="text-[24px] font-semibold leading-none text-foreground tabular-nums">
                        0
                      </span>
                      <span className="text-[10px] font-bold text-muted-foreground mt-0.5 leading-none">
                        +
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={isVerifying || password.length === 0}
                      onClick={handleBackspace}
                      className="w-[68px] h-[68px] mx-auto rounded-full hover:bg-secondary/60 active:scale-90 text-foreground/85 disabled:opacity-30 flex items-center justify-center transition-all cursor-pointer touch-manipulation"
                      aria-label="Xóa một số"
                    >
                      <Delete className="w-5 h-5" />
                    </button>
                  </div>
                </div>
              )}

              {/* Ô NHẬP CHUẨN (luôn hiện trên PC; hoặc hiện trên Mobile khi dùng mật khẩu chữ) */}
              <div className={cn("space-y-3", isPinUi && "hidden sm:block")}>
                <div className="space-y-1.5">
                  <label
                    htmlFor="savings-unlock-password"
                    className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground"
                  >
                    {isPinUi ? "Mã PIN bảo vệ (chỉ số)" : "Mật khẩu bảo vệ"}
                  </label>
                  <div className="relative">
                    <input
                      ref={inputRef}
                      id="savings-unlock-password"
                      type={showPassword ? "text" : "password"}
                      inputMode={isPinUi ? "numeric" : "text"}
                      pattern={isPinUi ? "[0-9]*" : undefined}
                      maxLength={isPinUi ? 12 : 64}
                      value={password}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setPassword(isPinUi ? raw.replace(/\D/g, "") : raw);
                        if (errorMsg) setErrorMsg(null);
                      }}
                      placeholder={isPinUi ? "Nhập mã PIN số..." : "Nhập mật khẩu mở khóa..."}
                      autoComplete="current-password"
                      className={cn(
                        "w-full pl-4 pr-11 py-3 rounded-xl bg-secondary/45 focus:bg-background border border-border/80 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none text-sm font-semibold text-foreground transition-all",
                        isPinUi && "tracking-[0.22em] tabular-nums"
                      )}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg hover:bg-secondary text-muted-foreground hover:text-foreground flex items-center justify-center transition-colors cursor-pointer"
                      aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {errorMsg && (
                  <div className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-rose-500/12 border border-rose-500/30 text-xs text-rose-500">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                )}
              </div>

              <div className="pt-1 flex justify-center">
                <LiquidGlassButton
                  type="submit"
                  variant="neon-green"
                  isSubmitting={isVerifying}
                  disabled={!password.trim() || isVerifying}
                  idleText="Mở khóa sổ tiết kiệm"
                  loadingText="Đang kiểm tra..."
                  successText="Đã mở khóa!"
                  btnWidth="100%"
                  btnHeight="44px"
                  className={!password.trim() ? "opacity-55" : undefined}
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 text-[11px] text-muted-foreground flex-wrap">
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                  Mã hóa SHA-256
                </span>

                <div className="flex items-center gap-3">
                  {lockMode === "pin" && (
                    <button
                      type="button"
                      onClick={() => {
                        setForceTextMode((v) => !v);
                        setPassword("");
                        setErrorMsg(null);
                      }}
                      className="inline-flex items-center gap-1 font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      <Keyboard className="w-3 h-3" />
                      <span>{forceTextMode ? "Dùng bàn phím số" : "Nhập chữ?"}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setShowForgotMode(true);
                      setErrorMsg(null);
                    }}
                    className="font-semibold text-primary hover:underline cursor-pointer"
                  >
                    Quên mật khẩu?
                  </button>
                </div>
              </div>
            </form>
          ) : (
            <form onSubmit={handleReset} className="space-y-4">
              {userEmail && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="savings-reset-email"
                    className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground"
                  >
                    Email tài khoản đang đăng nhập
                  </label>
                  <input
                    ref={inputRef}
                    id="savings-reset-email"
                    type="email"
                    value={confirmEmail}
                    onChange={(e) => {
                      setConfirmEmail(e.target.value);
                      if (errorMsg) setErrorMsg(null);
                    }}
                    placeholder={userEmail.replace(/(^.).*(@.*$)/, "$1***$2")}
                    className="w-full px-4 py-3 rounded-xl bg-secondary/45 focus:bg-background border border-border/80 focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none text-sm text-foreground transition-all"
                  />
                </div>
              )}

              {errorMsg && (
                <div className="flex items-start gap-2 px-3 py-2.5 rounded-xl bg-rose-500/12 border border-rose-500/30 text-xs text-rose-500">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={isResetting}
                  onClick={() => {
                    setShowForgotMode(false);
                    setErrorMsg(null);
                  }}
                  className="px-4 h-11 rounded-xl border border-border/80 bg-secondary/50 hover:bg-secondary text-xs font-semibold text-foreground transition-colors cursor-pointer"
                >
                  Quay lại
                </button>
                <LiquidGlassButton
                  type="submit"
                  isSubmitting={isResetting}
                  disabled={isResetting || (Boolean(userEmail) && !confirmEmail.trim())}
                  idleText="Xác nhận gỡ khóa"
                  loadingText="Đang gỡ..."
                  successText="Đã gỡ khóa!"
                  btnWidth="100%"
                  btnHeight="44px"
                />
              </div>
            </form>
          )}
        </div>
      </motion.div>
    </div>,
    document.body
  );
}
