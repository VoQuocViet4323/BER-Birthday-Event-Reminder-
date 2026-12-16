"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { Plus, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { CreateTaskInput, TaskAttachment, TaskPriority } from "@/types/tasks";
import { TASK_PRIORITY_META } from "@/lib/task-utils";
import {
  deleteTaskAttachmentsFromStorage,
  extractClipboardMediaFiles,
} from "@/lib/task-attachments";
import { RichTextEditor } from "./rich-text-editor";
import { TaskAttachmentPicker, TaskAttachmentPickerHandle } from "./task-attachment-picker";
import { TaskSchedulePicker } from "./task-schedule-picker";
import { LiquidGlassButton } from "@/components/ui/liquid-glass-button";
import { cn } from "@/lib/utils";

interface CreateTaskModalProps {
  open: boolean;
  isCreating?: boolean;
  onClose: () => void;
  onCreate: (input: CreateTaskInput) => Promise<unknown>;
}

export function CreateTaskModal({
  open,
  isCreating = false,
  onClose,
  onCreate,
}: CreateTaskModalProps) {
  const [mounted, setMounted] = useState(false);
  const [title, setTitle] = useState("");
  const [contentHtml, setContentHtml] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("medium");
  const [dueAt, setDueAt] = useState<string | null>(null);
  const [remindAt, setRemindAt] = useState<string | null>(null);
  const [reminderEnabled, setReminderEnabled] = useState(false);
  const [attachments, setAttachments] = useState<TaskAttachment[]>([]);
  const [isUploadingFiles, setIsUploadingFiles] = useState(false);
  const [editorResetKey, setEditorResetKey] = useState(0);

  const supabase = useMemo(() => createClient(), []);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const attachmentPickerRef = useRef<TaskAttachmentPickerHandle>(null);
  const unsavedUploadsRef = useRef<TaskAttachment[]>([]);

  const cleanupUnsavedUploads = useCallback(() => {
    if (unsavedUploadsRef.current.length === 0) return;
    const toDelete = [...unsavedUploadsRef.current];
    unsavedUploadsRef.current = [];
    deleteTaskAttachmentsFromStorage(supabase, toDelete).catch(() => {});
  }, [supabase]);

  const handleCloseWithoutSaving = useCallback(() => {
    cleanupUnsavedUploads();
    onClose();
  }, [cleanupUnsavedUploads, onClose]);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Tự động focus tiêu đề khi mở panel
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      titleInputRef.current?.focus();
    }, 100);
    return () => clearTimeout(timer);
  }, [open]);

  // Khóa cuộn nền & hỗ trợ phím Escape
  useEffect(() => {
    if (!open) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isCreating && !isUploadingFiles) {
        handleCloseWithoutSaving();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = originalOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, isCreating, isUploadingFiles, handleCloseWithoutSaving]);

  if (!mounted || typeof document === "undefined") return null;

  const resetForm = (shouldCleanupStorage = true) => {
    if (shouldCleanupStorage) {
      cleanupUnsavedUploads();
    } else {
      unsavedUploadsRef.current = [];
    }
    setTitle("");
    setContentHtml("");
    setPriority("medium");
    setDueAt(null);
    setRemindAt(null);
    setReminderEnabled(false);
    setAttachments([]);
    setEditorResetKey((k) => k + 1);
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle || isCreating || isUploadingFiles) return;
    try {
      await onCreate({
        title: cleanTitle,
        content_html: contentHtml,
        priority,
        due_at: dueAt,
        remind_at: reminderEnabled ? remindAt : null,
        reminder_enabled: Boolean(reminderEnabled && remindAt),
        attachments,
      });
      // Đã lưu thành công vào DB -> không xóa các tệp vừa tải
      resetForm(false);
      setTimeout(() => {
        onClose();
      }, 450);
    } catch {
      // Toast lỗi đã được xử lý trong hook useTasks
    }
  };

  const hasDraft = Boolean(
    title.trim() || contentHtml || dueAt || reminderEnabled || attachments.length > 0
  );

  const handlePanelPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    // Nếu đang dán trực tiếp trong RichTextEditor thì editor đã tự xử lý onPasteFiles -> tránh tải trùng
    const target = e.target as HTMLElement | null;
    if (target?.closest?.('[data-task-richtext-editor="true"]')) {
      return;
    }
    const pastedImages = extractClipboardMediaFiles(e.clipboardData);
    if (pastedImages.length > 0) {
      e.preventDefault();
      attachmentPickerRef.current?.addFiles(pastedImages);
    }
  };

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="create-task-modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: "easeOut" }}
          onClick={() => {
            if (!isCreating && !isUploadingFiles) handleCloseWithoutSaving();
          }}
          className="fixed inset-0 z-[120] bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <motion.div
            key="create-task-modal-panel"
            initial={{ opacity: 0, y: 32, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.96 }}
            transition={{ type: "spring", damping: 28, stiffness: 360, mass: 0.85 }}
            onClick={(e) => e.stopPropagation()}
            onPaste={handlePanelPaste}
            className="w-full max-w-2xl bg-card rounded-t-3xl sm:rounded-3xl border border-border shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
          >
            {/* Header Panel Tạo Công Việc */}
            <div className="flex items-start justify-between gap-3 px-5 sm:px-6 py-4 border-b border-border/70 bg-secondary/20 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-2xl gradient-brand text-white flex items-center justify-center shrink-0 shadow-soft">
                  <Plus className="w-5 h-5 stroke-[2.5]" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-foreground leading-tight truncate">
                    Thêm công việc mới
                  </h2>
                  <p className="text-[11px] text-muted-foreground mt-0.5 truncate">
                    Hỗ trợ định dạng văn bản như Word, đặt hạn & nhắc nhở qua Email
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={isCreating || isUploadingFiles}
                onClick={handleCloseWithoutSaving}
                className="w-8 h-8 rounded-full hover:bg-secondary flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors shrink-0 cursor-pointer disabled:opacity-50"
                aria-label="Đóng panel thêm công việc"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body Form */}
            <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col overflow-hidden">
              <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 sm:px-6 py-5 space-y-4 overscroll-contain">
                {/* 1. Tiêu đề */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="create-task-title-input"
                    className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground"
                  >
                    Tiêu đề công việc <span className="text-rose-500">*</span>
                  </label>
                  <input
                    ref={titleInputRef}
                    id="create-task-title-input"
                    type="text"
                    maxLength={140}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="VD: Hoàn thiện báo cáo tuần, Gửi thiệp mời, Đi khám..."
                    className="w-full px-3.5 py-2.5 rounded-xl bg-secondary/40 hover:bg-secondary/55 focus:bg-background border border-border/80 focus:border-primary focus:ring-2 focus:ring-primary/15 focus:outline-none text-sm font-semibold text-foreground placeholder:text-muted-foreground/60 transition-all"
                  />
                </div>

                {/* 2. Mức độ ưu tiên */}
                <div className="space-y-1.5">
                  <span className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Mức độ ưu tiên
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {(["low", "medium", "high"] as TaskPriority[]).map((lvl) => {
                      const meta = TASK_PRIORITY_META[lvl];
                      const selected = priority === lvl;
                      return (
                        <button
                          key={lvl}
                          type="button"
                          onClick={() => setPriority(lvl)}
                          className={cn(
                            "py-2 px-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap",
                            selected
                              ? meta.activeClass
                              : "bg-secondary/30 border-border/70 text-muted-foreground hover:text-foreground hover:bg-secondary/60"
                          )}
                        >
                          <span className={cn("w-2 h-2 rounded-full shrink-0", meta.dotClass)} />
                          <span>{meta.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3. Nội dung Rich Text chuẩn Word */}
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Nội dung chi tiết (Định dạng như Word)
                  </label>
                  <RichTextEditor
                    key={editorResetKey}
                    value={contentHtml}
                    onChange={setContentHtml}
                    minHeightClass="min-h-[150px]"
                    onQuickSubmit={() => handleSubmit()}
                    onPasteFiles={(files) => attachmentPickerRef.current?.addFiles(files)}
                    disabled={isCreating}
                  />
                </div>

                {/* 4. Đính kèm Ảnh & Tệp tin */}
                <TaskAttachmentPicker
                  ref={attachmentPickerRef}
                  attachments={attachments}
                  onChange={setAttachments}
                  onUploadingChange={setIsUploadingFiles}
                  onUploaded={(items) => {
                    unsavedUploadsRef.current = [...unsavedUploadsRef.current, ...items];
                  }}
                  onRemoveItem={(item) => {
                    const isUnsaved = unsavedUploadsRef.current.some((u) => u.id === item.id);
                    if (isUnsaved) {
                      unsavedUploadsRef.current = unsavedUploadsRef.current.filter(
                        (u) => u.id !== item.id
                      );
                      deleteTaskAttachmentsFromStorage(supabase, [item]).catch(() => {});
                    }
                  }}
                  disabled={isCreating}
                />

                {/* 5. Hạn hoàn thành & Nhắc nhở Email */}
                <TaskSchedulePicker
                  dueAt={dueAt}
                  remindAt={remindAt}
                  reminderEnabled={reminderEnabled}
                  onChangeDueAt={setDueAt}
                  onChangeRemindAt={setRemindAt}
                  onChangeReminderEnabled={setReminderEnabled}
                  disabled={isCreating}
                />
              </div>

              {/* Footer Actions */}
              <div className="px-4 sm:px-6 py-3.5 border-t border-border/70 bg-secondary/15 flex items-center justify-between gap-2 shrink-0">
                {hasDraft ? (
                  <button
                    type="button"
                    disabled={isCreating || isUploadingFiles}
                    onClick={() => resetForm(true)}
                    className="px-3.5 h-10 rounded-xl border border-border/80 bg-secondary/40 hover:bg-secondary text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors cursor-pointer disabled:opacity-50"
                  >
                    Xóa trắng
                  </button>
                ) : (
                  <div />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isCreating || isUploadingFiles}
                    onClick={handleCloseWithoutSaving}
                    className="px-4 h-10 rounded-xl border border-border/80 bg-secondary/40 hover:bg-secondary text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors cursor-pointer disabled:opacity-50"
                  >
                    Hủy
                  </button>
                  <LiquidGlassButton
                    type="submit"
                    id="btn-create-task-submit"
                    isSubmitting={isCreating}
                    disabled={!title.trim() || isCreating || isUploadingFiles}
                    idleText={isUploadingFiles ? "Đang tải tệp..." : "Thêm công việc"}
                    loadingText="Đang thêm..."
                    successText="Đã thêm!"
                    btnWidth="160px"
                    btnHeight="42px"
                    className={cn((!title.trim() || isUploadingFiles) && "opacity-55")}
                  />
                </div>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
