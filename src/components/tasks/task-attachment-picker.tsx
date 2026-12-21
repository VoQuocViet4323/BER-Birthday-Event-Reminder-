"use client";

import { forwardRef, useId, useImperativeHandle, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Download,
  FileText,
  FileUp,
  ImagePlus,
  Loader2,
  Paperclip,
  Sparkles,
  UploadCloud,
  X,
  ZoomIn,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { TaskAttachment } from "@/types/tasks";
import {
  formatAttachmentSize,
  getAttachmentBadgeTheme,
  getCompressionSavingsPercent,
  MAX_TASK_ATTACHMENTS,
  MAX_TASK_FILE_SIZE_BYTES,
  triggerAttachmentDownload,
  uploadTaskAttachmentWithFallback,
} from "@/lib/task-attachments";
import { useToast } from "@/components/ui/toast";
import { TaskAttachmentLightbox } from "./task-attachment-lightbox";
import { cn } from "@/lib/utils";

export interface TaskAttachmentPickerHandle {
  addFiles: (files: FileList | File[]) => void;
}

interface TaskAttachmentPickerProps {
  attachments: TaskAttachment[];
  onChange: (next: TaskAttachment[]) => void;
  onUploadingChange?: (uploading: boolean) => void;
  onUploaded?: (items: TaskAttachment[]) => void;
  onRemoveItem?: (item: TaskAttachment) => void;
  disabled?: boolean;
}

export const TaskAttachmentPicker = forwardRef<
  TaskAttachmentPickerHandle,
  TaskAttachmentPickerProps
>(function TaskAttachmentPicker(
  {
    attachments,
    onChange,
    onUploadingChange,
    onUploaded,
    onRemoveItem,
    disabled = false,
  },
  ref
) {
  const supabase = useMemo(() => createClient(), []);
  const { toast } = useToast();

  const imageInputId = useId();
  const fileInputId = useId();

  const [isDragging, setIsDragging] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{
    done: number;
    total: number;
    currentFileName?: string;
    percent?: number;
    uploadedBytes?: number;
    totalBytes?: number;
  } | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const images = useMemo(
    () => attachments.filter((item) => item.kind === "image"),
    [attachments]
  );
  const files = useMemo(
    () => attachments.filter((item) => item.kind !== "image"),
    [attachments]
  );

  const isUploading = uploadProgress !== null;
  const remainingSlots = Math.max(0, MAX_TASK_ATTACHMENTS - attachments.length);
  const isAtLimit = remainingSlots === 0;

  const processFiles = async (fileList: FileList | File[]) => {
    if (disabled || isUploading) return;
    const incoming = Array.from(fileList || []);
    if (incoming.length === 0) return;

    if (remainingSlots <= 0) {
      const msg = `Tối đa ${MAX_TASK_ATTACHMENTS} tệp/ảnh cho mỗi công việc.`;
      setUploadError(msg);
      toast({
        title: msg,
        variant: "warning",
      });
      return;
    }

    setUploadError(null);
    const filesToUpload = incoming.slice(0, remainingSlots);
    if (incoming.length > remainingSlots) {
      toast({
        title: `Chỉ tải thêm tối đa ${remainingSlots} tệp (giới hạn ${MAX_TASK_ATTACHMENTS} tệp/công việc).`,
        variant: "warning",
      });
    }

    setUploadProgress({ done: 0, total: filesToUpload.length });
    onUploadingChange?.(true);

    try {
      let userId: string | null = null;
      try {
        const { data } = await supabase.auth.getSession();
        userId = data?.session?.user?.id || null;
        if (!userId) {
          const userRes = await supabase.auth.getUser();
          userId = userRes?.data?.user?.id || null;
        }
      } catch {
        userId = null;
      }

      const uploaded: TaskAttachment[] = [];
      const errors: string[] = [];
      let completed = 0;

      for (const file of filesToUpload) {
        setUploadProgress({
          done: completed,
          total: filesToUpload.length,
          currentFileName: file.name,
          percent: 0,
          uploadedBytes: 0,
          totalBytes: file.size,
        });
        try {
          const item = await uploadTaskAttachmentWithFallback(supabase, userId, file, {
            onProgress: (p) => {
              setUploadProgress({
                done: completed,
                total: filesToUpload.length,
                currentFileName: file.name,
                percent: p.percent,
                uploadedBytes: p.uploadedBytes,
                totalBytes: p.totalBytes,
              });
            },
          });
          uploaded.push(item);
        } catch (err: any) {
          const msg = err?.message || `Không thể tải lên "${file.name}"`;
          errors.push(msg);
          toast({
            title: msg,
            variant: "error",
          });
        } finally {
          completed += 1;
          setUploadProgress({
            done: completed,
            total: filesToUpload.length,
            currentFileName: file.name,
            percent: 100,
          });
        }
      }

      if (errors.length > 0) {
        setUploadError(errors[0]);
      }

      if (uploaded.length > 0) {
        onUploaded?.(uploaded);
        onChange([...attachments, ...uploaded]);

        // Báo nhẹ mức dung lượng đã nén tiết kiệm cho gói Supabase Free
        const totalOriginal = uploaded.reduce((sum, item) => sum + (item.original_size || item.size), 0);
        const totalStored = uploaded.reduce((sum, item) => sum + item.size, 0);
        if (totalOriginal > totalStored && totalOriginal - totalStored >= 10 * 1024) {
          const savedPct = Math.round(((totalOriginal - totalStored) / totalOriginal) * 100);
          if (savedPct >= 10) {
            toast({
              title: `Đã nén siêu nhẹ: ${formatAttachmentSize(totalOriginal)} → ${formatAttachmentSize(totalStored)} (tiết kiệm ${savedPct}%)`,
              variant: "success",
            });
          }
        }
      }
    } finally {
      setUploadProgress(null);
      onUploadingChange?.(false);
    }
  };

  const processFilesRef = useRef(processFiles);
  processFilesRef.current = processFiles;

  useImperativeHandle(
    ref,
    () => ({
      addFiles: (files: FileList | File[]) => {
        void processFilesRef.current(files);
      },
    }),
    []
  );

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = e.target.files ? Array.from(e.target.files) : [];
    // Reset value sau khi đã sao chép mảng File để có thể chọn lại cùng 1 tệp nếu vừa xóa
    e.target.value = "";
    if (selectedFiles.length > 0) {
      void processFiles(selectedFiles);
    }
  };

  const handleRemove = (item: TaskAttachment) => {
    if (disabled || isUploading) return;
    onRemoveItem?.(item);
    onChange(attachments.filter((x) => x.id !== item.id));
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!disabled && !isUploading && !isAtLimit) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (disabled || isUploading) return;
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      processFiles(e.dataTransfer.files);
    }
  };

  return (
    <>
      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          "rounded-2xl border p-3.5 sm:p-4 space-y-3 transition-all",
          isDragging
            ? "border-primary bg-primary/[0.07] ring-2 ring-primary/20"
            : "border-border/80 bg-secondary/20"
        )}
      >
        {/* Header & 2 nút hành động chính: Tải ảnh / Tải file */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <Paperclip className="w-4 h-4 text-primary shrink-0" />
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Ảnh & tệp đính kèm
            </span>
            <span
              className={cn(
                "px-2 py-0.5 rounded-full text-[10.5px] font-bold tabular-nums border",
                attachments.length > 0
                  ? "bg-primary/12 text-primary border-primary/25"
                  : "bg-secondary/70 text-muted-foreground border-border/60"
              )}
            >
              {attachments.length}/{MAX_TASK_ATTACHMENTS}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:flex items-center gap-2 shrink-0">
            <label
              htmlFor={disabled || isUploading || isAtLimit ? undefined : imageInputId}
              className={cn(
                "inline-flex items-center justify-center gap-1.5 min-h-[38px] sm:min-h-[34px] px-3 py-1.5 rounded-xl border border-primary/30 bg-primary/10 hover:bg-primary/18 text-primary text-xs font-semibold transition-all active:scale-95 touch-manipulation whitespace-nowrap select-none",
                disabled || isUploading || isAtLimit
                  ? "opacity-45 cursor-not-allowed pointer-events-none"
                  : "cursor-pointer"
              )}
            >
              <ImagePlus className="w-3.5 h-3.5 shrink-0" />
              <span>Tải ảnh</span>
            </label>

            <label
              htmlFor={disabled || isUploading || isAtLimit ? undefined : fileInputId}
              className={cn(
                "inline-flex items-center justify-center gap-1.5 min-h-[38px] sm:min-h-[34px] px-3 py-1.5 rounded-xl border border-sky-500/30 bg-sky-500/10 hover:bg-sky-500/18 text-sky-600 dark:text-sky-400 text-xs font-semibold transition-all active:scale-95 touch-manipulation whitespace-nowrap select-none",
                disabled || isUploading || isAtLimit
                  ? "opacity-45 cursor-not-allowed pointer-events-none"
                  : "cursor-pointer"
              )}
            >
              <FileUp className="w-3.5 h-3.5 shrink-0" />
              <span>Tải file</span>
            </label>
          </div>
        </div>

        {/* Input sr-only kết nối trực tiếp qua label htmlFor -> mở hộp thoại OS ổn định 100% trên cả PC & iOS/Android */}
        <input
          id={imageInputId}
          type="file"
          accept="image/*"
          multiple
          disabled={disabled || isUploading || isAtLimit}
          className="sr-only"
          onChange={handleInputChange}
          aria-label="Chọn hình ảnh đính kèm"
        />
        <input
          id={fileInputId}
          type="file"
          multiple
          disabled={disabled || isUploading || isAtLimit}
          className="sr-only"
          onChange={handleInputChange}
          aria-label="Chọn tệp tin đính kèm"
        />

        {/* Thanh trạng thái đang tải lên kèm % tiến độ thời gian thực */}
        {isUploading && uploadProgress && (
          <div className="px-3 py-2.5 rounded-xl bg-primary/10 border border-primary/25 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs text-primary font-semibold">
              <div className="flex items-center gap-2 min-w-0">
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                <span className="truncate">
                  {uploadProgress.currentFileName
                    ? `Đang tải "${uploadProgress.currentFileName}"`
                    : `Đang xử lý & tải lên (${uploadProgress.done}/${uploadProgress.total})`}
                </span>
              </div>
              <span className="shrink-0 tabular-nums font-bold">
                {typeof uploadProgress.percent === "number" && uploadProgress.percent > 0
                  ? `${uploadProgress.percent}%`
                  : `${uploadProgress.done}/${uploadProgress.total}`}
              </span>
            </div>

            {typeof uploadProgress.percent === "number" && uploadProgress.totalBytes ? (
              <div className="space-y-1">
                <div className="h-1.5 w-full rounded-full bg-primary/15 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-primary transition-all duration-200"
                    style={{ width: `${Math.max(4, Math.min(100, uploadProgress.percent))}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10.5px] text-primary/80 tabular-nums">
                  <span>
                    {formatAttachmentSize(uploadProgress.uploadedBytes || 0)} /{" "}
                    {formatAttachmentSize(uploadProgress.totalBytes)}
                  </span>
                  {uploadProgress.total > 1 && (
                    <span>
                      Tệp {Math.min(uploadProgress.done + 1, uploadProgress.total)}/
                      {uploadProgress.total}
                    </span>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        )}

        {/* Thông báo lỗi trực quan ngay trong vùng tải tệp (không bao giờ bị ẩn sau modal) */}
        {uploadError && !isUploading && (
          <div className="flex items-start justify-between gap-2 px-3 py-2.5 rounded-xl bg-rose-500/12 border border-rose-500/30 text-xs text-rose-500 dark:text-rose-400">
            <div className="flex items-start gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-relaxed break-words">{uploadError}</span>
            </div>
            <button
              type="button"
              onClick={() => setUploadError(null)}
              className="p-0.5 rounded-md hover:bg-rose-500/15 shrink-0 cursor-pointer"
              aria-label="Đóng thông báo lỗi"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Vùng gợi ý kéo thả gọn gàng khi chưa có tệp nào */}
        {attachments.length === 0 && !isUploading && (
          <label
            htmlFor={disabled || isAtLimit ? undefined : fileInputId}
            className="block rounded-xl border border-dashed border-border/80 hover:border-primary/45 bg-background/40 hover:bg-background/70 px-3 py-3.5 text-center transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-center gap-2 text-muted-foreground">
              <UploadCloud className="w-4 h-4 text-primary/80 shrink-0" />
              <span className="text-xs font-medium text-foreground/80">
                {isDragging
                  ? "Thả ảnh hoặc tệp vào đây để đính kèm"
                  : "Kéo thả, dán ảnh (Ctrl+V) hoặc chọn nút bên trên"}
              </span>
            </div>
            <p className="text-[11px] text-muted-foreground/80 mt-1">
              Tự động nén ảnh & tài liệu siêu nhẹ • Dưới{" "}
              {formatAttachmentSize(MAX_TASK_FILE_SIZE_BYTES)}/tệp
            </p>
          </label>
        )}

        {/* Lưới xem trước Hình ảnh đã đính kèm */}
        {images.length > 0 && (
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
            {images.map((img, idx) => {
              const savedPct = getCompressionSavingsPercent(img);
              return (
                <div
                  key={img.id}
                  className="group/thumb relative aspect-square rounded-xl overflow-hidden border border-border/80 bg-secondary/40"
                >
                  <button
                    type="button"
                    onClick={() => setLightboxIndex(idx)}
                    className="w-full h-full block cursor-pointer focus:outline-none"
                    title={`Xem ảnh ${img.name}`}
                  >
                    <img
                      src={img.url}
                      alt={img.name}
                      className="w-full h-full object-cover transition-transform duration-200 group-hover/thumb:scale-105"
                    />
                    <div className="absolute inset-0 bg-black/0 group-hover/thumb:bg-black/30 transition-colors flex items-center justify-center">
                      <ZoomIn className="w-4 h-4 text-white opacity-0 group-hover/thumb:opacity-100 transition-opacity" />
                    </div>
                  </button>

                  {/* Badge dung lượng thực tế sau khi nén */}
                  <span className="pointer-events-none absolute bottom-1 left-1 px-1.5 py-0.5 rounded-md bg-black/70 backdrop-blur-xs text-[9.5px] font-bold text-white/95 tabular-nums">
                    {formatAttachmentSize(img.size)}
                    {savedPct >= 15 ? ` (-${savedPct}%)` : ""}
                  </span>

                  <button
                    type="button"
                    disabled={disabled || isUploading}
                    onClick={() => handleRemove(img)}
                    className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/70 hover:bg-rose-500 text-white flex items-center justify-center shadow-sm transition-colors cursor-pointer touch-manipulation"
                    title="Gỡ ảnh này"
                    aria-label={`Gỡ ảnh ${img.name}`}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* Danh sách Tệp tài liệu đã đính kèm */}
        {files.length > 0 && (
          <div className="space-y-1.5">
            {files.map((file) => {
              const theme = getAttachmentBadgeTheme(file.name, file.type);
              const savedPct = getCompressionSavingsPercent(file);
              return (
                <div
                  key={file.id}
                  className="flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl border border-border/75 bg-background/60 hover:bg-background/90 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span
                      className={cn(
                        "inline-flex items-center justify-center px-2 py-1 rounded-lg border text-[10px] font-extrabold tracking-wide shrink-0 min-w-[44px]",
                        theme.badgeClass
                      )}
                    >
                      {theme.ext}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-foreground truncate" title={file.name}>
                        {file.name}
                      </p>
                      <p className="text-[10.5px] text-muted-foreground flex items-center gap-1.5 flex-wrap">
                        <FileText className="w-3 h-3 shrink-0" />
                        <span>{theme.label}</span>
                        <span>•</span>
                        <span className="tabular-nums">{formatAttachmentSize(file.size)}</span>
                        {savedPct >= 10 && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded-full bg-emerald-500/15 text-emerald-500 font-bold text-[9.5px]">
                            <Sparkles className="w-2.5 h-2.5" />
                            -{savedPct}%
                          </span>
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => triggerAttachmentDownload(file)}
                      className="w-7 h-7 rounded-lg hover:bg-secondary text-muted-foreground hover:text-primary flex items-center justify-center transition-colors cursor-pointer"
                      title="Tải xuống / Xem tệp"
                      aria-label={`Tải tệp ${file.name}`}
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={disabled || isUploading}
                      onClick={() => handleRemove(file)}
                      className="w-7 h-7 rounded-lg hover:bg-rose-500/15 text-muted-foreground hover:text-rose-500 flex items-center justify-center transition-colors cursor-pointer"
                      title="Gỡ tệp này"
                      aria-label={`Gỡ tệp ${file.name}`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <TaskAttachmentLightbox
        images={images}
        initialIndex={lightboxIndex}
        onClose={() => setLightboxIndex(null)}
      />
    </>
  );
});

TaskAttachmentPicker.displayName = "TaskAttachmentPicker";
