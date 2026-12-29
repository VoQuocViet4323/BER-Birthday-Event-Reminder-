"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createClient } from "@/lib/supabase/client";
import {
  CreateSavingsEntryInput,
  SavingsEntry,
  SavingsSettings,
  UpdateSavingsEntryInput,
} from "@/types/savings";
import {
  generatePasswordSalt,
  hashSavingsPassword,
  SavingsLockMode,
  verifySavingsPassword,
} from "@/lib/savings-utils";
import { useToast } from "@/components/ui/toast";

const LOCAL_ENTRIES_PREFIX = "ber-savings-entries-v1";
const LOCAL_SETTINGS_PREFIX = "ber-savings-settings-v1";

function isSupabaseConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  return Boolean(url && !url.includes("dummy-project"));
}

function getEntriesKey(userId: string | null): string {
  return `${LOCAL_ENTRIES_PREFIX}:${userId || "guest"}`;
}

function getSettingsKey(userId: string | null): string {
  return `${LOCAL_SETTINGS_PREFIX}:${userId || "guest"}`;
}

function readLocalEntries(userId: string | null): SavingsEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(getEntriesKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalEntries(userId: string | null, items: SavingsEntry[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(getEntriesKey(userId), JSON.stringify(items));
  } catch {}
}

function defaultSettings(userId: string | null): SavingsSettings {
  return {
    user_id: userId || "guest",
    lock_enabled: false,
    password_hash: null,
    password_salt: null,
    yearly_goal: 0,
    updated_at: new Date().toISOString(),
  };
}

function readLocalSettings(userId: string | null): SavingsSettings {
  if (typeof window === "undefined") return defaultSettings(userId);
  try {
    const raw = localStorage.getItem(getSettingsKey(userId));
    if (!raw) return defaultSettings(userId);
    const parsed = JSON.parse(raw);
    return { ...defaultSettings(userId), ...parsed };
  } catch {
    return defaultSettings(userId);
  }
}

function writeLocalSettings(userId: string | null, settings: SavingsSettings): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(getSettingsKey(userId), JSON.stringify(settings));
  } catch {}
}

function isMissingSavingsTableError(err: any): boolean {
  if (!err) return false;
  const code = String(err.code || "");
  const msg = String(err.message || "").toLowerCase();
  const status = Number(err.status || 0);
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    status === 404 ||
    (msg.includes("savings") && (msg.includes("does not exist") || msg.includes("could not find")))
  );
}

