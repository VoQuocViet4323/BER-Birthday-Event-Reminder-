"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { AlertCircle, Eye, EyeOff, KeyRound, Lock, ShieldCheck } from "lucide-react";
import { LiquidGlassButton } from "@/components/ui/liquid-glass-button";

interface SavingsLockScreenProps {
  userEmail: string | null;
  onVerify: (password: string) => Promise<boolean>;
  onUnlocked: () => void;
  onResetLock: () => Promise<void>;
}

export function SavingsLockScreen({
  userEmail,
  onVerify,
  onUnlocked,
  onResetLock,
}: SavingsLockScreenProps) {
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [shakeCount, setShakeCount] = useState(0);

  // Luồng khôi phục khi quên mật khẩu module (xác minh bằng email tài khoản đang đăng nhập)
  const [showForgotMode, setShowForgotMode] = useState(false);
  const [confirmEmail, setConfirmEmail] = useState("");
  const [isResetting, setIsResetting] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = setTimeout(() => inputRef.current?.focus(), 80);
    return () => clearTimeout(t);
  }, [showForgotMode]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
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
        setErrorMsg("Mật khẩu không chính xác. Vui lòng thử lại.");
        setShakeCount((c) => c + 1);
        setPassword("");
        inputRef.current?.focus();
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

  return (
    <div className="min-h-[68vh] flex items-center justify-center py-8 px-2">
      <motion.div
        key={shakeCount}
        initial={{ opacity: 0, y: 12, x: shakeCount > 0 ? -8 : 0 }}
        animate={{ opacity: 1, y: 0, x: 0 }}
        transition={{ type: "spring", stiffness: 450, damping: 24 }}
        className="w-full max-w-md bg-card rounded-3xl border border-border/80 shadow-2xl overflow-hidden"
      >
        <div className="px-6 pt-7 pb-5 text-center bg-gradient-to-b from-emerald-500/[0.12] via-teal-500/[0.04] to-transparent">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-500 text-white flex items-center justify-center mx-auto shadow-lg shadow-emerald-500/20 mb-4">
            {showForgotMode ? <KeyRound className="w-7 h-7" /> : <Lock className="w-7 h-7" />}
          </div>
          <h1 className="text-xl font-bold text-foreground tracking-tight">
            {showForgotMode ? "Gỡ khóa mật khẩu tiết kiệm" : "Tiền tiết kiệm đang được khóa"}
          </h1>
          <p className="text-xs text-muted-foreground mt-1.5 leading-relaxed">
            {showForgotMode
              ? userEmail
                ? "Nhập đúng địa chỉ email tài khoản đang đăng nhập để xác nhận gỡ khóa bảo vệ."
                : "Xác nhận gỡ bỏ mật khẩu khóa để vào lại module Tiền tiết kiệm."
              : "Nhập mật khẩu bảo vệ riêng để xem số dư, lịch sử và bảng tổng hợp tiết kiệm của bạn."}
          </p>
        </div>

        <div className="px-6 pb-6">
          {!showForgotMode ? (
            <form onSubmit={handleUnlock} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="savings-unlock-password"
                  className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground"
                >
                  Mật khẩu bảo vệ
                </label>
                <div className="relative">
                  <input
                    ref={inputRef}
                    id="savings-unlock-password"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (errorMsg) setErrorMsg(null);
                    }}
                    placeholder="Nhập mật khẩu mở khóa..."
                    autoComplete="current-password"
                    className="w-full pl-4 pr-11 py-3 rounded-xl bg-secondary/45 focus:bg-background border border-border/80 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 focus:outline-none text-sm font-semibold text-foreground transition-all"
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

              <div className="flex items-center justify-between pt-2 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                  Mã hóa SHA-256 an toàn
                </span>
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
    </div>
  );
}
