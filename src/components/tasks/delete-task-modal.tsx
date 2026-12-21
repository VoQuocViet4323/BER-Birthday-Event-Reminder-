"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  Trash2,
  X,
} from "lucide-react";
import { TaskItem } from "@/types/tasks";
import {
  formatTaskDateTime,
  TASK_PRIORITY_META,
  TRASH_RETENTION_DAYS,
} from "@/lib/task-utils";
import { cn } from "@/lib/utils";

export type DeleteModalMode = "soft" | "permanent" | "empty_trash";

interface DeleteTaskModalProps {
  open: boolean;
  mode: DeleteModalMode;
  task: TaskItem | null;
  trashCount?: number;
  isDeleting?: boolean;
  onClose: () => void;
  onConfirm: () => Promise<unknown> | void;
}

export function DeleteTaskModal({
  open,
  mode,
  task,
  trashCount = 0,
  isDeleting = false,
  onClose,
  onConfirm,
}: DeleteTaskModalProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isDeleting) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = originalOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, isDeleting, onClose]);

  if (!mounted || typeof document === "undefined") return null;

  const isPermanent = mode === "permanent" || mode === "empty_trash";
  const isCompleted = task?.status === "completed";
  const priorityMeta = task
    ? TASK_PRIORITY_META[task.priority] || TASK_PRIORITY_META.medium
    : null;

  const heading =
    mode === "empty_trash"
      ? "Dọn sạch Thùng rác?"
      : mode === "permanent"
        ? "Xóa vĩnh viễn công việc?"
        : "Chuyển vào Thùng rác?";

  const description =
    mode === "empty_trash"
      ? `Toàn bộ ${trashCount} công việc cùng tất cả ảnh và tệp đính kèm trong Thùng rác sẽ bị xóa vĩnh viễn khỏi cơ sở dữ liệu & bộ nhớ lưu trữ để thu hồi dung lượng.`
      : mode === "permanent"
        ? "Công việc này cùng toàn bộ ảnh và tệp đính kèm sẽ bị xóa vĩnh viễn khỏi cơ sở dữ liệu & bộ nhớ lưu trữ ngay lập tức để thu hồi dung lượng."
        : `Công việc sẽ được giữ tạm trong Thùng rác ${TRASH_RETENTION_DAYS} ngày (vẫn khôi phục được), sau đó hệ thống sẽ tự động xóa vĩnh viễn cả công việc lẫn ảnh/tệp đính kèm để thu hồi dung lượng.`;

  const confirmLabel =
    mode === "empty_trash"
      ? "Xóa vĩnh viễn tất cả"
      : mode === "permanent"
        ? "Xóa vĩnh viễn"
        : "Chuyển vào Thùng rác";

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="delete-task-modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={() => {
            if (!isDeleting) onClose();
          }}
          className="fixed inset-0 z-[130] bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-3 sm:p-4"
        >
          <motion.div
            key="delete-task-modal-panel"
            initial={{ opacity: 0, y: 20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.95 }}
            transition={{ type: "spring", damping: 28, stiffness: 380 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-card rounded-3xl border border-border/80 shadow-2xl overflow-hidden"
          >
            {/* Header có ánh màu theo mức độ (Cam nhẹ cho Xóa tạm, Đỏ cho Xóa vĩnh viễn) */}
            <div
              className={cn(
                "relative px-5 pt-5 pb-4 bg-gradient-to-b to-transparent",
                isPermanent ? "from-rose-500/[0.12]" : "from-amber-500/[0.09]"
              )}
            >
              <button
                type="button"
                disabled={isDeleting}
                onClick={onClose}
                className="absolute right-3.5 top-3.5 w-8 h-8 rounded-full hover:bg-secondary/80 flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors cursor-pointer disabled:opacity-50"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="flex flex-col items-center text-center space-y-3">
                <div
                  className={cn(
                    "w-12 h-12 rounded-2xl border flex items-center justify-center shadow-xs",
                    isPermanent
                      ? "bg-rose-500/12 border-rose-500/25 text-rose-500"
                      : "bg-amber-500/12 border-amber-500/25 text-amber-500"
                  )}
                >
                  {isPermanent ? (
                    <AlertTriangle className="w-5 h-5" />
                  ) : (
                    <Trash2 className="w-5 h-5" />
                  )}
                </div>

                <div className="space-y-1">
                  <h3 className="text-base font-bold text-foreground tracking-tight">
                    {heading}
                  </h3>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {description}
                  </p>
                </div>
              </div>
            </div>

            {/* Thẻ xem trước công việc (khi xóa 1 công việc) + Cụm nút hành động */}
            <div className="px-5 pb-5 space-y-4">
              {task && mode !== "empty_trash" && (
                <div className="rounded-2xl bg-secondary/45 border border-border/70 p-3 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-bold text-foreground line-clamp-2 leading-snug">
                      {task.title}
                    </p>
                    {priorityMeta && (
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold border shrink-0",
                          priorityMeta.badgeClass
                        )}
                      >
                        <span className={cn("w-1.5 h-1.5 rounded-full", priorityMeta.dotClass)} />
                        {priorityMeta.label}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2.5 flex-wrap text-[10.5px] text-muted-foreground">
                    <span className="inline-flex items-center gap-1" suppressHydrationWarning>
                      <Clock className="w-3 h-3" />
                      {formatTaskDateTime(task.created_at)}
                    </span>
                    {isCompleted ? (
                      <span className="inline-flex items-center gap-1 text-emerald-500 font-semibold">
                        <CheckCircle2 className="w-3 h-3" />
                        Đã hoàn thành
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-amber-500 font-medium">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                        Đang thực hiện
                      </span>
                    )}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={onClose}
                  className="h-10 rounded-2xl bg-secondary/75 hover:bg-secondary border border-border/70 text-xs font-semibold text-foreground transition-all active:scale-[0.98] cursor-pointer disabled:opacity-50"
                >
                  Giữ lại
                </button>
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={async () => {
                    try {
                      await onConfirm();
                      onClose();
                    } catch {}
                  }}
                  className={cn(
                    "h-10 rounded-2xl text-white text-xs font-bold shadow-sm transition-all active:scale-[0.98] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 touch-manipulation",
                    isPermanent
                      ? "bg-rose-500 hover:bg-rose-600 shadow-rose-500/20"
                      : "bg-amber-500 hover:bg-amber-600 shadow-amber-500/20"
                  )}
                >
                  {isDeleting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Đang xử lý...</span>
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{confirmLabel}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
