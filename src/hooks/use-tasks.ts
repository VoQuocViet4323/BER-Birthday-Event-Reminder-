"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";

function isSupabaseConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  return Boolean(url && !url.includes("dummy-project"));
}
import { CreateTaskInput, TaskItem, UpdateTaskInput } from "@/types/tasks";
import {
  computeNextTaskToggleState,
  extractPlainTextFromHtml,
  isTrashTaskExpired,
  sanitizeTaskHtml,
  TRASH_RETENTION_DAYS,
} from "@/lib/task-utils";
import {
  deleteTaskAttachmentsFromStorage,
  drainStorageCleanupQueue,
  findRemovedAttachments,
  normalizeTaskAttachments,
} from "@/lib/task-attachments";
import { useToast } from "@/components/ui/toast";

const LOCAL_TASKS_PREFIX = "ber-tasks-v1";

function getLocalStorageKey(userId: string | null): string {
  return `${LOCAL_TASKS_PREFIX}:${userId || "guest"}`;
}

function readLocalTasks(userId: string | null): TaskItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(getLocalStorageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalTasks(userId: string | null, items: TaskItem[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(getLocalStorageKey(userId), JSON.stringify(items));
  } catch {
    // Bỏ qua nếu vượt quota storage
  }
}

function isMissingTasksTableError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || "");
  const msg = String(err.message || "").toLowerCase();
  const status = Number(err.status || 0);
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    status === 404 ||
    (msg.includes("tasks") && (msg.includes("does not exist") || msg.includes("could not find")))
  );
}

function isMissingTasksColumnError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || "");
  const msg = String(err.message || "").toLowerCase();
  return (
    code === "42703" ||
    code === "PGRST204" ||
    msg.includes("due_at") ||
    msg.includes("remind_at") ||
    msg.includes("reminder_enabled") ||
    msg.includes("reminder_sent_at") ||
    msg.includes("deleted_at") ||
    msg.includes("attachments")
  );
}

function triggerImmediateReminderCheck() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("trigger-reminder-check"));
  fetch("/api/cron/check-reminders", { method: "POST" }).catch(() => {});
}

