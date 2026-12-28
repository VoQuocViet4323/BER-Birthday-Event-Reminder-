"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { TaskAttachment } from "@/types/tasks";
import { formatAttachmentSize, triggerAttachmentDownload } from "@/lib/task-attachments";

interface TaskAttachmentLightboxProps {
  images: TaskAttachment[];
  initialIndex: number | null;
  onClose: () => void;
}

const MIN_SCALE = 0.5;
const MAX_SCALE = 4;
const ZOOM_STEP = 0.25;

function clampScale(value: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round(value * 100) / 100));
}

export function TaskAttachmentLightbox({
  images,
  initialIndex,
  onClose,
}: TaskAttachmentLightboxProps) {
  const [mounted, setMounted] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const dragStartRef = useRef<{ x: number; y: number; originX: number; originY: number } | null>(
    null
  );
  const pinchStartRef = useRef<{ distance: number; initialScale: number } | null>(null);
  const lastTapRef = useRef<number>(0);
  const didMoveRef = useRef(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const resetZoom = useCallback(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
    setIsDragging(false);
    dragStartRef.current = null;
    pinchStartRef.current = null;
  }, []);

  useEffect(() => {
    if (initialIndex !== null && initialIndex >= 0 && initialIndex < images.length) {
      setCurrentIndex(initialIndex);
      resetZoom();
    }
  }, [initialIndex, images.length, resetZoom]);

  // Reset zoom mỗi khi chuyển sang ảnh khác
  useEffect(() => {
    resetZoom();
  }, [currentIndex, resetZoom]);

  const isOpen = initialIndex !== null && images.length > 0;
  const current = isOpen ? images[currentIndex] || images[0] : null;

  const updateZoom = useCallback((updater: (prev: number) => number) => {
    setScale((prev) => {
      const next = clampScale(updater(prev));
      if (next <= 1) {
        setOffset({ x: 0, y: 0 });
      }
      return next;
    });
  }, []);

  const handleZoomIn = useCallback(() => {
    updateZoom((s) => s + ZOOM_STEP);
  }, [updateZoom]);

  const handleZoomOut = useCallback(() => {
    updateZoom((s) => s - ZOOM_STEP);
  }, [updateZoom]);

  const handleToggleDoubleZoom = useCallback(() => {
    setScale((prev) => {
      if (prev > 1.05) {
        setOffset({ x: 0, y: 0 });
        return 1;
      }
      return 2;
    });
  }, []);

  // Phím tắt: ESC đóng, ←/→ chuyển ảnh, +/- phóng to thu nhỏ, 0 đặt lại 100%
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowLeft" && images.length > 1) {
        setCurrentIndex((i) => (i - 1 + images.length) % images.length);
      } else if (e.key === "ArrowRight" && images.length > 1) {
        setCurrentIndex((i) => (i + 1) % images.length);
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        handleZoomIn();
      } else if (e.key === "-" || e.key === "_") {
        e.preventDefault();
        handleZoomOut();
      } else if (e.key === "0") {
        e.preventDefault();
        resetZoom();
      }
    };

    document.addEventListener("keydown", handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", handleKey);
    };
  }, [isOpen, images.length, onClose, handleZoomIn, handleZoomOut, resetZoom]);

  // Cuộn con lăn chuột để phóng to / thu nhỏ mượt mà (non-passive để chặn cuộn trang nền)
  useEffect(() => {
    const stage = stageRef.current;
    if (!isOpen || !stage) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.18 : -0.18;
      updateZoom((prev) => prev + delta);
    };

    stage.addEventListener("wheel", handleWheel, { passive: false });
    return () => {
      stage.removeEventListener("wheel", handleWheel);
    };
  }, [isOpen, updateZoom]);

  // Kéo di chuyển ảnh trên PC bằng chuột khi đang phóng to (scale > 1)
  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 || scale <= 1) return;
    e.preventDefault();
    e.stopPropagation();
    didMoveRef.current = false;
    setIsDragging(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      originX: offset.x,
      originY: offset.y,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
      didMoveRef.current = true;
    }
    setOffset({
      x: dragStartRef.current.originX + dx,
      y: dragStartRef.current.originY + dy,
    });
  };

  const handleMouseUpOrLeave = () => {
    if (dragStartRef.current) {
      dragStartRef.current = null;
      setIsDragging(false);
    }
  };

  // Chạm 2 ngón tay (Pinch-to-Zoom) + 1 ngón kéo ảnh + Double-tap trên Mobile
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      pinchStartRef.current = { distance: dist || 1, initialScale: scale };
      dragStartRef.current = null;
      setIsDragging(false);
      return;
    }

    if (e.touches.length === 1) {
      const now = Date.now();
      if (now - lastTapRef.current < 280) {
        lastTapRef.current = 0;
        handleToggleDoubleZoom();
        return;
      }
      lastTapRef.current = now;

      if (scale > 1) {
        const t = e.touches[0];
        didMoveRef.current = false;
        setIsDragging(true);
        dragStartRef.current = {
          x: t.clientX,
          y: t.clientY,
          originX: offset.x,
          originY: offset.y,
        };
      }
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchStartRef.current) {
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      const ratio = dist / pinchStartRef.current.distance;
      const next = clampScale(pinchStartRef.current.initialScale * ratio);
      setScale(next);
      if (next <= 1) {
        setOffset({ x: 0, y: 0 });
      }
      return;
    }

    if (e.touches.length === 1 && dragStartRef.current) {
      const t = e.touches[0];
      const dx = t.clientX - dragStartRef.current.x;
      const dy = t.clientY - dragStartRef.current.y;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
        didMoveRef.current = true;
      }
      setOffset({
        x: dragStartRef.current.originX + dx,
        y: dragStartRef.current.originY + dy,
      });
    }
  };

  const handleTouchEnd = () => {
    pinchStartRef.current = null;
    dragStartRef.current = null;
    setIsDragging(false);
  };

  if (!mounted || typeof document === "undefined") return null;

  const zoomPercent = Math.round(scale * 100);
  const isModified = scale !== 1 || offset.x !== 0 || offset.y !== 0;

  return createPortal(
    <AnimatePresence>
      {isOpen && current && (
        <motion.div
          key="task-lightbox-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={() => {
            if (didMoveRef.current) {
              didMoveRef.current = false;
              return;
            }
            onClose();
          }}
          className="fixed inset-0 z-[160] bg-black/92 backdrop-blur-md flex flex-col justify-between p-3 sm:p-5 select-none"
        >
          {/* Thanh tiêu đề & cụm công cụ phóng to / thu nhỏ trên cùng */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative z-20 flex items-center justify-between gap-2 sm:gap-3 text-white/90 max-w-6xl w-full mx-auto"
          >
            <div className="min-w-0 flex-1">
              <p className="text-xs sm:text-sm font-semibold truncate">{current.name}</p>
              <p className="text-[11px] text-white/60 tabular-nums">
                {images.length > 1 ? `${currentIndex + 1} / ${images.length} • ` : ""}
                {formatAttachmentSize(current.size)}
              </p>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {/* Cụm nút Phóng to / Thu nhỏ / Đặt lại 100% */}
              <div className="inline-flex items-center rounded-xl bg-white/10 border border-white/12 p-0.5 backdrop-blur-md">
                <button
                  type="button"
                  disabled={scale <= MIN_SCALE}
                  onClick={handleZoomOut}
                  className="w-8 h-8 rounded-lg hover:bg-white/15 disabled:opacity-35 disabled:hover:bg-transparent text-white flex items-center justify-center transition-colors cursor-pointer disabled:cursor-not-allowed touch-manipulation"
                  title="Thu nhỏ (-)"
                  aria-label="Thu nhỏ ảnh"
                >
                  <ZoomOut className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={resetZoom}
                  className="min-w-[52px] h-8 px-1.5 rounded-lg hover:bg-white/15 text-white text-xs font-bold tabular-nums transition-colors cursor-pointer touch-manipulation"
                  title="Bấm để đặt lại 100% (Phím 0)"
                  aria-label="Đặt lại kích thước 100%"
                >
                  {zoomPercent}%
                </button>

                <button
                  type="button"
                  disabled={scale >= MAX_SCALE}
                  onClick={handleZoomIn}
                  className="w-8 h-8 rounded-lg hover:bg-white/15 disabled:opacity-35 disabled:hover:bg-transparent text-white flex items-center justify-center transition-colors cursor-pointer disabled:cursor-not-allowed touch-manipulation"
                  title="Phóng to (+)"
                  aria-label="Phóng to ảnh"
                >
                  <ZoomIn className="w-4 h-4" />
                </button>

                {isModified && (
                  <button
                    type="button"
                    onClick={resetZoom}
                    className="w-8 h-8 rounded-lg hover:bg-white/15 text-white/85 hover:text-white flex items-center justify-center transition-colors cursor-pointer touch-manipulation border-l border-white/12 ml-0.5 pl-0.5"
                    title="Đặt lại ảnh về giữa (100%)"
                    aria-label="Đặt lại ảnh về ban đầu"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => triggerAttachmentDownload(current)}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors cursor-pointer touch-manipulation"
                title="Tải ảnh xuống"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Tải xuống</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer touch-manipulation"
                aria-label="Đóng xem ảnh"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Khu vực hiển thị ảnh chính (hỗ trợ cuộn chuột zoom, kéo pan, nhấp đúp, pinch 2 ngón) */}
          <div
            ref={stageRef}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUpOrLeave}
            onMouseLeave={handleMouseUpOrLeave}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            style={{ touchAction: "none" }}
            className="relative flex-1 min-h-0 flex items-center justify-center my-2.5 overflow-hidden"
          >
            {images.length > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setCurrentIndex((i) => (i - 1 + images.length) % images.length);
                }}
                className="absolute left-1 sm:left-4 z-20 w-10 h-10 rounded-full bg-black/65 hover:bg-black/85 border border-white/15 text-white flex items-center justify-center transition-all active:scale-95 cursor-pointer"
                aria-label="Ảnh trước"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}

            <motion.img
              key={current.id}
              src={current.url}
              alt={current.name}
              draggable={false}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={(e) => e.stopPropagation()}
              onDoubleClick={(e) => {
                e.stopPropagation();
                handleToggleDoubleZoom();
              }}
              style={{
                transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})`,
                transition: isDragging ? "none" : "transform 160ms cubic-bezier(0.22, 1, 0.36, 1)",
              }}
              className={`max-w-full max-h-[78vh] rounded-2xl object-contain shadow-2xl select-none will-change-transform ${
                scale > 1
                  ? isDragging
                    ? "cursor-grabbing"
                    : "cursor-grab"
                  : "cursor-zoom-in"
              }`}
            />

            {images.length > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setCurrentIndex((i) => (i + 1) % images.length);
                }}
                className="absolute right-1 sm:right-4 z-20 w-10 h-10 rounded-full bg-black/65 hover:bg-black/85 border border-white/15 text-white flex items-center justify-center transition-all active:scale-95 cursor-pointer"
                aria-label="Ảnh tiếp theo"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
          </div>

          {/* Gợi ý thao tác + dải thumbnail nhanh nếu có nhiều ảnh */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative z-20 flex flex-col items-center gap-2 max-w-full mx-auto"
          >
            {images.length > 1 && (
              <div className="flex items-center justify-center gap-2 overflow-x-auto py-0.5 max-w-full">
                {images.map((img, idx) => (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => setCurrentIndex(idx)}
                    className={`w-12 h-12 rounded-lg overflow-hidden border-2 shrink-0 transition-all cursor-pointer ${
                      idx === currentIndex
                        ? "border-primary scale-105 ring-2 ring-primary/40"
                        : "border-white/15 opacity-60 hover:opacity-100"
                    }`}
                  >
                    <img
                      src={img.url}
                      alt={img.name}
                      className="w-full h-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}

            <p className="text-[11px] text-white/50 text-center hidden sm:block">
              Cuộn chuột hoặc bấm <span className="text-white/75 font-semibold">+ / -</span> để phóng to • Nhấp đúp phóng nhanh 200% • Kéo ảnh khi đã phóng to
            </p>
            <p className="text-[11px] text-white/50 text-center sm:hidden">
              Chụm/tách 2 ngón hoặc chạm đúp để phóng to • Kéo để di chuyển
            </p>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
