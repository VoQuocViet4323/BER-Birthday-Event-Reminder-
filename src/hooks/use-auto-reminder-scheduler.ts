"use client";

import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/ui/toast";

/**
 * Hook tự động quét sự kiện & công việc mỗi 30 - 60 giây để gửi email đúng giờ (từng phút).
 * Hoạt động ngầm ngay khi người dùng mở ứng dụng trên trình duyệt.
 */
export function useAutoReminderScheduler() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const lastCheckedMinuteRef = useRef<string>("");
  const isCheckingRef = useRef<boolean>(false);

  useEffect(() => {
    async function checkReminders() {
      // Tránh kiểm tra song song nếu mạng chậm
      if (isCheckingRef.current) return;

      const now = new Date();
      const currentMinute = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;

      // Nếu trong phút này đã gửi hoặc quét rồi thì bỏ qua
      if (lastCheckedMinuteRef.current === currentMinute) {
        return;
      }

      isCheckingRef.current = true;
      try {
        const res = await fetch("/api/cron/check-reminders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
        });

        if (!res.ok) {
          isCheckingRef.current = false;
          return;
        }

        const data = await res.json();
        lastCheckedMinuteRef.current = currentMinute;

        if (data.sent && data.events && data.events.length > 0) {
          console.log("🔔 [Auto Scheduler] Đã tự động gửi email thành công:", data);
          toast({
            title: `⏰ Đúng ${data.checkedAt}: Đã tự động gửi email nhắc nhở!`,
            description: `Hệ thống vừa gửi email nhắc nhở sự kiện (${data.events.map((e: any) => e.name).join(", ")}) tới hộp thư ${data.targetEmail}`,
            variant: "success",
            duration: 9000,
          });
        }

        if (data.tasksSent && Array.isArray(data.tasks) && data.tasks.length > 0) {
          queryClient.invalidateQueries({ queryKey: ["tasks"] });
          toast({
            title: `📋 Đã gửi email nhắc ${data.tasks.length} công việc!`,
            description: `Đã gửi thông báo (${data.tasks.map((t: any) => t.title).join(", ")}) tới ${data.targetEmail}`,
            variant: "success",
            duration: 9000,
          });
        }
      } catch (err) {
        // Lỗi mạng hoặc server bận, bỏ qua chờ chu kỳ tiếp theo
      } finally {
        isCheckingRef.current = false;
      }
    }

    // Quét ngay lần đầu tiên sau khi trang nạp
    const initialTimer = setTimeout(checkReminders, 1500);

    // Lắng nghe sự kiện kích hoạt thủ công khi thêm/sửa sự kiện (Debounce 400ms chống spam gọi liên tiếp)
    let manualTriggerTimer: NodeJS.Timeout | null = null;
    const handleManualTrigger = () => {
      if (manualTriggerTimer) clearTimeout(manualTriggerTimer);
      manualTriggerTimer = setTimeout(() => {
        lastCheckedMinuteRef.current = "";
        checkReminders();
      }, 400);
    };
    window.addEventListener("trigger-reminder-check", handleManualTrigger);

    // Lặp lại mỗi 30 giây để đảm bảo không bỏ lỡ khoảnh khắc chuyển phút
    const interval = setInterval(checkReminders, 30000);

    return () => {
      clearTimeout(initialTimer);
      if (manualTriggerTimer) clearTimeout(manualTriggerTimer);
      clearInterval(interval);
      window.removeEventListener("trigger-reminder-check", handleManualTrigger);
    };
  }, [toast, queryClient]);
}
