"use client";

import { Bell, CalendarClock, Mail, X } from "lucide-react";
import {
  computeQuickRemindAt,
  formatTaskDateTime,
  fromDateTimeLocalValue,
  TaskRemindPreset,
  toDateTimeLocalValue,
} from "@/lib/task-utils";
import { cn } from "@/lib/utils";

interface TaskSchedulePickerProps {
  dueAt: string | null;
  remindAt: string | null;
  reminderEnabled: boolean;
  reminderSentAt?: string | null;
  onChangeDueAt: (iso: string | null) => void;
  onChangeRemindAt: (iso: string | null) => void;
  onChangeReminderEnabled: (enabled: boolean) => void;
  disabled?: boolean;
}

const REMIND_PRESETS: { id: TaskRemindPreset; label: string }[] = [
  { id: "15m", label: "Trước 15p" },
  { id: "1h", label: "Trước 1 giờ" },
  { id: "3h", label: "Trước 3 giờ" },
  { id: "1d", label: "Trước 1 ngày" },
  { id: "at_due", label: "Đúng hạn" },
];

function buildQuickDueIso(kind: "today_18" | "tomorrow_09" | "in_3_days"): string {
  const now = new Date();
  if (kind === "today_18") {
    const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 18, 0, 0);
    if (dt.getTime() <= now.getTime()) {
      // Nếu đã qua 18:00 hôm nay -> chọn 21:00 hôm nay hoặc cộng thêm 2 giờ
      const plus2h = new Date(now.getTime() + 2 * 60 * 60_000);
      plus2h.setSeconds(0, 0);
      return plus2h.toISOString();
    }
    return dt.toISOString();
  }
  if (kind === "tomorrow_09") {
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9, 0, 0).toISOString();
  }
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 3, 17, 0, 0).toISOString();
}

