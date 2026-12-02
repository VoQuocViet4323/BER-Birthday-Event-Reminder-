"use client";

import { useState, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { EventWithMeta, EventFormValues } from "@/types/events";
import { getEventAvatarUrl } from "@/lib/event-avatar";
import {
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  X,
  Clock,
  Bell,
  FileText,
  Gift,
  BookOpen,
  PenLine,
  Sparkles,
  Plus,
  Send,
  Trash2,
  Edit2,
  Search,
  SearchX,
  Tag,
  Filter,
  Image as ImageIcon,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";
import { useToast } from "@/components/ui/toast";
import { useDiaries, normalizeDateKey } from "@/hooks/use-diaries";
import { DiaryEntry } from "@/types/diary";
import { DiaryDrawer } from "./diary-drawer";
import { ImageLightbox } from "@/components/ui/image-lightbox";
import { EventFormDrawer } from "@/components/events/event-form-drawer";
import { useEvents } from "@/hooks/use-events";
import { isLeapYear } from "@/lib/date-utils";
import { convertLunar2Solar, convertSolar2Lunar } from "@/lib/lunar/amlich";
import { getTimeForOffset } from "@/lib/reminder-time-utils";

interface MonthCalendarViewProps {
  events?: EventWithMeta[];
  onAddEvent?: (values: EventFormValues) => Promise<any>;
  onUpdateEvent?: (id: string, values: EventFormValues) => Promise<any>;
  onDeleteEvent?: (id: string) => Promise<any>;
}

export function MonthCalendarView({
  events: propEvents,
  onAddEvent: propOnAddEvent,
  onUpdateEvent: propOnUpdateEvent,
  onDeleteEvent: propOnDeleteEvent,
}: MonthCalendarViewProps) {
  const { toast } = useToast();
  const [mounted, setMounted] = useState(false);

  // Hook sự kiện để xử lý dữ liệu và đồng bộ TanStack Query
  const eventsHook = useEvents();
  const events = propEvents ?? eventsHook.events;
  const addEvent = propOnAddEvent ?? eventsHook.addEvent;
  const updateEvent = propOnUpdateEvent ?? ((id, values) => eventsHook.updateEvent({ id, values }));
  const deleteEvent = propOnDeleteEvent ?? eventsHook.deleteEvent;
  const isEventSubmitting = eventsHook.isAdding || eventsHook.isUpdating;

  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [isDiaryOpen, setIsDiaryOpen] = useState(false);
  const [editingDiary, setEditingDiary] = useState<DiaryEntry | null>(null);
  const [isSendingEventTest, setIsSendingEventTest] = useState(false);

  // Quản lý Drawer Thêm / Sửa sự kiện trực tiếp từ Lịch
  const [isEventDrawerOpen, setIsEventDrawerOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<EventWithMeta | null>(null);
  const [eventInitialDate, setEventInitialDate] = useState<{ day: number; month: number; year: number } | null>(null);
  const [confirmDeleteEventId, setConfirmDeleteEventId] = useState<string | null>(null);
  const [isDeletingEvent, setIsDeletingEvent] = useState(false);

  const {
    diaries,
    getDiariesForDate,
    getDiaryForDate,
    saveDiary,
    deleteDiary,
    isSaving,
    isDeleting,
  } = useDiaries();

  useEffect(() => {
    setMounted(true);
  }, []);

  const [viewingEvent, setViewingEvent] = useState<EventWithMeta | null>(null);
  const [viewingDiary, setViewingDiary] = useState<DiaryEntry | null>(null);
  const [confirmDeleteDiaryId, setConfirmDeleteDiaryId] = useState<string | null>(null);
  const [isDeletingDiaryModal, setIsDeletingDiaryModal] = useState(false);
  const [lightboxState, setLightboxState] = useState<{ images: string[]; index: number } | null>(null);

  // Khóa cuộn trang nền khi mở modal xem chi tiết sự kiện hoặc nhật ký
  useEffect(() => {
    if (viewingEvent || viewingDiary || lightboxState) {
      const originalOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      const handleKeyDown = (e: KeyboardEvent) => {
        if (lightboxState) {
          if (e.key === "Escape") {
            setLightboxState(null);
          } else if (e.key === "ArrowRight" && lightboxState.images.length > 1) {
            setLightboxState((prev) =>
              prev ? { ...prev, index: (prev.index + 1) % prev.images.length } : null
            );
          } else if (e.key === "ArrowLeft" && lightboxState.images.length > 1) {
            setLightboxState((prev) =>
              prev
                ? { ...prev, index: (prev.index - 1 + prev.images.length) % prev.images.length }
                : null
            );
          }
          return;
        }
        if (e.key === "Escape") {
          setViewingEvent(null);
          setViewingDiary(null);
          setConfirmDeleteEventId(null);
          setConfirmDeleteDiaryId(null);
        }
      };
      document.addEventListener("keydown", handleKeyDown);
      return () => {
        document.body.style.overflow = originalOverflow;
        document.removeEventListener("keydown", handleKeyDown);
      };
    }
  }, [viewingEvent, viewingDiary, lightboxState]);

  // Xóa nhật ký thực tế khỏi DB từ modal / danh sách
  const handleDeleteDiaryEntry = async (id: string) => {
    try {
      setIsDeletingDiaryModal(true);
      await deleteDiary(id);
      setConfirmDeleteDiaryId(null);
      setViewingDiary(null);
    } catch (err: any) {
      console.error("Lỗi xóa nhật ký:", err);
    } finally {
      setIsDeletingDiaryModal(false);
    }
  };

  // Mở Drawer sửa nhật ký từ modal xem
  const handleEditDiaryFromView = (diary: DiaryEntry) => {
    setViewingDiary(null);
    setEditingDiary(diary);
    setIsDiaryOpen(true);
  };

  const getMoodInfo = (mood?: string | null) => {
    switch (mood) {
      case "happy":
        return { emoji: "😊", label: "Vui vẻ", color: "text-amber-500 bg-amber-500/10 border-amber-500/20" };
      case "calm":
        return { emoji: "🌿", label: "Bình yên", color: "text-emerald-500 bg-emerald-500/10 border-emerald-500/20" };
      case "excited":
        return { emoji: "🔥", label: "Hào hứng", color: "text-rose-500 bg-rose-500/10 border-rose-500/20" };
      case "sad":
        return { emoji: "🥺", label: "Trầm lắng", color: "text-sky-500 bg-sky-500/10 border-sky-500/20" };
      case "grateful":
        return { emoji: "🙏", label: "Biết ơn", color: "text-purple-500 bg-purple-500/10 border-purple-500/20" };
      default:
        return { emoji: "📖", label: "Ghi chép", color: "text-primary bg-primary/10 border-primary/20" };
    }
  };

  const formatDiaryDate = (dateStr: string) => {
    try {
      const parts = dateStr.split("-").map(Number);
      if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
        return `Ngày ${parts[2]} tháng ${parts[1]}, ${parts[0]}`;
      }
      return dateStr;
    } catch {
      return dateStr;
    }
  };

  // Mở form thêm sự kiện mới với ngày đã chọn sẵn trên Lịch
  const handleAddNewEvent = () => {
    setEditingEvent(null);
    setEventInitialDate({
      day: selectedDate.getDate(),
      month: selectedDate.getMonth() + 1,
      year: selectedDate.getFullYear(),
    });
    setIsEventDrawerOpen(true);
  };

  // Mở form chỉnh sửa sự kiện
  const handleEditEvent = (ev: EventWithMeta) => {
    setEditingEvent(ev);
    setViewingEvent(null);
    setEventInitialDate(null);
    setIsEventDrawerOpen(true);
  };

  // Xóa sự kiện thực tế khỏi DB
  const handleDeleteEvent = async (id: string) => {
    try {
      setIsDeletingEvent(true);
      await deleteEvent(id);
      setConfirmDeleteEventId(null);
      setViewingEvent(null);
      toast({
        title: "Đã xóa sự kiện",
        description: "Sự kiện đã được xóa hoàn toàn khỏi cơ sở dữ liệu.",
        variant: "default",
      });
    } catch (err: any) {
      console.error("Lỗi xóa sự kiện:", err);
      toast({
        title: "Lỗi xóa sự kiện",
        description: err?.message || "Không thể xóa sự kiện lúc này.",
        variant: "error",
      });
    } finally {
      setIsDeletingEvent(false);
    }
  };

  // Lưu sự kiện (Thêm mới hoặc Cập nhật)
  const handleEventFormSubmit = async (values: EventFormValues) => {
    if (editingEvent) {
      await updateEvent(editingEvent.id, values);
    } else {
      await addEvent(values);
    }
  };

  const year = currentDate.getFullYear();
  const month = currentDate.getMonth(); // 0 - 11

  // Tính số ngày trong tháng và ngày bắt đầu của tuần
  const firstDayOfMonth = new Date(year, month, 1).getDay(); // 0 is Sunday
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  // Chuyển thứ 2 thành ngày đầu tuần (0: T2 ... 6: CN)
  const startOffset = firstDayOfMonth === 0 ? 6 : firstDayOfMonth - 1;

  const nextMonth = () => {
    setCurrentDate(new Date(year, month + 1, 1));
  };

  const prevMonth = () => {
    setCurrentDate(new Date(year, month - 1, 1));
  };

  const goToToday = () => {
    const now = new Date();
    setCurrentDate(now);
    setSelectedDate(now);
  };

  // Hàm xác định ngày dương lịch diễn ra của sự kiện trong tháng & năm đang xem
  const getEventDayInMonth = (
    ev: EventWithMeta,
    targetYear: number,
    targetMonth: number // 0-indexed (0 - 11)
  ): number | null => {
    if (ev.event_year && ev.event_year > targetYear) return null;
    if (ev.repeat_yearly === false && ev.event_year && ev.event_year !== targetYear) return null;

    if (!ev.is_lunar) {
      if (ev.event_month === targetMonth + 1) {
        let day = ev.event_day;
        if (ev.event_month === 2 && ev.event_day === 29 && !isLeapYear(targetYear)) {
          day = 28;
        }
        return day;
      }
      return null;
    } else {
      try {
        const solar = convertLunar2Solar(ev.event_day, ev.event_month, targetYear);
        if (solar.year === targetYear && solar.month === targetMonth + 1) {
          return solar.day;
        }
      } catch {
        const occ = ev.nextOccurrence;
        if (occ && occ.getFullYear() === targetYear && occ.getMonth() === targetMonth) {
          return occ.getDate();
        }
      }
      return null;
    }
  };

  // Map sự kiện vào từng ngày trong tháng & năm đang xem trên lịch
  const eventsByDay = new Map<number, EventWithMeta[]>();
  for (const ev of events) {
    const day = getEventDayInMonth(ev, year, month);
    if (day !== null) {
      const list = eventsByDay.get(day) || [];
      list.push(ev);
      eventsByDay.set(day, list);
    }
  }

  // Map danh sách nhật ký theo ngày (key: YYYY-MM-DD chuẩn hóa -> DiaryEntry[])
  const diariesByDay = new Map<string, DiaryEntry[]>();
  for (const d of diaries) {
    const k = normalizeDateKey(d.entry_date);
    const list = diariesByDay.get(k) || [];
    list.push(d);
    diariesByDay.set(k, list);
  }

  const selectedDateKey = normalizeDateKey(selectedDate);
  const selectedDayDiaries = getDiariesForDate(selectedDateKey);
  const selectedDayDiary = selectedDayDiaries[0] || null;
  const selectedDayEvents =
    selectedDate.getFullYear() === year && selectedDate.getMonth() === month
      ? eventsByDay.get(selectedDate.getDate()) || []
      : [];

  // Tính ngày Âm lịch cho ngày đang chọn để hiển thị trong bảng Chi tiết ngày
  const selectedLunarDate = useMemo(() => {
    try {
      return convertSolar2Lunar(
        selectedDate.getDate(),
        selectedDate.getMonth() + 1,
        selectedDate.getFullYear()
      );
    } catch {
      return null;
    }
  }, [selectedDate]);

  // Kiểm tra ngày đang chọn có phải là ngày trong tương lai không (chỉ được viết nhật ký hôm nay và trước đó)
  const isDateInFuture = (date: Date): boolean => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const target = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    return target.getTime() > today.getTime();
  };

  const isFutureDate = isDateInFuture(selectedDate);

  const handleAddNewDiary = () => {
    if (isFutureDate) {
      toast({
        title: "Không thể viết nhật ký",
        description: "Bạn chỉ có thể viết nhật ký cho ngày hôm nay hoặc các ngày trong quá khứ.",
        variant: "error",
      });
      return;
    }
    setEditingDiary(null);
    setIsDiaryOpen(true);
  };

  const handleEditDiary = (diary: DiaryEntry) => {
    setEditingDiary(diary);
    setIsDiaryOpen(true);
  };

  const handleSendEventTestEmail = async (ev: EventWithMeta) => {
    setIsSendingEventTest(true);
    try {
      const res = await fetch("/api/test-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ singleEventId: ev.id }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast({
          title: "Không thể gửi email",
          description: data.error || "Có lỗi xảy ra khi gửi email nhắc nhở.",
          variant: "error",
          duration: 6000,
        });
      } else {
        toast({
          title: "Đã gửi email nhắc nhở thành công!",
          description: data.message || `Đã gửi thông báo nhắc sự kiện "${ev.name}" đến email của bạn!`,
          variant: "success",
          duration: 6000,
        });
      }
    } catch (err: any) {
      toast({
        title: "Lỗi kết nối",
        description: err.message || "Không thể kết nối đến máy chủ gửi email.",
        variant: "error",
      });
    } finally {
      setIsSendingEventTest(false);
    }
  };

  const groupColors: Record<string, string> = {
    "Gia đình": "bg-rose-500",
    "Bạn bè": "bg-amber-500",
    "Đồng nghiệp": "bg-indigo-500",
    Khác: "bg-emerald-500",
  };

  const typeLabels: Record<string, string> = {
    birthday: "Sinh nhật",
    anniversary: "Kỷ niệm",
    memorial: "Ngày giỗ",
    other: "Sự kiện",
  };

  const dayNames = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];
  const today = new Date();

  // Tính sẵn ngày Âm lịch tương ứng cho từng ngày trong tháng đang xem
  const lunarByDay = useMemo(() => {
    const map = new Map<number, { day: number; month: number; year: number; isLeap: boolean; label: string }>();
    for (let d = 1; d <= daysInMonth; d++) {
      try {
        const lunar = convertSolar2Lunar(d, month + 1, year);
        const showMonth = lunar.day === 1 || d === 1;
        const label = showMonth
          ? `${lunar.day}/${lunar.month}${lunar.isLeap ? "N" : ""}`
          : `${lunar.day}`;
        map.set(d, { ...lunar, label });
      } catch {
        // Bỏ qua nếu lỗi chuyển đổi
      }
    }
    return map;
  }, [year, month, daysInMonth]);

  // State tìm kiếm sự kiện & nhật ký thông minh
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFilterTab, setSearchFilterTab] = useState<"all" | "events" | "diaries">("all");

  const q = searchQuery.trim().toLowerCase();

  // 1. Tìm sự kiện: tên, phân loại nhóm (mặc định / tùy chỉnh), loại sự kiện, ghi chú, quà tặng
  const matchedEvents = useMemo(() => {
    if (!q) return [];
    return events.filter((ev) => {
      const nameMatch = ev.name.toLowerCase().includes(q);
      const groupMatch =
        (ev.group_name || "").toLowerCase().includes(q) ||
        ((ev as any).custom_group || "").toLowerCase().includes(q);
      const typeLabel = typeLabels[ev.event_type] || "Sự kiện";
      const customType = (ev as any).custom_type || "";
      const typeMatch =
        typeLabel.toLowerCase().includes(q) ||
        ev.event_type.toLowerCase().includes(q) ||
        customType.toLowerCase().includes(q);
      const noteMatch = (ev.note || "").toLowerCase().includes(q);
      const giftMatch = (ev.gift_idea || "").toLowerCase().includes(q);

      return nameMatch || groupMatch || typeMatch || noteMatch || giftMatch;
    });
  }, [events, q]);

  // 2. Tìm nhật ký: tiêu đề, thẻ tag / chủ đề, nội dung nhật ký, cảm xúc
  const matchedDiaries = useMemo(() => {
    if (!q) return [];
    return diaries.filter((d) => {
      const titleMatch = (d.title || "").toLowerCase().includes(q);
      const tagMatch = (d.tags || []).some((tag) => tag.toLowerCase().includes(q));
      const contentMatch = (d.content || "").toLowerCase().includes(q);
      const moodLabel = getMoodInfo(d.mood).label;
      const moodMatch = moodLabel.toLowerCase().includes(q);

      return titleMatch || tagMatch || contentMatch || moodMatch;
    });
  }, [diaries, q]);

  const totalMatches = matchedEvents.length + matchedDiaries.length;

  // Thu thập các ngày trong tháng hiện tại có kết quả tìm kiếm để highlight trên Lịch
  const matchingDayNumbersInMonth = useMemo(() => {
    if (!q) return new Set<number>();
    const matchedDays = new Set<number>();
    matchedEvents.forEach((ev) => {
      const day = getEventDayInMonth(ev, year, month);
      if (day !== null) {
        matchedDays.add(day);
      }
    });
    matchedDiaries.forEach((d) => {
      const parts = d.entry_date.split("-").map(Number);
      if (parts.length === 3 && parts[0] === year && parts[1] === month + 1) {
        matchedDays.add(parts[2]);
      }
    });
    return matchedDays;
  }, [q, matchedEvents, matchedDiaries, year, month]);

  const parseDateKey = (key: string): Date => {
    try {
      const parts = key.split("-").map(Number);
      if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
        return new Date(parts[0], parts[1] - 1, parts[2]);
      }
    } catch { }
    return new Date();
  };

  const handleSelectSearchResultEvent = (ev: EventWithMeta) => {
    const targetDate = ev.nextOccurrence
      ? new Date(ev.nextOccurrence)
      : new Date(year, ev.event_month - 1, ev.event_day);
    setCurrentDate(targetDate);
    setSelectedDate(targetDate);
    setViewingEvent(ev);
  };

  const handleSelectSearchResultDiary = (d: DiaryEntry) => {
    const targetDate = parseDateKey(d.entry_date);
    setCurrentDate(targetDate);
    setSelectedDate(targetDate);
    setViewingDiary(d);
  };

  const highlightMatch = (text: string, query: string) => {
    if (!query || !text) return text;
    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`(${escaped})`, "gi");
    const parts = text.split(regex);
    return (
      <>
        {parts.map((part, i) =>
          part.toLowerCase() === query.toLowerCase() ? (
            <mark key={i} className="bg-primary/25 text-primary font-bold px-0.5 rounded-xs">
              {part}
            </mark>
          ) : (
            part
          )
        )}
      </>
    );
  };

  const getSnippet = (content: string, query: string) => {
    if (!content) return "";
    const index = content.toLowerCase().indexOf(query.toLowerCase());
    if (index === -1) {
      return content.length > 90 ? content.slice(0, 90) + "..." : content;
    }
    const start = Math.max(0, index - 25);
    const end = Math.min(content.length, index + query.length + 50);
    const prefix = start > 0 ? "..." : "";
    const suffix = end < content.length ? "..." : "";
    return prefix + content.slice(start, end) + suffix;
  };

  const remindDaysList = viewingEvent
    ? Array.isArray(viewingEvent.remind_days)
      ? viewingEvent.remind_days
      : []
    : [];

  const selectedWeekdayLabel = [
    "Chủ Nhật",
    "Thứ Hai",
    "Thứ Ba",
    "Thứ Tư",
    "Thứ Năm",
    "Thứ Sáu",
    "Thứ Bảy",
  ][selectedDate.getDay()];

  const trailingEmptyCount = (7 - ((startOffset + daysInMonth) % 7)) % 7;

  return (
      {/* Top Bar Minimalist (Apple / Linear Style): Tiêu đề tháng + Điều hướng + Tìm kiếm gọn trong 1 tầng */}
      <div className="space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Trái: Tiêu đề tháng sắc nét + cụm điều hướng tinh giản */}
          <div className="flex items-center justify-between sm:justify-start gap-3 sm:gap-5">
            <h2 className="text-2xl sm:text-[26px] font-bold text-foreground tracking-tight leading-none">
              Tháng {month + 1},{" "}
              <span className="font-normal text-muted-foreground">{year}</span>
            </h2>
            <p className="text-xs text-muted-foreground">
              Đang chọn: Ngày {selectedDate.getDate()} tháng {selectedDate.getMonth() + 1}
              {selectedDayEvents.length > 0 ? ` • ${selectedDayEvents.length} sự kiện` : ""}
              {selectedDayDiaries.length > 0
                ? ` • ${selectedDayDiaries.length} bài nhật ký 📖`
                : ""}
            </p>
          </div>
        </div>
        <div className="space-y-4 sm:space-y-5">
          {/* Top Bar Minimalist (Apple / Linear Style): Tiêu đề tháng + Điều hướng + Tìm kiếm gọn trong 1 tầng */}
          <div className="space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              {/* Trái: Tiêu đề tháng sắc nét + cụm điều hướng tinh giản */}
              <div className="flex items-center justify-between sm:justify-start gap-3 sm:gap-5">
                <h2 className="text-2xl sm:text-[26px] font-bold text-foreground tracking-tight leading-none">
                  Tháng {month + 1},{" "}
                  <span className="font-normal text-muted-foreground">{year}</span>
                </h2>

                {/* Cụm điều hướng tháng hợp nhất chuẩn Apple/Notion Calendar */}
                <div className="inline-flex items-center p-1 rounded-2xl bg-secondary/55 border border-border/80 shadow-xs backdrop-blur-sm self-start sm:self-auto shrink-0">
                  <button
                    type="button"
                    onClick={prevMonth}
                    className="w-8 h-8 rounded-xl flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-card hover:shadow-xs active:scale-90 transition-all cursor-pointer touch-manipulation"
                    title="Tháng trước"
                    aria-label="Tháng trước"
                  >
                    <ChevronLeft className="w-4 h-4 stroke-[2.25]" />
                  </button>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={goToToday}
                      className={cn(
                        "h-8 px-3 rounded-lg text-xs font-semibold border transition-all active:scale-95 cursor-pointer touch-manipulation whitespace-nowrap",
                        month === today.getMonth() && year === today.getFullYear()
                          ? "border-border/70 bg-card/80 text-muted-foreground hover:text-foreground hover:bg-secondary/70"
                          : "border-primary/40 bg-primary/10 text-primary hover:bg-primary/15"
                      )}
                      title="Quay về hôm nay"
                    >
                      Hôm nay
                    </button>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={goToToday}
                        className={cn(
                          "h-8 px-3 rounded-lg text-xs font-semibold border transition-all active:scale-95 cursor-pointer touch-manipulation whitespace-nowrap",
                          month === today.getMonth() && year === today.getFullYear()
                            ? "border-border/70 bg-card/80 text-muted-foreground hover:text-foreground hover:bg-secondary/70"
                            : "border-primary/40 bg-primary/10 text-primary hover:bg-primary/15"
                        )}
                        title="Quay về hôm nay"
                      >
                        Hôm nay
                      </button>

                      <span className="w-px h-4 bg-border/70 mx-0.5 shrink-0" />
                      <div className="inline-flex items-center rounded-lg border border-border/70 bg-card/80 overflow-hidden">
                        <button
                          type="button"
                          onClick={prevMonth}
                          className="w-8 h-8 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-secondary/70 active:scale-95 transition-colors cursor-pointer touch-manipulation"
                          title="Tháng trước"
                          aria-label="Tháng trước"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                        <span className="w-px h-4 bg-border/60" />
                        <button
                          type="button"
                          onClick={nextMonth}
                          className="w-8 h-8 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-secondary/70 active:scale-95 transition-colors cursor-pointer touch-manipulation"
                          title="Tháng sau"
                          aria-label="Tháng sau"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className="inline-flex items-center rounded-lg border border-border/70 bg-card/80 overflow-hidden">
                    <button
                      type="button"
                      onClick={prevMonth}
                      className="w-8 h-8 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-secondary/70 active:scale-95 transition-colors cursor-pointer touch-manipulation"
                      title="Tháng trước"
                      aria-label="Tháng trước"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <span className="w-px h-4 bg-border/60" />
                    <button
                      type="button"
                      onClick={nextMonth}
                      className="w-8 h-8 flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-secondary/70 active:scale-95 transition-colors cursor-pointer touch-manipulation"
                      title="Tháng sau"
                      aria-label="Tháng sau"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={goToToday}
                className={cn(
                  "h-8 px-3.5 rounded-xl flex items-center gap-1.5 text-xs font-bold transition-all active:scale-95 cursor-pointer touch-manipulation whitespace-nowrap",
                  month === today.getMonth() && year === today.getFullYear()
                    ? "text-foreground hover:bg-card hover:shadow-xs"
                    : "text-primary bg-primary/10 hover:bg-primary/15"
          {/* Phải: Thanh tìm kiếm gọn thanh lịch */ }
                  < div className = "relative w-full lg:w-80 xl:w-96" >
                  {/* Phải: Thanh tìm kiếm gọn thanh lịch */ }
                  < div className = "relative w-full lg:w-80 xl:w-96" >
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground/80" />
            <input
              id="calendar-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm sự kiện, nhóm, hoặc nhật ký..."
              className="w-full h-9 pl-9 pr-8 rounded-xl bg-secondary/40 hover:bg-secondary/60 focus:bg-card border border-border/60 focus:border-primary/60 focus:outline-none focus:ring-2 focus:ring-primary/15 text-xs font-medium text-foreground transition-all placeholder:text-muted-foreground/65"
            />
            { searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors cursor-pointer"
                      title="Xóa tìm kiếm"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                title="Quay về hôm nay"
              >
                <span className="w-1.5 h-1.5 rounded-full gradient-brand shrink-0" />
                <span>Hôm nay</span>
              </button>

              <span className="w-px h-4 bg-border/70 mx-0.5 shrink-0" />

              <button
                type="button"
                onClick={nextMonth}
                className="w-8 h-8 rounded-xl flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-card hover:shadow-xs active:scale-90 transition-all cursor-pointer touch-manipulation"
                title="Tháng sau"
                aria-label="Tháng sau"
              >
                <ChevronRight className="w-4 h-4 stroke-[2.25]" />
              </button>
            </div>
          </div>
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors cursor-pointer"
              title="Xóa tìm kiếm"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Ô tìm kiếm thông minh: Sự kiện hoặc Nhật ký */}
      <div className="bg-card rounded-3xl border border-border p-3.5 sm:p-4 shadow-card space-y-3">
        <div className="relative">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            id="calendar-search-input"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm theo tên sự kiện, phân loại nhóm, loại sự kiện, hoặc tiêu đề, thẻ tag, nội dung nhật ký..."
            className="w-full pl-11 pr-10 py-2.5 sm:py-3 rounded-2xl bg-secondary/50 border border-border/80 focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-medium transition-all placeholder:text-muted-foreground/70"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors cursor-pointer"
              title="Xóa tìm kiếm"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Khi có từ khóa tìm kiếm -> Hiển thị Panel kết quả lọc */}
        {/* Panel kết quả tìm kiếm (chỉ hiện khi đang gõ từ khóa) */}
        <AnimatePresence>
          {q && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden space-y-3 pt-2 border-t border-border/60"
              className="overflow-hidden rounded-2xl bg-card border border-border/70 p-3.5 sm:p-4 shadow-sm space-y-3"
            >
              {/* Panel kết quả tìm kiếm (chỉ hiện khi đang gõ từ khóa) */}
              <AnimatePresence>
                {q && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.2 }}
                    className="overflow-hidden rounded-2xl bg-card border border-border/70 p-3.5 sm:p-4 shadow-sm space-y-3"
                  >
                    {/* Filter tabs */}
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar text-xs">
                      <button
                        type="button"
                        onClick={() => setSearchFilterTab("all")}
                        className={cn(
                          "px-3 py-1.5 rounded-xl font-semibold transition-all shrink-0 cursor-pointer flex items-center gap-1.5",
                          searchFilterTab === "all"
                            ? "bg-primary text-white shadow-soft font-bold"
                            : "bg-secondary text-muted-foreground hover:text-foreground border border-border/50"
                        )}
                      >
                        <Filter className="w-3.5 h-3.5" />
                        <span>Tất cả ({totalMatches})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSearchFilterTab("events")}
                        className={cn(
                          "px-3 py-1.5 rounded-xl font-semibold transition-all shrink-0 cursor-pointer flex items-center gap-1.5",
                          searchFilterTab === "events"
                            ? "bg-primary text-white shadow-soft font-bold"
                            : "bg-secondary text-muted-foreground hover:text-foreground border border-border/50"
                        )}
                      >
                        <span>🌟 Sự kiện ({matchedEvents.length})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSearchFilterTab("diaries")}
                        className={cn(
                          "px-3 py-1.5 rounded-xl font-semibold transition-all shrink-0 cursor-pointer flex items-center gap-1.5",
                          searchFilterTab === "diaries"
                            ? "bg-primary text-white shadow-soft font-bold"
                            : "bg-secondary text-muted-foreground hover:text-foreground border border-border/50"
                        )}
                      >
                        <span>📖 Nhật ký ({matchedDiaries.length})</span>
                      </button>
                    </div>

                    {/* Danh sách kết quả */}
                    <div className="max-h-80 sm:max-h-96 overflow-y-auto space-y-2 pr-1 divide-y divide-border/40">
                      {totalMatches === 0 ? (
                        <div className="text-center py-6 px-4">
                          <SearchX className="w-8 h-8 text-muted-foreground/60 mx-auto mb-2" />
                          <p className="text-sm font-bold text-foreground">
                            Không tìm thấy sự kiện hay nhật ký nào
                          </p>
                          <p className="text-xs text-muted-foreground mt-1 max-w-md mx-auto">
                            Không có kết quả khớp với &quot;{searchQuery}&quot;. Thử tìm kiếm theo tên người, nhóm phân loại, loại sự kiện, hoặc thẻ #tag, nội dung nhật ký khác.
                          </p>
                        </div>
                      ) : (
                        <>
                          {/* Hiển thị Sự kiện nếu tab là 'all' hoặc 'events' */}
                          {(searchFilterTab === "all" || searchFilterTab === "events") && matchedEvents.length > 0 && (
                            <div className="space-y-1.5 pt-2 first:pt-0">
                              <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground px-1 flex items-center gap-1.5">
                                <span>🌟 Sự kiện ({matchedEvents.length})</span>
                              </div>
                              {matchedEvents.map((ev) => (
                                <div
                                  key={`search-ev-${ev.id}`}
                                  onClick={() => handleSelectSearchResultEvent(ev)}
                                  className="p-2.5 sm:p-3 rounded-2xl bg-secondary/30 hover:bg-secondary/70 border border-border/60 hover:border-primary/40 transition-all cursor-pointer flex items-center justify-between gap-3 group"
                                >
                                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                    <div className="w-9 h-9 rounded-xl gradient-brand text-white flex items-center justify-center font-bold text-sm shrink-0 shadow-2xs">
                                      {ev.event_type === "birthday" ? "🎂" : "🌟"}
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <p className="font-bold text-xs sm:text-sm text-foreground truncate group-hover:text-primary transition-colors">
                                          {highlightMatch(ev.name, q)}
                                        </p>
                                        {(ev as any).custom_type && (
                                          <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-md bg-primary/10 text-primary border border-primary/20">
                                            {highlightMatch((ev as any).custom_type, q)}
                                          </span>
                                        )}
                                        <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded-md bg-secondary text-muted-foreground border border-border">
                                          {highlightMatch((ev as any).custom_group || ev.group_name, q)}
                                        </span>
                                      </div>
                                      <p className="text-[11px] text-muted-foreground mt-0.5 truncate flex items-center gap-2">
                                        <span>📅 {ev.displayDate}</span>
                                        {Boolean(ev.upcomingAge && ev.upcomingAge > 0 && ev.event_type === "birthday") && (
                                          <span className="text-primary font-semibold">• {ev.upcomingAge} tuổi</span>
                                        )}
                                        {ev.note && (
                                          <span className="truncate italic">• &quot;{highlightMatch(ev.note, q)}&quot;</span>
                                        )}
                                      </p>
                                    </div>
                                  </div>
                                  <div className="flex flex-col items-end gap-1 shrink-0">
                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                                      {ev.daysRemaining === 0
                                        ? "Hôm nay"
                                        : ev.daysRemaining === -1
                                          ? "Hôm qua"
                                          : ev.daysRemaining < 0
                                            ? `Đã qua ${Math.abs(ev.daysRemaining)} ngày`
                                            : `Còn ${ev.daysRemaining} ngày`}
                                    </span>
                                    <span className="text-[10px] text-muted-foreground group-hover:text-primary transition-colors">
                                      Xem ngày →
                                    </span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}

                          {/* Hiển thị Nhật ký nếu tab là 'all' hoặc 'diaries' */}
                          {(searchFilterTab === "all" || searchFilterTab === "diaries") && matchedDiaries.length > 0 && (
                            <div className="space-y-1.5 pt-2 first:pt-0">
                              <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground px-1 flex items-center gap-1.5">
                                <span>📖 Nhật ký ({matchedDiaries.length})</span>
                              </div>
                              {matchedDiaries.map((d) => {
                                const mood = getMoodInfo(d.mood);
                                return (
                                  <div
                                    key={`search-diary-${d.id}`}
                                    onClick={() => handleSelectSearchResultDiary(d)}
                                    className="p-2.5 sm:p-3 rounded-2xl bg-secondary/30 hover:bg-secondary/70 border border-border/60 hover:border-primary/40 transition-all cursor-pointer space-y-1.5 group"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <div className="flex items-center gap-2 min-w-0">
                                        <span className="text-base shrink-0">{mood.emoji}</span>
                                        <p className="font-bold text-xs sm:text-sm text-foreground truncate group-hover:text-primary transition-colors">
                                          {d.title ? highlightMatch(d.title, q) : `Nhật ký ${formatDiaryDate(d.entry_date)}`}
                                        </p>
                                        <span className={cn("text-[10px] font-bold px-1.5 py-0.2 rounded-md border shrink-0", mood.color)}>
                                          {highlightMatch(mood.label, q)}
                                        </span>
                                        {d.images && d.images.length > 0 && (
                                          <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded-md bg-primary/10 text-primary border border-primary/20 flex items-center gap-0.5 shrink-0">
                                            <ImageIcon className="w-2.5 h-2.5" />
                                            {d.images.length}
                                          </span>
                                        )}
                                      </div>
                                      <span className="text-[11px] font-semibold text-muted-foreground shrink-0">
                                        {formatDiaryDate(d.entry_date)}
                                      </span>
                                    </div>

                                    {/* Thẻ tag / chủ đề nếu có */}
                                    {d.tags && d.tags.length > 0 && (
                                      <div className="flex items-center gap-1 flex-wrap">
                                        {d.tags.map((tag) => (
                                          <span
                                            key={tag}
                                            className="text-[10px] font-medium px-1.5 py-0.5 rounded-md bg-secondary text-muted-foreground border border-border flex items-center gap-1"
                                          >
                                            <Tag className="w-2.5 h-2.5 text-primary" />
                                            <span>{highlightMatch(tag, q)}</span>
                                          </span>
                                        ))}
                                      </div>
                                    )}

                                    {/* Đoạn trích nội dung có chứa từ khóa */}
                                    <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                                      {highlightMatch(getSnippet(d.content, q), q)}
                                    </p>

                                    <div className="text-right">
                                      <span className="text-[10px] text-muted-foreground group-hover:text-primary transition-colors">
                                        Bấm để mở và xem chi tiết →
                                      </span>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

          {/* Bố cục chính: Mobile/Tablet xếp dọc, PC (xl:) chia 2 cột Lịch bên trái + Chi tiết ngày bên phải */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 xl:gap-6 items-start">
            {/* Cột trái: Lịch tháng + Chú giải màu sắc */}
            <div className="xl:col-span-8 min-w-0 space-y-4">
              {/* Calendar Grid */}
              <div className="bg-card rounded-3xl border border-border p-2.5 sm:p-5 shadow-card overflow-hidden">
                {/* Day Name Headers */}
                <div className="grid grid-cols-7 gap-1 sm:gap-2 mb-2 text-center">
                  {/* Bố cục chính Minimalist: Mobile/Tablet xếp dọc, PC (xl:) chia 2 cột Lịch bên trái + Inspector Chi tiết ngày bên phải */}
                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                    {/* Cột trái: Bảng Lịch tháng kẻ hairline tinh gọn kiểu Apple / Linear */}
                    <div className="xl:col-span-8 min-w-0">
                      <div className="bg-card rounded-2xl border border-border/70 shadow-xs overflow-hidden">
                        {/* Header Thứ trong tuần */}
                        <div className="grid grid-cols-7 border-b border-border/60 bg-secondary/20 text-center">
                          {dayNames.map((name, i) => (
                            <div
                              key={name}
                              className={cn(
                                "py-1.5 sm:py-2 text-xs font-bold",
                                i >= 5 ? "text-rose-500/80" : "text-muted-foreground"
      {/* Bố cục chính Minimalist: Mobile/Tablet xếp dọc, PC (xl:) chia 2 cột Lịch bên trái + Inspector Chi tiết ngày bên phải */ }
                                < div className = "grid grid-cols-1 xl:grid-cols-12 gap-5 items-start" >
                                {/* Cột trái: Bảng Lịch tháng kẻ hairline tinh gọn kiểu Apple / Linear */ }
                                < div className = "xl:col-span-8 min-w-0" >
                                <div className="bg-card rounded-2xl border border-border/70 shadow-xs overflow-hidden">
                                  {/* Header Thứ trong tuần */}
                                  <div className="grid grid-cols-7 border-b border-border/60 bg-secondary/20 text-center">
                                    {dayNames.map((name, i) => (
                                      <div
                                        key={name}
                                        className={cn(
                                          "py-2.5 text-[11px] font-semibold tracking-wide uppercase",
                                          i >= 5 ? "text-rose-500/80" : "text-muted-foreground/80"
                                        )}
                                      >
                                        {name}
                                      </div>
                                    ))}
                                  </div>
                    i >= 5 ? "text-rose-500/80" : "text-muted-foreground/80"
                  )}
                >
                                  {name}
                                </div>
                              ))}
                        </div>

                        {/* Calendar Cells */}
                        <div className="grid grid-cols-7 gap-1 sm:gap-2">
                          {/* Empty cells for start offset */}
                          {/* Lưới ngày kẻ đường mảnh hairline (không còn 70 đường viền ô rời rạc rối mắt) */}
                          <div className="grid grid-cols-7 gap-px bg-border/40">
                            {/* Ô trống đầu tháng */}
                            {Array.from({ length: startOffset }).map((_, idx) => (
                              <div
                                key={`empty-${idx}`}
                                className="min-h-[66px] sm:min-h-[90px] rounded-xl sm:rounded-2xl bg-secondary/20 opacity-30 pointer-events-none"
                                className="min-h-[68px] sm:min-h-[96px] bg-card/55 pointer-events-none"
                              />
                            ))}
                            {/* Lưới ngày kẻ đường mảnh hairline */}
                            <div className="grid grid-cols-7 gap-px bg-border/40">
                              {/* Ô trống đầu tháng */}
                              {Array.from({ length: startOffset }).map((_, idx) => (
                                <div
                                  key={`empty-${idx}`}
                                  className="min-h-[68px] sm:min-h-[96px] bg-card/55 pointer-events-none"
                                />
                              ))}

                              {/* Days of current month - BỎ FIX CỨNG: BẤM VÀO ĐƯỢC MỌI NGÀY */}
                              {/* Các ngày trong tháng */}
                              {Array.from({ length: daysInMonth }).map((_, idx) => {
                                const dayNumber = idx + 1;
                                const dayEvents = eventsByDay.get(dayNumber) || [];
                                const hasEvents = dayEvents.length > 0;
                                const currentCellDate = new Date(year, month, dayNumber);
                                const cellDateKey = normalizeDateKey(currentCellDate);
                                const cellDiaries = diariesByDay.get(cellDateKey) || [];
                                const hasDiary = cellDiaries.length > 0;
                                {/* Các ngày trong tháng */ }
                                {
                                  Array.from({ length: daysInMonth }).map((_, idx) => {
                                    const dayNumber = idx + 1;
                                    const dayEvents = eventsByDay.get(dayNumber) || [];
                                    const hasEvents = dayEvents.length > 0;
                                    const currentCellDate = new Date(year, month, dayNumber);
                                    const cellDateKey = normalizeDateKey(currentCellDate);
                                    const cellDiaries = diariesByDay.get(cellDateKey) || [];
                                    const hasDiary = cellDiaries.length > 0;

                                    const isToday =
                                      today.getDate() === dayNumber &&
                                      today.getMonth() === month &&
                                      today.getFullYear() === year;
                                    const isToday =
                                      today.getDate() === dayNumber &&
                                      today.getMonth() === month &&
                                      today.getFullYear() === year;

                                    const isSelected =
                                      selectedDate.getDate() === dayNumber &&
                                      selectedDate.getMonth() === month &&
                                      selectedDate.getFullYear() === year;
                                    const isSelected =
                                      selectedDate.getDate() === dayNumber &&
                                      selectedDate.getMonth() === month &&
                                      selectedDate.getFullYear() === year;

                                    const isSearchMatch = matchingDayNumbersInMonth.has(dayNumber);
                                    const lunarInfo = lunarByDay.get(dayNumber);
                                    const isLunarFirstDay = lunarInfo?.day === 1;
                                    const isLunarFullMoon = lunarInfo?.day === 15;
                                    const isSearchMatch = matchingDayNumbersInMonth.has(dayNumber);
                                    const lunarInfo = lunarByDay.get(dayNumber);
                                    const isLunarFirstDay = lunarInfo?.day === 1;
                                    const isLunarFullMoon = lunarInfo?.day === 15;

                                    return (
                                      <button
                                        key={dayNumber}
                                        type="button"
                                        onClick={() => {
                                          setSelectedDate(new Date(year, month, dayNumber));
                                        }}
                                        className={cn(
                                          "w-full min-h-[66px] sm:min-h-[90px] p-1.5 sm:p-2 rounded-xl sm:rounded-2xl border transition-all text-center sm:text-left flex flex-col justify-between items-center sm:items-stretch relative cursor-pointer group active:scale-95 overflow-hidden",
                                          "w-full min-h-[68px] sm:min-h-[96px] p-1.5 sm:p-2.5 transition-colors text-center sm:text-left flex flex-col justify-between items-center sm:items-stretch relative cursor-pointer group overflow-hidden",
                                          isSelected
                                            ? "ring-2 ring-primary border-primary bg-primary/10 shadow-sm"
                                            : isToday
                                              ? "border-primary/80 bg-primary/5 ring-1 ring-primary/40"
                                              : isSearchMatch
                                                ? "ring-2 ring-primary border-primary bg-primary/10 shadow-sm"
                                                : hasEvents
                                                  ? "border-border/80 bg-card hover:border-primary/50 hover:bg-muted/40"
                                                  : "border-border/40 bg-card/40 hover:border-border hover:bg-muted/20"
                                                    ? "bg-primary/[0.08] shadow-[inset_0_0_0_1.5px_hsl(var(--primary)/0.65)] z-10"
                                                    : isSearchMatch
                                                      ? "bg-primary/[0.06] shadow-[inset_0_0_0_1.5px_hsl(var(--primary)/0.5)] z-10"
                                                      : "bg-card hover:bg-secondary/35"
                                        )}
                                      >
                                        {/* Day Number Header - Ngày Dương + Ngày Âm nhỏ gọn bên cạnh */}
                                        < div className="flex items-center justify-center sm:justify-between w-full gap-1" >
                                          {/* Hàng đầu: Ngày Dương + Ngày Âm nhỏ gọn bên cạnh */}
                                          <div className="flex items-center justify-center sm:justify-between w-full gap-1">
                                            <div className="flex flex-col sm:flex-row items-center gap-0.5 sm:gap-1.5 min-w-0">
                                              <span
                                                className={cn(
                                                  "text-xs font-bold w-6 h-6 sm:w-6 sm:h-6 rounded-full flex items-center justify-center transition-all shrink-0",
                                                  "text-xs font-semibold w-6 h-6 rounded-full flex items-center justify-center transition-colors shrink-0 tabular-nums",
                                                  isToday
                                                    ? "gradient-brand text-white shadow-xs font-black ring-2 ring-primary/40 ring-offset-1 ring-offset-background"
                                                      ? "bg-primary text-white font-bold shadow-xs"
                                                      : isSelected
                                                        ? "bg-primary text-white font-black shadow-xs ring-2 ring-primary/40 ring-offset-1 ring-offset-background"
                                                          ? "bg-foreground text-background font-bold"
                                                          : isSearchMatch
                                                            ? "bg-primary text-white font-black shadow-xs"
                                                              ? "bg-primary/20 text-primary font-bold"
                                                              : hasEvents
                                                                ? "text-foreground group-hover:text-primary font-bold"
                                                                : "text-muted-foreground/80 group-hover:text-foreground"
                                                                  ? "text-foreground font-semibold"
                                                                  : "text-muted-foreground group-hover:text-foreground"
                return (
                                              <button
                                                key={dayNumber}
                                                type="button"
                                                onClick={() => {
                                                  setSelectedDate(new Date(year, month, dayNumber));
                                                }}
                                                className={cn(
                                                  "w-full min-h-[68px] sm:min-h-[96px] p-1.5 sm:p-2.5 transition-colors text-center sm:text-left flex flex-col justify-between items-center sm:items-stretch relative cursor-pointer group overflow-hidden",
                                                  isSelected
                                                    ? "bg-primary/[0.08] shadow-[inset_0_0_0_1.5px_hsl(var(--primary)/0.65)] z-10"
                                                    : isSearchMatch
                                                      ? "bg-primary/[0.06] shadow-[inset_0_0_0_1.5px_hsl(var(--primary)/0.5)] z-10"
                                                      : "bg-card hover:bg-secondary/35"
                                                )}
                                              >
                                                {/* Hàng đầu: Ngày Dương + Ngày Âm nhỏ gọn bên cạnh */}
                                                <div className="flex items-center justify-center sm:justify-between w-full gap-1">
                                                  <div className="flex flex-col sm:flex-row items-center gap-0.5 sm:gap-1.5 min-w-0">
                                                    <span
                                                      className={cn(
                                                        "text-xs font-semibold w-6 h-6 rounded-full flex items-center justify-center transition-colors shrink-0 tabular-nums",
                                                        isToday
                                                          ? "bg-primary text-white font-bold shadow-xs"
                                                          : isSelected
                                                            ? "bg-foreground text-background font-bold"
                                                            : isSearchMatch
                                                              ? "bg-primary/20 text-primary font-bold"
                                                              : hasEvents
                                                                ? "text-foreground font-semibold"
                                                                : "text-muted-foreground group-hover:text-foreground"
                                                      )}
                                                    >
                                                      {dayNumber}
                                                    </span>
                        >
                                                    {dayNumber}
                                                  </span>

                                                  {lunarInfo && (
                                                    <span
                                                      title={`Âm lịch: ${lunarInfo.day}/${lunarInfo.month}${lunarInfo.isLeap ? " (nhuận)" : ""}/${lunarInfo.year}`}
                                                      className={cn(
                                                        "text-[9px] sm:text-[10px] leading-none tabular-nums tracking-tight whitespace-nowrap transition-colors",
                                                        isLunarFirstDay
                                                          ? "text-rose-400/90 font-semibold"
                                                          : isLunarFullMoon
                                                            ? "text-amber-400/85 font-semibold"
                                                            : "text-muted-foreground/55 group-hover:text-muted-foreground/85 font-medium"
                                                      )}
                                                    >
                                                      {lunarInfo.label}
                                                    </span>
                                                  )}
                                                </div>

                                                {/* Chỉ hiển thị badge chi tiết ở góc trên khi ở màn hình máy tính (sm:) */}
                                                <div className="hidden sm:flex items-center gap-1 shrink-0">
                                                  {/* Biểu tượng nhật ký */}
                                                  {hasDiary && (
                                                    <span
                                                      className="text-[11px] font-bold text-primary flex items-center"
                                                      title={`${cellDiaries.length} bài nhật ký`}
                                                    >
                                                      📖
                                                      {cellDiaries.length > 1 && (
                                                        <span className="text-[9px] font-extrabold text-foreground bg-primary/20 rounded-full px-1 ml-0.5">
                                                          {cellDiaries.length}
                                                        </span>
                                                      )}
                                                    </span>
                                                  )}

                                                  {/* Số lượng sự kiện */}
                                                  {hasEvents && (
                                                    <span className="text-[10px] font-bold text-primary">
                                                      {dayEvents.length}
                                                    </span>
                                                  )}
                                                </div>
                                            </div>

                                            {/* Indicators & Event details */}
                                            <div className="w-full mt-auto flex flex-col items-center sm:items-stretch">
                                              {/* Mobile: Chấm tròn sự kiện và Icon nhật ký căn giữa chuẩn xác bên dưới */}
                                              <div className="flex sm:hidden flex-col items-center justify-center w-full gap-1 pb-0.5">
                                                {/* Chấm tròn sự kiện */}
                                                {hasEvents && (
                                                  <div className="flex items-center justify-center gap-1.5 w-full">
                                                    {dayEvents.slice(0, 3).map((ev) => (
                                                      <span
                                                        key={ev.id}
                                                        className={cn(
                                                          "w-1.5 h-1.5 rounded-full shadow-xs shrink-0 transition-transform group-hover:scale-125",
                                                          groupColors[ev.group_name] || "bg-primary"
                                                        )}
                                                      />
                                                    ))}
                                                    {dayEvents.length > 3 && (
                                                      <span className="text-[8px] font-extrabold text-muted-foreground leading-none">
                                                        +{dayEvents.length - 3}
                                                      </span>
                                                    )}
                                                  </div>
                                                )}

                                                {/* Icon nhật ký trên mobile */}
                                                {hasDiary && (
                                                  <div
                                                    className="flex items-center justify-center text-[10px] leading-none text-primary"
                                                    title={`${cellDiaries.length} bài nhật ký`}
                                                  >
                                                    <span>📖</span>
                                                    {cellDiaries.length > 1 && (
                                                      <span className="text-[8px] font-bold text-primary ml-0.5">
                                                        {cellDiaries.length}
                                                      </span>
                                                    )}
                                                  </div>
                                                )}
                                              </div>

                                              {/* Desktop: Danh sách nhãn sự kiện */}
                                              <div className="hidden sm:block space-y-0.5 w-full">
                                                {/* Desktop: Danh sách nhãn sự kiện tinh gọn */}
                                                <div className="hidden sm:block space-y-1 w-full">
                                                  {dayEvents.slice(0, 2).map((ev) => (
                                                    <div
                                                      key={ev.id}
                                                      onClick={(e) => {
                                                        e.stopPropagation();
                                                        setSelectedDate(new Date(year, month, dayNumber));
                                                        setViewingEvent(ev);
                                                      }}
                                                      className="truncate text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-secondary/80 text-foreground flex items-center gap-1 hover:bg-secondary cursor-pointer"
                                                      className="truncate text-[10.5px] font-medium px-1.5 py-0.5 rounded-md bg-secondary/65 hover:bg-secondary text-foreground flex items-center gap-1.5 cursor-pointer transition-colors"
                                                    >
                                                      <span
                                                        className={cn(
                                                          "w-1.5 h-1.5 rounded-full shrink-0",
                                                          groupColors[ev.group_name] || "bg-primary"
                                                        )}
                                                      />
                                                      <span className="truncate">{ev.name}</span>
                                                    </div>
                                                  ))}
                                                  {dayEvents.length > 2 && (
                                                    <div className="text-[9px] font-bold text-muted-foreground px-1">
                                                      +{dayEvents.length - 2} sự kiện khác
                                                      <div className="text-[10px] font-semibold text-muted-foreground/80 px-1">
                                                        +{dayEvents.length - 2} khác
                                                      </div>
                                                      {/* Desktop: Danh sách nhãn sự kiện tinh gọn */}
                                                      <div className="hidden sm:block space-y-1 w-full">
                                                        {dayEvents.slice(0, 2).map((ev) => (
                                                          <div
                                                            key={ev.id}
                                                            onClick={(e) => {
                                                              e.stopPropagation();
                                                              setSelectedDate(new Date(year, month, dayNumber));
                                                              setViewingEvent(ev);
                                                            }}
                                                            className="truncate text-[10.5px] font-medium px-1.5 py-0.5 rounded-md bg-secondary/65 hover:bg-secondary text-foreground flex items-center gap-1.5 cursor-pointer transition-colors"
                                                          >
                                                            <span
                                                              className={cn(
                                                                "w-1.5 h-1.5 rounded-full shrink-0",
                                                                groupColors[ev.group_name] || "bg-primary"
                                                              )}
                                                            />
                                                            <span className="truncate">{ev.name}</span>
                                                          </div>
                                                        ))}
                                                        {dayEvents.length > 2 && (
                                                          <div className="text-[10px] font-semibold text-muted-foreground/80 px-1">
                                                            +{dayEvents.length - 2} khác
                                                          </div>
                                                        )}
                                                      </div>
                                                    </div>
                    </div>
                                              </button>
                                              );
                                            </button>
                                            );
              })}

                                            {/* Ô trống cuối tháng để khung lưới luôn vuông vức */}
                                            {Array.from({ length: trailingEmptyCount }).map((_, idx) => (
                                              <div
                                                key={`trailing-empty-${idx}`}
                                                className="min-h-[68px] sm:min-h-[96px] bg-card/55 pointer-events-none"
                                              />
                                            ))}
                                          </div>
                                        </div>
                                        {/* Ô trống cuối tháng để khung lưới luôn vuông vức */}
                                        {Array.from({ length: trailingEmptyCount }).map((_, idx) => (
                                          <div
                                            key={`trailing-empty-${idx}`}
                                            className="min-h-[68px] sm:min-h-[96px] bg-card/55 pointer-events-none"
                                          />
                                        ))}
                                      </div>

                                  {/* Legend Bảng chú giải màu sắc */ }
                                    <div className="flex items-center justify-center gap-4 flex-wrap text-xs text-muted-foreground">
                                      <span className="flex items-center gap-1.5">
                                        <span className="w-2.5 h-2.5 rounded-full bg-rose-500" /> Gia đình
                                      </span>
                                      <span className="flex items-center gap-1.5">
                                        <span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> Bạn bè
                                      </span>
                                      <span className="flex items-center gap-1.5">
                                        <span className="w-2.5 h-2.5 rounded-full bg-indigo-500" /> Đồng nghiệp
                                      </span>
                                      <span className="flex items-center gap-1.5">
                                        <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Khác
                                      </span>
                                      <span className="flex items-center gap-1.5">
                                        <span>📖</span> Có nhật ký
                                      </span>
                                      {/* Chân bảng lịch: Chú giải màu sắc tinh gọn tích hợp */}
                                      <div className="flex items-center justify-center sm:justify-between gap-3 flex-wrap px-4 py-2.5 border-t border-border/60 bg-secondary/15 text-[11px] text-muted-foreground">
                                        <div className="flex items-center gap-3.5 flex-wrap justify-center">
                                          <span className="flex items-center gap-1.5">
                                            <span className="w-2 h-2 rounded-full bg-rose-500" /> Gia đình
                                          </span>
                                          <span className="flex items-center gap-1.5">
                                            <span className="w-2 h-2 rounded-full bg-amber-500" /> Bạn bè
                                          </span>
                                          <span className="flex items-center gap-1.5">
                                            <span className="w-2 h-2 rounded-full bg-indigo-500" /> Đồng nghiệp
                                          </span>
                                          <span className="flex items-center gap-1.5">
                                            <span className="w-2 h-2 rounded-full bg-emerald-500" /> Khác
                                          </span>
                                        </div>
                                        <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-muted-foreground/80">
                                          <span>📖</span> Có nhật ký
                                        </span>
                                      </div>
                                    </div>
                                </div>
                            {/* Chân bảng lịch: Chú giải màu sắc tinh gọn tích hợp */}
                            <div className="flex items-center justify-center sm:justify-between gap-3 flex-wrap px-4 py-2.5 border-t border-border/60 bg-secondary/15 text-[11px] text-muted-foreground">
                              <div className="flex items-center gap-3.5 flex-wrap justify-center">
                                <span className="flex items-center gap-1.5">
                                  <span className="w-2 h-2 rounded-full bg-rose-500" /> Gia đình
                                </span>
                                <span className="flex items-center gap-1.5">
                                  <span className="w-2 h-2 rounded-full bg-amber-500" /> Bạn bè
                                </span>
                                <span className="flex items-center gap-1.5">
                                  <span className="w-2 h-2 rounded-full bg-indigo-500" /> Đồng nghiệp
                                </span>
                                <span className="flex items-center gap-1.5">
                                  <span className="w-2 h-2 rounded-full bg-emerald-500" /> Khác
                                </span>
                              </div>
                              <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-muted-foreground/80">
                                <span>📖</span> Có nhật ký
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Cột phải (PC): Khối xem nhanh Sự kiện & Nhật ký của Ngày Đang Chọn */}
                        <div className="xl:col-span-4 min-w-0 xl:sticky xl:top-6 bg-card rounded-3xl border border-border p-4 sm:p-5 shadow-card space-y-4">
                          <div className="flex flex-col sm:flex-row xl:flex-col sm:items-center xl:items-stretch justify-between gap-3 pb-3 border-b border-border/70">
                            <div className="space-y-0.5 min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="w-2.5 h-2.5 rounded-full gradient-brand shrink-0" />
                                <h3 className="font-extrabold text-sm text-foreground truncate">
                                  Chi tiết ngày {selectedDate.getDate()} tháng {selectedDate.getMonth() + 1}, {selectedDate.getFullYear()}
                                </h3>
                              </div>
                              {selectedLunarDate && (
                                <p className="text-[11px] text-muted-foreground pl-4">
                                  Âm lịch: {selectedLunarDate.day}/{selectedLunarDate.month}
                                  {selectedLunarDate.isLeap ? " (nhuận)" : ""}/{selectedLunarDate.year}
                                </p>
                              )}
                            </div>
                            {/* Cột phải (PC): Inspector Chi Tiết Ngày kiểu Apple / Linear */}
                            <div className="xl:col-span-4 min-w-0 xl:sticky xl:top-6 bg-card rounded-2xl border border-border/70 p-4 sm:p-5 shadow-xs space-y-5">
                              {/* Header ngày chọn */}
                              <div className="space-y-3.5 pb-4 border-b border-border/60">
                                <div className="space-y-1">
                                  <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">
                                    {selectedWeekdayLabel}
                                  </p>
                                  <h3 className="text-lg font-bold text-foreground tracking-tight leading-snug">
                                    Ngày {selectedDate.getDate()} tháng {selectedDate.getMonth() + 1},{" "}
                                    <span className="font-normal text-muted-foreground">
                                      {selectedDate.getFullYear()}
                                    </span>
                                  </h3>
                                  {selectedLunarDate && (
                                    <p className="text-xs text-muted-foreground">
                                      Âm lịch: {selectedLunarDate.day} tháng {selectedLunarDate.month}
                                      {selectedLunarDate.isLeap ? " (nhuận)" : ""}, {selectedLunarDate.year}
                                    </p>
                                  )}
                                </div>
                                {/* Cột phải (PC): Inspector Chi Tiết Ngày kiểu Apple / Linear */}
                                <div className="xl:col-span-4 min-w-0 xl:sticky xl:top-6 bg-card rounded-2xl border border-border/70 p-4 sm:p-5 shadow-xs space-y-5">
                                  {/* Header ngày chọn */}
                                  <div className="space-y-3.5 pb-4 border-b border-border/60">
                                    <div className="space-y-1">
                                      <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">
                                        {selectedWeekdayLabel}
                                      </p>
                                      <h3 className="text-lg font-bold text-foreground tracking-tight leading-snug">
                                        Ngày {selectedDate.getDate()} tháng {selectedDate.getMonth() + 1},{" "}
                                        <span className="font-normal text-muted-foreground">
                                          {selectedDate.getFullYear()}
                                        </span>
                                      </h3>
                                      {selectedLunarDate && (
                                        <p className="text-xs text-muted-foreground">
                                          Âm lịch: {selectedLunarDate.day} tháng {selectedLunarDate.month}
                                          {selectedLunarDate.isLeap ? " (nhuận)" : ""}, {selectedLunarDate.year}
                                        </p>
                                      )}
                                    </div>

                                    <div className="flex items-center gap-2 flex-wrap">
                                      {/* Nút 1: Thêm sự kiện mới vào ngày đang chọn */}
                                      <button
                                        type="button"
                                        id="btn-add-event-for-date"
                                        onClick={handleAddNewEvent}
                                        className="flex-1 sm:flex-none xl:flex-1 justify-center px-3.5 py-2 rounded-xl font-bold text-xs flex items-center gap-1.5 transition-all shadow-soft cursor-pointer gradient-brand text-white hover:opacity-95 active:scale-95 touch-manipulation whitespace-nowrap"
                                        title={`Thêm sự kiện mới cho ngày ${selectedDate.getDate()}/${selectedDate.getMonth() + 1}`}
                                      >
                                        <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                                        <span>Thêm sự kiện</span>
                                      </button>
                                      <div className="flex items-center gap-2">
                                        <button
                                          type="button"
                                          id="btn-add-event-for-date"
                                          onClick={handleAddNewEvent}
                                          className="flex-1 h-9 px-3 rounded-xl font-semibold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer bg-primary text-white hover:bg-primary/90 active:scale-[0.98] touch-manipulation whitespace-nowrap shadow-xs"
                                          title={`Thêm sự kiện mới cho ngày ${selectedDate.getDate()}/${selectedDate.getMonth() + 1}`}
                                        >
                                          <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                                          <span>Thêm sự kiện</span>
                                        </button>
                                        <div className="flex items-center gap-2">
                                          <button
                                            type="button"
                                            id="btn-add-event-for-date"
                                            onClick={handleAddNewEvent}
                                            className="flex-1 h-9 px-3 rounded-xl font-semibold text-xs flex items-center justify-center gap-1.5 transition-all cursor-pointer bg-primary text-white hover:bg-primary/90 active:scale-[0.98] touch-manipulation whitespace-nowrap shadow-xs"
                                            title={`Thêm sự kiện mới cho ngày ${selectedDate.getDate()}/${selectedDate.getMonth() + 1}`}
                                          >
                                            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                                            <span>Thêm sự kiện</span>
                                          </button>

                                          {/* Nút 2: Viết thêm nhật ký (Chỉ hiện khi ngày đang chọn là hôm nay hoặc trong quá khứ) */}
                                          {!isFutureDate && (
                                            <button
                                              type="button"
                                              id="btn-add-diary-for-date"
                                              onClick={handleAddNewDiary}
                                              className="flex-1 sm:flex-none xl:flex-1 justify-center px-3 py-2 rounded-xl font-semibold text-xs flex items-center gap-1.5 transition-all bg-secondary/80 hover:bg-secondary border border-border/80 text-foreground cursor-pointer active:scale-95 touch-manipulation whitespace-nowrap"
                                              title={`Viết nhật ký cho ngày ${selectedDate.getDate()}/${selectedDate.getMonth() + 1}`}
                                            >
                                              <PenLine className="w-3.5 h-3.5 text-primary" />
                                              <span>Viết nhật ký</span>
                                            </button>
                                          )}
                                        </div>
                                      </div>
                                      {!isFutureDate && (
                                        <button
                                          type="button"
                                          id="btn-add-diary-for-date"
                                          onClick={handleAddNewDiary}
                                          className="flex-1 h-9 px-3 rounded-xl font-semibold text-xs flex items-center justify-center gap-1.5 transition-all bg-secondary/60 hover:bg-secondary border border-border/70 text-foreground cursor-pointer active:scale-[0.98] touch-manipulation whitespace-nowrap"
                                          title={`Viết nhật ký cho ngày ${selectedDate.getDate()}/${selectedDate.getMonth() + 1}`}
                                        >
                                          <PenLine className="w-3.5 h-3.5 text-muted-foreground" />
                                          <span>Viết nhật ký</span>
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                  {!isFutureDate && (
                                    <button
                                      type="button"
                                      id="btn-add-diary-for-date"
                                      onClick={handleAddNewDiary}
                                      className="flex-1 h-9 px-3 rounded-xl font-semibold text-xs flex items-center justify-center gap-1.5 transition-all bg-secondary/60 hover:bg-secondary border border-border/70 text-foreground cursor-pointer active:scale-[0.98] touch-manipulation whitespace-nowrap"
                                      title={`Viết nhật ký cho ngày ${selectedDate.getDate()}/${selectedDate.getMonth() + 1}`}
                                    >
                                      <PenLine className="w-3.5 h-3.5 text-muted-foreground" />
                                      <span>Viết nhật ký</span>
                                    </button>
                                  )}
                                </div>
                              </div>

                              {/* Nội dung ngày được chọn — 2 cột ở Tablet, 1 cột dọc thoáng mắt khi nằm bên phải trên PC */}
                              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-1 gap-4">
                                {/* Nội dung ngày được chọn */}
                                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-1 gap-5">
                                  {/* Nội dung ngày được chọn */}
                                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-1 gap-5">
                                    {/* Cột Nhật ký: Hiển thị danh sách tất cả các bài nhật ký trong ngày */}
                                    <div className="space-y-2.5">
                                      <div className="flex items-center justify-between">
                                        <span className="text-xs font-bold text-primary flex items-center gap-1.5">
                                          <BookOpen className="w-4 h-4" />
                                          Nhật ký trong ngày ({selectedDayDiaries.length})
                                        </span>
                                      </div>

                                      {selectedDayDiaries.length > 0 ? (
                                        <div className="space-y-2">
                                          {selectedDayDiaries.map((diary) => {
                                            const moodInfo = getMoodInfo(diary.mood);
                                            return (
                                              <div
                                                key={diary.id}
                                                onClick={() => {
                                                  setViewingDiary(diary);
                                                  setConfirmDeleteDiaryId(null);
                                                }}
                                                className="p-3 rounded-2xl bg-secondary/40 border border-border hover:border-primary cursor-pointer transition-colors flex items-center justify-between gap-3 group relative"
                                              >
                                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                                  <div className="w-9 h-9 rounded-xl overflow-hidden bg-primary/10 shrink-0 flex items-center justify-center text-primary border border-primary/20 relative">
                                                    {diary.images && diary.images.length > 0 ? (
                                                      <img
                                                        src={diary.images[0]}
                                                        alt={diary.title || "Ảnh nhật ký"}
                                                        className="w-full h-full object-cover"
                                                      />
                                                    ) : diary.mood ? (
                                                      <span className="text-base select-none">{moodInfo.emoji}</span>
                                                    ) : (
                                                      <BookOpen className="w-4 h-4 text-primary" />
                                                    )}
                                                  </div>
                                                  <div className="min-w-0 flex-1">
                                                    <div className="flex items-center gap-1.5 min-w-0">
                                                      <p className="font-bold text-xs text-foreground truncate">
                                                        {diary.title || "Nhật ký không tiêu đề"}
                                                      </p>
                                                      {diary.images && diary.images.length > 0 && (
                                                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-1.5 py-0.2 rounded-md bg-primary/10 text-primary shrink-0">
                                                          <ImageIcon className="w-2.5 h-2.5" />
                                                          {diary.images.length}
                                                        </span>
                                                      )}
                                                    </div>
                                                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground truncate">
                                                      {diary.created_at && (
                                                        <span className="flex items-center gap-1 shrink-0 font-medium">
                                                          <Clock className="w-3 h-3 text-primary/70" />
                                                          {new Date(diary.created_at).toLocaleTimeString("vi-VN", {
                                                            hour: "2-digit",
                                                            minute: "2-digit",
                                                          })}
                                                        </span>
                                                      )}
                                                      {diary.created_at && <span className="text-muted-foreground/40">•</span>}
                                                      <span className="truncate">{diary.content}</span>
                                                    </div>
                                                  </div>
                                                </div>

                                                <div className="flex items-center gap-2 shrink-0">
                                                  {diary.mood ? (
                                                    <span className={cn("text-[11px] font-semibold px-2 py-0.5 rounded-full border", moodInfo.color)}>
                                                      {moodInfo.emoji} {moodInfo.label}
                                                    </span>
                                                  ) : diary.created_at ? (
                                                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-primary">
                                                      {new Date(diary.created_at).toLocaleTimeString("vi-VN", {
                                                        hour: "2-digit",
                                                        minute: "2-digit",
                                                      })}
                                                    </span>
                                                  ) : null}
                                                  {/* Nút xóa nhanh nhật ký */}
                                                  <button
                                                    type="button"
                                                    onClick={(e) => {
                                                      e.stopPropagation();
                                                      setViewingDiary(diary);
                                                      setConfirmDeleteDiaryId(diary.id);
                                                    }}
                                                    className="p-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400 transition-colors opacity-0 group-hover:opacity-100 sm:opacity-0 max-sm:opacity-100"
                                                    title="Xóa nhật ký này"
                                                  >
                                                    <Trash2 className="w-3.5 h-3.5" />
                                                  </button>
                                                </div>
                                              </div>
                                            );
                                          })}
                                        </div>
                                      ) : isFutureDate ? (
                                        <div className="p-6 rounded-2xl border border-dashed border-border/60 flex items-center justify-center gap-2 text-muted-foreground/60 text-xs font-medium select-none">
                                          <BookOpen className="w-4 h-4 text-muted-foreground/40" />
                                          <span>Chưa thể viết nhật ký cho ngày trong tương lai</span>
                                        </div>
                                      ) : (
                                        <div
                                          onClick={handleAddNewDiary}
                                          className="p-6 rounded-2xl border border-dashed border-border/80 hover:border-primary/60 transition-colors flex items-center justify-center gap-2 cursor-pointer text-muted-foreground hover:text-foreground text-xs font-semibold"
                                        >
                                          <PenLine className="w-4 h-4 text-primary" />
                                          <span>Chưa có nhật ký cho ngày này. Bấm để viết!</span>
                                        </div>
                                      )}
                                    </div>

                                    {/* Cột Sự kiện: Hiển thị danh sách tất cả các sự kiện trong ngày */}
                                    <div className="space-y-2.5">
                                      <div className="flex items-center justify-between">
                                        <span className="text-xs font-bold text-primary flex items-center gap-1.5">
                                          <CalendarIcon className="w-4 h-4" />
                                          Sự kiện trong ngày ({selectedDayEvents.length})
                                        </span>
                                      </div>

                                      {selectedDayEvents.length > 0 ? (
                                        <div className="space-y-2">
                                          {selectedDayEvents.map((ev) => (
                                            <div
                                              key={ev.id}
                                              onClick={() => setViewingEvent(ev)}
                                              className="p-3 rounded-2xl bg-secondary/40 border border-border hover:border-primary cursor-pointer transition-colors flex items-center justify-between gap-3 group relative"
                                            >
                                              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                                <div className="w-9 h-9 rounded-xl overflow-hidden bg-primary/10 shrink-0">
                                                  <img src={getEventAvatarUrl(ev)} alt={ev.name} className="w-full h-full object-cover" />
                                                </div>
                                                <div className="min-w-0 flex-1">
                                                  <p className="font-bold text-xs text-foreground truncate">{ev.name}</p>
                                                  <p className="text-[11px] text-muted-foreground truncate">
                                                    {(ev as any).custom_group || ev.group_name} {Boolean(ev.upcomingAge && ev.upcomingAge > 0 && ev.event_type === "birthday") ? `• ${ev.upcomingAge} tuổi` : ""}
                                                  </p>
                                                </div>
                                              </div>

                                              <div className="flex items-center gap-2 shrink-0">
                                                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-primary">
                                                  {ev.daysRemaining === 0 ? "Hôm nay" : ev.daysRemaining === -1 ? "Hôm qua" : ev.daysRemaining < 0 ? `Đã qua ${Math.abs(ev.daysRemaining)} ngày` : `Còn ${ev.daysRemaining} ngày`}
                                                </span>
                                                {/* Nút xóa nhanh sự kiện */}
                                                <button
                                                  type="button"
                                                  onClick={(e) => {
                                                    e.stopPropagation();
                                                    setViewingEvent(ev);
                                                    setConfirmDeleteEventId(ev.id);
                                                  }}
                                                  className="p-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400 transition-colors opacity-0 group-hover:opacity-100 sm:opacity-0 max-sm:opacity-100"
                                                  title="Xóa sự kiện này"
                                                >
                                                  <Trash2 className="w-3.5 h-3.5" />
                                                </button>
                                              </div>
                                            </div>
                                          ))}
                                        </div>
                                      ) : (
                                        <div
                                          onClick={handleAddNewEvent}
                                          className="p-6 rounded-2xl border border-dashed border-border/80 hover:border-primary/60 transition-colors flex items-center justify-center gap-2 cursor-pointer text-muted-foreground hover:text-foreground text-xs font-semibold group"
                                          title="Bấm để thêm sự kiện mới vào ngày này"
                                        >
                                          <Plus className="w-4 h-4 text-primary group-hover:scale-110 transition-transform" />
                                          <span>Chưa có sự kiện nào cho ngày này. Bấm để thêm!</span>
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </div>

                              {/* Drawer Nhập / Xem / Sửa / Xóa Nhật Ký */}
                              <DiaryDrawer
                                isOpen={isDiaryOpen}
                                onClose={() => {
                                  setIsDiaryOpen(false);
                                  setEditingDiary(null);
                                }}
                                selectedDate={selectedDate}
                                initialData={editingDiary}
                                onSave={saveDiary}
                                onDelete={deleteDiary}
                                isSaving={isSaving}
                                isDeleting={isDeleting}
                              />

                              {/* Modal Xem Chi Tiết Sự Kiện (Chỉ Xem) */}
                              {
                                mounted && typeof document !== "undefined" && createPortal(
                                  <AnimatePresence mode="wait">
                                    {viewingEvent && (
                                      <motion.div
                                        key="viewing-event-overlay"
                                        initial={{ opacity: 0 }}
                                        animate={{ opacity: 1 }}
                                        exit={{ opacity: 0 }}
                                        transition={{ duration: 0.22, ease: "easeOut" }}
                                        onClick={(e) => {
                                          if (e.target === e.currentTarget) setViewingEvent(null);
                                        }}
                                        className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4 select-none overscroll-contain"
                                      >
                                        <motion.div
                                          key="viewing-event-sheet"
                                          initial={{ y: "100%", opacity: 0.95 }}
                                          animate={{ y: 0, opacity: 1 }}
                                          exit={{ y: "100%", opacity: 0.95 }}
                                          transition={{
                                            type: "spring",
                                            damping: 32,
                                            stiffness: 350,
                                            mass: 0.8,
                                          }}
                                          className="w-full max-w-lg bg-card rounded-t-3xl sm:rounded-3xl border border-border shadow-2xl p-6 overflow-hidden flex flex-col max-h-[92vh] will-change-transform transform-gpu select-text overscroll-contain"
                                          onClick={(e) => e.stopPropagation()}
                                        >
                                          {/* Header */}
                                          <div className="flex items-start justify-between pb-4 border-b border-border">
                                            <div className="flex items-center gap-3">
                                              <div className="w-12 h-12 rounded-2xl overflow-hidden bg-primary/10 shrink-0 border border-primary/20">
                                                <img src={getEventAvatarUrl(viewingEvent)} alt={viewingEvent.name} className="w-full h-full object-cover" />
                                              </div>
                                              <div>
                                                <h3 className="font-extrabold text-lg text-foreground tracking-tight">
                                                  {viewingEvent.name}
                                                </h3>
                                                <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                                                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                                                    {viewingEvent.event_type === "birthday"
                                                      ? "Sinh nhật"
                                                      : viewingEvent.event_type === "anniversary"
                                                        ? "Kỷ niệm"
                                                        : viewingEvent.event_type === "memorial"
                                                          ? "Ngày lễ"
                                                          : viewingEvent.custom_type || "Khác"}
                                                  </span>
                                                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-secondary text-secondary-foreground flex items-center gap-1">
                                                    <span className={cn("w-2 h-2 rounded-full", groupColors[viewingEvent.group_name] || "bg-primary")} />
                                                    {(viewingEvent as any).custom_group || viewingEvent.group_name}
                                                  </span>
                                                  {viewingEvent.is_lunar && (
                                                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-500 border border-amber-500/20">
                                                      Âm lịch 🌙
                                                    </span>
                                                  )}
                                                </div>
                                              </div>
                                            </div>
                                            <button
                                              type="button"
                                              onClick={() => setViewingEvent(null)}
                                              className="p-2 rounded-xl hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                                              title="Đóng"
                                            >
                                              <X className="w-5 h-5" />
                                            </button>
                                          </div>

                                          {/* Scrollable Content */}
                                          <div className="space-y-4 my-4 overflow-y-auto pr-1 overscroll-contain">
                                            {/* Banner đếm ngược */}
                                            <div className="p-4 rounded-2xl bg-gradient-to-r from-primary/15 via-primary/5 to-transparent border border-primary/20 flex items-center justify-between">
                                              <div>
                                                <p className="text-xs font-semibold text-primary uppercase tracking-wider">
                                                  {viewingEvent.daysRemaining === 0
                                                    ? "🎉 Diễn ra hôm nay"
                                                    : viewingEvent.daysRemaining === -1
                                                      ? "🕒 Diễn ra hôm qua"
                                                      : viewingEvent.daysRemaining < 0
                                                        ? `Đã diễn ra ${Math.abs(viewingEvent.daysRemaining)} ngày trước`
                                                        : "Sắp tới"}
                                                </p>
                                                <p className="text-base font-extrabold text-foreground mt-0.5">
                                                  {viewingEvent.daysRemaining === 0
                                                    ? "Hôm nay chính là ngày đặc biệt!"
                                                    : viewingEvent.daysRemaining === -1
                                                      ? "Sự kiện vừa diễn ra vào ngày hôm qua"
                                                      : viewingEvent.daysRemaining < 0
                                                        ? `Sự kiện đã qua ${Math.abs(viewingEvent.daysRemaining)} ngày`
                                                        : `Còn ${viewingEvent.daysRemaining} ngày nữa`}
                                                </p>
                                                {Boolean(viewingEvent.upcomingAge && viewingEvent.upcomingAge > 0 && viewingEvent.event_type === "birthday") && (
                                                  <p className="text-xs text-muted-foreground mt-0.5">
                                                    Bước sang tuổi {viewingEvent.upcomingAge}
                                                  </p>
                                                )}
                                              </div>
                                              <div className="text-right">
                                                <span className="text-2xl font-black text-primary">
                                                  {viewingEvent.daysRemaining === 0
                                                    ? "0"
                                                    : viewingEvent.daysRemaining === -1
                                                      ? "1"
                                                      : Math.abs(viewingEvent.daysRemaining)}
                                                </span>
                                                <span className="text-[11px] font-medium text-muted-foreground block">
                                                  {viewingEvent.daysRemaining < 0 ? "ngày trước" : "ngày"}
                                                </span>
                                              </div>
                                            </div>

                                            {/* Chi tiết ngày diễn ra */}
                                            <div className="p-3 rounded-2xl bg-secondary/40 border border-border/70 space-y-1">
                                              <span className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1.5">
                                                <CalendarIcon className="w-3.5 h-3.5 text-primary" />
                                                Ngày diễn ra
                                              </span>
                                              <p className="text-sm font-bold text-foreground">
                                                {viewingEvent.displayDate || `${viewingEvent.event_day} tháng ${viewingEvent.event_month}`}
                                              </p>
                                            </div>

                                            {/* Mốc nhắc nhở trước */}
                                            <div className="p-3 rounded-2xl bg-secondary/40 border border-border/70 space-y-2">
                                              <span className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1.5">
                                                <Bell className="w-3.5 h-3.5 text-primary" />
                                                Mốc nhắc nhở trước
                                              </span>
                                              <div className="flex flex-wrap gap-1.5">
                                                {remindDaysList.length > 0 ? (
                                                  remindDaysList
                                                    .slice()
                                                    .sort((a, b) => b - a)
                                                    .map((d) => {
                                                      const specificTime = getTimeForOffset(viewingEvent.remind_time, d);
                                                      return (
                                                        <span
                                                          key={d}
                                                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-card border border-border text-xs font-semibold text-foreground shadow-2xs"
                                                        >
                                                          <span>{d === 0 ? "Đúng ngày" : `Trước ${d} ngày`}</span>
                                                          <span className="inline-flex items-center gap-1 font-mono text-[11px] font-bold text-primary bg-primary/10 px-1.5 py-0.5 rounded-md">
                                                            <Clock className="w-3 h-3" />
                                                            {specificTime}
                                                          </span>
                                                        </span>
                                                      );
                                                    })
                                                ) : (
                                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-card border border-border text-xs font-semibold text-foreground shadow-2xs">
                                                    <span>Đúng ngày</span>
                                                    <span className="inline-flex items-center gap-1 font-mono text-[11px] font-bold text-primary bg-primary/10 px-1.5 py-0.5 rounded-md">
                                                      <Clock className="w-3 h-3" />
                                                      {getTimeForOffset(viewingEvent.remind_time, 0)}
                                                    </span>
                                                  </span>
                                                )}
                                              </div>
                                            </div>

                                            {/* Ghi chú nếu có */}
                                            {viewingEvent.note && (
                                              <div className="p-3.5 rounded-2xl bg-secondary/40 border border-border/70 space-y-1.5">
                                                <span className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1.5">
                                                  <FileText className="w-3.5 h-3.5 text-primary" />
                                                  Ghi chú
                                                </span>
                                                <p className="text-xs text-foreground whitespace-pre-wrap leading-relaxed">
                                                  {viewingEvent.note}
                                                </p>
                                              </div>
                                            )}

                                            {/* Gợi ý quà tặng nếu có */}
                                            {viewingEvent.gift_idea && (
                                              <div className="p-3.5 rounded-2xl bg-secondary/40 border border-border/70 space-y-1.5">
                                                <span className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1.5">
                                                  <Gift className="w-3.5 h-3.5 text-amber-500" />
                                                  Gợi ý quà tặng
                                                </span>
                                                <p className="text-xs text-foreground whitespace-pre-wrap leading-relaxed">
                                                  {viewingEvent.gift_idea}
                                                </p>
                                              </div>
                                            )}
                                          </div>

                                          {/* Footer */}
                                          <div className="pt-3 border-t border-border flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                                            {/* Cụm nút Thao tác bên trái: Xóa sự kiện & Sửa sự kiện */}
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                              {confirmDeleteEventId === viewingEvent.id ? (
                                                <div className="flex items-center gap-1.5">
                                                  <button
                                                    type="button"
                                                    id="btn-confirm-delete-calendar-event"
                                                    onClick={() => handleDeleteEvent(viewingEvent.id)}
                                                    disabled={isDeletingEvent}
                                                    className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs transition-colors cursor-pointer shadow-xs disabled:opacity-50"
                                                  >
                                                    {isDeletingEvent ? "Đang xóa..." : "Xác nhận xóa"}
                                                  </button>
                                                  <button
                                                    type="button"
                                                    onClick={() => setConfirmDeleteEventId(null)}
                                                    className="px-3 py-2 rounded-xl bg-secondary text-muted-foreground text-xs font-semibold hover:text-foreground cursor-pointer"
                                                  >
                                                    Hủy
                                                  </button>
                                                </div>
                                              ) : (
                                                <button
                                                  type="button"
                                                  id="btn-delete-calendar-event"
                                                  onClick={() => setConfirmDeleteEventId(viewingEvent.id)}
                                                  className="px-3 py-2 rounded-xl text-rose-500 hover:bg-rose-500/10 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                                                >
                                                  <Trash2 className="w-4 h-4" />
                                                  <span>Xóa sự kiện</span>
                                                </button>
                                              )}

                                              <button
                                                type="button"
                                                onClick={() => handleEditEvent(viewingEvent)}
                                                className="px-3 py-2 rounded-xl text-primary hover:bg-primary/10 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                                              >
                                                <Edit2 className="w-3.5 h-3.5" />
                                                <span>Chỉnh sửa</span>
                                              </button>
                                            </div>

                                            {/* Cụm nút bên phải: Gửi thử email & Đóng */}
                                            <div className="flex items-center gap-2">
                                              <button
                                                type="button"
                                                disabled={isSendingEventTest}
                                                onClick={() => handleSendEventTestEmail(viewingEvent)}
                                                className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl gradient-brand text-white font-bold text-xs shadow-soft hover:opacity-95 transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                                                title="Gửi ngay một email thông báo nhắc sự kiện này tới hộp thư của bạn"
                                              >
                                                {isSendingEventTest ? (
                                                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                                                ) : (
                                                  <>
                                                    <Send className="w-3.5 h-3.5" />
                                                    <span>Gửi thử email</span>
                                                  </>
                                                )}
                                              </button>

                                              <button
                                                type="button"
                                                onClick={() => {
                                                  setViewingEvent(null);
                                                  setConfirmDeleteEventId(null);
                                                }}
                                                className="px-4 py-2.5 rounded-xl bg-secondary hover:bg-secondary/80 text-foreground font-bold text-xs transition-colors cursor-pointer text-center"
                                              >
                                                Đóng
                                              </button>
                                            </div>
                                          </div>
                                        </motion.div>
                                      </motion.div>
                                    )}

                                    {/* Modal Xem Chi Tiết Nhật Ký (Chỉ Xem, Có Nút Sửa & Xóa) */}
                                    {viewingDiary && (
                                      <motion.div
                                        key="viewing-diary-overlay"
                                        initial={{ opacity: 0 }}
                                        animate={{ opacity: 1 }}
                                        exit={{ opacity: 0 }}
                                        transition={{ duration: 0.22, ease: "easeOut" }}
                                        onClick={(e) => {
                                          if (e.target === e.currentTarget) {
                                            setViewingDiary(null);
                                            setConfirmDeleteDiaryId(null);
                                          }
                                        }}
                                        className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4 select-none overscroll-contain"
                                      >
                                        <motion.div
                                          key="viewing-diary-sheet"
                                          initial={{ y: "100%", opacity: 0.95 }}
                                          animate={{ y: 0, opacity: 1 }}
                                          exit={{ y: "100%", opacity: 0.95 }}
                                          transition={{
                                            type: "spring",
                                            damping: 32,
                                            stiffness: 350,
                                            mass: 0.8,
                                          }}
                                          className="w-full max-w-lg bg-card rounded-t-3xl sm:rounded-3xl border border-border shadow-2xl p-6 overflow-hidden flex flex-col max-h-[92vh] will-change-transform transform-gpu select-text overscroll-contain"
                                          onClick={(e) => e.stopPropagation()}
                                        >
                                          {/* Header */}
                                          <div className="flex items-start justify-between pb-4 border-b border-border">
                                            <div className="flex items-center gap-3">
                                              <div className="w-12 h-12 rounded-2xl overflow-hidden bg-primary/10 shrink-0 border border-primary/20 flex items-center justify-center text-2xl shadow-sm">
                                                {getMoodInfo(viewingDiary.mood).emoji}
                                              </div>
                                              <div>
                                                <h3 className="font-extrabold text-lg text-foreground tracking-tight">
                                                  {viewingDiary.title || "Nhật ký không tiêu đề"}
                                                </h3>
                                                <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                                                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20">
                                                    Nhật ký trong ngày
                                                  </span>
                                                  {viewingDiary.mood && (
                                                    <span className={cn("text-[11px] font-semibold px-2 py-0.5 rounded-full border", getMoodInfo(viewingDiary.mood).color)}>
                                                      {getMoodInfo(viewingDiary.mood).emoji} {getMoodInfo(viewingDiary.mood).label}
                                                    </span>
                                                  )}
                                                </div>
                                              </div>
                                            </div>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setViewingDiary(null);
                                                setConfirmDeleteDiaryId(null);
                                              }}
                                              className="p-2 rounded-xl hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                                              title="Đóng"
                                            >
                                              <X className="w-5 h-5" />
                                            </button>
                                          </div>

                                          {/* Scrollable Content (Chỉ xem - hoàn toàn không thể sửa trực tiếp tại đây) */}
                                          <div className="space-y-4 my-4 overflow-y-auto pr-1 overscroll-contain">
                                            {/* Hộp thông tin ngày & giờ tạo */}
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                              <div className="p-3 rounded-2xl bg-secondary/40 border border-border/70 space-y-1">
                                                <span className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1.5">
                                                  <CalendarIcon className="w-3.5 h-3.5 text-primary" />
                                                  Ngày ghi nhật ký
                                                </span>
                                                <p className="text-sm font-bold text-foreground">
                                                  {formatDiaryDate(viewingDiary.entry_date)}
                                                </p>
                                              </div>

                                              <div className="p-3 rounded-2xl bg-secondary/40 border border-border/70 space-y-1">
                                                <span className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1.5">
                                                  <Clock className="w-3.5 h-3.5 text-primary" />
                                                  Thời gian tạo
                                                </span>
                                                <p className="text-sm font-bold text-foreground">
                                                  {viewingDiary.created_at
                                                    ? new Date(viewingDiary.created_at).toLocaleTimeString("vi-VN", {
                                                      hour: "2-digit",
                                                      minute: "2-digit",
                                                      second: "2-digit",
                                                    })
                                                    : "Trong ngày"}
                                                </p>
                                              </div>
                                            </div>

                                            {/* Nội dung bài viết nhật ký (Thuần chỉ đọc) */}
                                            <div className="p-4 rounded-2xl bg-secondary/40 border border-border/70 space-y-2">
                                              <span className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1.5">
                                                <BookOpen className="w-3.5 h-3.5 text-primary" />
                                                Nội dung nhật ký
                                              </span>
                                              <p className="text-sm text-foreground whitespace-pre-wrap leading-relaxed select-text font-normal">
                                                {viewingDiary.content}
                                              </p>
                                            </div>

                                            {/* Bộ sưu tập ảnh khoảnh khắc nếu có */}
                                            {viewingDiary.images && viewingDiary.images.length > 0 && (
                                              <div className="p-3.5 rounded-2xl bg-secondary/40 border border-border/70 space-y-2.5">
                                                <span className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1.5">
                                                  <ImageIcon className="w-3.5 h-3.5 text-primary" />
                                                  Khoảnh khắc đã lưu ({viewingDiary.images.length})
                                                </span>
                                                <div
                                                  className={cn(
                                                    "grid gap-2",
                                                    viewingDiary.images.length === 1
                                                      ? "grid-cols-1"
                                                      : viewingDiary.images.length === 2
                                                        ? "grid-cols-2"
                                                        : "grid-cols-2 sm:grid-cols-3"
                                                  )}
                                                >
                                                  {viewingDiary.images.map((imgUrl, idx) => (
                                                    <button
                                                      key={`${imgUrl.slice(0, 32)}-${idx}`}
                                                      type="button"
                                                      onClick={() =>
                                                        setLightboxState({
                                                          images: viewingDiary.images || [],
                                                          index: idx,
                                                        })
                                                      }
                                                      className={cn(
                                                        "relative overflow-hidden rounded-xl border border-border/80 bg-secondary/50 group cursor-pointer",
                                                        viewingDiary.images!.length === 1 ? "max-h-72 w-full" : "aspect-square"
                                                      )}
                                                    >
                                                      <img
                                                        src={imgUrl}
                                                        alt={`Khoảnh khắc ${idx + 1}`}
                                                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                                                      />
                                                      <div className="absolute inset-0 bg-black/0 group-hover:bg-black/15 transition-colors" />
                                                    </button>
                                                  ))}
                                                </div>
                                              </div>
                                            )}

                                            {/* Danh sách Tags nếu có */}
                                            {viewingDiary.tags && viewingDiary.tags.length > 0 && (
                                              <div className="p-3 rounded-2xl bg-secondary/40 border border-border/70 space-y-2">
                                                <span className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1.5">
                                                  <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                                                  Chủ đề & Thẻ
                                                </span>
                                                <div className="flex flex-wrap gap-1.5">
                                                  {viewingDiary.tags.map((tag: string) => (
                                                    <span
                                                      key={tag}
                                                      className="px-2.5 py-1 rounded-xl bg-card border border-border text-xs font-semibold text-primary"
                                                    >
                                                      #{tag}
                                                    </span>
                                                  ))}
                                                </div>
                                              </div>
                                            )}
                                          </div>

                                          {/* Footer Modal: Xóa nhật ký / Chỉnh sửa / Đóng */}
                                          <div className="pt-3 border-t border-border flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                                            {/* Cụm nút thao tác bên trái: Xóa & Sửa */}
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                              {confirmDeleteDiaryId === viewingDiary.id ? (
                                                <div className="flex items-center gap-1.5">
                                                  <button
                                                    type="button"
                                                    id="btn-confirm-delete-calendar-diary"
                                                    onClick={() => handleDeleteDiaryEntry(viewingDiary.id)}
                                                    disabled={isDeletingDiaryModal}
                                                    className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs transition-colors cursor-pointer shadow-xs disabled:opacity-50"
                                                  >
                                                    {isDeletingDiaryModal ? "Đang xóa..." : "Xác nhận xóa"}
                                                  </button>
                                                  <button
                                                    type="button"
                                                    onClick={() => setConfirmDeleteDiaryId(null)}
                                                    className="px-3 py-2 rounded-xl bg-secondary text-muted-foreground text-xs font-semibold hover:text-foreground cursor-pointer"
                                                  >
                                                    Hủy
                                                  </button>
                                                </div>
                                              ) : (
                                                <button
                                                  type="button"
                                                  id="btn-delete-calendar-diary"
                                                  onClick={() => setConfirmDeleteDiaryId(viewingDiary.id)}
                                                  className="px-3 py-2 rounded-xl text-rose-500 hover:bg-rose-500/10 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                                                >
                                                  <Trash2 className="w-4 h-4" />
                                                  <span>Xóa nhật ký</span>
                                                </button>
                                              )}

                                              <button
                                                type="button"
                                                onClick={() => handleEditDiaryFromView(viewingDiary)}
                                                className="px-3 py-2 rounded-xl text-primary hover:bg-primary/10 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                                              >
                                                <Edit2 className="w-3.5 h-3.5" />
                                                <span>Chỉnh sửa</span>
                                              </button>
                                            </div>

                                            {/* Nút Đóng bên phải */}
                                            <div className="flex items-center gap-2">
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  setViewingDiary(null);
                                                  setConfirmDeleteDiaryId(null);
                                                }}
                                                className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-secondary hover:bg-secondary/80 text-foreground font-bold text-xs transition-colors cursor-pointer text-center"
                                              >
                                                Đóng
                                              </button>
                                            </div>
                                          </div>
                                        </motion.div>
                                      </motion.div>
                                    )}

                                    {/* Lightbox xem ảnh nhật ký toàn màn hình (hỗ trợ kéo 2 ngón phóng to / thu nhỏ) */}
                                    {lightboxState && (
                                      <ImageLightbox
                                        images={lightboxState.images}
                                        initialIndex={lightboxState.index}
                                        onClose={() => setLightboxState(null)}
                                      />
                                    )}
                                  </AnimatePresence>,
                                  document.body
                                )
                              }

                              {/* Drawer Thêm / Sửa sự kiện trực tiếp từ Lịch */}
                              <EventFormDrawer
                                isOpen={isEventDrawerOpen}
                                onClose={() => {
                                  setIsEventDrawerOpen(false);
                                  setEditingEvent(null);
                                  setEventInitialDate(null);
                                }}
                                onSubmit={handleEventFormSubmit}
                                initialData={editingEvent}
                                initialDate={eventInitialDate}
                                isSubmitting={isEventSubmitting}
                              />
                            </div >
                            );
}
