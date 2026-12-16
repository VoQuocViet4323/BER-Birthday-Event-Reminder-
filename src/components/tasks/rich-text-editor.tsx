"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  List,
  ListOrdered,
  RemoveFormatting,
  Highlighter,
  Palette,
  Type,
  Undo2,
  Redo2,
  ChevronDown,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { sanitizeTaskHtml } from "@/lib/task-utils";
import { extractClipboardMediaFiles } from "@/lib/task-attachments";

interface RichTextEditorProps {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  minHeightClass?: string;
  onQuickSubmit?: () => void;
  onPasteFiles?: (files: File[]) => void;
  disabled?: boolean;
}

interface ActiveFormats {
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikeThrough: boolean;
  unorderedList: boolean;
  orderedList: boolean;
  fontSize: string;
}

const FONT_SIZE_OPTIONS = [
  { label: "Nhỏ", size: "2", previewClass: "text-xs" },
  { label: "Bình thường", size: "3", previewClass: "text-sm" },
  { label: "Lớn", size: "4", previewClass: "text-base" },
  { label: "Tiêu đề", size: "5", previewClass: "text-lg font-bold" },
];

const TEXT_COLOR_OPTIONS = [
  { label: "Mặc định", value: "", swatchClass: "bg-foreground" },
  { label: "Đỏ", value: "#f43f5e", swatchClass: "bg-rose-500" },
  { label: "Cam", value: "#f97316", swatchClass: "bg-orange-500" },
  { label: "Vàng", value: "#eab308", swatchClass: "bg-yellow-500" },
  { label: "Xanh lá", value: "#10b981", swatchClass: "bg-emerald-500" },
  { label: "Xanh dương", value: "#3b82f6", swatchClass: "bg-blue-500" },
  { label: "Tím", value: "#a855f7", swatchClass: "bg-purple-500" },
];

const HIGHLIGHT_OPTIONS = [
  { label: "Bỏ tô nền", value: "transparent", swatchClass: "bg-transparent border border-dashed border-muted-foreground" },
  { label: "Vàng nhẹ", value: "rgba(250, 204, 21, 0.30)", swatchClass: "bg-yellow-400/60" },
  { label: "Xanh lá nhẹ", value: "rgba(16, 185, 129, 0.28)", swatchClass: "bg-emerald-400/60" },
  { label: "Tím nhẹ", value: "rgba(168, 85, 247, 0.28)", swatchClass: "bg-purple-400/60" },
  { label: "Hồng nhẹ", value: "rgba(244, 63, 94, 0.28)", swatchClass: "bg-rose-400/60" },
];

