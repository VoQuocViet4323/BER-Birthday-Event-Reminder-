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
  sanitizeTaskHtml,
} from "@/lib/task-utils";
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
      if (!isSupabaseConfigured() || !currentUserId) {
        setUsingLocalFallback(true);
        return readLocalTasks(currentUserId);
      }

      const { data, error } = await (supabase as any)
        .from("tasks")
        .select("*")
        .eq("user_id", currentUserId)
        .order("created_at", { ascending: false });

      if (error) {
        if (isMissingTasksTableError(error)) {
          setUsingLocalFallback(true);
          return readLocalTasks(currentUserId);
        }
        throw error;
      }

      setUsingLocalFallback(false);
      const list = (data || []) as TaskItem[];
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

      const newLocalItem: TaskItem = {
        id: generateLocalId(),
        user_id: currentUserId || "guest",
        title: cleanTitle,
        content_html: cleanHtml,
        content_text: cleanText,
        status: "in_progress",
        priority: input.priority || "medium",
        created_at: nowIso,
        completed_at: null,
        updated_at: nowIso,
      };

      if (!isSupabaseConfigured() || !currentUserId || usingLocalFallback) {
        const next = [newLocalItem, ...readLocalTasks(currentUserId)];
        writeLocalTasks(currentUserId, next);
        return newLocalItem;
      }

      const { data, error } = await (supabase as any)
        .from("tasks")
        .insert({
          user_id: currentUserId,
          title: cleanTitle,
          content_html: cleanHtml,
          content_text: cleanText,
          status: "in_progress",
          priority: input.priority || "medium",
        } as any)
        .select("*")
        .single();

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
      toast({ title: "Đã thêm công việc mới", variant: "success" });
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

      const currentList = queryClient.getQueryData<TaskItem[]>(queryKey) || readLocalTasks(currentUserId);
      const existing = currentList.find((t) => t.id === id);

      if (!isSupabaseConfigured() || !currentUserId || usingLocalFallback) {
        if (!existing) throw new Error("Không tìm thấy công việc.");
        const updated: TaskItem = { ...existing, ...patch };
        const next = currentList.map((t) => (t.id === id ? updated : t));
        writeLocalTasks(currentUserId, next);
        return updated;
      }

      const { data, error } = await (supabase as any)
        .from("tasks")
        .update(patch as any)
        .eq("id", id)
        .eq("user_id", currentUserId)
        .select("*")
        .single();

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

      return data as TaskItem;
    },
    onSuccess: (updated) => {
      queryClient.setQueryData<TaskItem[]>(queryKey, (old = []) => {
        const next = old.map((t) => (t.id === updated.id ? updated : t));
        writeLocalTasks(currentUserId, next);
        return next;
      });
      toast({ title: "Đã lưu thay đổi công việc", variant: "success" });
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

  // 4. Xóa công việc (Optimistic + Hoàn tác 5s)
  const deleteTaskMutation = useMutation({
    mutationFn: async (task: TaskItem) => {
      if (!isSupabaseConfigured() || !currentUserId || usingLocalFallback) {
        const currentList = readLocalTasks(currentUserId).filter((t) => t.id !== task.id);
        writeLocalTasks(currentUserId, currentList);
        return task;
      }

      const { error } = await (supabase as any)
        .from("tasks")
        .delete()
        .eq("id", task.id)
        .eq("user_id", currentUserId);

      if (error && !isMissingTasksTableError(error)) {
        throw error;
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
    onSuccess: (deletedTask) => {
      toast({
        title: "Đã xóa công việc",
        variant: "default",
        duration: 5000,
        action: {
          label: "Hoàn tác",
          onClick: async () => {
            try {
              if (!isSupabaseConfigured() || !currentUserId || usingLocalFallback) {
                queryClient.setQueryData<TaskItem[]>(queryKey, (old = []) => {
                  const next = [deletedTask, ...old.filter((t) => t.id !== deletedTask.id)];
                  writeLocalTasks(currentUserId, next);
                  return next;
                });
                return;
              }
              const { data, error } = await (supabase as any)
                .from("tasks")
                .insert({
                  user_id: currentUserId,
                  title: deletedTask.title,
                  content_html: deletedTask.content_html,
                  content_text: deletedTask.content_text,
                  status: deletedTask.status,
                  priority: deletedTask.priority,
                  created_at: deletedTask.created_at,
                  completed_at: deletedTask.completed_at,
                } as any)
                .select("*")
                .single();
              if (!error && data) {
                queryClient.setQueryData<TaskItem[]>(queryKey, (old = []) => {
                  const next = [data as TaskItem, ...old.filter((t) => t.id !== (data as TaskItem).id)];
                  writeLocalTasks(currentUserId, next);
                  return next;
                });
              }
            } catch {}
          },
        },
      });
    },
    onError: (err: any, _task, context) => {
      if (context?.prev) {
        queryClient.setQueryData(queryKey, context.prev);
        writeLocalTasks(currentUserId, context.prev);
      }
      toast({
        title: err?.message || "Không thể xóa công việc",
        variant: "error",
      });
    },
  });

  const inProgressCount = useMemo(
    () => tasks.filter((t) => t.status === "in_progress").length,
    [tasks]
  );

  const completedCount = useMemo(
    () => tasks.filter((t) => t.status === "completed").length,
    [tasks]
  );

  // Luôn bọc arrow function chuẩn theo AI_DEBUG.md Case 04
  return {
    tasks,
    inProgressCount,
    completedCount,
    isLoading: !authResolved || isLoading,
    usingLocalFallback,
    createTask: (input: CreateTaskInput) => createTaskMutation.mutateAsync(input),
    isCreating: createTaskMutation.isPending,
    updateTask: (id: string, input: UpdateTaskInput) =>
      updateTaskMutation.mutateAsync({ id, input }),
    isUpdating: updateTaskMutation.isPending,
    toggleTaskComplete: (task: TaskItem) => toggleCompleteMutation.mutateAsync(task),
    deleteTask: (task: TaskItem) => deleteTaskMutation.mutateAsync(task),
  };
}
