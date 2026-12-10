"use client";

import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowDown, ArrowUp, Calendar } from "lucide-react";
import { cn } from "@/lib/utils";

export interface DateTime24hPickerProps {
  value: string | null;
  onChange: (iso: string | null) => void;
  placeholder?: string;
  title?: string;
  accentBorder?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
}

const DAY_HEADERS = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
const HOURS_24 = Array.from({ length: 24 }, (_, i) => i);
const MINUTES_60 = Array.from({ length: 60 }, (_, i) => i);

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatDisplay24h(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function DateTime24hPicker({
  value,
  onChange,
  placeholder = "dd/mm/yyyy --:--",
  accentBorder = false,
  disabled = false,
  ariaLabel = "Chọn ngày và giờ định dạng 24 giờ",
}: DateTime24hPickerProps) {
  const [mounted, setMounted] = useState(false);
  const [isOpen, setIsOpen] = useState(false);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const hourListRef = useRef<HTMLDivElement>(null);
  const minuteListRef = useRef<HTMLDivElement>(null);

  // Vị trí popup (trên PC neo theo ô input, trên mobile căn giữa gọn gàng để không bao giờ bị tràn)
  const [popoverPos, setPopoverPos] = useState<{ top: number; left: number; isMobile: boolean }>({
    top: 0,
    left: 0,
    isMobile: false,
  });

  const parsedValue = useMemo(() => {
    if (!value) return null;
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }, [value]);

  const [viewYear, setViewYear] = useState(() => (parsedValue || new Date()).getFullYear());
  const [viewMonth, setViewMonth] = useState(() => (parsedValue || new Date()).getMonth());

  useEffect(() => {
    setMounted(true);
  }, []);

  const computePosition = useCallback(() => {
    if (typeof window === "undefined") return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const isMobile = vw < 640;

    if (isMobile || !triggerRef.current) {
      setPopoverPos({ top: 0, left: 0, isMobile: true });
      return;
    }

    const rect = triggerRef.current.getBoundingClientRect();
    const popW = 356;
    const popH = 320;
    const spaceBelow = vh - rect.bottom;
    const top =
      spaceBelow >= popH + 12
        ? rect.bottom + 6
        : Math.max(12, rect.top - popH - 6);
    const left = Math.max(12, Math.min(rect.left, vw - popW - 12));

    setPopoverPos({ top, left, isMobile: false });
  }, []);

  const openPicker = () => {
    if (disabled) return;
    const base = parsedValue || new Date();
    setViewYear(base.getFullYear());
    setViewMonth(base.getMonth());
    computePosition();
    setIsOpen(true);
  };

  // Tự cuộn cột Giờ & Phút tới đúng giá trị đang chọn khi mở popup
  useEffect(() => {
    if (!isOpen) return;
    const base = parsedValue || new Date();
    const h = base.getHours();
    const m = base.getMinutes();

    const raf = requestAnimationFrame(() => {
      if (hourListRef.current) {
        const btn = hourListRef.current.querySelector<HTMLElement>(`[data-hour="${h}"]`);
        if (btn) {
          hourListRef.current.scrollTop = Math.max(0, btn.offsetTop - 72);
        }
      }
      if (minuteListRef.current) {
        const btn = minuteListRef.current.querySelector<HTMLElement>(`[data-minute="${m}"]`);
        if (btn) {
          minuteListRef.current.scrollTop = Math.max(0, btn.offsetTop - 72);
        }
      }
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setIsOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("resize", computePosition);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("resize", computePosition);
    };
  }, [isOpen, parsedValue, computePosition]);

  // Lưới 42 ô (6 hàng x 7 cột) giống hệt lịch Chrome (có hiển thị ngày tháng trước/sau mờ)
  const calendarDays = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay(); // 0=CN..6=T7
    const startOffset = firstDay === 0 ? 6 : firstDay - 1; // T2=0..CN=6
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const prevMonthDays = new Date(viewYear, viewMonth, 0).getDate();

    const cells: { date: Date; day: number; isCurrentMonth: boolean }[] = [];

    for (let i = startOffset - 1; i >= 0; i--) {
      const d = prevMonthDays - i;
      cells.push({
        date: new Date(viewYear, viewMonth - 1, d),
        day: d,
        isCurrentMonth: false,
      });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        date: new Date(viewYear, viewMonth, d),
        day: d,
        isCurrentMonth: true,
      });
    }
    let nextDay = 1;
    while (cells.length < 42) {
      cells.push({
        date: new Date(viewYear, viewMonth + 1, nextDay),
        day: nextDay,
        isCurrentMonth: false,
      });
      nextDay++;
    }
    return cells;
  }, [viewYear, viewMonth]);

  const activeDate = parsedValue || new Date();
  const activeHour = activeDate.getHours();
  const activeMinute = activeDate.getMinutes();
  const today = new Date();

  const emitDateTime = (year: number, month: number, day: number, hour: number, minute: number) => {
    const next = new Date(year, month, day, hour, minute, 0, 0);
    onChange(next.toISOString());
  };

  const handleSelectDay = (cellDate: Date) => {
    setViewYear(cellDate.getFullYear());
    setViewMonth(cellDate.getMonth());
    emitDateTime(
      cellDate.getFullYear(),
      cellDate.getMonth(),
      cellDate.getDate(),
      activeHour,
      activeMinute
    );
  };

  const handleSelectHour = (h: number) => {
    emitDateTime(
      activeDate.getFullYear(),
      activeDate.getMonth(),
      activeDate.getDate(),
      h,
      activeMinute
    );
  };

  const handleSelectMinute = (m: number) => {
    emitDateTime(
      activeDate.getFullYear(),
      activeDate.getMonth(),
      activeDate.getDate(),
      activeHour,
      m
    );
  };

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleToday = () => {
    const now = new Date();
    setViewYear(now.getFullYear());
    setViewMonth(now.getMonth());
    emitDateTime(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours(), now.getMinutes());
  };

  const handleClear = () => {
    onChange(null);
    setIsOpen(false);
  };

  const displayText = formatDisplay24h(value);

  return (
    <>
      {/* Nút hiển thị giống hệt ô input ban đầu, chuẩn 24h, không bao giờ tràn trên iPhone */}
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={openPicker}
        aria-label={ariaLabel}
        className={cn(
          "w-full min-w-0 h-10 px-3 rounded-xl bg-card border flex items-center justify-between gap-2 text-left transition-all cursor-pointer active:scale-[0.99] touch-manipulation",
          accentBorder
            ? "border-primary/40 hover:border-primary/70 focus:border-primary focus:ring-2 focus:ring-primary/15"
            : "border-border/80 hover:border-primary/50 focus:border-primary focus:ring-2 focus:ring-primary/15",
          isOpen && "border-primary ring-2 ring-primary/15",
          disabled && "opacity-60 pointer-events-none"
        )}
      >
        <span
          className={cn(
            "text-xs font-semibold truncate tabular-nums",
            displayText ? "text-foreground" : "text-muted-foreground/75"
          )}
          suppressHydrationWarning
        >
          {displayText || placeholder}
        </span>
        <Calendar className="w-4 h-4 text-muted-foreground shrink-0" />
      </button>

      {/* Popover chọn Lịch + 2 cột cuộn Giờ (00-23) & Phút (00-59) kiểu Chrome gốc, có animation đồng nhất PC & Mobile */}
      {mounted &&
        typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {isOpen && (
              <motion.div
                key="dt24-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16, ease: "easeOut" }}
                onClick={() => setIsOpen(false)}
                className={cn(
                  "fixed inset-0 z-[150] select-none",
                  popoverPos.isMobile
                    ? "bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-3"
                    : "bg-transparent"
                )}
              >
                <motion.div
                  key="dt24-popover"
                  initial={{ opacity: 0, y: 12, scale: 0.95 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 8, scale: 0.96 }}
                  transition={{
                    type: "spring",
                    damping: 26,
                    stiffness: 380,
                    mass: 0.75,
                  }}
                  onClick={(e) => e.stopPropagation()}
                  style={
                    popoverPos.isMobile
                      ? undefined
                      : {
                          position: "fixed",
                          top: popoverPos.top,
                          left: popoverPos.left,
                        }
                  }
                  className="w-full max-w-[356px] bg-card border border-border rounded-2xl shadow-2xl overflow-hidden flex text-foreground"
                >
                  {/* Cột Trái: Lịch tháng kiểu Chrome gọn gàng */}
                  <div className="flex-1 min-w-0 p-3 flex flex-col justify-between">
                    <div>
                      {/* Header Tháng/Năm + mũi tên ↑ ↓ */}
                      <div className="flex items-center justify-between mb-2.5 px-0.5">
                        <span className="text-xs font-bold text-foreground">
                          Tháng {viewMonth + 1}, {viewYear}
                        </span>
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={handlePrevMonth}
                            className="p-1.5 rounded-lg hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors cursor-pointer touch-manipulation"
                            title="Tháng trước"
                            aria-label="Tháng trước"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={handleNextMonth}
                            className="p-1.5 rounded-lg hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors cursor-pointer touch-manipulation"
                            title="Tháng sau"
                            aria-label="Tháng sau"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Thứ trong tuần */}
                      <div className="grid grid-cols-7 gap-0.5 text-center mb-1">
                        {DAY_HEADERS.map((d) => (
                          <span
                            key={d}
                            className="text-[10.5px] font-bold text-muted-foreground py-0.5"
                          >
                            {d}
                          </span>
                        ))}
                      </div>

                      {/* Lưới 42 ngày */}
                      <div className="grid grid-cols-7 gap-0.5">
                        {calendarDays.map((cell, idx) => {
                          const isSelected =
                            parsedValue !== null &&
                            parsedValue.getFullYear() === cell.date.getFullYear() &&
                            parsedValue.getMonth() === cell.date.getMonth() &&
                            parsedValue.getDate() === cell.date.getDate();

                          const isToday =
                            today.getFullYear() === cell.date.getFullYear() &&
                            today.getMonth() === cell.date.getMonth() &&
                            today.getDate() === cell.date.getDate();

                          return (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => handleSelectDay(cell.date)}
                              className={cn(
                                "h-7 w-full rounded-lg text-[11.5px] font-semibold transition-all cursor-pointer active:scale-90 touch-manipulation",
                                isSelected
                                  ? "bg-primary text-white font-bold shadow-xs"
                                  : isToday
                                  ? "border border-primary/60 text-primary font-bold hover:bg-primary/10"
                                  : cell.isCurrentMonth
                                  ? "text-foreground hover:bg-secondary"
                                  : "text-muted-foreground/45 hover:bg-secondary/60"
                              )}
                            >
                              {cell.day}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Footer lịch: Xoá & Hôm nay */}
                    <div className="flex items-center justify-between pt-2.5 mt-2 border-t border-border/60 px-0.5">
                      <button
                        type="button"
                        onClick={handleClear}
                        className="text-xs font-semibold text-primary hover:underline cursor-pointer touch-manipulation"
                      >
                        Xoá
                      </button>
                      <button
                        type="button"
                        onClick={handleToday}
                        className="text-xs font-semibold text-primary hover:underline cursor-pointer touch-manipulation"
                      >
                        Hôm nay
                      </button>
                    </div>
                  </div>

                  {/* Cột Phải: 2 cột cuộn Giờ (00–23) và Phút (00–59) — chuẩn 24h, không còn SA/CH */}
                  <div className="w-[112px] shrink-0 border-l border-border/70 bg-secondary/20 p-2 flex flex-col">
                    <div className="grid grid-cols-2 gap-1 text-center pb-1.5 mb-1 border-b border-border/60">
                      <span className="text-[10px] font-bold uppercase text-muted-foreground">
                        Giờ
                      </span>
                      <span className="text-[10px] font-bold uppercase text-muted-foreground">
                        Phút
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-1 flex-1 min-h-0">
                      {/* Cột Giờ 00–23 */}
                      <div
                        ref={hourListRef}
                        className="h-[224px] overflow-y-auto no-scrollbar space-y-0.5 pr-0.5 overscroll-contain"
                      >
                        {HOURS_24.map((h) => {
                          const isSelected = activeHour === h;
                          return (
                            <button
                              key={h}
                              data-hour={h}
                              type="button"
                              onClick={() => handleSelectHour(h)}
                              className={cn(
                                "w-full h-8 rounded-lg text-xs font-bold tabular-nums transition-all cursor-pointer touch-manipulation",
                                isSelected
                                  ? "bg-primary text-white shadow-xs"
                                  : "text-foreground/85 hover:bg-secondary"
                              )}
                            >
                              {pad2(h)}
                            </button>
                          );
                        })}
                      </div>

                      {/* Cột Phút 00–59 */}
                      <div
                        ref={minuteListRef}
                        className="h-[224px] overflow-y-auto no-scrollbar space-y-0.5 pl-0.5 overscroll-contain"
                      >
                        {MINUTES_60.map((m) => {
                          const isSelected = activeMinute === m;
                          return (
                            <button
                              key={m}
                              data-minute={m}
                              type="button"
                              onClick={() => handleSelectMinute(m)}
                              className={cn(
                                "w-full h-8 rounded-lg text-xs font-bold tabular-nums transition-all cursor-pointer touch-manipulation",
                                isSelected
                                  ? "bg-primary text-white shadow-xs"
                                  : "text-foreground/85 hover:bg-secondary"
                              )}
                            >
                              {pad2(m)}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setIsOpen(false)}
                      className="mt-2 pt-2 border-t border-border/60 w-full text-center text-xs font-bold text-primary hover:opacity-85 cursor-pointer touch-manipulation"
                    >
                      Xong
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
}