export function RichTextEditor({
  value,
  onChange,
  placeholder = "Viết chi tiết công việc cần làm... (Bôi đen chữ rồi bấm Ctrl+B đậm, Ctrl+I nghiêng, Ctrl+U gạch chân)",
  minHeightClass = "min-h-[150px]",
  onQuickSubmit,
  onPasteFiles,
  disabled = false,
}: RichTextEditorProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  // Khởi tạo null để lần mount đầu tiên LUÔN nạp `value` vào DOM `el.innerHTML`
  // (fix triệt để lỗi mở lại panel Chỉnh sửa bị trắng vùng nội dung sẵn có)
  const lastEmittedHtmlRef = useRef<string | null>(null);
  const savedRangeRef = useRef<Range | null>(null);

  const [openMenu, setOpenMenu] = useState<"size" | "color" | "highlight" | null>(null);
  const [active, setActive] = useState<ActiveFormats>({
    bold: false,
    italic: false,
    underline: false,
    strikeThrough: false,
    unorderedList: false,
    orderedList: false,
    fontSize: "3",
  });

  // Đồng bộ giá trị từ bên ngoài (khi mở sửa công việc, đổi công việc khác hoặc reset form) mà không làm nhảy con trỏ khi đang gõ
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    const normalizedValue = value || "";
    if (
      lastEmittedHtmlRef.current === null ||
      normalizedValue !== lastEmittedHtmlRef.current ||
      (normalizedValue !== "" && el.innerHTML === "")
    ) {
      el.innerHTML = normalizedValue;
      lastEmittedHtmlRef.current = normalizedValue;
    }
  }, [value]);

  // Đóng menu màu / cỡ chữ khi bấm ra ngoài
  useEffect(() => {
    if (!openMenu) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown, { passive: true });
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
    };
  }, [openMenu]);

  const saveSelection = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (el.contains(range.commonAncestorContainer)) {
      savedRangeRef.current = range.cloneRange();
    }
  }, []);

  const ensureEditorSelection = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    const sel = window.getSelection();
    // Nếu vùng bôi đen / con trỏ ĐANG nằm sẵn trong editor -> giữ nguyên selection trực tiếp (không ghi đè bằng range cũ)
    if (sel && sel.rangeCount > 0 && el.contains(sel.getRangeAt(0).commonAncestorContainer)) {
      return;
    }
    el.focus();
    if (!sel || !savedRangeRef.current) return;
    try {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    } catch {
      // Bỏ qua nếu range cũ không còn thuộc DOM
    }
  }, []);

  const syncActiveFormats = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !el.contains(sel.anchorNode)) {
      return;
    }
    saveSelection();
    try {
      const fontSizeVal = document.queryCommandValue("fontSize") || "3";
      setActive({
        bold: document.queryCommandState("bold"),
        italic: document.queryCommandState("italic"),
        underline: document.queryCommandState("underline"),
        strikeThrough: document.queryCommandState("strikeThrough"),
        unorderedList: document.queryCommandState("insertUnorderedList"),
        orderedList: document.queryCommandState("insertOrderedList"),
        fontSize: ["2", "3", "4", "5"].includes(fontSizeVal) ? fontSizeVal : "3",
      });
    } catch {
      // Một số trình duyệt cũ không hỗ trợ đủ queryCommandState
    }
  }, [saveSelection]);

  useEffect(() => {
    document.addEventListener("selectionchange", syncActiveFormats);
    return () => {
      document.removeEventListener("selectionchange", syncActiveFormats);
    };
  }, [syncActiveFormats]);

  const emitHtml = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    const raw = el.innerHTML;
    const isEffectivelyEmpty =
      !raw || raw === "<br>" || raw === "<div><br></div>" || raw === "<p><br></p>";
    const nextHtml = isEffectivelyEmpty ? "" : raw;
    if (isEffectivelyEmpty && raw !== "") {
      el.innerHTML = "";
    }
    lastEmittedHtmlRef.current = nextHtml;
    onChange(nextHtml);
  }, [onChange]);

  const execCommand = useCallback(
    (command: string, commandValue?: string) => {
      if (disabled) return;
      ensureEditorSelection();
      try {
        document.execCommand(command, false, commandValue);
      } catch {
        // Fallback an toàn
      }
      saveSelection();
      emitHtml();
      syncActiveFormats();
    },
    [disabled, emitHtml, ensureEditorSelection, saveSelection, syncActiveFormats]
  );

  const handleApplyColor = (colorVal: string) => {
    if (!colorVal) {
      // Giữ lại đậm/nghiêng/gạch chân/gạch ngang hiện tại khi đưa màu về mặc định
      ensureEditorSelection();
      const wasBold = document.queryCommandState("bold");
      const wasItalic = document.queryCommandState("italic");
      const wasUnderline = document.queryCommandState("underline");
      const wasStrike = document.queryCommandState("strikeThrough");
      try {
        document.execCommand("removeFormat", false);
        if (wasBold) document.execCommand("bold", false);
        if (wasItalic) document.execCommand("italic", false);
        if (wasUnderline) document.execCommand("underline", false);
        if (wasStrike) document.execCommand("strikeThrough", false);
      } catch {}
      saveSelection();
      emitHtml();
      syncActiveFormats();
    } else {
      execCommand("foreColor", colorVal);
    }
    setOpenMenu(null);
  };

  const handleApplyHighlight = (bgColor: string) => {
    ensureEditorSelection();
    try {
      // hiliteColor chuẩn trên Chrome/Firefox/Safari, fallback backColor
      const ok = document.execCommand("hiliteColor", false, bgColor);
      if (!ok) {
        document.execCommand("backColor", false, bgColor);
      }
    } catch {}
    saveSelection();
    emitHtml();
    syncActiveFormats();
    setOpenMenu(null);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();

    if (mod && key === "enter") {
      e.preventDefault();
      onQuickSubmit?.();
      return;
    }

    if (mod && !e.shiftKey && !e.altKey) {
      if (key === "b") {
        e.preventDefault();
        execCommand("bold");
        return;
      }
      if (key === "i") {
        e.preventDefault();
        execCommand("italic");
        return;
      }
      if (key === "u") {
        e.preventDefault();
        execCommand("underline");
        return;
      }
    }

    if (mod && e.shiftKey && !e.altKey) {
      if (key === "x") {
        e.preventDefault();
        execCommand("strikeThrough");
        return;
      }
      if (key === "7") {
        e.preventDefault();
        execCommand("insertOrderedList");
        return;
      }
      if (key === "8") {
        e.preventDefault();
        execCommand("insertUnorderedList");
        return;
      }
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();

    // 1. Tự động nhận diện ảnh copy / ảnh chụp màn hình (Win+Shift+S, Copy Image...) để đính kèm ngay
    const pastedImages = extractClipboardMediaFiles(e.clipboardData);
    const htmlData = e.clipboardData.getData("text/html");
    const textData = e.clipboardData.getData("text/plain");

    if (pastedImages.length > 0 && onPasteFiles) {
      onPasteFiles(pastedImages);
      // Nếu clipboard chỉ chứa ảnh (không có văn bản đi kèm) -> kết thúc gọn, không chèn ký tự thừa
      if (!textData || !textData.trim()) {
        return;
      }
    }

    if (htmlData) {
      // Dán HTML đã được làm sạch style nền/màu lạ và XSS
      const cleaned = sanitizeTaskHtml(htmlData)
        .replace(/background-color\s*:[^;"]+;?/gi, "")
        .replace(/color\s*:\s*(rgb\(0,\s*0,\s*0\)|#000000|#000|black)\s*;?/gi, "");
      if (cleaned) {
        document.execCommand("insertHTML", false, cleaned);
        emitHtml();
        return;
      }
    }
    if (textData) {
      document.execCommand("insertText", false, textData);
      emitHtml();
    }
  };

  const currentSizeLabel =
    FONT_SIZE_OPTIONS.find((opt) => opt.size === active.fontSize)?.label || "Bình thường";

  return (
    <div
      className={cn(
        "rounded-2xl border border-border/80 bg-secondary/25 focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-primary/15 transition-all overflow-visible",
        disabled && "opacity-60 pointer-events-none"
      )}
    >
      {/* Thanh công cụ chỉnh định dạng chữ chuẩn Word */}
      <div
        ref={toolbarRef}
        className="flex items-center gap-0.5 sm:gap-1 flex-wrap px-2 py-1.5 border-b border-border/60 bg-card/70 rounded-t-2xl select-none"
      >
        {/* Nhóm 1: Đậm, Nghiêng, Gạch chân, Gạch ngang */}
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand("bold")}
          className={cn(
            "w-8 h-8 rounded-lg flex items-center justify-center transition-all cursor-pointer touch-manipulation",
            active.bold
              ? "bg-primary text-white shadow-xs"
              : "text-muted-foreground hover:text-foreground hover:bg-secondary"
          )}
          title="Chữ đậm (Ctrl+B)"
          aria-label="Chữ đậm"
          aria-pressed={active.bold}
        >
          <Bold className="w-3.5 h-3.5 stroke-[2.5]" />
        </button>

        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand("italic")}
          className={cn(
            "w-8 h-8 rounded-lg flex items-center justify-center transition-all cursor-pointer touch-manipulation",
            active.italic
              ? "bg-primary text-white shadow-xs"
              : "text-muted-foreground hover:text-foreground hover:bg-secondary"
          )}
          title="Chữ in nghiêng (Ctrl+I)"
          aria-label="Chữ in nghiêng"
          aria-pressed={active.italic}
        >
          <Italic className="w-3.5 h-3.5 stroke-[2.3]" />
        </button>

        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand("underline")}
          className={cn(
            "w-8 h-8 rounded-lg flex items-center justify-center transition-all cursor-pointer touch-manipulation",
            active.underline
              ? "bg-primary text-white shadow-xs"
              : "text-muted-foreground hover:text-foreground hover:bg-secondary"
          )}
          title="Gạch chân (Ctrl+U)"
          aria-label="Gạch chân"
          aria-pressed={active.underline}
        >
          <Underline className="w-3.5 h-3.5 stroke-[2.2]" />
        </button>

        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand("strikeThrough")}
          className={cn(
            "w-8 h-8 rounded-lg flex items-center justify-center transition-all cursor-pointer touch-manipulation",
            active.strikeThrough
              ? "bg-primary text-white shadow-xs"
              : "text-muted-foreground hover:text-foreground hover:bg-secondary"
          )}
          title="Gạch ngang (Ctrl+Shift+X)"
          aria-label="Gạch ngang"
          aria-pressed={active.strikeThrough}
        >
          <Strikethrough className="w-3.5 h-3.5 stroke-[2.2]" />
        </button>

        <span className="w-px h-4 bg-border/70 mx-0.5" />

        {/* Nhóm 2: Cỡ chữ */}
        <div className="relative">
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              saveSelection();
            }}
            onClick={() => setOpenMenu((prev) => (prev === "size" ? null : "size"))}
            className={cn(
              "h-8 px-2 rounded-lg flex items-center gap-1 text-[11px] font-semibold transition-all cursor-pointer touch-manipulation",
              openMenu === "size"
                ? "bg-secondary text-foreground"
                : "text-muted-foreground hover:text-foreground hover:bg-secondary"
            )}
            title="Cỡ chữ"
            aria-label="Chọn cỡ chữ"
          >
            <Type className="w-3.5 h-3.5" />
            <span className="hidden sm:inline max-w-[66px] truncate">{currentSizeLabel}</span>
            <ChevronDown className="w-3 h-3 opacity-70" />
          </button>

          {openMenu === "size" && (
            <div className="absolute left-0 top-full mt-1.5 w-36 p-1 rounded-xl bg-card border border-border shadow-xl z-40 space-y-0.5">
              {FONT_SIZE_OPTIONS.map((opt) => (
                <button
                  key={opt.size}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    execCommand("fontSize", opt.size);
                    setOpenMenu(null);
                  }}
                  className={cn(
                    "w-full text-left px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer flex items-center justify-between",
                    active.fontSize === opt.size
                      ? "bg-primary/15 text-primary font-semibold"
                      : "text-foreground hover:bg-secondary"
                  )}
                >
                  <span className={opt.previewClass}>{opt.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Nhóm 3: Màu chữ & Tô nền Highlight */}
        <div className="relative">
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              saveSelection();
            }}
            onClick={() => setOpenMenu((prev) => (prev === "color" ? null : "color"))}
            className={cn(
              "w-8 h-8 rounded-lg flex items-center justify-center transition-all cursor-pointer touch-manipulation",
              openMenu === "color"
                ? "bg-secondary text-primary"
                : "text-muted-foreground hover:text-foreground hover:bg-secondary"
            )}
            title="Màu chữ"
            aria-label="Chọn màu chữ"
          >
            <Palette className="w-3.5 h-3.5" />
          </button>

          {openMenu === "color" && (
            <div className="absolute right-0 sm:left-0 sm:right-auto top-full mt-1.5 p-2 rounded-xl bg-card border border-border shadow-xl z-40">
              <p className="text-[10px] font-semibold text-muted-foreground mb-1.5 px-0.5">
                Màu chữ
              </p>
              <div className="flex items-center gap-1.5">
                {TEXT_COLOR_OPTIONS.map((col) => (
                  <button
                    key={col.label}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleApplyColor(col.value)}
                    className="w-6 h-6 rounded-full border border-border/80 flex items-center justify-center hover:scale-110 transition-transform cursor-pointer"
                    title={col.label}
                    aria-label={`Màu chữ ${col.label}`}
                  >
                    <span className={cn("w-4 h-4 rounded-full", col.swatchClass)} />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="relative">
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              saveSelection();
            }}
            onClick={() => setOpenMenu((prev) => (prev === "highlight" ? null : "highlight"))}
            className={cn(
              "w-8 h-8 rounded-lg flex items-center justify-center transition-all cursor-pointer touch-manipulation",
              openMenu === "highlight"
                ? "bg-secondary text-amber-500"
                : "text-muted-foreground hover:text-foreground hover:bg-secondary"
            )}
            title="Tô màu nổi bật (Highlight)"
            aria-label="Tô màu nổi bật"
          >
            <Highlighter className="w-3.5 h-3.5" />
          </button>

          {openMenu === "highlight" && (
            <div className="absolute right-0 top-full mt-1.5 p-2 rounded-xl bg-card border border-border shadow-xl z-40">
              <p className="text-[10px] font-semibold text-muted-foreground mb-1.5 px-0.5">
                Tô màu nền chữ
              </p>
              <div className="flex items-center gap-1.5">
                {HIGHLIGHT_OPTIONS.map((hl) => (
                  <button
                    key={hl.label}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleApplyHighlight(hl.value)}
                    className="w-6 h-6 rounded-full border border-border/80 flex items-center justify-center hover:scale-110 transition-transform cursor-pointer"
                    title={hl.label}
                    aria-label={hl.label}
                  >
                    <span className={cn("w-4 h-4 rounded-full", hl.swatchClass)} />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <span className="w-px h-4 bg-border/70 mx-0.5" />

        {/* Nhóm 4: Danh sách */}
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand("insertUnorderedList")}
          className={cn(
            "w-8 h-8 rounded-lg flex items-center justify-center transition-all cursor-pointer touch-manipulation",
            active.unorderedList
              ? "bg-primary text-white shadow-xs"
              : "text-muted-foreground hover:text-foreground hover:bg-secondary"
          )}
          title="Danh sách gạch đầu dòng (Ctrl+Shift+8)"
          aria-label="Danh sách gạch đầu dòng"
          aria-pressed={active.unorderedList}
        >
          <List className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand("insertOrderedList")}
          className={cn(
            "w-8 h-8 rounded-lg flex items-center justify-center transition-all cursor-pointer touch-manipulation",
            active.orderedList
              ? "bg-primary text-white shadow-xs"
              : "text-muted-foreground hover:text-foreground hover:bg-secondary"
          )}
          title="Danh sách đánh số (Ctrl+Shift+7)"
          aria-label="Danh sách đánh số"
          aria-pressed={active.orderedList}
        >
          <ListOrdered className="w-3.5 h-3.5" />
        </button>

        <span className="w-px h-4 bg-border/70 mx-0.5" />

        {/* Nhóm 5: Hoàn tác / Làm lại / Xóa định dạng */}
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand("undo")}
          className="w-8 h-8 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-secondary transition-all cursor-pointer touch-manipulation"
          title="Hoàn tác (Ctrl+Z)"
          aria-label="Hoàn tác"
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand("redo")}
          className="w-8 h-8 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-secondary transition-all cursor-pointer touch-manipulation"
          title="Làm lại (Ctrl+Y)"
          aria-label="Làm lại"
        >
          <Redo2 className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => execCommand("removeFormat")}
          className="w-8 h-8 rounded-lg flex items-center justify-center text-muted-foreground hover:text-rose-500 hover:bg-rose-500/10 transition-all cursor-pointer touch-manipulation"
          title="Xóa định dạng vùng bôi đen"
          aria-label="Xóa định dạng"
        >
          <RemoveFormatting className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Vùng soạn thảo WYSIWYG trực quan */}
      <div
        ref={editorRef}
        data-task-richtext-editor="true"
        contentEditable={!disabled}
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label="Nội dung công việc"
        data-placeholder={placeholder}
        onInput={emitHtml}
        onKeyDown={handleKeyDown}
        onKeyUp={syncActiveFormats}
        onMouseUp={syncActiveFormats}
        onBlur={saveSelection}
        onPaste={handlePaste}
        className={cn(
          "task-richtext w-full px-3.5 py-3 text-sm text-foreground leading-relaxed focus:outline-none max-h-[320px] overflow-y-auto",
          minHeightClass
        )}
      />

      {/* Gợi ý phím tắt tinh tế ở chân editor */}
      <div className="px-3.5 py-1.5 border-t border-border/40 bg-card/40 rounded-b-2xl flex items-center justify-between gap-2 text-[10.5px] text-muted-foreground/80">
        <span className="truncate">
          Bôi đen chữ bấm <kbd className="font-mono font-semibold text-foreground/80">Ctrl+B</kbd> đậm,{" "}
          <kbd className="font-mono font-semibold text-foreground/80">Ctrl+I</kbd> nghiêng
          {onPasteFiles ? (
            <>
              {" • "}
              <kbd className="font-mono font-semibold text-foreground/80">Ctrl+V</kbd> dán ảnh trực tiếp
            </>
          ) : (
            <>
              , <kbd className="font-mono font-semibold text-foreground/80">Ctrl+U</kbd> gạch chân
            </>
          )}
        </span>
        {onQuickSubmit && (
          <span className="hidden sm:inline shrink-0 text-muted-foreground/70">
            <kbd className="font-mono font-semibold text-foreground/80">Ctrl+Enter</kbd> để lưu nhanh
          </span>
        )}
      </div>
    </div>
  );
}
