"use client";

import { forwardRef, useState } from "react";
import { motion } from "framer-motion";
import {
  AlertCircle,
  Bell,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Download,
  MailCheck,
  Paperclip,
  Pencil,
  Trash2,
  Timer,
  RotateCcw,
  ZoomIn,
} from "lucide-react";
import { TaskItem } from "@/types/tasks";
import {
  formatTaskDateTime,
  formatTaskDuration,
  getTaskDeadlineInfo,
  getTrashRemainingDays,
  sanitizeTaskHtml,
  TASK_PRIORITY_META,
} from "@/lib/task-utils";
import {
  formatAttachmentSize,
  getAttachmentBadgeTheme,
  normalizeTaskAttachments,
  triggerAttachmentDownload,
} from "@/lib/task-attachments";
import { TaskAttachmentLightbox } from "./task-attachment-lightbox";
import { LiquidGlassButton } from "@/components/ui/liquid-glass-button";
import { cn } from "@/lib/utils";

interface TaskCardProps {
  task: TaskItem;
  index?: number;
  isEditing?: boolean;
  onToggleComplete: (task: TaskItem) => void;
  onEdit: (task: TaskItem) => void;
  onDelete: (task: TaskItem) => void;
  onRestore?: (task: TaskItem) => void;
  onPermanentDelete?: (task: TaskItem) => void;
}

