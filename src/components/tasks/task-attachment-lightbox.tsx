"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, ChevronRight, Download, X } from "lucide-react";
import { TaskAttachment } from "@/types/tasks";
import { formatAttachmentSize, triggerAttachmentDownload } from "@/lib/task-attachments";

interface TaskAttachmentLightboxProps {
  images: TaskAttachment[];
  initialIndex: number | null;
  onClose: () => void;
}

export function TaskAttachmentLightbox({
  images,
  initialIndex,
  onClose,
}: TaskAttachmentLightboxProps) {
  const [mounted, setMounted] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (initialIndex !== null && initialIndex >= 0 && initialIndex < images.length) {
      setCurrentIndex(initialIndex);
    }
  }, [initialIndex, images.length]);

  const isOpen = initialIndex !== null && images.length > 0;
  const current = isOpen ? images[currentIndex] || images[0] : null;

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
      }
    };

    document.addEventListener("keydown", handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", handleKey);
    };
  }, [isOpen, images.length, onClose]);

  if (!mounted || typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && current && (
        <motion.div
          key="task-lightbox-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          className="fixed inset-0 z-[160] bg-black/90 backdrop-blur-md flex flex-col justify-between p-3 sm:p-6"
        >
          {/* Thanh tiêu đề trên cùng */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex items-center justify-between gap-3 text-white/90 max-w-5xl w-full mx-auto"
          >
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-semibold truncate">{current.name}</p>
              <p className="text-[11px] text-white/60 tabular-nums">
                {images.length > 1 ? `${currentIndex + 1} / ${images.length} • ` : ""}
                {formatAttachmentSize(current.size)}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => triggerAttachmentDownload(current)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors cursor-pointer"
                title="Tải ảnh xuống"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Tải xuống</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
                aria-label="Đóng xem ảnh"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Khu vực ảnh chính */}
          <div className="relative flex-1 min-h-0 flex items-center justify-center my-3">
            {images.length > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setCurrentIndex((i) => (i - 1 + images.length) % images.length);
                }}
                className="absolute left-1 sm:left-4 z-10 w-10 h-10 rounded-full bg-black/60 hover:bg-black/80 border border-white/15 text-white flex items-center justify-center transition-all active:scale-95 cursor-pointer"
                aria-label="Ảnh trước"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
            )}

            <motion.img
              key={current.id}
              src={current.url}
              alt={current.name}
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.16 }}
              onClick={(e) => e.stopPropagation()}
              className="max-w-full max-h-[78vh] rounded-2xl object-contain shadow-2xl select-none"
            />

            {images.length > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setCurrentIndex((i) => (i + 1) % images.length);
                }}
                className="absolute right-1 sm:right-4 z-10 w-10 h-10 rounded-full bg-black/60 hover:bg-black/80 border border-white/15 text-white flex items-center justify-center transition-all active:scale-95 cursor-pointer"
                aria-label="Ảnh tiếp theo"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            )}
          </div>

          {/* Dải thumbnail nhanh nếu có nhiều ảnh */}
          {images.length > 1 ? (
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex items-center justify-center gap-2 overflow-x-auto py-1 max-w-full mx-auto"
            >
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
          ) : (
            <div className="h-2" />
          )}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