function generateLocalId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `task-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function useTasks() {
  const supabase = useMemo(() => createClient(), []);
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [authResolved, setAuthResolved] = useState(false);
  const [usingLocalFallback, setUsingLocalFallback] = useState(false);

  useEffect(() => {
    let active = true;
    if (!isSupabaseConfigured()) {
      setUsingLocalFallback(true);
      setAuthResolved(true);
      return;
    }

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return;
        setCurrentUserId(data?.session?.user?.id || null);
        setAuthResolved(true);
      })
      .catch(() => {
        if (!active) return;
        setAuthResolved(true);
      });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      setCurrentUserId(session?.user?.id || null);
    });

    return () => {
      active = false;
      listener?.subscription?.unsubscribe();
    };
  }, [supabase]);

  const queryKey = useMemo(() => ["tasks", currentUserId || "guest"], [currentUserId]);

  const { data: tasks = [], isLoading } = useQuery<TaskItem[]>({
    queryKey,
    enabled: authResolved,
    staleTime: 30_000,
    queryFn: async () => {
      const now = new Date();
      const pruneLocal = (items: TaskItem[]) => {
        const alive = items.filter((t) => !isTrashTaskExpired(t.deleted_at, now));
        if (alive.length !== items.length) {
          writeLocalTasks(currentUserId, alive);
        }
        return alive;
      };

      if (!isSupabaseConfigured() || !currentUserId) {
        setUsingLocalFallback(true);
        return pruneLocal(readLocalTasks(currentUserId));
      }

      // Tự động dọn các công việc đã nằm trong Thùng rác quá 30 ngày trên DB -> CHỈ xóa Storage sau khi DB xóa thành công
      try {
        const cutoffIso = new Date(
          now.getTime() - TRASH_RETENTION_DAYS * 24 * 60 * 60_000
        ).toISOString();
        const { data: expiredRows } = await (supabase as any)
          .from("tasks")
          .select("id, attachments")
          .eq("user_id", currentUserId)
          .not("deleted_at", "is", null)
          .lte("deleted_at", cutoffIso);

        if (Array.isArray(expiredRows) && expiredRows.length > 0) {
          const expiredIds = expiredRows.map((row: any) => row.id).filter(Boolean);
          const { error: purgeErr } = await (supabase as any)
            .from("tasks")
            .delete()
            .eq("user_id", currentUserId)
            .in("id", expiredIds);

          if (!purgeErr) {
            const expiredAttachments = expiredRows.flatMap((row: any) =>
              normalizeTaskAttachments(row?.attachments)
            );
            if (expiredAttachments.length > 0) {
              deleteTaskAttachmentsFromStorage(supabase, expiredAttachments).catch(() => {});
            }
          }
        }
        // Xả thêm hàng đợi storage_cleanup_queue (nếu pg_cron vừa xóa bản ghi quá 30 ngày trong nền)
        drainStorageCleanupQueue(supabase, currentUserId).catch(() => {});
      } catch {
        // Bỏ qua an toàn nếu cột deleted_at / attachments chưa được migrate
      }

      const { data, error } = await (supabase as any)
        .from("tasks")
        .select("*")
        .eq("user_id", currentUserId)
        .order("created_at", { ascending: false });

      if (error) {
        if (isMissingTasksTableError(error)) {
          setUsingLocalFallback(true);
          return pruneLocal(readLocalTasks(currentUserId));
        }
        throw error;
      }

      setUsingLocalFallback(false);
      // Nếu DB chưa có cột attachments, giữ lại bản cache đính kèm cục bộ theo task.id để không mất tệp khi tải lại trang
      const localMap = new Map(readLocalTasks(currentUserId).map((t) => [t.id, t]));
      const list = ((data || []) as TaskItem[])
        .filter((t) => !isTrashTaskExpired(t.deleted_at, now))
        .map((t) => {
          const hasDbAttachmentsCol = Object.prototype.hasOwnProperty.call(t, "attachments");
          const dbAttachments = normalizeTaskAttachments((t as any).attachments);
          const fallbackAttachments = !hasDbAttachmentsCol
            ? normalizeTaskAttachments(localMap.get(t.id)?.attachments)
            : [];
          return {
            ...t,
            attachments: hasDbAttachmentsCol ? dbAttachments : fallbackAttachments,
          };
        });
      writeLocalTasks(currentUserId, list);
      return list;
    },
  });

  // 1. Tạo công việc mới
  const createTaskMutation = useMutation({
    mutationFn: async (input: CreateTaskInput): Promise<TaskItem> => {
      const cleanTitle = input.title.trim();
      if (!cleanTitle) {
        throw new Error("Vui lòng nhập tiêu đề công việc.");
      }
      const cleanHtml = sanitizeTaskHtml(input.content_html || "");
      const cleanText = extractPlainTextFromHtml(cleanHtml);
      const nowIso = new Date().toISOString();
      const dueAt = input.due_at || null;
      const reminderEnabled = Boolean(input.reminder_enabled && input.remind_at);
      const remindAt = reminderEnabled ? input.remind_at || null : null;
      const attachments = normalizeTaskAttachments(input.attachments);

      const newLocalItem: TaskItem = {
        id: generateLocalId(),
        user_id: currentUserId || "guest",
        title: cleanTitle,
        content_html: cleanHtml,
        content_text: cleanText,
        status: "in_progress",
        priority: input.priority || "medium",
        due_at: dueAt,
        remind_at: remindAt,
        reminder_enabled: reminderEnabled,
        reminder_sent_at: null,
        attachments,
        created_at: nowIso,
        completed_at: null,
        updated_at: nowIso,
      };

      if (!isSupabaseConfigured() || !currentUserId || usingLocalFallback) {
        const next = [newLocalItem, ...readLocalTasks(currentUserId)];
        writeLocalTasks(currentUserId, next);
        return newLocalItem;
      }

      const fullPayload: Record<string, any> = {
        user_id: currentUserId,
        title: cleanTitle,
        content_html: cleanHtml,
        content_text: cleanText,
        status: "in_progress",
        priority: input.priority || "medium",
        due_at: dueAt,
        remind_at: remindAt,
        reminder_enabled: reminderEnabled,
        attachments,
      };

      let { data, error } = await (supabase as any)
        .from("tasks")
        .insert(fullPayload as any)
        .select("*")
        .single();

      // Nếu DB chưa chạy migration mới (chưa có cột attachments hoặc due_at/remind_at), fallback an toàn & cảnh báo rõ
      if (error && isMissingTasksColumnError(error)) {
        const errMsg = String(error.message || "").toLowerCase();
        if (errMsg.includes("attachments")) {
          const { attachments: _att, ...withoutAttachments } = fullPayload;
          const retry = await (supabase as any)
            .from("tasks")
            .insert(withoutAttachments as any)
            .select("*")
            .single();
          data = retry.data ? { ...retry.data, attachments } : null;
          error = retry.error;
          if (!retry.error && attachments.length > 0) {
            toast({
              title: "Hãy chạy SQL 20261211_029_task_attachments.sql trên Supabase để đồng bộ tệp đa thiết bị.",
              variant: "warning",
            });
          }
        }
        if (error && isMissingTasksColumnError(error)) {
          const {
            due_at: _d,
            remind_at: _r,
            reminder_enabled: _re,
            attachments: _att,
            ...basePayload
          } = fullPayload;
          const retry = await (supabase as any)
            .from("tasks")
            .insert(basePayload as any)
            .select("*")
            .single();
          data = retry.data
            ? {
                ...retry.data,
                due_at: dueAt,
                remind_at: remindAt,
                reminder_enabled: reminderEnabled,
                attachments,
              }
            : null;
          error = retry.error;
        }
      }

      if (error) {
        if (isMissingTasksTableError(error)) {
          setUsingLocalFallback(true);
          const next = [newLocalItem, ...readLocalTasks(currentUserId)];
          writeLocalTasks(currentUserId, next);
          return newLocalItem;
        }
        throw error;
      }

      return data as TaskItem;
    },
    onSuccess: (created) => {
      queryClient.setQueryData<TaskItem[]>(queryKey, (old = []) => {
        const next = [created, ...old.filter((t) => t.id !== created.id)];
        writeLocalTasks(currentUserId, next);
        return next;
      });
      toast({
        title: created.reminder_enabled
          ? "Đã thêm công việc & đặt lịch nhắc Email"
          : "Đã thêm công việc mới",
        variant: "success",
      });
      if (created.reminder_enabled && created.remind_at && created.status === "in_progress") {
        triggerImmediateReminderCheck();
      }
    },
    onError: (err: any) => {
      toast({
        title: err?.message || "Không thể thêm công việc",
        variant: "error",
      });
    },
  });

  // 2. Cập nhật công việc (nội dung, tiêu đề, mức độ ưu tiên, trạng thái)
  const updateTaskMutation = useMutation({
    mutationFn: async (params: { id: string; input: UpdateTaskInput }): Promise<TaskItem> => {
      const { id, input } = params;
      const nowIso = new Date().toISOString();
      const patch: Record<string, any> = { updated_at: nowIso };

      if (input.title !== undefined) {
        const cleanTitle = input.title.trim();
        if (!cleanTitle) throw new Error("Tiêu đề công việc không được để trống.");
        patch.title = cleanTitle;
      }
      if (input.content_html !== undefined) {
        const cleanHtml = sanitizeTaskHtml(input.content_html);
        patch.content_html = cleanHtml;
        patch.content_text = extractPlainTextFromHtml(cleanHtml);
      }
      if (input.priority !== undefined) {
        patch.priority = input.priority;
      }
      if (input.status !== undefined) {
        patch.status = input.status;
      }
      if (input.completed_at !== undefined) {
        patch.completed_at = input.completed_at;
      }
      if (input.due_at !== undefined) {
        patch.due_at = input.due_at;
      }
      if (input.reminder_enabled !== undefined) {
        patch.reminder_enabled = Boolean(input.reminder_enabled);
      }
      if (input.remind_at !== undefined) {
        patch.remind_at = input.remind_at;
      }
      if (input.reminder_sent_at !== undefined) {
        patch.reminder_sent_at = input.reminder_sent_at;
      }
      if (input.attachments !== undefined) {
        patch.attachments = normalizeTaskAttachments(input.attachments);
      }

      const currentList = queryClient.getQueryData<TaskItem[]>(queryKey) || readLocalTasks(currentUserId);
      const existing = currentList.find((t) => t.id === id);

      // Nếu người dùng đổi giờ nhắc mới hoặc bật lại nhắc nhở -> reset reminder_sent_at về null để gửi theo lịch mới
      if (
        existing &&
        input.reminder_sent_at === undefined &&
        ((input.remind_at !== undefined && input.remind_at !== existing.remind_at) ||
          (input.reminder_enabled === true && !existing.reminder_enabled))
      ) {
        patch.reminder_sent_at = null;
      }

      if (!isSupabaseConfigured() || !currentUserId || usingLocalFallback) {
        if (!existing) throw new Error("Không tìm thấy công việc.");
        const updated: TaskItem = { ...existing, ...patch };
        const next = currentList.map((t) => (t.id === id ? updated : t));
        writeLocalTasks(currentUserId, next);
        return updated;
      }

      let { data, error } = await (supabase as any)
        .from("tasks")
        .update(patch as any)
        .eq("id", id)
        .eq("user_id", currentUserId)
        .select("*")
        .single();

      if (error && isMissingTasksColumnError(error)) {
        const errMsg = String(error.message || "").toLowerCase();
        if (errMsg.includes("attachments")) {
          const { attachments: _att, ...withoutAttachments } = patch;
          const retry = await (supabase as any)
            .from("tasks")
            .update(withoutAttachments as any)
            .eq("id", id)
            .eq("user_id", currentUserId)
            .select("*")
            .single();
          data = retry.data ? { ...retry.data, ...patch } : null;
          error = retry.error;
        }
        if (error && isMissingTasksColumnError(error)) {
          const {
            due_at: _d,
            remind_at: _r,
            reminder_enabled: _re,
            reminder_sent_at: _rs,
            attachments: _att,
            ...basePatch
          } = patch;
          const retry = await (supabase as any)
            .from("tasks")
            .update(basePatch as any)
            .eq("id", id)
            .eq("user_id", currentUserId)
            .select("*")
            .single();
          data = retry.data ? { ...retry.data, ...patch } : null;
          error = retry.error;
        }
      }

      if (error) {
        if (isMissingTasksTableError(error) && existing) {
          setUsingLocalFallback(true);
          const updated: TaskItem = { ...existing, ...patch };
          const next = currentList.map((t) => (t.id === id ? updated : t));
          writeLocalTasks(currentUserId, next);
          return updated;
        }
        throw error;
      }

      // Thu hồi dung lượng Storage cho các ảnh/file cũ đã bị người dùng gỡ bỏ khi sửa công việc
      if (existing && input.attachments !== undefined) {
        const removedFiles = findRemovedAttachments(existing.attachments, patch.attachments);
        if (removedFiles.length > 0) {
          deleteTaskAttachmentsFromStorage(supabase, removedFiles).catch(() => {});
        }
      }

      return data as TaskItem;
    },
    onSuccess: (updated) => {
      queryClient.setQueryData<TaskItem[]>(queryKey, (old = []) => {
        const next = old.map((t) => (t.id === updated.id ? updated : t));
        writeLocalTasks(currentUserId, next);
        return next;
      });
      toast({ title: "Đã lưu thay đổi công việc", variant: "success" });
      if (
        updated.reminder_enabled &&
        updated.remind_at &&
        !updated.reminder_sent_at &&
        updated.status === "in_progress"
      ) {
        triggerImmediateReminderCheck();
      }
    },
    onError: (err: any) => {
      toast({
        title: err?.message || "Không thể cập nhật công việc",
        variant: "error",
      });
    },
  });

  // 3. Bấm nút tích xanh hoàn thành / bỏ hoàn thành (Optimistic UI tức thì + lưu thời gian kết thúc)
  const toggleCompleteMutation = useMutation({
    mutationFn: async (task: TaskItem) => {
      const nextState = computeNextTaskToggleState(task);
      const nowIso = new Date().toISOString();

      const updated: TaskItem = {
        ...task,
        status: nextState.status,
        completed_at: nextState.completed_at,
        updated_at: nowIso,
      };

      if (!isSupabaseConfigured() || !currentUserId || usingLocalFallback) {
        const currentList = queryClient.getQueryData<TaskItem[]>(queryKey) || readLocalTasks(currentUserId);
        const next = currentList.map((t) => (t.id === task.id ? updated : t));
        writeLocalTasks(currentUserId, next);
        return updated;
      }

      const { data, error } = await (supabase as any)
        .from("tasks")
        .update({
          status: nextState.status,
          completed_at: nextState.completed_at,
          updated_at: nowIso,
        } as any)
        .eq("id", task.id)
        .eq("user_id", currentUserId)
        .select("*")
        .single();

      if (error) {
        if (isMissingTasksTableError(error)) {
          setUsingLocalFallback(true);
          const currentList = queryClient.getQueryData<TaskItem[]>(queryKey) || readLocalTasks(currentUserId);
          const next = currentList.map((t) => (t.id === task.id ? updated : t));
          writeLocalTasks(currentUserId, next);
          return updated;
        }
        throw error;
      }

      return data as TaskItem;
    },
    onMutate: async (task) => {
      await queryClient.cancelQueries({ queryKey });
      const prev = queryClient.getQueryData<TaskItem[]>(queryKey) || [];
      const nextState = computeNextTaskToggleState(task);
      const optimisticList = prev.map((t) =>
        t.id === task.id
          ? {
              ...t,
              status: nextState.status,
              completed_at: nextState.completed_at,
              updated_at: new Date().toISOString(),
            }
          : t
      );
      queryClient.setQueryData<TaskItem[]>(queryKey, optimisticList);
      return { prev };
    },
    onSuccess: (updated) => {
      queryClient.setQueryData<TaskItem[]>(queryKey, (old = []) => {
        const next = old.map((t) => (t.id === updated.id ? updated : t));
        writeLocalTasks(currentUserId, next);
        return next;
      });
      toast({
        title:
          updated.status === "completed"
            ? "Đã hoàn thành công việc!"
            : "Đã chuyển lại sang Đang làm",
        variant: "success",
      });
    },
    onError: (err: any, _task, context) => {
      if (context?.prev) {
        queryClient.setQueryData(queryKey, context.prev);
      }
      toast({
        title: err?.message || "Không thể đổi trạng thái công việc",
        variant: "error",
      });
    },
  });

  // 4. Xóa TẠM THỜI vào Thùng rác (lưu 30 ngày rồi tự động xóa vĩnh viễn trên DB) + Hoàn tác 5s
  const softDeleteTaskMutation = useMutation({
    mutationFn: async (task: TaskItem): Promise<TaskItem> => {
      const nowIso = new Date().toISOString();
      const trashed: TaskItem = {
        ...task,
        deleted_at: nowIso,
        updated_at: nowIso,
      };

      if (!isSupabaseConfigured() || !currentUserId || usingLocalFallback) {
        const currentList = readLocalTasks(currentUserId).map((t) =>
          t.id === task.id ? trashed : t
        );
        writeLocalTasks(currentUserId, currentList);
        return trashed;
      }

      const { data, error } = await (supabase as any)
        .from("tasks")
        .update({ deleted_at: nowIso, updated_at: nowIso } as any)
        .eq("id", task.id)
        .eq("user_id", currentUserId)
        .select("*")
        .single();

      if (error) {
        if (isMissingTasksColumnError(error)) {
          throw new Error(
            "Vui lòng chạy file SQL 20261210_028_tasks_soft_delete_trash.sql trên Supabase để bật Thùng rác 30 ngày."
          );
        }
        if (isMissingTasksTableError(error)) {
          setUsingLocalFallback(true);
          const currentList = readLocalTasks(currentUserId).map((t) =>
            t.id === task.id ? trashed : t
          );
          writeLocalTasks(currentUserId, currentList);
          return trashed;
        }
        throw error;
      }

      return data as TaskItem;
    },
    onMutate: async (task) => {
      await queryClient.cancelQueries({ queryKey });
      const prev = queryClient.getQueryData<TaskItem[]>(queryKey) || [];
      const nowIso = new Date().toISOString();
      const next = prev.map((t) =>
        t.id === task.id ? { ...t, deleted_at: nowIso, updated_at: nowIso } : t
      );
      queryClient.setQueryData<TaskItem[]>(queryKey, next);
      writeLocalTasks(currentUserId, next);
      return { prev };
    },
    onSuccess: (trashedTask) => {
      queryClient.setQueryData<TaskItem[]>(queryKey, (old = []) => {
        const next = old.map((t) => (t.id === trashedTask.id ? trashedTask : t));
        writeLocalTasks(currentUserId, next);
        return next;
      });
      toast({
        title: `Đã chuyển vào Thùng rác (tự xóa sau ${TRASH_RETENTION_DAYS} ngày)`,
        variant: "default",
      });
    },
    onError: (err: any, _task, context) => {
      if (context?.prev) {
        queryClient.setQueryData(queryKey, context.prev);
        writeLocalTasks(currentUserId, context.prev);
      }
      toast({
        title: err?.message || "Không thể chuyển công việc vào Thùng rác",
        variant: "error",
      });
    },
  });

  // 5. Khôi phục công việc từ Thùng rác về lại trạng thái trước đó
  const restoreTaskMutation = useMutation({
    mutationFn: async (task: TaskItem): Promise<TaskItem> => {
      const nowIso = new Date().toISOString();
      const restored: TaskItem = {
        ...task,
        deleted_at: null,
        updated_at: nowIso,
      };

      if (!isSupabaseConfigured() || !currentUserId || usingLocalFallback) {
        const currentList = readLocalTasks(currentUserId).map((t) =>
          t.id === task.id ? restored : t
        );
        writeLocalTasks(currentUserId, currentList);
        return restored;
      }

      const { data, error } = await (supabase as any)
        .from("tasks")
        .update({ deleted_at: null, updated_at: nowIso } as any)
        .eq("id", task.id)
        .eq("user_id", currentUserId)
        .select("*")
        .single();

      if (error) {
        if (isMissingTasksTableError(error)) {
          setUsingLocalFallback(true);
          const currentList = readLocalTasks(currentUserId).map((t) =>
            t.id === task.id ? restored : t
          );
          writeLocalTasks(currentUserId, currentList);
          return restored;
        }
        throw error;
      }

      return data as TaskItem;
    },
    onMutate: async (task) => {
      await queryClient.cancelQueries({ queryKey });
      const prev = queryClient.getQueryData<TaskItem[]>(queryKey) || [];
      const next = prev.map((t) =>
        t.id === task.id ? { ...t, deleted_at: null, updated_at: new Date().toISOString() } : t
      );
      queryClient.setQueryData<TaskItem[]>(queryKey, next);
      writeLocalTasks(currentUserId, next);
      return { prev };
    },
    onSuccess: (restored) => {
      queryClient.setQueryData<TaskItem[]>(queryKey, (old = []) => {
        const next = old.map((t) => (t.id === restored.id ? restored : t));
        writeLocalTasks(currentUserId, next);
        return next;
      });
      toast({ title: "Đã khôi phục công việc từ Thùng rác", variant: "success" });
    },
    onError: (err: any, _task, context) => {
      if (context?.prev) {
        queryClient.setQueryData(queryKey, context.prev);
        writeLocalTasks(currentUserId, context.prev);
      }
      toast({
        title: err?.message || "Không thể khôi phục công việc",
        variant: "error",
      });
    },
  });

  // 6. Xóa VĨNH VIỄN 1 công việc khỏi cơ sở dữ liệu + tự động xóa sạch toàn bộ ảnh/file trên Storage
  const permanentlyDeleteTaskMutation = useMutation({
    mutationFn: async (task: TaskItem) => {
      if (!isSupabaseConfigured() || !currentUserId || usingLocalFallback) {
        const next = readLocalTasks(currentUserId).filter((t) => t.id !== task.id);
        writeLocalTasks(currentUserId, next);
        return task;
      }

      // Đọc chắc chắn danh sách attachments mới nhất từ DB trước khi xóa dòng để không bỏ sót file nào
      let attachmentsToDelete = normalizeTaskAttachments(task.attachments);
      try {
        const { data: freshRow } = await (supabase as any)
          .from("tasks")
          .select("attachments")
          .eq("id", task.id)
          .eq("user_id", currentUserId)
          .maybeSingle();
        if (freshRow?.attachments) {
          attachmentsToDelete = normalizeTaskAttachments(freshRow.attachments);
        }
      } catch {
        // Dùng attachments từ client cache nếu cột chưa migrate
      }

      const { error } = await (supabase as any)
        .from("tasks")
        .delete()
        .eq("id", task.id)
        .eq("user_id", currentUserId);

      if (error && !isMissingTasksTableError(error)) {
        throw error;
      }
      // Thu hồi dung lượng Storage ngay lập tức sau khi DB đã xóa thành công
      if (attachmentsToDelete.length > 0) {
        await deleteTaskAttachmentsFromStorage(supabase, attachmentsToDelete);
      }
      return task;
    },
    onMutate: async (task) => {
      await queryClient.cancelQueries({ queryKey });
      const prev = queryClient.getQueryData<TaskItem[]>(queryKey) || [];
      const next = prev.filter((t) => t.id !== task.id);
      queryClient.setQueryData<TaskItem[]>(queryKey, next);
      writeLocalTasks(currentUserId, next);
      return { prev };
    },
    onSuccess: () => {
      toast({ title: "Đã xóa vĩnh viễn công việc", variant: "default" });
    },
    onError: (err: any, _task, context) => {
      if (context?.prev) {
        queryClient.setQueryData(queryKey, context.prev);
        writeLocalTasks(currentUserId, context.prev);
      }
      toast({
        title: err?.message || "Không thể xóa vĩnh viễn công việc",
        variant: "error",
      });
    },
  });

  // 7. Dọn sạch toàn bộ Thùng rác ngay lập tức + thu hồi 100% ảnh/tệp trên Storage
  const emptyTrashMutation = useMutation({
    mutationFn: async () => {
      const currentList = queryClient.getQueryData<TaskItem[]>(queryKey) || readLocalTasks(currentUserId);
      let trashedAttachments = currentList
        .filter((t) => Boolean(t.deleted_at))
        .flatMap((t) => normalizeTaskAttachments(t.attachments));

      if (!isSupabaseConfigured() || !currentUserId || usingLocalFallback) {
        const next = readLocalTasks(currentUserId).filter((t) => !t.deleted_at);
        writeLocalTasks(currentUserId, next);
        return;
      }

      // Lấy danh sách attachments mới nhất từ DB cho toàn bộ công việc trong Thùng rác
      try {
        const { data: trashedRows } = await (supabase as any)
          .from("tasks")
          .select("attachments")
          .eq("user_id", currentUserId)
          .not("deleted_at", "is", null);
        if (Array.isArray(trashedRows)) {
          trashedAttachments = trashedRows.flatMap((row: any) =>
            normalizeTaskAttachments(row?.attachments)
          );
        }
      } catch {
        // Fallback sang cache nếu cột chưa migrate
      }

      const { error } = await (supabase as any)
        .from("tasks")
        .delete()
        .eq("user_id", currentUserId)
        .not("deleted_at", "is", null);

      if (error && !isMissingTasksTableError(error) && !isMissingTasksColumnError(error)) {
        throw error;
      }
      if (trashedAttachments.length > 0) {
        await deleteTaskAttachmentsFromStorage(supabase, trashedAttachments);
      }
      await drainStorageCleanupQueue(supabase, currentUserId);
    },
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey });
      const prev = queryClient.getQueryData<TaskItem[]>(queryKey) || [];
      const next = prev.filter((t) => !t.deleted_at);
      queryClient.setQueryData<TaskItem[]>(queryKey, next);
      writeLocalTasks(currentUserId, next);
      return { prev };
    },
    onSuccess: () => {
      toast({ title: "Đã dọn sạch Thùng rác", variant: "success" });
    },
    onError: (err: any, _vars, context) => {
      if (context?.prev) {
        queryClient.setQueryData(queryKey, context.prev);
        writeLocalTasks(currentUserId, context.prev);
      }
      toast({
        title: err?.message || "Không thể dọn sạch Thùng rác",
        variant: "error",
      });
    },
  });

  const activeTasks = useMemo(() => tasks.filter((t) => !t.deleted_at), [tasks]);

  const inProgressCount = useMemo(
    () => activeTasks.filter((t) => t.status === "in_progress").length,
    [activeTasks]
  );

  const completedCount = useMemo(
    () => activeTasks.filter((t) => t.status === "completed").length,
    [activeTasks]
  );

  const trashCount = useMemo(
    () => tasks.filter((t) => Boolean(t.deleted_at)).length,
    [tasks]
  );

  // Luôn bọc arrow function chuẩn theo AI_DEBUG.md Case 04
  return {
    tasks,
    activeCount: activeTasks.length,
    inProgressCount,
    completedCount,
    trashCount,
    isLoading: !authResolved || isLoading,
    usingLocalFallback,
    createTask: (input: CreateTaskInput) => createTaskMutation.mutateAsync(input),
    isCreating: createTaskMutation.isPending,
    updateTask: (id: string, input: UpdateTaskInput) =>
      updateTaskMutation.mutateAsync({ id, input }),
    isUpdating: updateTaskMutation.isPending,
    toggleTaskComplete: (task: TaskItem) => toggleCompleteMutation.mutateAsync(task),
    deleteTask: (task: TaskItem) => softDeleteTaskMutation.mutateAsync(task),
    restoreTask: (task: TaskItem) => restoreTaskMutation.mutateAsync(task),
    permanentlyDeleteTask: (task: TaskItem) =>
      permanentlyDeleteTaskMutation.mutateAsync(task),
    emptyTrash: () => emptyTrashMutation.mutateAsync(),
  };
}