function generateLocalId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `sav-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function toIsoDateOnly(year: number, month: number, explicitDate?: string): string {
  if (explicitDate && /^\d{4}-\d{2}-\d{2}$/.test(explicitDate)) {
    return explicitDate;
  }
  const now = new Date();
  const y = year;
  const m = String(month).padStart(2, "0");
  // Nếu chọn đúng tháng/năm hiện tại -> lấy ngày hôm nay; ngược lại lấy ngày 01 của tháng đó
  const day =
    now.getFullYear() === year && now.getMonth() + 1 === month
      ? String(now.getDate()).padStart(2, "0")
      : "01";
  return `${y}-${m}-${day}`;
}

export function useSavings() {
  const supabase = useMemo(() => createClient(), []);
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [currentUserEmail, setCurrentUserEmail] = useState<string | null>(null);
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
        setCurrentUserEmail(data?.session?.user?.email || null);
        setAuthResolved(true);
      })
      .catch(() => {
        if (!active) return;
        setAuthResolved(true);
      });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      setCurrentUserId(session?.user?.id || null);
      setCurrentUserEmail(session?.user?.email || null);
    });

    return () => {
      active = false;
      listener?.subscription?.unsubscribe();
    };
  }, [supabase]);

  const entriesQueryKey = useMemo(
    () => ["savings-entries", currentUserId || "guest"],
    [currentUserId]
  );
  const settingsQueryKey = useMemo(
    () => ["savings-settings", currentUserId || "guest"],
    [currentUserId]
  );

  // 1. Lấy danh sách toàn bộ khoản tiết kiệm của người dùng
  const { data: entries = [], isLoading: isEntriesLoading } = useQuery<SavingsEntry[]>({
    queryKey: entriesQueryKey,
    enabled: authResolved,
    staleTime: 30_000,
    queryFn: async () => {
      if (!isSupabaseConfigured() || !currentUserId) {
        setUsingLocalFallback(true);
        return readLocalEntries(currentUserId);
      }

      const { data, error } = await (supabase as any)
        .from("savings_entries")
        .select("*")
        .eq("user_id", currentUserId)
        .order("year", { ascending: false })
        .order("month", { ascending: false })
        .order("saved_date", { ascending: false });

      if (error) {
        if (isMissingSavingsTableError(error)) {
          setUsingLocalFallback(true);
          return readLocalEntries(currentUserId);
        }
        throw error;
      }

      setUsingLocalFallback(false);
      const normalized = ((data || []) as any[]).map((row) => ({
        ...row,
        amount: Number(row.amount) || 0,
        year: Number(row.year),
        month: Number(row.month),
        note: row.note || "",
      })) as SavingsEntry[];

      writeLocalEntries(currentUserId, normalized);
      return normalized;
    },
  });

  // 2. Lấy cấu hình bảo mật mật khẩu & mục tiêu năm
  const { data: settings = defaultSettings(currentUserId), isLoading: isSettingsLoading } =
    useQuery<SavingsSettings>({
      queryKey: settingsQueryKey,
      enabled: authResolved,
      staleTime: 30_000,
      queryFn: async () => {
        if (!isSupabaseConfigured() || !currentUserId) {
          return readLocalSettings(currentUserId);
        }

        const { data, error } = await (supabase as any)
          .from("savings_settings")
          .select("*")
          .eq("user_id", currentUserId)
          .maybeSingle();

        if (error) {
          if (isMissingSavingsTableError(error)) {
            setUsingLocalFallback(true);
            return readLocalSettings(currentUserId);
          }
          throw error;
        }

        if (!data) {
          const local = readLocalSettings(currentUserId);
          return local;
        }

        const normalized: SavingsSettings = {
          user_id: data.user_id,
          lock_enabled: Boolean(data.lock_enabled && data.password_hash && data.password_salt),
          password_hash: data.password_hash || null,
          password_salt: data.password_salt || null,
          yearly_goal: Number(data.yearly_goal) || 0,
          updated_at: data.updated_at || new Date().toISOString(),
        };
        writeLocalSettings(currentUserId, normalized);
        return normalized;
      },
    });

  // 3. Thêm khoản tiết kiệm mới
  const createEntryMutation = useMutation({
    mutationFn: async (input: CreateSavingsEntryInput): Promise<SavingsEntry> => {
      const amount = Math.floor(Number(input.amount) || 0);
      if (amount <= 0) {
        throw new Error("Vui lòng nhập số tiền tiết kiệm lớn hơn 0.");
      }
      const year = Math.floor(Number(input.year));
      const month = Math.floor(Number(input.month));
      if (year < 2000 || year > 2100 || month < 1 || month > 12) {
        throw new Error("Tháng hoặc năm không hợp lệ.");
      }

      const nowIso = new Date().toISOString();
      const savedDate = toIsoDateOnly(year, month, input.saved_date);
      const cleanNote = (input.note || "").trim();

      const localItem: SavingsEntry = {
        id: generateLocalId(),
        user_id: currentUserId || "guest",
        year,
        month,
        amount,
        note: cleanNote,
        saved_date: savedDate,
        created_at: nowIso,
        updated_at: nowIso,
      };

      if (!isSupabaseConfigured() || !currentUserId || usingLocalFallback) {
        const next = [localItem, ...readLocalEntries(currentUserId)];
        writeLocalEntries(currentUserId, next);
        return localItem;
      }

      const { data, error } = await (supabase as any)
        .from("savings_entries")
        .insert({
          user_id: currentUserId,
          year,
          month,
          amount,
          note: cleanNote,
          saved_date: savedDate,
        } as any)
        .select("*")
        .single();

      if (error) {
        if (isMissingSavingsTableError(error)) {
          setUsingLocalFallback(true);
          const next = [localItem, ...readLocalEntries(currentUserId)];
          writeLocalEntries(currentUserId, next);
          return localItem;
        }
        throw error;
      }

      return {
        ...data,
        amount: Number(data.amount) || 0,
        year: Number(data.year),
        month: Number(data.month),
        note: data.note || "",
      } as SavingsEntry;
    },
    onSuccess: (created) => {
      queryClient.setQueryData<SavingsEntry[]>(entriesQueryKey, (old = []) => {
        const next = [created, ...old.filter((item) => item.id !== created.id)];
        writeLocalEntries(currentUserId, next);
        return next;
      });
      toast({
        title: `Đã lưu khoản tiết kiệm tháng ${created.month}/${created.year}`,
        variant: "success",
      });
    },
    onError: (err: any) => {
      toast({
        title: err?.message || "Không thể lưu khoản tiết kiệm",
        variant: "error",
      });
    },
  });

  // 4. Cập nhật khoản tiết kiệm
  const updateEntryMutation = useMutation({
    mutationFn: async (params: {
      id: string;
      input: UpdateSavingsEntryInput;
    }): Promise<SavingsEntry> => {
      const { id, input } = params;
      const nowIso = new Date().toISOString();
      const patch: Record<string, any> = { updated_at: nowIso };

      if (input.amount !== undefined) {
        const amount = Math.floor(Number(input.amount) || 0);
        if (amount <= 0) throw new Error("Số tiền phải lớn hơn 0.");
        patch.amount = amount;
      }
      if (input.year !== undefined) patch.year = Math.floor(Number(input.year));
      if (input.month !== undefined) patch.month = Math.floor(Number(input.month));
      if (input.note !== undefined) patch.note = input.note.trim();
      if (input.saved_date !== undefined) patch.saved_date = input.saved_date;

      const currentList =
        queryClient.getQueryData<SavingsEntry[]>(entriesQueryKey) ||
        readLocalEntries(currentUserId);
      const existing = currentList.find((e) => e.id === id);

      if (!isSupabaseConfigured() || !currentUserId || usingLocalFallback) {
        if (!existing) throw new Error("Không tìm thấy khoản tiết kiệm.");
        const updated: SavingsEntry = { ...existing, ...patch };
        const next = currentList.map((e) => (e.id === id ? updated : e));
        writeLocalEntries(currentUserId, next);
        return updated;
      }

      const { data, error } = await (supabase as any)
        .from("savings_entries")
        .update(patch as any)
        .eq("id", id)
        .eq("user_id", currentUserId)
        .select("*")
        .single();

      if (error) {
        if (isMissingSavingsTableError(error) && existing) {
          setUsingLocalFallback(true);
          const updated: SavingsEntry = { ...existing, ...patch };
          const next = currentList.map((e) => (e.id === id ? updated : e));
          writeLocalEntries(currentUserId, next);
          return updated;
        }
        throw error;
      }

      return {
        ...data,
        amount: Number(data.amount) || 0,
        year: Number(data.year),
        month: Number(data.month),
        note: data.note || "",
      } as SavingsEntry;
    },
    onSuccess: (updated) => {
      queryClient.setQueryData<SavingsEntry[]>(entriesQueryKey, (old = []) => {
        const next = old.map((item) => (item.id === updated.id ? updated : item));
        writeLocalEntries(currentUserId, next);
        return next;
      });
      toast({ title: "Đã cập nhật khoản tiết kiệm", variant: "success" });
    },
    onError: (err: any) => {
      toast({
        title: err?.message || "Không thể cập nhật khoản tiết kiệm",
        variant: "error",
      });
    },
  });

  // 5. Xóa khoản tiết kiệm
  const deleteEntryMutation = useMutation({
    mutationFn: async (id: string): Promise<string> => {
      if (!isSupabaseConfigured() || !currentUserId || usingLocalFallback) {
        const next = readLocalEntries(currentUserId).filter((e) => e.id !== id);
        writeLocalEntries(currentUserId, next);
        return id;
      }

      const { error } = await (supabase as any)
        .from("savings_entries")
        .delete()
        .eq("id", id)
        .eq("user_id", currentUserId);

      if (error && !isMissingSavingsTableError(error)) {
        throw error;
      }
      return id;
    },
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: entriesQueryKey });
      const prev = queryClient.getQueryData<SavingsEntry[]>(entriesQueryKey) || [];
      const next = prev.filter((item) => item.id !== id);
      queryClient.setQueryData<SavingsEntry[]>(entriesQueryKey, next);
      writeLocalEntries(currentUserId, next);
      return { prev };
    },
    onSuccess: () => {
      toast({ title: "Đã xóa khoản tiết kiệm", variant: "default" });
    },
    onError: (err: any, _id, ctx) => {
      if (ctx?.prev) {
        queryClient.setQueryData(entriesQueryKey, ctx.prev);
        writeLocalEntries(currentUserId, ctx.prev);
      }
      toast({
        title: err?.message || "Không thể xóa khoản tiết kiệm",
        variant: "error",
      });
    },
  });

  // 6. Lưu cấu hình bảo mật mật khẩu & mục tiêu năm
  const saveSettingsMutation = useMutation({
    mutationFn: async (nextPartial: Partial<SavingsSettings>): Promise<SavingsSettings> => {
      const current =
        queryClient.getQueryData<SavingsSettings>(settingsQueryKey) ||
        readLocalSettings(currentUserId);
      const nextSettings: SavingsSettings = {
        ...current,
        ...nextPartial,
        user_id: currentUserId || "guest",
        updated_at: new Date().toISOString(),
      };

      writeLocalSettings(currentUserId, nextSettings);

      if (!isSupabaseConfigured() || !currentUserId || usingLocalFallback) {
        return nextSettings;
      }

      const { data, error } = await (supabase as any)
        .from("savings_settings")
        .upsert(
          {
            user_id: currentUserId,
            lock_enabled: nextSettings.lock_enabled,
            password_hash: nextSettings.password_hash,
            password_salt: nextSettings.password_salt,
            yearly_goal: nextSettings.yearly_goal,
            updated_at: nextSettings.updated_at,
          } as any,
          { onConflict: "user_id" }
        )
        .select("*")
        .single();

      if (error) {
        if (isMissingSavingsTableError(error)) {
          setUsingLocalFallback(true);
          return nextSettings;
        }
        throw error;
      }

      const saved: SavingsSettings = {
        user_id: data.user_id,
        lock_enabled: Boolean(data.lock_enabled && data.password_hash && data.password_salt),
        password_hash: data.password_hash || null,
        password_salt: data.password_salt || null,
        yearly_goal: Number(data.yearly_goal) || 0,
        updated_at: data.updated_at || nextSettings.updated_at,
      };
      writeLocalSettings(currentUserId, saved);
      return saved;
    },
    onSuccess: (saved) => {
      queryClient.setQueryData<SavingsSettings>(settingsQueryKey, saved);
    },
    onError: (err: any) => {
      toast({
        title: err?.message || "Không thể lưu cài đặt bảo mật",
        variant: "error",
      });
    },
  });

  // Các hàm tiện ích mật khẩu rõ ràng (wrap arrow function chuẩn AI_DEBUG Case 04)
  const enablePasswordLock = async (
    newPassword: string,
    mode: SavingsLockMode = "pin"
  ) => {
    const clean = newPassword.trim();
    if (mode === "pin") {
      if (!/^\d{4,12}$/.test(clean)) {
        throw new Error("Mã PIN phải gồm từ 4 đến 12 chữ số (0–9).");
      }
    } else if (clean.length < 4) {
      throw new Error("Mật khẩu phải có ít nhất 4 ký tự.");
    }
    const salt = generatePasswordSalt(mode);
    const hash = await hashSavingsPassword(clean, salt);
    await saveSettingsMutation.mutateAsync({
      lock_enabled: true,
      password_salt: salt,
      password_hash: hash,
    });
    toast({
      title:
        mode === "pin"
          ? "Đã bật khóa mã PIN cho Tiền tiết kiệm"
          : "Đã bật khóa mật khẩu cho Tiền tiết kiệm",
      variant: "success",
    });
  };

  const changePasswordLock = async (
    currentPassword: string,
    newPassword: string,
    mode: SavingsLockMode = "pin"
  ) => {
    const ok = await verifySavingsPassword(
      currentPassword.trim(),
      settings.password_salt,
      settings.password_hash
    );
    if (!ok) {
      throw new Error("Mật khẩu hiện tại không chính xác.");
    }
    const clean = newPassword.trim();
    if (mode === "pin") {
      if (!/^\d{4,12}$/.test(clean)) {
        throw new Error("Mã PIN mới phải gồm từ 4 đến 12 chữ số (0–9).");
      }
    } else if (clean.length < 4) {
      throw new Error("Mật khẩu mới phải có ít nhất 4 ký tự.");
    }
    const salt = generatePasswordSalt(mode);
    const hash = await hashSavingsPassword(clean, salt);
    await saveSettingsMutation.mutateAsync({
      lock_enabled: true,
      password_salt: salt,
      password_hash: hash,
    });
    toast({
      title:
        mode === "pin"
          ? "Đã đổi mã PIN khóa Tiền tiết kiệm"
          : "Đã đổi mật khẩu khóa Tiền tiết kiệm",
      variant: "success",
    });
  };

  const disablePasswordLock = async (currentPassword: string) => {
    const ok = await verifySavingsPassword(
      currentPassword.trim(),
      settings.password_salt,
      settings.password_hash
    );
    if (!ok) {
      throw new Error("Mật khẩu hiện tại không chính xác.");
    }
    await saveSettingsMutation.mutateAsync({
      lock_enabled: false,
      password_salt: null,
      password_hash: null,
    });
    toast({ title: "Đã tắt khóa mật khẩu Tiền tiết kiệm", variant: "default" });
  };

  const resetPasswordLockByAccount = async () => {
    await saveSettingsMutation.mutateAsync({
      lock_enabled: false,
      password_salt: null,
      password_hash: null,
    });
    toast({
      title: "Đã gỡ khóa mật khẩu. Bạn có thể đặt mật khẩu mới bất cứ lúc nào.",
      variant: "success",
    });
  };

  const updateYearlyGoal = async (goalAmount: number) => {
    await saveSettingsMutation.mutateAsync({
      yearly_goal: Math.max(0, Math.floor(goalAmount || 0)),
    });
    toast({ title: "Đã cập nhật mục tiêu tiết kiệm năm", variant: "success" });
  };

  const verifyPassword = (password: string) =>
    verifySavingsPassword(password.trim(), settings.password_salt, settings.password_hash);

  return {
    currentUserId,
    currentUserEmail,
    entries,
    settings,
    isLoading: !authResolved || isEntriesLoading || isSettingsLoading,
    usingLocalFallback,
    createEntry: (input: CreateSavingsEntryInput) => createEntryMutation.mutateAsync(input),
    isCreating: createEntryMutation.isPending,
    updateEntry: (id: string, input: UpdateSavingsEntryInput) =>
      updateEntryMutation.mutateAsync({ id, input }),
    isUpdating: updateEntryMutation.isPending,
    deleteEntry: (id: string) => deleteEntryMutation.mutateAsync(id),
    isDeleting: deleteEntryMutation.isPending,
    isSavingSettings: saveSettingsMutation.isPending,
    enablePasswordLock,
    changePasswordLock,
    disablePasswordLock,
    resetPasswordLockByAccount,
    updateYearlyGoal,
    verifyPassword,
  };
}
