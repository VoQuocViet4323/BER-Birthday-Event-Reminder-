"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  Loader2,
  PencilLine,
  RotateCcw,
  User,
  Users,
  X,
} from "lucide-react";
import { FriendNetworkItem, NicknameScope } from "@/types/messenger";
import { cn } from "@/lib/utils";

interface NicknameModalProps {
  open: boolean;
  friend: FriendNetworkItem;
  isSaving?: boolean;
  onClose: () => void;
  onSave: (params: {
    friendshipId: string;
    targetUserId: string;
    nickname: string;
    scope: NicknameScope;
  }) => Promise<unknown>;
}

const MAX_NICKNAME_LENGTH = 40;

export function NicknameModal({
  open,
  friend,
  isSaving = false,
  onClose,
  onSave,
}: NicknameModalProps) {
  const [mounted, setMounted] = useState(false);
  const [scope, setScope] = useState<NicknameScope>("one_side");
  const [nickname, setNickname] = useState("");

  const originalFriendName = friend.original_display_name || friend.display_name;

  useEffect(() => {
    setMounted(true);
  }, []);

  // Tự động đồng bộ giá trị đang có khi mở modal hoặc đổi phạm vi 1 phía / 2 phía
  useEffect(() => {
    if (!open) return;
    if (scope === "one_side") {
      setNickname(friend.friend_nickname_private || "");
    } else {
      setNickname(friend.friend_nickname_shared || "");
    }
  }, [
    open,
    scope,
    friend.friend_nickname_private,
    friend.friend_nickname_shared,
  ]);

  // Reset mặc định khi mở mới
  useEffect(() => {
    if (open) {
      if (friend.friend_nickname_private) {
        setScope("one_side");
      } else if (friend.friend_nickname_shared) {
        setScope("both_sides");
      } else {
        setScope("one_side");
      }
    }
  }, [open, friend.friend_id, friend.friend_nickname_private, friend.friend_nickname_shared]);

  if (!mounted) return null;

  const currentSavedForSelection =
    scope === "one_side"
      ? friend.friend_nickname_private || ""
      : friend.friend_nickname_shared || "";

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isSaving) return;
    try {
      await onSave({
        friendshipId: friend.friendship_id,
        targetUserId: friend.friend_id,
        nickname: nickname.trim(),
        scope,
      });
      onClose();
    } catch {}
  };

  const handleClearNickname = async () => {
    if (isSaving) return;
    try {
      await onSave({
        friendshipId: friend.friendship_id,
        targetUserId: friend.friend_id,
        nickname: "",
        scope,
      });
      onClose();
    } catch {}
  };

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="nickname-modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={() => {
            if (!isSaving) onClose();
          }}
          className="fixed inset-0 z-[155] bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 14 }}
            transition={{ type: "spring", damping: 28, stiffness: 350 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-card rounded-3xl border border-border shadow-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-border/70 bg-secondary/20">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-2xl gradient-brand text-white flex items-center justify-center shrink-0 shadow-sm">
                  <PencilLine className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-bold text-sm text-foreground">Đặt biệt danh</h3>
                  <p className="text-[11px] text-muted-foreground truncate">
                    Đoạn chat với {originalFriendName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isSaving}
                onClick={onClose}
                className="w-8 h-8 rounded-full hover:bg-secondary flex items-center justify-center text-muted-foreground hover:text-foreground cursor-pointer disabled:opacity-50"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 space-y-4">
              {/* Chọn phạm vi áp dụng: 1 phía hoặc cả 2 phía */}
              <div className="space-y-2">
                <label className="text-[11.5px] font-bold text-foreground block">
                  Phạm vi hiển thị biệt danh
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setScope("one_side")}
                    className={cn(
                      "flex items-start gap-2.5 p-3 rounded-2xl border text-left transition-all cursor-pointer",
                      scope === "one_side"
                        ? "bg-primary/10 border-primary/50 ring-1 ring-primary/30"
                        : "bg-secondary/40 border-border/70 hover:bg-secondary/70"
                    )}
                  >
                    <div
                      className={cn(
                        "w-7 h-7 rounded-xl flex items-center justify-center shrink-0 mt-0.5",
                        scope === "one_side"
                          ? "bg-primary text-white"
                          : "bg-secondary text-muted-foreground"
                      )}
                    >
                      <User className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-foreground leading-tight">
                        Chỉ 1 phía
                      </p>
                      <p className="text-[10.5px] text-muted-foreground mt-0.5 leading-snug">
                        Chỉ mình bạn thấy, {originalFriendName} không thấy.
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setScope("both_sides")}
                    className={cn(
                      "flex items-start gap-2.5 p-3 rounded-2xl border text-left transition-all cursor-pointer",
                      scope === "both_sides"
                        ? "bg-primary/10 border-primary/50 ring-1 ring-primary/30"
                        : "bg-secondary/40 border-border/70 hover:bg-secondary/70"
                    )}
                  >
                    <div
                      className={cn(
                        "w-7 h-7 rounded-xl flex items-center justify-center shrink-0 mt-0.5",
                        scope === "both_sides"
                          ? "bg-primary text-white"
                          : "bg-secondary text-muted-foreground"
                      )}
                    >
                      <Users className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-foreground leading-tight">
                        Cả 2 phía
                      </p>
                      <p className="text-[10.5px] text-muted-foreground mt-0.5 leading-snug">
                        Cả bạn và {originalFriendName} đều thấy biệt danh này.
                      </p>
                    </div>
                  </button>
                </div>
              </div>

              {/* Ô nhập biệt danh */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="chat-nickname-input"
                    className="text-[11.5px] font-bold text-foreground"
                  >
                    Biệt danh của {originalFriendName}
                  </label>
                  <span className="text-[10.5px] text-muted-foreground font-medium">
                    {nickname.length}/{MAX_NICKNAME_LENGTH}
                  </span>
                </div>

                <div className="relative">
                  <input
                    id="chat-nickname-input"
                    type="text"
                    maxLength={MAX_NICKNAME_LENGTH}
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    placeholder={`Nhập biệt danh cho ${originalFriendName}...`}
                    autoFocus
                    className="w-full px-3.5 py-2.5 pr-9 rounded-2xl bg-secondary/70 border border-border/80 text-[15px] sm:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary/60 transition-all"
                  />
                  {nickname && (
                    <button
                      type="button"
                      onClick={() => setNickname("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full hover:bg-secondary flex items-center justify-center text-muted-foreground hover:text-foreground cursor-pointer"
                      aria-label="Xóa chữ"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Hiển thị thông tin biệt danh đang dùng hiện tại nếu có */}
                {(friend.friend_nickname_private || friend.friend_nickname_shared) && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {friend.friend_nickname_private && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-secondary text-[10.5px] text-muted-foreground">
                        <User className="w-3 h-3 text-primary" />
                        <span>1 phía: {friend.friend_nickname_private}</span>
                      </span>
                    )}
                    {friend.friend_nickname_shared && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-secondary text-[10.5px] text-muted-foreground">
                        <Users className="w-3 h-3 text-primary" />
                        <span>2 phía: {friend.friend_nickname_shared}</span>
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Thanh nút hành động */}
              <div className="flex items-center gap-2 pt-1">
                {currentSavedForSelection && (
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={handleClearNickname}
                    className="px-3 py-2.5 rounded-2xl bg-rose-500/10 hover:bg-rose-500/15 text-rose-500 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                    title="Gỡ biệt danh về tên gốc"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Gỡ</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={isSaving}
                  onClick={onClose}
                  className="flex-1 py-2.5 rounded-2xl bg-secondary hover:bg-secondary/80 text-foreground text-xs font-bold transition-colors cursor-pointer disabled:opacity-50"
                >
                  Hủy
                </button>

                <button
                  type="submit"
                  disabled={
                    isSaving || nickname.trim() === currentSavedForSelection.trim()
                  }
                  className="flex-1 py-2.5 rounded-2xl gradient-brand text-white text-xs font-bold shadow-soft hover:opacity-95 active:scale-[0.98] transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Đang lưu...</span>
                    </>
                  ) : (
                    <span>Lưu biệt danh</span>
                  )}
                </button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
