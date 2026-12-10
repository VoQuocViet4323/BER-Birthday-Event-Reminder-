"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import {
  Check,
  CheckCircle2,
  Clock,
  Pencil,
  Trash2,
  Timer,
  RotateCcw,
} from "lucide-react";
import { TaskItem } from "@/types/tasks";
import {
  formatTaskDateTime,
  formatTaskDuration,
  sanitizeTaskHtml,
  TASK_PRIORITY_META,
} from "@/lib/task-utils";
import { cn } from "@/lib/utils";

interface TaskCardProps {
  task: TaskItem;
  isEditing?: boolean;
  onToggleComplete: (task: TaskItem) => void;
  onEdit: (task: TaskItem) => void;
  onDelete: (task: TaskItem) => void;
}

export function TaskCard({
  task,
  isEditing = false,
  onToggleComplete,
  onEdit,
  onDelete,
}: TaskCardProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);

  const isCompleted = task.status === "completed";
  const priorityMeta = TASK_PRIORITY_META[task.priority] || TASK_PRIORITY_META.medium;
  const safeHtml = sanitizeTaskHtml(task.content_html || "");
  const createdLabel = formatTaskDateTime(task.created_at);
  const completedLabel = formatTaskDateTime(task.completed_at);
  const durationLabel = isCompleted
    ? formatTaskDuration(task.created_at, task.completed_at)
    : "";

  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.97 }}
      transition={{ duration: 0.18 }}
      className={cn(
        "group relative rounded-2xl border p-4 transition-all",
        isEditing
          ? "bg-primary/[0.06] border-primary/60 ring-2 ring-primary/20 shadow-sm"
          : isCompleted
            ? "bg-card/70 border-emerald-500/25 hover:border-emerald-500/45"
            : "bg-card border-border/80 hover:border-primary/40 shadow-xs hover:shadow-sm"
      )}
    >
      <div className="flex items-start gap-3.5">
        {/* Nút Tích Xanh hoàn thành / hoàn tác */}
        <button
          type="button"
          onClick={() => onToggleComplete(task)}
          className={cn(
            "mt-0.5 w-7 h-7 rounded-full border-2 flex items-center justify-center shrink-0 transition-all active:scale-90 cursor-pointer touch-manipulation group/check",
            isCompleted
              ? "bg-emerald-500 border-emerald-500 text-white shadow-sm ring-4 ring-emerald-500/15 hover:bg-emerald-600 hover:border-emerald-600"
              : "border-border/90 bg-background hover:border-emerald-500 hover:bg-emerald-500/10"
          )}
          title={
            isCompleted
              ? "Bấm để chuyển lại sang Công việc đang làm"
              : "Bấm tích xanh để hoàn thành công việc"
          }
          aria-label={isCompleted ? "Bỏ đánh dấu hoàn thành" : "Đánh dấu hoàn thành"}
          aria-pressed={isCompleted}
        >
          <Check
            className={cn(
              "w-4 h-4 stroke-[3] transition-all",
              isCompleted
                ? "text-white scale-100"
                : "text-emerald-500/35 group-hover/check:text-emerald-500 group-hover/check:scale-110"
            )}
          />
        </button>

        {/* Nội dung chính của công việc */}
        <div className="flex-1 min-w-0 space-y-2">
          {/* Hàng tiêu đề + ưu tiên + nút hành động */}
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h3
                  className={cn(
                    "text-sm sm:text-[15px] font-bold leading-snug break-words transition-colors",
                    isCompleted
                      ? "line-through text-muted-foreground"
                      : "text-foreground"
                  )}
                >
                  {task.title}
                </h3>

                <span
                  className={cn(
                    "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold border shrink-0",
                    priorityMeta.badgeClass
                  )}
                >
                  <span className={cn("w-1.5 h-1.5 rounded-full", priorityMeta.dotClass)} />
                  {priorityMeta.label}
                </span>

                {isEditing && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-primary/15 text-primary border border-primary/30 shrink-0">
                    Đang sửa
                  </span>
                )}
              </div>
            </div>

            {/* Cụm nút thao tác bên phải (Sửa / Xóa) */}
            <div className="flex items-center gap-1 shrink-0">
              {!confirmDelete ? (
                <>
                  <button
                    type="button"
                    onClick={() => onEdit(task)}
                    className="w-8 h-8 rounded-xl flex items-center justify-center text-muted-foreground hover:text-primary hover:bg-primary/10 active:scale-95 transition-all cursor-pointer touch-manipulation"
                    title="Chỉnh sửa công việc"
                    aria-label="Chỉnh sửa công việc"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="w-8 h-8 rounded-xl flex items-center justify-center text-muted-foreground hover:text-rose-500 hover:bg-rose-500/10 active:scale-95 transition-all cursor-pointer touch-manipulation"
                    title="Xóa công việc"
                    aria-label="Xóa công việc"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </>
              ) : (
                <div className="flex items-center gap-1 bg-rose-500/10 border border-rose-500/25 rounded-xl p-0.5 pl-2">
                  <span className="text-[11px] font-bold text-rose-500 whitespace-nowrap">
                    Xóa?
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDelete(false);
                      onDelete(task);
                    }}
                    className="px-2 py-1 rounded-lg bg-rose-500 hover:bg-rose-600 text-white text-[11px] font-bold transition-colors cursor-pointer"
                  >
                    Có
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="px-2 py-1 rounded-lg bg-card hover:bg-secondary text-muted-foreground text-[11px] font-semibold transition-colors cursor-pointer"
                  >
                    Hủy
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Nội dung chi tiết Rich Text (giữ nguyên đậm, nghiêng, gạch chân, màu chữ, danh sách) */}
          {safeHtml && (
            <div
              className={cn(
                "task-richtext text-xs sm:text-[13.5px] leading-relaxed rounded-xl px-3 py-2 bg-secondary/30 border border-border/40",
                isCompleted ? "text-muted-foreground/85" : "text-foreground/90"
              )}
              dangerouslySetInnerHTML={{ __html: safeHtml }}
            />
          )}

          {/* Thanh thông tin thời gian tạo & thời gian hoàn thành rõ ràng */}
          <div className="pt-1.5 flex items-center justify-between gap-2 flex-wrap border-t border-border/40 text-[11px]">
            <div className="flex items-center gap-x-3 gap-y-1 flex-wrap">
              {/* Thời gian tạo */}
              <span
                className="inline-flex items-center gap-1 text-muted-foreground"
                suppressHydrationWarning
              >
                <Clock className="w-3 h-3 text-muted-foreground/80 shrink-0" />
                <span>
                  Tạo lúc:{" "}
                  <strong className="font-semibold text-foreground/85 tabular-nums">
                    {createdLabel || "Vừa xong"}
                  </strong>
                </span>
              </span>

              {/* Thời gian kết thúc khi bấm hoàn thành */}
              {isCompleted && completedLabel ? (
                <span
                  className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400"
                  suppressHydrationWarning
                >
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Hoàn thành:{" "}
                    <strong className="font-bold tabular-nums">{completedLabel}</strong>
                  </span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                  <span>Đang thực hiện</span>
                </span>
              )}

              {/* Khoảng thời gian hoàn thành */}
              {durationLabel && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] font-semibold">
                  <Timer className="w-3 h-3" />
                  {durationLabel}
                </span>
              )}
            </div>

            {/* Nút nhanh hoàn thành / mở lại rõ nghĩa ở góc dưới bên phải */}
            <button
              type="button"
              onClick={() => onToggleComplete(task)}
              className={cn(
                "inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all active:scale-95 cursor-pointer touch-manipulation whitespace-nowrap",
                isCompleted
                  ? "bg-secondary/70 hover:bg-secondary text-muted-foreground hover:text-foreground"
                  : "bg-emerald-500/10 hover:bg-emerald-500 text-emerald-600 dark:text-emerald-400 hover:text-white border border-emerald-500/25 hover:border-emerald-500"
              )}
            >
              {isCompleted ? (
                <>
                  <RotateCcw className="w-3 h-3" />
                  <span>Làm lại</span>
                </>
              ) : (
                <>
                  <Check className="w-3 h-3 stroke-[2.75]" />
                  <span>Hoàn thành</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </motion.article>
  );
}
