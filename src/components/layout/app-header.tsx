"use client";

import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { useState, useRef, useEffect } from "react";
import { ThemeToggle } from "@/components/common/theme-toggle";
import { CommandMenu } from "./command-menu";
import { NotificationBellDropdown } from "./notification-bell-dropdown";
import { useUserSettings } from "@/hooks/use-user-settings";
import { useMessengerNetwork } from "@/hooks/use-messenger";
import { useTasks } from "@/hooks/use-tasks";
import { createClient } from "@/lib/supabase/client";
import { LogOut, Settings, Sparkles, ShieldCheck, RefreshCw, MessageCircle, ClipboardList, PiggyBank } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";

interface AppHeaderProps {
  onOpenCreateModal?: () => void;
}

export function AppHeader({ onOpenCreateModal }: AppHeaderProps) {
  const { profile } = useUserSettings();
  const { totalBadgeCount } = useMessengerNetwork();
  const { inProgressCount } = useTasks();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const router = useRouter();
  const supabase = createClient();
  const dropdownRef = useRef<HTMLDivElement>(null);

  const handleRefreshPage = () => {
    setIsRefreshing(true);
    window.location.reload();
  };

  const isAdmin = profile?.role === "admin";

  useEffect(() => {
    function handlePointerDown(e: MouseEvent | TouchEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown, { passive: true });
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
    };
  }, []);

  const handleSignOut = async () => {
    if (isSigningOut) return;
    setIsSigningOut(true);

    try {
      const isRemembered = localStorage.getItem("ber_remember_me") === "true";
      if (!isRemembered) {
        localStorage.removeItem("ber_remembered_username");
        localStorage.removeItem("ber_remembered_password");
        localStorage.removeItem("ber_remember_me");
      }
      localStorage.removeItem("ber-user-profile");
      localStorage.removeItem("ber-user-settings");
      localStorage.removeItem("ber-local-events");
      // Khóa lại phiên Tiền tiết kiệm khi đăng xuất
      for (let i = sessionStorage.length - 1; i >= 0; i -= 1) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith("ber-savings-unlocked:")) {
          sessionStorage.removeItem(k);
        }
      }
    } catch (e) {
      console.error("Lỗi xóa thông tin ghi nhớ khi đăng xuất:", e);
    }

    try {
      // Giới hạn timeout 1.2s tránh mạng lag làm treo UI
      const signOutPromise = supabase.auth.signOut();
      const timeoutPromise = new Promise((resolve) => setTimeout(resolve, 1200));
      await Promise.race([signOutPromise, timeoutPromise]);
    } catch {
      // Ignored if offline/local
    }

    // Đóng dropdown và chuyển hướng trang chủ mượt mà
    setMenuOpen(false);
    window.location.replace("/");
  };

  return (
      <header className="sticky top-0 z-40 w-full border-b border-border/60 bg-background/80 backdrop-blur-md">
        <div className="w-full flex items-center justify-between h-16 px-3 sm:px-6 lg:px-8 gap-2">
          {/* Logo & Brand Name */}
          <Link href="/dashboard" className="flex items-center gap-1.5 sm:gap-2.5 group min-w-0">
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl gradient-brand flex items-center justify-center text-white text-base sm:text-xl shadow-soft group-hover:scale-105 transition-transform shrink-0">
              🎂
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="font-extrabold text-[13px] sm:text-base md:text-lg tracking-tight bg-gradient-to-r from-purple-600 via-pink-600 to-rose-500 bg-clip-text text-transparent whitespace-nowrap">
                  Nhắc Sự Kiện
                </span>
                <span className="hidden sm:inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-primary/10 text-primary">
                  <Sparkles className="w-2.5 h-2.5" /> Pro
                </span>
                {isAdmin && (
                  <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-gradient-to-r from-amber-500/20 to-rose-500/20 text-amber-500 border border-amber-500/30">
                    <ShieldCheck className="w-3 h-3" /> Admin
                  </span>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground hidden sm:block">
                Không bao giờ lỡ ngày quan trọng
              </p>
            </div>
          </Link>

          {/* Thanh tìm kiếm & Hành động */}
          <div className="flex items-center gap-1 sm:gap-2.5 shrink-0">
            {isAdmin && (
              <Link
                href="/admin"
                className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-500/15 via-orange-500/15 to-rose-500/15 border border-amber-500/30 text-amber-500 hover:text-amber-400 text-xs font-bold hover:scale-105 transition-transform shadow-xs"
                title="Mở Bảng điều khiển Quản trị"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Quản trị</span>
              </Link>
            )}

            <CommandMenu onOpenCreateModal={onOpenCreateModal} />

            {/* Nút Tải lại toàn bộ trang (Refresh) */}
            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              onClick={handleRefreshPage}
              disabled={isRefreshing}
              className="relative w-8 h-8 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl flex items-center justify-center bg-secondary/80 hover:bg-secondary text-foreground hover:text-primary transition-all active:scale-95 border border-border/70 focus-visible:outline-2 focus-visible:outline-primary cursor-pointer shadow-xs group"
              title="Tải lại toàn bộ trang"
              aria-label="Tải lại toàn bộ trang"
            >
              <RefreshCw
                className={`w-4 h-4 sm:w-5 sm:h-5 text-foreground/80 group-hover:text-primary transition-all duration-300 ${isRefreshing ? "animate-spin text-primary" : "group-hover:rotate-180"
                  }`}
              />
            </motion.button>

            {/* Nút mở nhanh Công việc trên Mobile/Tablet (vì PC đã có ở Sidebar trái) */}
            <Link
              href="/tasks"
              className={cn(
                "lg:hidden relative w-8 h-8 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl flex items-center justify-center transition-all active:scale-95 border focus-visible:outline-2 focus-visible:outline-primary cursor-pointer shadow-xs touch-manipulation",
                pathname === "/tasks"
                  ? "gradient-brand text-white border-transparent shadow-soft"
                  : "bg-secondary/80 hover:bg-secondary text-foreground hover:text-primary border-border/70"
              )}
              title="Công việc cần làm"
              aria-label="Mở Công việc"
            >
              <ClipboardList className="w-4 h-4 sm:w-5 sm:h-5" />
              {inProgressCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-primary text-white text-[10px] font-extrabold flex items-center justify-center shadow-sm ring-2 ring-background">
                  {inProgressCount > 9 ? "9+" : inProgressCount}
                </span>
              )}
            </Link>

            {/* Nút mở nhanh Tiền tiết kiệm trên Tablet (Mobile có sẵn trong menu Avatar, PC có ở Sidebar) */}
            <Link
              href="/savings"
              className={cn(
                "hidden sm:flex lg:hidden relative w-10 h-10 rounded-2xl items-center justify-center transition-all active:scale-95 border focus-visible:outline-2 focus-visible:outline-primary cursor-pointer shadow-xs touch-manipulation",
                pathname === "/savings"
                  ? "bg-gradient-to-br from-emerald-500 to-teal-500 text-white border-transparent shadow-soft"
                  : "bg-secondary/80 hover:bg-secondary text-foreground hover:text-emerald-500 border-border/70"
              )}
              title="Tiền tiết kiệm"
              aria-label="Mở Tiền tiết kiệm"
            >
              <PiggyBank className="w-5 h-5" />
            </Link>

            {/* Nút mở nhanh Messenger (Hỗ trợ 1 chạm cho cả Mobile & PC kèm badge realtime) */}
            <Link
              href="/messenger"
              className={cn(
                "relative w-8 h-8 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl flex items-center justify-center transition-all active:scale-95 border focus-visible:outline-2 focus-visible:outline-primary cursor-pointer shadow-xs touch-manipulation",
                pathname === "/messenger"
                  ? "gradient-brand text-white border-transparent shadow-soft"
                  : "bg-secondary/80 hover:bg-secondary text-foreground hover:text-primary border-border/70"
              )}
              title="Messenger • Nhắn tin & Kết bạn"
              aria-label="Mở Messenger"
            >
              <MessageCircle className="w-4 h-4 sm:w-5 sm:h-5" />
              {totalBadgeCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold flex items-center justify-center shadow-sm ring-2 ring-background">
                  {totalBadgeCount > 9 ? "9+" : totalBadgeCount}
                </span>
              )}
            </Link>

            <NotificationBellDropdown />
            <ThemeToggle />

            {/* User Profile Menu */}
            <div className="relative" ref={dropdownRef}>
              <button
                type="button"
                onClick={() => setMenuOpen(!menuOpen)}
                className="flex items-center gap-2 p-0.5 sm:p-1 sm:pl-2 rounded-2xl hover:bg-secondary active:scale-95 transition-all duration-150 cursor-pointer touch-manipulation select-none"
                aria-label="Menu tài khoản"
              >
                <div className="text-right hidden sm:block">
                  <p className="text-xs font-semibold text-foreground leading-tight">
                    {profile?.display_name || "Người dùng"}
                  </p>
                  <p className="text-[10px] text-muted-foreground leading-tight flex items-center justify-end gap-1">
                    {isAdmin ? (
                      <span className="text-amber-500 font-bold">Quản trị viên</span>
                    ) : (
                      "Tài khoản cá nhân"
                    )}
                  </p>
                </div>
                <div className="w-9 h-9 rounded-xl gradient-brand flex items-center justify-center text-white font-bold text-sm shadow-soft overflow-hidden">
                  {profile?.avatar_url ? (
                    <img
                      src={profile.avatar_url}
                      alt={profile.display_name || "Avatar"}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span>{(profile?.display_name || "U").charAt(0).toUpperCase()}</span>
                  )}
                </div>
              </button>

              <AnimatePresence>
                {menuOpen && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.95, y: -4 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95, y: -4 }}
                    transition={{ duration: 0.15 }}
                    className="absolute right-0 mt-2 w-56 p-2 rounded-2xl bg-card/95 backdrop-blur-xl border border-border shadow-2xl z-50 text-xs font-medium space-y-1"
                  >
                    <div className="px-3 py-2 border-b border-border/50 mb-1">
                      <div className="flex items-center justify-between">
                        <p className="font-bold text-sm text-foreground">
                          {profile?.display_name || "Người dùng"}
                        </p>
                        {isAdmin && (
                          <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-500">
                            ADMIN
                          </span>
                        )}
                      </div>
                      {profile?.email ? (
                        <p className="text-muted-foreground truncate text-xs font-normal mt-0.5">
                          {profile.email}
                        </p>
                      ) : null}
                    </div>

                    {isAdmin && (
                      <Link
                        href="/admin"
                        onClick={() => setMenuOpen(false)}
                        className="flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-500/10 text-amber-500 font-bold hover:bg-amber-500/20 active:scale-[0.98] transition-all cursor-pointer touch-manipulation"
                      >
                        <ShieldCheck className="w-4 h-4 text-amber-500" />
                        <span>Bảng Quản Trị Hệ Thống</span>
                      </Link>
                    )}

                    <Link
                      href="/tasks"
                      onClick={() => setMenuOpen(false)}
                      className="flex items-center gap-2 px-3 py-2 rounded-xl text-foreground hover:bg-secondary active:scale-[0.98] transition-all cursor-pointer touch-manipulation"
                    >
                      <ClipboardList className="w-4 h-4 text-emerald-500" />
                      <span>Công việc cần làm</span>
                    </Link>

                    <Link
                      href="/savings"
                      onClick={() => setMenuOpen(false)}
                      className="flex items-center gap-2 px-3 py-2 rounded-xl text-foreground hover:bg-secondary active:scale-[0.98] transition-all cursor-pointer touch-manipulation"
                    >
                      <PiggyBank className="w-4 h-4 text-teal-500" />
                      <span>Tiền tiết kiệm</span>
                    </Link>

                    <Link
                      href="/settings"
                      onClick={() => setMenuOpen(false)}
                      className="flex items-center gap-2 px-3 py-2 rounded-xl text-foreground hover:bg-secondary active:scale-[0.98] transition-all cursor-pointer touch-manipulation"
                    >
                      <Settings className="w-4 h-4 text-primary" />
                      <span>Cài đặt & Hồ sơ</span>
                    </Link>

                    <div className="border-t border-border/50 pt-1 mt-1">
                      <button
                        type="button"
                        disabled={isSigningOut}
                        onClick={handleSignOut}
                        className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-destructive hover:bg-destructive/10 active:bg-destructive/20 active:scale-[0.97] transition-all cursor-pointer touch-manipulation disabled:opacity-60 select-none font-medium"
                      >
                        {isSigningOut ? (
                          <>
                            <div className="w-4 h-4 border-2 border-destructive border-t-transparent rounded-full animate-spin shrink-0" />
                            <span className="font-semibold">Đang đăng xuất...</span>
                          </>
                        ) : (
                          <>
                            <LogOut className="w-4 h-4 shrink-0" />
                            <span className="font-semibold">Đăng xuất</span>
                          </>
                        )}
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </header>
      );
}