export function TaskSchedulePicker({
  dueAt,
  remindAt,
  reminderEnabled,
  reminderSentAt,
  onChangeDueAt,
  onChangeRemindAt,
  onChangeReminderEnabled,
  disabled = false,
}: TaskSchedulePickerProps) {
  const dueLocal = toDateTimeLocalValue(dueAt);
  const remindLocal = toDateTimeLocalValue(remindAt);

  const handleToggleReminder = () => {
    if (disabled) return;
    const next = !reminderEnabled;
    onChangeReminderEnabled(next);
    if (next && !remindAt) {
      // Nếu đã có hạn hoàn thành -> gợi ý nhắc trước 1 giờ (hoặc sau 1 giờ nếu chưa có hạn)
      if (dueAt) {
        const suggested = computeQuickRemindAt(dueAt, "1h");
        const nowMs = Date.now();
        if (suggested && new Date(suggested).getTime() > nowMs) {
          onChangeRemindAt(suggested);
        } else {
          onChangeRemindAt(dueAt);
        }
      } else {
        const plus1h = new Date(Date.now() + 60 * 60_000);
        plus1h.setSeconds(0, 0);
        onChangeRemindAt(plus1h.toISOString());
      }
    }
  };

  const handleQuickDue = (kind: "today_18" | "tomorrow_09" | "in_3_days") => {
    const nextDue = buildQuickDueIso(kind);
    onChangeDueAt(nextDue);
    // Nếu đang bật nhắc email mà chưa đặt giờ nhắc riêng -> tự gợi ý nhắc trước 1 giờ
    if (reminderEnabled && !remindAt) {
      const suggested = computeQuickRemindAt(nextDue, "1h");
      onChangeRemindAt(suggested || nextDue);
    }
  };

  const handleQuickRemindPreset = (preset: TaskRemindPreset) => {
    if (!dueAt) return;
    const computed = computeQuickRemindAt(dueAt, preset);
    if (computed) {
      onChangeRemindAt(computed);
      if (!reminderEnabled) {
        onChangeReminderEnabled(true);
      }
    }
  };

  return (
    <div
      className={cn(
        "w-full min-w-0 max-w-full overflow-hidden rounded-2xl border border-border/80 bg-secondary/25 p-3.5 space-y-3.5",
        disabled && "opacity-60 pointer-events-none"
      )}
    >
      {/* 1. Hạn cần hoàn thành (Deadline) */}
      <div className="space-y-2 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <label className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
            <CalendarClock className="w-3.5 h-3.5 text-primary" />
            <span>Hạn cần hoàn thành</span>
          </label>
          {dueAt && (
            <button
              type="button"
              onClick={() => onChangeDueAt(null)}
              className="text-[11px] font-semibold text-muted-foreground hover:text-rose-500 inline-flex items-center gap-0.5 transition-colors cursor-pointer"
            >
              <X className="w-3 h-3" />
              <span>Bỏ hạn</span>
            </button>
          )}
        </div>

        <div
          onClick={(e) => {
            const input = e.currentTarget.querySelector("input");
            if (input && e.target !== input) input.focus();
          }}
          className="w-full min-w-0 h-10 px-3 flex items-center overflow-hidden rounded-xl border border-border/80 bg-card focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15 transition-all cursor-text"
        >
          <input
            type="datetime-local"
            value={dueLocal}
            onChange={(e) => onChangeDueAt(fromDateTimeLocalValue(e.target.value))}
            className="w-full min-w-0 max-w-full box-border appearance-none p-0 m-0 bg-transparent border-0 focus:outline-none text-xs font-semibold text-foreground leading-normal [color-scheme:light] dark:[color-scheme:dark] [&::-webkit-date-and-time-value]:text-left [&::-webkit-date-and-time-value]:m-0"
            aria-label="Chọn ngày giờ hạn hoàn thành"
          />
        </div>

        {/* Chọn nhanh hạn hoàn thành */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => handleQuickDue("today_18")}
            className="px-2.5 py-1 rounded-lg bg-card hover:bg-secondary border border-border/70 text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
          >
            Hôm nay
          </button>
          <button
            type="button"
            onClick={() => handleQuickDue("tomorrow_09")}
            className="px-2.5 py-1 rounded-lg bg-card hover:bg-secondary border border-border/70 text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
          >
            Ngày mai 09:00
          </button>
          <button
            type="button"
            onClick={() => handleQuickDue("in_3_days")}
            className="px-2.5 py-1 rounded-lg bg-card hover:bg-secondary border border-border/70 text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
          >
            3 ngày tới
          </button>
        </div>
      </div>

      {/* Đường ngăn mảnh */}
      <div className="border-t border-border/60" />

      {/* 2. Công tắc & Lịch gửi Email nhắc nhở */}
      <div className="space-y-2.5">
        <div
          onClick={handleToggleReminder}
          className="flex items-center justify-between gap-3 cursor-pointer select-none group"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={cn(
                "w-7 h-7 rounded-xl flex items-center justify-center shrink-0 transition-colors",
                reminderEnabled
                  ? "bg-primary/15 text-primary"
                  : "bg-secondary text-muted-foreground"
              )}
            >
              <Bell className="w-3.5 h-3.5" />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-bold text-foreground leading-tight group-hover:text-primary transition-colors">
                Nhắc nhở qua Email
              </p>
              <p className="text-[10.5px] text-muted-foreground leading-snug mt-0.5">
                Tự động gửi thông báo về hộp thư đúng giờ hẹn
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={reminderEnabled}
            aria-label="Bật hoặc tắt nhắc nhở qua Email"
            onClick={(e) => {
              e.stopPropagation();
              handleToggleReminder();
            }}
            className={cn(
              "relative inline-flex h-5 w-10 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200",
              reminderEnabled ? "bg-primary" : "bg-secondary border border-border"
            )}
          >
            <span
              className={cn(
                "pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition duration-200",
                reminderEnabled ? "translate-x-5" : "translate-x-0.5"
              )}
            />
          </button>
        </div>

        {reminderEnabled && (
          <div className="space-y-2 pt-1">
            {/* Nếu đã chọn Hạn hoàn thành -> hiện chip chọn nhanh mốc nhắc trước hạn */}
            {dueAt && (
              <div className="flex items-center gap-1.5 flex-wrap">
                {REMIND_PRESETS.map((preset) => {
                  const presetIso = computeQuickRemindAt(dueAt, preset.id);
                  const isActive =
                    presetIso &&
                    remindAt &&
                    Math.abs(new Date(presetIso).getTime() - new Date(remindAt).getTime()) < 60_000;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleQuickRemindPreset(preset.id)}
                      className={cn(
                        "px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-all cursor-pointer",
                        isActive
                          ? "bg-primary/15 border-primary/50 text-primary"
                          : "bg-card hover:bg-secondary border-border/70 text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Chọn ngày & giờ gửi email chính xác */}
            <div className="space-y-1 min-w-0">
              <span className="text-[10.5px] font-semibold text-muted-foreground flex items-center gap-1">
                <Mail className="w-3 h-3 text-primary" />
                <span>Thời điểm gửi email nhắc:</span>
              </span>
              <div
                onClick={(e) => {
                  const input = e.currentTarget.querySelector("input");
                  if (input && e.target !== input) input.focus();
                }}
                className="w-full min-w-0 h-10 px-3 flex items-center overflow-hidden rounded-xl border border-primary/35 bg-card focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15 transition-all cursor-text"
              >
                <input
                  type="datetime-local"
                  value={remindLocal}
                  onChange={(e) => onChangeRemindAt(fromDateTimeLocalValue(e.target.value))}
                  className="w-full min-w-0 max-w-full box-border appearance-none p-0 m-0 bg-transparent border-0 focus:outline-none text-xs font-semibold text-foreground leading-normal [color-scheme:light] dark:[color-scheme:dark] [&::-webkit-date-and-time-value]:text-left [&::-webkit-date-and-time-value]:m-0"
                  aria-label="Chọn ngày giờ gửi email nhắc nhở"
                />
              </div>
            </div>

            {reminderSentAt && (
              <p className="text-[10.5px] text-emerald-600 dark:text-emerald-400 font-medium" suppressHydrationWarning>
                ✓ Đã gửi email nhắc lúc {formatTaskDateTime(reminderSentAt)}. Đổi thời gian mới nếu muốn hệ thống gửi lại.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
