"use client";

import { useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  CheckCircle2,
  CircleDashed,
  ClipboardList,
  Database,
  Loader2,
  Plus,
  Search,
  Trash2,
  X,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { useTasks } from "@/hooks/use-tasks";
import { TaskItem, TaskPriority, TaskTab } from "@/types/tasks";
import {
  filterAndSortTasks,
  TASK_PRIORITY_META,
  TRASH_RETENTION_DAYS,
} from "@/lib/task-utils";
import { RichTextEditor } from "./rich-text-editor";
import { TaskSchedulePicker } from "./task-schedule-picker";
import { TaskCard } from "./task-card";
import { EditTaskModal } from "./edit-task-modal";
import { DeleteModalMode, DeleteTaskModal } from "./delete-task-modal";
import { cn } from "@/lib/utils";

export function TasksWorkspace() {
  const {
    tasks,
    activeCount,
    inProgressCount,
    completedCount,
    trashCount,
    isLoading,
    usingLocalFallback,
    createTask,
    isCreating,
    updateTask,
    isUpdating,
    toggleTaskComplete,
    deleteTask,
    restoreTask,
    permanentlyDeleteTask,
    emptyTrash,
  } = useTasks();

  // Trạng thái Panel TẠO công việc mới (độc lập hoàn toàn với Panel Sửa)
  const [title, setTitle] = useState("");
  const [contentHtml, setContentHtml] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("medium");
  const [dueAt, setDueAt] = useState<string | null>(null);
  const [remindAt, setRemindAt] = useState<string | null>(null);
  const [reminderEnabled, setReminderEnabled] = useState(false);
  const [mobilePanelOpen, setMobilePanelOpen] = useState(true);
  const [dismissFallbackHint, setDismissFallbackHint] = useState(false);

  // Công việc đang mở trong Panel Chỉnh sửa / Modal Xác nhận xóa (tạm thời / vĩnh viễn / dọn sạch)
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [deleteDialog, setDeleteDialog] = useState<{
    mode: DeleteModalMode;
    task: TaskItem | null;
  } | null>(null);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);

  // Trạng thái Tab & bộ lọc danh sách công việc
  const [activeTab, setActiveTab] = useState<TaskTab>("in_progress");
  const [searchQuery, setSearchQuery] = useState("");
  const [priorityFilter, setPriorityFilter] = useState<TaskPriority | "all">("all");

  const titleInputRef = useRef<HTMLInputElement>(null);

  const visibleTasks = useMemo(
    () =>
      filterAndSortTasks(tasks, {
        tab: activeTab,
        query: searchQuery,
        priority: priorityFilter,
      }),
    [tasks, activeTab, searchQuery, priorityFilter]
  );

  const totalCount = activeCount;
  const completionRate = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  const resetCreateForm = () => {
    setTitle("");
    setContentHtml("");
    setPriority("medium");
    setDueAt(null);
    setRemindAt(null);
    setReminderEnabled(false);
  };

  const handleCreateSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle || isCreating) return;

    try {
      await createTask({
        title: cleanTitle,
        content_html: contentHtml,
        priority,
        due_at: dueAt,
        remind_at: reminderEnabled ? remindAt : null,
        reminder_enabled: Boolean(reminderEnabled && remindAt),
      });
      resetCreateForm();
      // Tự động chuyển sang tab Đang làm nếu đang ở tab Đã hoàn thành hoặc Thùng rác để thấy ngay việc vừa tạo
      if (activeTab === "completed" || activeTab === "trash") {
        setActiveTab("in_progress");
      }
    } catch {
      // Toast lỗi đã được xử lý trong hook useTasks
    }
  };

  const handleStartEdit = (task: TaskItem) => {
    setEditingTask(task);
  };

  const handleRequestSoftDelete = (task: TaskItem) => {
    setDeleteDialog({ mode: "soft", task });
  };

  const handleRequestPermanentDelete = (task: TaskItem) => {
    setDeleteDialog({ mode: "permanent", task });
  };

  const handleRequestEmptyTrash = () => {
    if (trashCount === 0) return;
    setDeleteDialog({ mode: "empty_trash", task: null });
  };

  const handleConfirmDeleteDialog = async () => {
    if (!deleteDialog) return;
    setIsConfirmingDelete(true);
    try {
      if (deleteDialog.mode === "empty_trash") {
        await emptyTrash();
      } else if (deleteDialog.task) {
        if (editingTask?.id === deleteDialog.task.id) {
          setEditingTask(null);
        }
        if (deleteDialog.mode === "permanent") {
          await permanentlyDeleteTask(deleteDialog.task);
        } else {
          await deleteTask(deleteDialog.task);
        }
      }
    } finally {
      setIsConfirmingDelete(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header gọn hiện đại + Thanh tiến độ hoàn thành */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl gradient-brand text-white flex items-center justify-center shadow-soft shrink-0">
              <ClipboardList className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-2xl sm:text-[26px] font-bold tracking-tight text-foreground leading-none">
                Công việc
              </h1>
              <p className="text-xs text-muted-foreground mt-1">
                Ghi chú công việc trực quan chuẩn Word, đánh dấu hoàn thành & theo dõi thời gian rõ ràng
              </p>
            </div>
          </div>
        </div>

        {/* Thống kê tiến độ hoàn thành */}
        <div className="flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-card border border-border/70 shadow-xs self-start sm:self-auto">
          <div className="space-y-1 min-w-[130px]">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-muted-foreground">Tiến độ</span>
              <span className="font-bold text-emerald-500 tabular-nums">
                {completedCount}/{totalCount} ({completionRate}%)
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden">
              <motion.div
                initial={false}
                animate={{ width: `${completionRate}%` }}
                transition={{ duration: 0.35, ease: "easeOut" }}
                className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Thông báo nhẹ khi đang lưu cục bộ (chưa chạy SQL migration 026) */}
      {usingLocalFallback && !dismissFallbackHint && (
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-700 dark:text-amber-300">
          <div className="flex items-center gap-2 min-w-0">
            <Database className="w-4 h-4 shrink-0" />
            <span className="leading-snug">
              Dữ liệu công việc đang được lưu tự động trên thiết bị này. Chạy file{" "}
              <code className="font-mono font-semibold">20261210_026_tasks_module.sql</code> trên
              Supabase để đồng bộ đám mây đa thiết bị.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setDismissFallbackHint(true)}
            className="p-1 rounded-lg hover:bg-amber-500/15 shrink-0 cursor-pointer"
            aria-label="Ẩn thông báo"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Bố cục chính 2 cột trên PC: Trái = Panel Viết Công Việc, Phải = Tab & Danh sách */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 xl:gap-6 items-start">
        {/* CỘT TRÁI: Panel Viết Công Việc Mới (tách biệt hoàn toàn với Panel Sửa) */}
        <section className="xl:col-span-5 min-w-0 xl:sticky xl:top-20">
          <div className="bg-card rounded-2xl border border-border/80 shadow-xs overflow-visible">
            {/* Thanh tiêu đề Panel */}
            <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-3.5 border-b border-border/60">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-7 h-7 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
                  <Plus className="w-4 h-4 stroke-[2.5]" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-foreground truncate">
                    Viết công việc cần thực hiện
                  </h2>
                  <p className="text-[11px] text-muted-foreground truncate">
                    Hỗ trợ bôi đen đổi chữ đậm, nghiêng, màu, danh sách...
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {/* Nút thu gọn/mở rộng Panel chỉ hiển thị trên Mobile/Tablet */}
                <button
                  type="button"
                  onClick={() => setMobilePanelOpen((prev) => !prev)}
                  className="xl:hidden w-8 h-8 rounded-xl bg-secondary/70 hover:bg-secondary flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                  aria-label={mobilePanelOpen ? "Thu gọn panel viết" : "Mở rộng panel viết"}
                >
                  {mobilePanelOpen ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {/* Nội dung Form nhập liệu */}
            <div className={cn(mobilePanelOpen ? "block" : "hidden xl:block")}>
              <form onSubmit={handleCreateSubmit} className="p-4 sm:p-5 space-y-4">
                {/* 1. Tiêu đề công việc */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="task-title-input"
                    className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground"
                  >
                    Tiêu đề công việc <span className="text-rose-500">*</span>
                  </label>
                  <input
                    ref={titleInputRef}
                    id="task-title-input"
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
                    value={contentHtml}
                    onChange={setContentHtml}
                    onQuickSubmit={() => handleCreateSubmit()}
                    disabled={isCreating}
                  />
                </div>

                {/* 4. Hạn cần hoàn thành & Đặt lịch nhắc nhở qua Email */}
                <TaskSchedulePicker
                  dueAt={dueAt}
                  remindAt={remindAt}
                  reminderEnabled={reminderEnabled}
                  onChangeDueAt={setDueAt}
                  onChangeRemindAt={setRemindAt}
                  onChangeReminderEnabled={setReminderEnabled}
                  disabled={isCreating}
                />

                {/* 5. Nút Tạo công việc */}
                <div className="flex items-center gap-2 pt-1">
                  {(title.trim() || contentHtml || dueAt || reminderEnabled) && (
                    <button
                      type="button"
                      disabled={isCreating}
                      onClick={resetCreateForm}
                      className="px-4 h-10 rounded-xl border border-border/80 bg-secondary/40 hover:bg-secondary text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors cursor-pointer disabled:opacity-50"
                    >
                      Xóa trắng
                    </button>
                  )}

                  <button
                    type="submit"
                    disabled={!title.trim() || isCreating}
                    className="flex-1 h-10 px-4 rounded-xl gradient-brand text-white text-xs sm:text-sm font-bold shadow-soft hover:opacity-95 active:scale-[0.99] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed touch-manipulation"
                  >
                    {isCreating ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Đang thêm...</span>
                      </>
                    ) : (
                      <>
                        <Plus className="w-4 h-4 stroke-[2.5]" />
                        <span>Thêm công việc</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </section>

        {/* CỘT PHẢI: Phân chia Tab rõ ràng + Danh sách Công việc */}
        <section className="xl:col-span-7 min-w-0 space-y-4">
          {/* Thanh Tab + Tìm kiếm & Lọc ưu tiên */}
          <div className="bg-card rounded-2xl border border-border/80 p-3.5 sm:p-4 shadow-xs space-y-3">
            {/* 4 Tab phân loại rõ ràng (Đang làm / Đã hoàn thành / Tất cả / Thùng rác 30 ngày) */}
            <div
              role="tablist"
              aria-label="Phân loại trạng thái công việc"
              className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-xl bg-secondary/60 border border-border/60"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "in_progress"}
                onClick={() => setActiveTab("in_progress")}
                className={cn(
                  "py-2 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer touch-manipulation whitespace-nowrap",
                  activeTab === "in_progress"
                    ? "bg-card text-primary shadow-xs border border-border/70"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <CircleDashed className="w-3.5 h-3.5 shrink-0" />
                <span>Đang làm</span>
                <span
                  className={cn(
                    "px-1.5 py-0.5 rounded-full text-[10.5px] leading-none tabular-nums",
                    activeTab === "in_progress"
                      ? "bg-primary/15 text-primary"
                      : "bg-secondary text-muted-foreground"
                  )}
                >
                  {inProgressCount}
                </span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "completed"}
                onClick={() => setActiveTab("completed")}
                className={cn(
                  "py-2 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer touch-manipulation whitespace-nowrap",
                  activeTab === "completed"
                    ? "bg-card text-emerald-600 dark:text-emerald-400 shadow-xs border border-emerald-500/30"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span className="sm:hidden">Đã xong</span>
                <span className="hidden sm:inline">Hoàn thành</span>
                <span
                  className={cn(
                    "px-1.5 py-0.5 rounded-full text-[10.5px] leading-none tabular-nums",
                    activeTab === "completed"
                      ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                      : "bg-secondary text-muted-foreground"
                  )}
                >
                  {completedCount}
                </span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "all"}
                onClick={() => setActiveTab("all")}
                className={cn(
                  "py-2 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer touch-manipulation whitespace-nowrap",
                  activeTab === "all"
                    ? "bg-card text-foreground shadow-xs border border-border/70"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <span>Tất cả</span>
                <span className="px-1.5 py-0.5 rounded-full text-[10.5px] leading-none bg-secondary text-muted-foreground tabular-nums">
                  {totalCount}
                </span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "trash"}
                onClick={() => setActiveTab("trash")}
                className={cn(
                  "py-2 px-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer touch-manipulation whitespace-nowrap",
                  activeTab === "trash"
                    ? "bg-card text-rose-500 shadow-xs border border-rose-500/30"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                <span>Thùng rác</span>
                {trashCount > 0 && (
                  <span
                    className={cn(
                      "px-1.5 py-0.5 rounded-full text-[10.5px] leading-none tabular-nums",
                      activeTab === "trash"
                        ? "bg-rose-500/15 text-rose-500"
                        : "bg-secondary text-muted-foreground"
                    )}
                  >
                    {trashCount}
                  </span>
                )}
              </button>
            </div>

            {/* Ô tìm kiếm + Lọc nhanh mức ưu tiên */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm kiếm tiêu đề hoặc nội dung công việc..."
                  className="w-full h-9 pl-9 pr-8 rounded-xl bg-secondary/40 hover:bg-secondary/60 focus:bg-background border border-border/70 focus:border-primary/60 focus:outline-none text-xs font-medium text-foreground placeholder:text-muted-foreground/65 transition-all"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-muted-foreground hover:text-foreground cursor-pointer"
                    aria-label="Xóa từ khóa"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar shrink-0">
                {(
                  [
                    { id: "all", label: "Mọi mức" },
                    { id: "high", label: "Cao" },
                    { id: "medium", label: "TB" },
                    { id: "low", label: "Thấp" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setPriorityFilter(item.id)}
                    className={cn(
                      "h-9 px-2.5 rounded-xl text-[11px] font-semibold border transition-colors cursor-pointer whitespace-nowrap",
                      priorityFilter === item.id
                        ? "bg-primary/15 border-primary/40 text-primary"
                        : "bg-secondary/35 border-border/60 text-muted-foreground hover:text-foreground hover:bg-secondary/70"
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Thanh thông tin tự xóa sau 30 ngày & nút Dọn sạch khi đang ở tab Thùng rác */}
          {activeTab === "trash" && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-4 py-3 rounded-2xl bg-rose-500/[0.07] border border-rose-500/20 text-xs">
              <div className="flex items-center gap-2 text-muted-foreground">
                <Trash2 className="w-4 h-4 text-rose-500 shrink-0" />
                <span className="leading-snug">
                  Công việc đã xóa tạm thời sẽ được giữ trong{" "}
                  <strong className="text-foreground">{TRASH_RETENTION_DAYS} ngày</strong> trước khi tự động xóa vĩnh viễn khỏi cơ sở dữ liệu.
                </span>
              </div>
              {trashCount > 0 && (
                <button
                  type="button"
                  onClick={handleRequestEmptyTrash}
                  className="px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500 text-rose-500 hover:text-white border border-rose-500/30 hover:border-rose-500 text-[11px] font-bold transition-all active:scale-95 cursor-pointer shrink-0 self-start sm:self-auto whitespace-nowrap"
                >
                  Dọn sạch thùng rác
                </button>
              )}
            </div>
          )}

          {/* Danh sách thẻ công việc */}
          {isLoading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-28 rounded-2xl bg-card border border-border/60 animate-pulse"
                />
              ))}
            </div>
          ) : visibleTasks.length === 0 ? (
            <div className="bg-card rounded-2xl border border-dashed border-border/80 p-10 text-center space-y-2.5">
              <div className="w-12 h-12 rounded-2xl bg-secondary/80 text-muted-foreground flex items-center justify-center mx-auto">
                {activeTab === "trash" ? (
                  <Trash2 className="w-6 h-6 text-rose-500/60" />
                ) : activeTab === "completed" ? (
                  <CheckCircle2 className="w-6 h-6 text-emerald-500/70" />
                ) : (
                  <ClipboardList className="w-6 h-6 text-primary/70" />
                )}
              </div>
              <h3 className="text-sm font-bold text-foreground">
                {searchQuery || priorityFilter !== "all"
                  ? "Không tìm thấy công việc phù hợp"
                  : activeTab === "trash"
                    ? "Thùng rác đang trống"
                    : activeTab === "completed"
                      ? "Chưa có công việc nào hoàn thành"
                      : "Chưa có công việc nào đang thực hiện"}
              </h3>
              <p className="text-xs text-muted-foreground max-w-sm mx-auto leading-relaxed">
                {searchQuery || priorityFilter !== "all"
                  ? "Thử xóa bộ lọc hoặc đổi từ khóa tìm kiếm để xem các công việc khác."
                  : activeTab === "trash"
                    ? `Các công việc bạn xóa sẽ được giữ tạm tại đây ${TRASH_RETENTION_DAYS} ngày để có thể khôi phục trước khi tự động xóa vĩnh viễn.`
                    : activeTab === "completed"
                      ? "Khi làm xong một công việc ở tab Đang làm, bấm nút tích xanh để lưu mốc thời gian hoàn thành tại đây."
                      : "Hãy tạo công việc đầu tiên ở khung soạn thảo bên cạnh để bắt đầu quản lý tiến độ."}
              </p>
              {(searchQuery || priorityFilter !== "all") && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setPriorityFilter("all");
                  }}
                  className="mt-1 px-3.5 py-1.5 rounded-xl bg-secondary hover:bg-secondary/80 text-xs font-semibold text-foreground cursor-pointer transition-colors"
                >
                  Đặt lại bộ lọc
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <AnimatePresence mode="popLayout">
                {visibleTasks.map((task) => (
                  <TaskCard
                    key={task.id}
                    task={task}
                    isEditing={editingTask?.id === task.id}
                    onToggleComplete={(t) => toggleTaskComplete(t)}
                    onEdit={handleStartEdit}
                    onDelete={handleRequestSoftDelete}
                    onRestore={(t) => restoreTask(t)}
                    onPermanentDelete={handleRequestPermanentDelete}
                  />
                ))}
              </AnimatePresence>
            </div>
          )}
        </section>
      </div>
      {/* Panel Chỉnh sửa công việc riêng biệt (Modal) */}
      <EditTaskModal
        task={editingTask}
        isSaving={isUpdating}
        onClose={() => setEditingTask(null)}
        onSave={updateTask}
      />

      {/* Modal Xác nhận xóa công việc (tạm thời 30 ngày / vĩnh viễn / dọn sạch thùng rác) */}
      <DeleteTaskModal
        open={Boolean(deleteDialog)}
        mode={deleteDialog?.mode || "soft"}
        task={deleteDialog?.task || null}
        trashCount={trashCount}
        isDeleting={isConfirmingDelete}
        onClose={() => setDeleteDialog(null)}
        onConfirm={handleConfirmDeleteDialog}
      />
    </div>
  );
}
