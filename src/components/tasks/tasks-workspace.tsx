"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, LayoutGroup, motion } from "framer-motion";
import {
  ArrowDownWideNarrow,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleDashed,
  ClipboardList,
  Database,
  Filter,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useTasks } from "@/hooks/use-tasks";
import { CreateTaskInput, TaskItem, TaskTab } from "@/types/tasks";
import {
  filterAndSortTasks,
  TaskPriorityFilter,
  TRASH_RETENTION_DAYS,
} from "@/lib/task-utils";
import { TaskCard } from "./task-card";
import { CreateTaskModal } from "./create-task-modal";
import { EditTaskModal } from "./edit-task-modal";
import { DeleteModalMode, DeleteTaskModal } from "./delete-task-modal";
import { LiquidGlassButton } from "@/components/ui/liquid-glass-button";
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

  // Trạng thái Panel Tạo / Sửa / Xóa công việc
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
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
  const [priorityFilter, setPriorityFilter] = useState<TaskPriorityFilter>("all");
  const [isPriorityMenuOpen, setIsPriorityMenuOpen] = useState(false);
  const priorityMenuRef = useRef<HTMLDivElement>(null);

  // Đóng menu lọc mức độ ưu tiên khi bấm ra ngoài hoặc nhấn Escape
  useEffect(() => {
    if (!isPriorityMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (priorityMenuRef.current && !priorityMenuRef.current.contains(e.target as Node)) {
        setIsPriorityMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsPriorityMenuOpen(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isPriorityMenuOpen]);

  const PRIORITY_FILTER_OPTIONS: {
    id: TaskPriorityFilter;
    label: string;
    shortLabel: string;
    dotClass?: string;
    isSort?: boolean;
  }[] = [
    { id: "all", label: "Mọi mức ưu tiên", shortLabel: "Mọi mức" },
    { id: "priority_desc", label: "Ưu tiên: Cao → Thấp", shortLabel: "Cao → Thấp", isSort: true },
    { id: "high", label: "Ưu tiên cao", shortLabel: "Cao", dotClass: "bg-rose-500" },
    { id: "medium", label: "Trung bình", shortLabel: "Trung bình", dotClass: "bg-amber-500" },
    { id: "low", label: "Thấp", shortLabel: "Thấp", dotClass: "bg-sky-500" },
  ];
  const activePriorityOption =
    PRIORITY_FILTER_OPTIONS.find((o) => o.id === priorityFilter) || PRIORITY_FILTER_OPTIONS[0];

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

  const handleCreateTask = async (input: CreateTaskInput) => {
    await createTask(input);
    // Tự động chuyển sang tab Đang làm nếu đang ở tab Đã hoàn thành hoặc Thùng rác để thấy ngay việc vừa tạo
    if (activeTab === "completed" || activeTab === "trash") {
      setActiveTab("in_progress");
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

        {/* Cụm Tiến độ + Nút Thêm công việc gọn gàng */}
        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
          <div className="flex items-center gap-3 px-3.5 py-2 rounded-2xl bg-card border border-border/70 shadow-xs flex-1 sm:flex-none">
            <div className="space-y-1 min-w-[125px] w-full">
              <div className="flex items-center justify-between text-[11px] gap-2">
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

          <LiquidGlassButton
            type="button"
            id="btn-open-create-task"
            onClick={() => setIsCreateModalOpen(true)}
            idleText="+ Thêm công việc"
            btnWidth="164px"
            btnHeight="42px"
            className="shrink-0"
          />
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

      {/* Danh sách Công việc toàn chiều rộng, gọn gàng & thoáng đãng */}
      <section className="min-w-0 space-y-4">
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

            {/* Ô tìm kiếm + Dropdown lọc mức ưu tiên gọn gàng trên cùng 1 hàng */}
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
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

              {/* Dropdown chọn mức ưu tiên */}
              <div ref={priorityMenuRef} className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setIsPriorityMenuOpen((prev) => !prev)}
                  aria-haspopup="listbox"
                  aria-expanded={isPriorityMenuOpen}
                  className={cn(
                    "h-9 px-3 rounded-xl text-xs font-semibold border transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap touch-manipulation",
                    priorityFilter !== "all" || isPriorityMenuOpen
                      ? "bg-primary/15 border-primary/45 text-primary"
                      : "bg-secondary/40 border-border/70 text-foreground/90 hover:bg-secondary/75"
                  )}
                >
                  {activePriorityOption.dotClass ? (
                    <span className={cn("w-2 h-2 rounded-full shrink-0", activePriorityOption.dotClass)} />
                  ) : activePriorityOption.isSort ? (
                    <ArrowDownWideNarrow className="w-3.5 h-3.5 shrink-0 text-primary" />
                  ) : (
                    <Filter className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />
                  )}
                  <span>{activePriorityOption.shortLabel}</span>
                  <ChevronDown
                    className={cn(
                      "w-3.5 h-3.5 shrink-0 transition-transform duration-200",
                      isPriorityMenuOpen && "rotate-180"
                    )}
                  />
                </button>

                <AnimatePresence>
                  {isPriorityMenuOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: -6, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -6, scale: 0.96 }}
                      transition={{ duration: 0.15, ease: "easeOut" }}
                      role="listbox"
                      aria-label="Lọc theo mức độ ưu tiên"
                      className="absolute right-0 top-full mt-1.5 w-48 z-30 rounded-xl bg-card border border-border shadow-xl p-1 space-y-0.5"
                    >
                      {PRIORITY_FILTER_OPTIONS.map((opt) => {
                        const isSelected = priorityFilter === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            onClick={() => {
                              setPriorityFilter(opt.id);
                              setIsPriorityMenuOpen(false);
                            }}
                            className={cn(
                              "w-full px-2.5 py-2 rounded-lg text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer touch-manipulation",
                              isSelected
                                ? "bg-primary/15 text-primary font-bold"
                                : "text-foreground/90 hover:bg-secondary font-medium"
                            )}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              {opt.dotClass ? (
                                <span className={cn("w-2 h-2 rounded-full shrink-0", opt.dotClass)} />
                              ) : opt.isSort ? (
                                <ArrowDownWideNarrow className="w-3.5 h-3.5 shrink-0 text-primary" />
                              ) : (
                                <Filter className="w-3 h-3 shrink-0 text-muted-foreground" />
                              )}
                              <span className="truncate">{opt.label}</span>
                            </span>
                            {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                          </button>
                        );
                      })}
                    </motion.div>
                  )}
                </AnimatePresence>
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
          ) : (
            <AnimatePresence mode="wait" initial={false}>
              {visibleTasks.length === 0 ? (
                <motion.div
                  key={`empty-${activeTab}-${priorityFilter}`}
                  initial={{ opacity: 0, y: 10, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.98 }}
                  transition={{ duration: 0.18, ease: "easeOut" }}
                  className="bg-card rounded-2xl border border-dashed border-border/80 p-10 text-center space-y-2.5"
                >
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
                          : "Bấm nút “+ Thêm công việc” để bắt đầu tạo và quản lý tiến độ công việc của bạn."}
                  </p>
                  {searchQuery || priorityFilter !== "all" ? (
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
                  ) : activeTab !== "trash" && activeTab !== "completed" ? (
                    <button
                      type="button"
                      onClick={() => setIsCreateModalOpen(true)}
                      className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl gradient-brand text-white text-xs font-bold shadow-soft hover:opacity-95 active:scale-95 transition-all cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                      <span>Thêm công việc mới</span>
                    </button>
                  ) : null}
                </motion.div>
              ) : (
                <LayoutGroup id={`tasks-group-${activeTab}`}>
                  <motion.div
                    key={`list-${activeTab}`}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.14, ease: "easeOut" }}
                    className="space-y-3 relative"
                  >
                    <AnimatePresence mode="popLayout" initial={false}>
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
                  </motion.div>
                </LayoutGroup>
              )}
            </AnimatePresence>
          )}
      </section>

      {/* Panel Tạo công việc mới có hiệu ứng animation mượt mà */}
      <CreateTaskModal
        open={isCreateModalOpen}
        isCreating={isCreating}
        onClose={() => setIsCreateModalOpen(false)}
        onCreate={handleCreateTask}
      />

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