export const TaskCard = forwardRef<HTMLElement, TaskCardProps>(function TaskCard(
  {
    task,
    index = 0,
    isEditing = false,
    onToggleComplete,
    onEdit,
    onDelete,
    onRestore,
    onPermanentDelete,
  },
  ref
) {
  const [isCompletingAnim, setIsCompletingAnim] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const handleCompleteWithAnimation = () => {
    if (isCompletingAnim) return;
    setIsCompletingAnim(true);
    // Chạy hiệu ứng co giọt nước -> bật dấu tích xanh LiquidGlassButton rồi mới chuyển công việc sang Hoàn thành
    setTimeout(() => {
      setIsCompletingAnim(false);
      setTimeout(() => {
        onToggleComplete(task);
      }, 360);
    }, 260);
  };

  const isTrashed = Boolean(task.deleted_at);
  const isCompleted = task.status === "completed";
  const priorityMeta = TASK_PRIORITY_META[task.priority] || TASK_PRIORITY_META.medium;
  const safeHtml = sanitizeTaskHtml(task.content_html || "");
  const createdLabel = formatTaskDateTime(task.created_at);
  const completedLabel = formatTaskDateTime(task.completed_at);
  const deletedLabel = formatTaskDateTime(task.deleted_at);
  const trashDaysLeft = isTrashed ? getTrashRemainingDays(task.deleted_at) : 0;
  const dueLabel = formatTaskDateTime(task.due_at);
  const remindLabel = formatTaskDateTime(task.remind_at);
  const reminderSentLabel = formatTaskDateTime(task.reminder_sent_at);
  const deadlineInfo = isTrashed ? null : getTaskDeadlineInfo(task);
  const attachments = normalizeTaskAttachments(task.attachments);
  const imageAttachments = attachments.filter((a) => a.kind === "image");
  const fileAttachments = attachments.filter((a) => a.kind !== "image");
  const durationLabel = isCompleted
    ? formatTaskDuration(task.created_at, task.completed_at)
    : "";

  return (
    <motion.article
      ref={ref}
      layout="position"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.15, ease: "easeOut" } }}
      transition={{
        opacity: { duration: 0.2, ease: "easeOut" },
        y: { duration: 0.24, ease: [0.22, 1, 0.36, 1] },
        layout: { type: "spring", stiffness: 420, damping: 36, mass: 0.85 },
      }}
      className={cn(
        "group relative rounded-2xl border p-4 transition-colors duration-200 will-change-transform transform-gpu",
        isTrashed
          ? "bg-card/65 border-border/70 opacity-95 hover:border-rose-500/35"
          : isEditing
            ? "bg-primary/[0.06] border-primary/60 ring-2 ring-primary/20 shadow-sm"
            : isCompleted
              ? "bg-card/70 border-emerald-500/25 hover:border-emerald-500/45"
              : "bg-card border-border/80 hover:border-primary/40 shadow-xs hover:shadow-sm"
      )}
    >
      <div className="flex items-start gap-3.5">
        {/* Bên trái: Nút Tích Xanh (công việc hoạt động) hoặc Icon Thùng rác (khi đã xóa tạm) */}
        {isTrashed ? (
          <div className="mt-0.5 w-7 h-7 rounded-full bg-rose-500/10 border border-rose-500/25 text-rose-500 flex items-center justify-center shrink-0">
            <Trash2 className="w-3.5 h-3.5" />
          </div>
        ) : (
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
        )}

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

            {/* Cụm nút thao tác bên phải */}
            {!isTrashed && (
              <div className="flex items-center gap-1 shrink-0">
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
                  onClick={() => onDelete(task)}
                  className="w-8 h-8 rounded-xl flex items-center justify-center text-muted-foreground hover:text-rose-500 hover:bg-rose-500/10 active:scale-95 transition-all cursor-pointer touch-manipulation"
                  title="Chuyển vào Thùng rác"
                  aria-label="Chuyển vào Thùng rác"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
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

          {/* Ảnh & Tệp tin đính kèm của công việc */}
          {attachments.length > 0 && (
            <div className="space-y-2 pt-0.5">
              {/* Lưới ảnh thu gọn (bấm xem Lightbox toàn màn hình) */}
              {imageAttachments.length > 0 && (
                <div className="flex items-center gap-2 flex-wrap">
                  {imageAttachments.slice(0, 4).map((img, idx) => {
                    const remainingExtra = imageAttachments.length - 4;
                    const showMoreOverlay = idx === 3 && remainingExtra > 0;
                    return (
                      <button
                        key={img.id}
                        type="button"
                        onClick={() => setLightboxIndex(idx)}
                        className="group/img relative w-16 h-16 sm:w-[74px] sm:h-[74px] rounded-xl overflow-hidden border border-border/80 bg-secondary/40 shrink-0 cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/40"
                        title={`Xem ảnh ${img.name}`}
                      >
                        <img
                          src={img.url}
                          alt={img.name}
                          loading="lazy"
                          className="w-full h-full object-cover transition-transform duration-200 group-hover/img:scale-105"
                        />
                        {showMoreOverlay ? (
                          <div className="absolute inset-0 bg-black/60 backdrop-blur-[1px] flex items-center justify-center text-white text-sm font-extrabold">
                            +{remainingExtra}
                          </div>
                        ) : (
                          <div className="absolute inset-0 bg-black/0 group-hover/img:bg-black/30 transition-colors flex items-center justify-center">
                            <ZoomIn className="w-4 h-4 text-white opacity-0 group-hover/img:opacity-100 transition-opacity" />
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Danh sách tệp tin đính kèm dạng chip gọn, bấm tải xuống trực tiếp */}
              {fileAttachments.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  {fileAttachments.map((file) => {
                    const theme = getAttachmentBadgeTheme(file.name, file.type);
                    return (
                      <button
                        key={file.id}
                        type="button"
                        onClick={() => triggerAttachmentDownload(file)}
                        className="group/file inline-flex items-center gap-2 max-w-full sm:max-w-[280px] pl-1.5 pr-2.5 py-1.5 rounded-xl border border-border/75 bg-secondary/35 hover:bg-secondary/75 hover:border-primary/40 transition-all text-left cursor-pointer active:scale-[0.98]"
                        title={`Tải xuống ${file.name} (${formatAttachmentSize(file.size)})`}
                      >
                        <span
                          className={cn(
                            "inline-flex items-center justify-center px-1.5 py-0.5 rounded-md border text-[9.5px] font-extrabold shrink-0",
                            theme.badgeClass
                          )}
                        >
                          {theme.ext}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[11.5px] font-semibold text-foreground/90 truncate">
                            {file.name}
                          </span>
                          <span className="block text-[10px] text-muted-foreground tabular-nums">
                            {formatAttachmentSize(file.size)}
                          </span>
                        </span>
                        <Download className="w-3.5 h-3.5 text-muted-foreground group-hover/file:text-primary shrink-0 transition-colors" />
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Chú thích tổng số đính kèm nhẹ nếu chỉ muốn nhìn nhanh */}
              <div className="sr-only">
                <Paperclip className="w-3 h-3" />
                {attachments.length} tệp đính kèm
              </div>
            </div>
          )}

          {/* Dải badge Hạn cần hoàn thành & Lịch nhắc nhở Email (nếu có) */}
          {(dueLabel || (task.reminder_enabled && remindLabel)) && (
            <div className="flex items-center gap-2 flex-wrap">
              {dueLabel && (
                <span
                  suppressHydrationWarning
                  className={cn(
                    "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-semibold border",
                    isCompleted
                      ? "bg-secondary/50 border-border/60 text-muted-foreground"
                      : deadlineInfo?.state === "overdue"
                        ? "bg-rose-500/12 border-rose-500/35 text-rose-500"
                        : deadlineInfo?.state === "due_soon"
                          ? "bg-amber-500/12 border-amber-500/35 text-amber-600 dark:text-amber-400"
                          : "bg-indigo-500/10 border-indigo-500/25 text-indigo-600 dark:text-indigo-400"
                  )}
                >
                  {!isCompleted && deadlineInfo?.state === "overdue" ? (
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <CalendarClock className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span className="tabular-nums">Hạn: {dueLabel}</span>
                  {!isCompleted && deadlineInfo && (
                    <span className="font-bold">• {deadlineInfo.label}</span>
                  )}
                </span>
              )}

              {task.reminder_enabled && remindLabel && (
                <span
                  suppressHydrationWarning
                  className={cn(
                    "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-semibold border",
                    task.reminder_sent_at
                      ? "bg-emerald-500/10 border-emerald-500/25 text-emerald-600 dark:text-emerald-400"
                      : "bg-primary/10 border-primary/25 text-primary"
                  )}
                >
                  {task.reminder_sent_at ? (
                    <>
                      <MailCheck className="w-3.5 h-3.5 shrink-0" />
                      <span className="tabular-nums">
                        Đã gửi email nhắc lúc {reminderSentLabel || remindLabel}
                      </span>
                    </>
                  ) : (
                    <>
                      <Bell className="w-3.5 h-3.5 shrink-0" />
                      <span className="tabular-nums">Nhắc email: {remindLabel}</span>
                    </>
                  )}
                </span>
              )}
            </div>
          )}

          {/* Thanh thông tin thời gian & nút hành động ở chân thẻ */}
          {isTrashed ? (
            <div className="pt-2 flex items-center justify-between gap-2 flex-wrap border-t border-border/40 text-[11px]">
              <div className="flex items-center gap-2 flex-wrap">
                <span
                  className="inline-flex items-center gap-1 text-muted-foreground"
                  suppressHydrationWarning
                >
                  <Clock className="w-3 h-3 shrink-0" />
                  <span>Đã xóa lúc: {deletedLabel}</span>
                </span>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold border",
                    trashDaysLeft <= 3
                      ? "bg-rose-500/15 border-rose-500/30 text-rose-500"
                      : "bg-amber-500/10 border-amber-500/25 text-amber-600 dark:text-amber-400"
                  )}
                >
                  {trashDaysLeft <= 0
                    ? "Sắp tự động xóa vĩnh viễn"
                    : `Còn ${trashDaysLeft} ngày tự xóa vĩnh viễn`}
                </span>
              </div>

              <div className="flex items-center gap-1.5 ml-auto">
                {onRestore && (
                  <button
                    type="button"
                    onClick={() => onRestore(task)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-primary/10 hover:bg-primary text-primary hover:text-white border border-primary/25 hover:border-primary text-[11px] font-semibold transition-all active:scale-95 cursor-pointer touch-manipulation whitespace-nowrap"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Khôi phục</span>
                  </button>
                )}
                {onPermanentDelete && (
                  <button
                    type="button"
                    onClick={() => onPermanentDelete(task)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500 text-rose-500 hover:text-white border border-rose-500/25 hover:border-rose-500 text-[11px] font-semibold transition-all active:scale-95 cursor-pointer touch-manipulation whitespace-nowrap"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Xóa vĩnh viễn</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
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

            {/* Nút nhanh hoàn thành (LiquidGlassButton đồng bộ) / mở lại ở góc dưới bên phải */}
            {isCompleted ? (
              <button
                type="button"
                onClick={() => onToggleComplete(task)}
                className="inline-flex items-center justify-center gap-1.5 sm:gap-2 min-h-[38px] sm:min-h-[36px] px-4 py-2 rounded-xl text-[13px] font-semibold border border-border/70 bg-secondary/80 hover:bg-secondary hover:border-border text-foreground/85 hover:text-foreground shadow-xs transition-all active:scale-95 cursor-pointer touch-manipulation whitespace-nowrap shrink-0 ml-auto"
              >
                <RotateCcw className="w-4 h-4 shrink-0" />
                <span>Làm lại</span>
              </button>
            ) : (
              <LiquidGlassButton
                type="button"
                variant="neon-green"
                isSubmitting={isCompletingAnim}
                onClick={handleCompleteWithAnimation}
                idleText="Hoàn thành"
                loadingText="Đang xong..."
                successText="Xong!"
                btnWidth="124px"
                btnHeight="34px"
                className="shrink-0 ml-auto"
              />
            )}
          </div>
          )}
        </div>
      </div>
      {/* Lightbox xem ảnh đính kèm toàn màn hình */}
      <TaskAttachmentLightbox
        images={imageAttachments}
        initialIndex={lightboxIndex}
        onClose={() => setLightboxIndex(null)}
      />
    </motion.article>
  );
});

TaskCard.displayName = "TaskCard";
