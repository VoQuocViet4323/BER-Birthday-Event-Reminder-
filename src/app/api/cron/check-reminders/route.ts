
function resolveEventRemindTime(rawTime: string | null | undefined, offset: number, defaultTime: string = "08:00"): string {
  if (!rawTime || typeof rawTime !== "string") return defaultTime;
  const trimmed = rawTime.trim();
  if (!trimmed.includes("|")) {
    return trimmed;
  }
  const [baseTime, mapString] = trimmed.split("|");
  if (mapString) {
    const pairs = mapString.split(",");
    for (const pair of pairs) {
      const colonIdx = pair.indexOf(":");
      if (colonIdx > 0) {
        const off = parseInt(pair.substring(0, colonIdx), 10);
        if (off === offset) {
          return pair.substring(colonIdx + 1).trim();
        }
      }
    }
  }
  return baseTime || defaultTime;
}

import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  calculateNextOccurrence,
  calculateDaysRemaining,
  calculateUpcomingAge,
} from "@/lib/date-utils";
import {
  ReminderItem,
  generateReminderEmailHtml,
  formatReminderSubject,
  TaskReminderEmailItem,
  generateTaskReminderEmailHtml,
  formatTaskReminderSubject,
} from "@/lib/email/template-builder";
import {
  formatTaskDateTime,
  getTaskDeadlineInfo,
  isTaskReminderDue,
  sanitizeTaskHtml,
} from "@/lib/task-utils";
import {
  deleteTaskAttachmentsFromStorage,
  drainStorageCleanupQueue,
  normalizeTaskAttachments,
} from "@/lib/task-attachments";
import { sendEmail } from "@/lib/email/mailer";

import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleCheckReminders(request);
}

export async function POST(request: Request) {
  return handleCheckReminders(request);
}

async function handleCheckReminders(request: Request) {
  try {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    // Lấy thời gian hiện tại theo múi giờ Việt Nam (Asia/Ho_Chi_Minh)
    const now = new Date();
    const currentTimeStr = now.toLocaleTimeString("en-GB", {
      timeZone: "Asia/Ho_Chi_Minh",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }); // Dạng "HH:mm" (ví dụ: "16:50")

    // Nếu không có phiên người dùng (được gọi từ Vercel Cron, pg_cron, GitHub Actions hoặc Cloud scheduler):
    // Tự động chuyển sang chế độ quét toàn hệ thống cho mọi người dùng
    if (!user) {
      const admin = createAdminClient();
      if (admin) {
        return await handleGlobalCronCheck(admin, currentTimeStr, now);
      }

      // Fallback: Khi SUPABASE_SERVICE_ROLE_KEY chưa được cấu hình hoặc là dummy,
      // tự động dùng RPC bảo mật cron_get_active_events_and_settings để quét toàn bộ sự kiện ngầm 24/7
      return await handleGlobalCronCheckViaRpc(supabase, currentTimeStr, now);
    }

    // 1. Lấy thông tin cấu hình người dùng
    const [settingsRes, profileRes] = await Promise.all([
      (supabase as any).from("user_settings").select("*").eq("user_id", user.id).maybeSingle(),
      (supabase as any).from("profiles").select("*").eq("id", user.id).maybeSingle(),
    ]);

    const userSetting = settingsRes.data;
    const userProfile = profileRes.data;

    // Nếu người dùng chủ động tắt thông báo qua email -> bỏ qua
    if (userSetting && userSetting.email_enabled === false) {
      return NextResponse.json({
        success: true,
        checkedAt: currentTimeStr,
        skipped: true,
        reason: "Người dùng đã tắt tính năng gửi email trong Cài đặt.",
      });
    }

    const leapDayRule = userSetting?.leap_day_rule || "feb28";
    const defaultRemindTime = userSetting?.remind_time || "08:00";
    const defaultOffsets: number[] = userSetting?.default_remind_days || [7, 3, 1, 0];

    const rawAppUrl = process.env.NEXT_PUBLIC_APP_URL;
    const appUrl =
      rawAppUrl && !rawAppUrl.includes("localhost") && !rawAppUrl.includes("127.0.0.1")
        ? rawAppUrl.replace(/\/+$/, "")
        : "https://ber-birthday-event-reminder.vercel.app";

    const targetEmail =
      userSetting?.custom_reminder_email ||
      userProfile?.email ||
      (user.email && !user.email.includes("@ber-app.com") ? user.email : null) ||
      process.env.SMTP_USER;

    const recipientName =
      userProfile?.display_name || user.user_metadata?.full_name || "Bạn";

    // 1b. Quét & gửi email nhắc nhở cho các CÔNG VIỆC đến hạn nhắc (chạy độc lập với sự kiện)
    const taskReminderResult = targetEmail
      ? await checkAndSendDueTaskReminders(
          supabase,
          user.id,
          targetEmail,
          recipientName,
          now,
          appUrl
        )
      : { sent: false, tasks: [] as { id: string; title: string }[] };

    // 2. Lấy danh sách sự kiện đang hoạt động của người dùng
    const { data: events, error: eventsError } = await (supabase as any)
      .from("events")
      .select("*")
      .eq("user_id", user.id)
      .eq("enabled", true);

    if (eventsError) throw eventsError;
    if (!events || events.length === 0) {
      return NextResponse.json({
        success: true,
        checkedAt: currentTimeStr,
        dueCount: 0,
        targetEmail,
        tasksSent: taskReminderResult.sent,
        tasks: taskReminderResult.tasks,
        message: taskReminderResult.sent
          ? `Đã gửi email nhắc ${taskReminderResult.tasks.length} công việc lúc ${currentTimeStr}.`
          : "Không có sự kiện nào đang được bật.",
      });
    }

    // 3. Tìm các sự kiện trùng khớp với ngày và giờ phút hiện tại
    const dueEvents: any[] = [];

    for (const ev of events) {
      const nextOcc = calculateNextOccurrence(ev, now, leapDayRule);
      const daysRemaining = calculateDaysRemaining(nextOcc, now);

      // Kiểm tra xem hôm nay có phải là một trong các mốc nhắc trước không
      const rawOffsets =
        Array.isArray(ev.remind_days) && ev.remind_days.length > 0
          ? ev.remind_days
          : defaultOffsets;

      const eventOffsets = (rawOffsets || []).map((d: any) => Number(d)).filter((d: number) => !isNaN(d));

      if (!eventOffsets.includes(daysRemaining)) {
        continue;
      }

      // Giờ nhắc của sự kiện (ưu tiên giờ riêng của sự kiện, fallback về giờ mặc định)
      const eventTime = resolveEventRemindTime(ev.remind_time, daysRemaining, defaultRemindTime);

      // Chuẩn hóa định dạng "HH:mm" để tránh sai lệch khi Postgres trả về "HH:mm:ss"
      const normalizeTime = (t: string | null | undefined) => {
        if (!t) return "08:00";
        const parts = t.trim().split(":");
        if (parts.length >= 2) {
          return `${parts[0].padStart(2, "0")}:${parts[1].padStart(2, "0")}`;
        }
        return t;
      };

      const normalizedEventTime = normalizeTime(eventTime);
      const normalizedCurrentTime = normalizeTime(currentTimeStr);

      // Nếu chưa đến giờ nhắc trong ngày hôm nay -> bỏ qua chờ đến đúng giờ
      if (normalizedCurrentTime < normalizedEventTime) {
        continue;
      }

      // Nếu sự kiện được tạo SAU giờ nhắc dự kiến của hôm nay:
      // Nghĩa là mốc giờ nhắc này đã trôi qua trước khi sự kiện được tạo ra.
      // Tuyệt đối không gửi bù cho mốc giờ trong quá khứ trước lúc tạo sự kiện!
      if (isCreatedAtAfterScheduledTimeToday(ev.created_at, normalizedEventTime, now)) {
        continue;
      }

      // Chuẩn hóa ngày diễn ra sự kiện dạng "YYYY-MM-DD" không phụ thuộc timezone
      const occurrenceDateStr = formatOccurrenceDate(nextOcc);
      const locked = await claimReminderLock(
        supabase,
        user.id,
        ev.id,
        daysRemaining,
        occurrenceDateStr
      );

      if (!locked) {
        // Đã gửi hoặc đang có một request song song khác chiếm quyền xử lý -> bỏ qua ngay!
        continue;
      }

      const upcomingAge = ev.event_year
        ? calculateUpcomingAge(ev.event_year, nextOcc.getFullYear())
        : null;

      dueEvents.push({
        ...ev,
        daysRemaining,
        upcomingAge,
        occurrenceDateStr,
      });
    }

    if (dueEvents.length === 0) {
      return NextResponse.json({
        success: true,
        checkedAt: currentTimeStr,
        dueCount: 0,
        targetEmail,
        tasksSent: taskReminderResult.sent,
        tasks: taskReminderResult.tasks,
        message: taskReminderResult.sent
          ? `Đã gửi email nhắc ${taskReminderResult.tasks.length} công việc lúc ${currentTimeStr}!`
          : `Đã quét lúc ${currentTimeStr}. Không có sự kiện nào đến giờ thông báo tại phút này (hoặc đã được gửi).`,
      });
    }

    // 5. Xác định email người nhận hợp lệ
    if (!targetEmail) {
      // Rollback lock nếu thiếu email nhận
      await releaseReminderLock(supabase, dueEvents);
      return NextResponse.json(
        {
          success: false,
          error: "Không tìm thấy email người nhận hợp lệ.",
        },
        { status: 400 }
      );
    }

    // 6. Tạo nội dung email đẹp mắt
    const itemsToSend: ReminderItem[] = dueEvents.map((ev) => ({
      id: ev.id,
      name: ev.name,
      eventType: ev.event_type,
      eventDateFormatted: `${ev.event_day} tháng ${ev.event_month}${ev.is_lunar ? " (Âm lịch)" : ""}`,
      daysRemaining: ev.daysRemaining,
      upcomingAge: ev.upcomingAge,
      groupName: ev.group_name || "Khác",
      isLunar: ev.is_lunar,
      note: ev.note,
      giftIdea: ev.gift_idea,
    }));

    const html = generateReminderEmailHtml({
      userName: recipientName,
      items: itemsToSend,
      appUrl,
      unsubscribeUrl: `${appUrl}/settings`,
    });

    const subject = formatReminderSubject(itemsToSend);

    // 7. Gửi email qua Gmail SMTP / Resend
    const sendResult = await sendEmail({
      to: targetEmail,
      subject,
      html,
    });

    if (!sendResult.success) {
      // Rollback: Xóa bản ghi pending để chu kỳ tiếp theo có thể gửi lại
      await releaseReminderLock(supabase, dueEvents);
      return NextResponse.json(
        { success: false, error: sendResult.error || "Gửi email thất bại" },
        { status: 500 }
      );
    }

    // 8. Chốt thành công: Cập nhật notification_logs từ 'pending' sang 'sent'
    await commitReminderSent(supabase, dueEvents);

    return NextResponse.json({
      success: true,
      sent: true,
      tasksSent: taskReminderResult.sent,
      tasks: taskReminderResult.tasks,
      checkedAt: currentTimeStr,
      targetEmail,
      eventCount: dueEvents.length,
      events: dueEvents.map((e) => ({
        id: e.id,
        name: e.name,
        remind_time: e.remind_time || defaultRemindTime,
      })),
      message: `Đã tự động gửi email thành công lúc ${currentTimeStr} tới ${targetEmail}!`,
    });
  } catch (error: any) {
    console.error("Cron minute check error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Lỗi kiểm tra nhắc nhở" },
      { status: 500 }
    );
  }
}

/**
 * Quét toàn bộ người dùng trong hệ thống khi cron được gọi từ máy chủ (Vercel Cron, Cloud Scheduler)
 * mà không có cookie hay phiên người dùng trong trình duyệt.
 */
async function handleGlobalCronCheck(admin: any, currentTimeStr: string, now: Date) {
  try {
    // 0. Dọn toàn bộ công việc quá 30 ngày trong Thùng rác của MỌI user & thu hồi 100% file Storage (kể cả khi không mở web)
    await purgeAllExpiredTrashedTasksAndDrainStorage(admin, now);

    const { data: userSettings, error: settingsErr } = await admin
      .from("user_settings")
      .select("*, profiles(*)")
      .eq("email_enabled", true);

    if (settingsErr || !userSettings || userSettings.length === 0) {
      return NextResponse.json({
        success: true,
        mode: "global-cron",
        checkedAt: currentTimeStr,
        message: "Không có người dùng nào đang bật nhận email.",
      });
    }

    let totalEmailsSent = 0;
    const processedEvents: string[] = [];

    for (const setting of userSettings) {
      const userId = setting.user_id;
      const profile = setting.profiles;
      const leapDayRule = setting.leap_day_rule || "feb28";
      const defaultRemindTime = setting.remind_time || "08:00";
      const defaultOffsets: number[] = setting.default_remind_days || [7, 3, 1, 0];

      const { data: events } = await admin
        .from("events")
        .select("*")
        .eq("user_id", userId)
        .eq("enabled", true);

      // Quét & gửi nhắc công việc cho user này trong chế độ global cron 24/7
      const globalTargetEmail =
        setting.custom_reminder_email ||
        profile?.email ||
        process.env.SMTP_USER;
      const rawGlobalAppUrl = process.env.NEXT_PUBLIC_APP_URL;
      const globalAppUrl =
        rawGlobalAppUrl && !rawGlobalAppUrl.includes("localhost") && !rawGlobalAppUrl.includes("127.0.0.1")
          ? rawGlobalAppUrl.replace(/\/+$/, "")
          : "https://ber-birthday-event-reminder.vercel.app";

      if (globalTargetEmail) {
        const taskRes = await checkAndSendDueTaskReminders(
          admin,
          userId,
          globalTargetEmail,
          profile?.display_name || "Bạn",
          now,
          globalAppUrl
        );
        if (taskRes.sent) {
          totalEmailsSent++;
        }
      }

      if (!events || events.length === 0) continue;

      const dueEvents: any[] = [];

      for (const ev of events) {
        const nextOcc = calculateNextOccurrence(ev, now, leapDayRule);
        const daysRemaining = calculateDaysRemaining(nextOcc, now);
        const rawOffsets =
          Array.isArray(ev.remind_days) && ev.remind_days.length > 0
            ? ev.remind_days
            : defaultOffsets;
        const eventOffsets = (rawOffsets || []).map((d: any) => Number(d)).filter((d: number) => !isNaN(d));

        if (!eventOffsets.includes(daysRemaining)) continue;

        const eventTime = resolveEventRemindTime(ev.remind_time, daysRemaining, defaultRemindTime);
        const normalizeTime = (t: string | null | undefined) => {
          if (!t) return "08:00";
          const parts = t.trim().split(":");
          return parts.length >= 2 ? `${parts[0].padStart(2, "0")}:${parts[1].padStart(2, "0")}` : t;
        };

        if (normalizeTime(currentTimeStr) < normalizeTime(eventTime)) continue;

        // Bỏ qua mốc giờ nhắc đã trôi qua trước khi tạo sự kiện
        if (isCreatedAtAfterScheduledTimeToday(ev.created_at, normalizeTime(eventTime), now)) {
          continue;
        }

        const occurrenceDateStr = formatOccurrenceDate(nextOcc);
        const locked = await claimReminderLock(
          admin,
          userId,
          ev.id,
          daysRemaining,
          occurrenceDateStr
        );
        if (!locked) continue;

        const upcomingAge = ev.event_year ? calculateUpcomingAge(ev.event_year, nextOcc.getFullYear()) : null;
        dueEvents.push({ ...ev, daysRemaining, upcomingAge, occurrenceDateStr });
      }

      if (dueEvents.length === 0) continue;

      const targetEmail =
        setting.custom_reminder_email ||
        profile?.email ||
        process.env.SMTP_USER;

      if (!targetEmail) {
        await releaseReminderLock(admin, dueEvents);
        continue;
      }

      const rawAppUrl = process.env.NEXT_PUBLIC_APP_URL;
      const appUrl =
        rawAppUrl && !rawAppUrl.includes("localhost")
          ? rawAppUrl.replace(/\/+$/, "")
          : "https://ber-birthday-event-reminder.vercel.app";

      const itemsToSend: ReminderItem[] = dueEvents.map((ev) => ({
        id: ev.id,
        name: ev.name,
        eventType: ev.event_type,
        eventDateFormatted: `${ev.event_day} tháng ${ev.event_month}${ev.is_lunar ? " (Âm lịch)" : ""}`,
        daysRemaining: ev.daysRemaining,
        upcomingAge: ev.upcomingAge,
        groupName: ev.group_name || "Khác",
        isLunar: ev.is_lunar,
        note: ev.note,
        giftIdea: ev.gift_idea,
      }));

      const recipientName = profile?.display_name || "Bạn";
      const html = generateReminderEmailHtml({
        userName: recipientName,
        items: itemsToSend,
        appUrl,
        unsubscribeUrl: `${appUrl}/settings`,
      });

      const subject = formatReminderSubject(itemsToSend);

      const sendResult = await sendEmail({ to: targetEmail, subject, html });

      if (sendResult.success) {
        totalEmailsSent++;
        processedEvents.push(...dueEvents.map((e) => e.name));
        await commitReminderSent(admin, dueEvents);
      } else {
        await releaseReminderLock(admin, dueEvents);
      }
    }

    return NextResponse.json({
      success: true,
      mode: "global-cron",
      checkedAt: currentTimeStr,
      totalEmailsSent,
      events: processedEvents,
      message: `Đã hoàn tất quét toàn hệ thống lúc ${currentTimeStr}. Đã gửi ${totalEmailsSent} email.`,
    });
  } catch (err: any) {
    console.error("Global cron check error:", err);
    return NextResponse.json(
      { success: false, error: err?.message || "Lỗi quét toàn hệ thống" },
      { status: 500 }
    );
  }
}

/**
 * Quét toàn bộ hệ thống bằng RPC Function (SECURITY DEFINER)
 * Hoạt động 24/7 độc lập ngay cả khi chưa có SUPABASE_SERVICE_ROLE_KEY
 */
async function handleGlobalCronCheckViaRpc(client: any, currentTimeStr: string, now: Date) {
  try {
    const { data: userPayloads, error: rpcErr } = await client.rpc(
      "cron_get_active_events_and_settings"
    );

    if (rpcErr || !userPayloads || userPayloads.length === 0) {
      return NextResponse.json({
        success: true,
        mode: "global-cron-rpc",
        checkedAt: currentTimeStr,
        totalEmailsSent: 0,
        message: userPayloads?.length === 0
          ? "Không có người dùng nào đang bật nhận email."
          : `Chưa cấu hình RPC quét ngầm: ${rpcErr?.message || "Vui lòng chạy Migration 017 trong Supabase SQL Editor"}.`,
      });
    }

    let totalEmailsSent = 0;
    const processedEvents: string[] = [];

    for (const item of userPayloads) {
      const userId = item.user_id;
      const profile = item.profile;
      const leapDayRule = item.leap_day_rule || "feb28";
      const defaultRemindTime = item.remind_time || "08:00";
      const defaultOffsets: number[] = item.default_remind_days || [7, 3, 1, 0];
      const events = item.events || [];

      if (!events || events.length === 0) continue;

      const dueEvents: any[] = [];

      for (const ev of events) {
        const nextOcc = calculateNextOccurrence(ev, now, leapDayRule);
        const daysRemaining = calculateDaysRemaining(nextOcc, now);
        const rawOffsets =
          Array.isArray(ev.remind_days) && ev.remind_days.length > 0
            ? ev.remind_days
            : defaultOffsets;
        const eventOffsets = (rawOffsets || []).map((d: any) => Number(d)).filter((d: number) => !isNaN(d));

        if (!eventOffsets.includes(daysRemaining)) continue;

        const eventTime = resolveEventRemindTime(ev.remind_time, daysRemaining, defaultRemindTime);
        const normalizeTime = (t: string | null | undefined) => {
          if (!t) return "08:00";
          const parts = t.trim().split(":");
          return parts.length >= 2 ? `${parts[0].padStart(2, "0")}:${parts[1].padStart(2, "0")}` : t;
        };

        // Nếu chưa đến giờ nhắc trong ngày hôm nay -> bỏ qua
        if (normalizeTime(currentTimeStr) < normalizeTime(eventTime)) continue;

        // Bỏ qua mốc giờ nhắc đã trôi qua trước khi tạo sự kiện
        if (isCreatedAtAfterScheduledTimeToday(ev.created_at, normalizeTime(eventTime), now)) {
          continue;
        }

        const occurrenceDateStr = formatOccurrenceDate(nextOcc);
        const locked = await claimReminderLock(client, userId, ev.id, daysRemaining, occurrenceDateStr);
        if (!locked) continue;

        const upcomingAge = ev.event_year ? calculateUpcomingAge(ev.event_year, nextOcc.getFullYear()) : null;
        dueEvents.push({ ...ev, daysRemaining, upcomingAge, occurrenceDateStr });
      }

      if (dueEvents.length === 0) continue;

      const targetEmail =
        item.custom_reminder_email ||
        profile?.email ||
        process.env.SMTP_USER;

      if (!targetEmail) {
        await releaseReminderLock(client, dueEvents);
        continue;
      }

      const rawAppUrl = process.env.NEXT_PUBLIC_APP_URL;
      const appUrl =
        rawAppUrl && !rawAppUrl.includes("localhost")
          ? rawAppUrl.replace(/\/+$/, "")
          : "https://ber-birthday-event-reminder.vercel.app";

      const itemsToSend: ReminderItem[] = dueEvents.map((ev) => ({
        id: ev.id,
        name: ev.name,
        eventType: ev.event_type,
        eventDateFormatted: `${ev.event_day} tháng ${ev.event_month}${ev.is_lunar ? " (Âm lịch)" : ""}`,
        daysRemaining: ev.daysRemaining,
        upcomingAge: ev.upcomingAge,
        groupName: ev.group_name || "Khác",
        isLunar: ev.is_lunar,
        note: ev.note,
        giftIdea: ev.gift_idea,
      }));

      const recipientName = profile?.display_name || "Bạn";
      const html = generateReminderEmailHtml({
        userName: recipientName,
        items: itemsToSend,
        appUrl,
        unsubscribeUrl: `${appUrl}/settings`,
      });

      const subject = formatReminderSubject(itemsToSend);

      const sendResult = await sendEmail({ to: targetEmail, subject, html });

      if (sendResult.success) {
        totalEmailsSent++;
        processedEvents.push(...dueEvents.map((e) => e.name));
        await commitReminderSent(client, dueEvents);
      } else {
        await releaseReminderLock(client, dueEvents);
      }
    }

    return NextResponse.json({
      success: true,
      mode: "global-cron-rpc",
      checkedAt: currentTimeStr,
      totalEmailsSent,
      events: processedEvents,
      message: `Đã hoàn tất quét tự động ngầm lúc ${currentTimeStr}. Đã gửi ${totalEmailsSent} email.`,
    });
  } catch (err: any) {
    console.error("Global cron RPC check error:", err);
    return NextResponse.json(
      { success: false, error: err?.message || "Lỗi quét tự động qua RPC" },
      { status: 500 }
    );
  }
}

/**
 * Kiểm tra xem sự kiện có được tạo SAU giờ nhắc dự kiến của ngày hôm nay (theo giờ VN) hay không.
 * Nếu sự kiện được tạo sau giờ nhắc hôm nay, tuyệt đối không gửi bù cho mốc giờ đã qua trước khi tạo!
 */
function isCreatedAtAfterScheduledTimeToday(
  createdAtStr: string | null | undefined,
  scheduledTimeStr: string, // "HH:mm"
  now: Date
): boolean {
  if (!createdAtStr) return false;

  try {
    const createdDate = new Date(createdAtStr);
    if (isNaN(createdDate.getTime())) return false;

    // Lấy ngày hiện tại theo giờ Việt Nam dạng "YYYY-MM-DD"
    const vnDateStr = now.toLocaleDateString("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
    });

    // Ngày tạo sự kiện theo giờ Việt Nam
    const createdVnDateStr = createdDate.toLocaleDateString("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
    });

    // Nếu sự kiện được tạo trước ngày hôm nay (từ hôm qua trở về trước)
    // -> Đây là sự kiện cũ, nếu bị trễ giờ thì vẫn cho phép gửi bù bình thường!
    if (createdVnDateStr < vnDateStr) {
      return false;
    }

    // Nếu sự kiện được tạo ngay trong ngày hôm nay:
    // So sánh thời gian tạo (HH:mm:ss) với giờ nhắc (HH:mm:00)
    if (createdVnDateStr === vnDateStr) {
      const createdVnTimeStr = createdDate.toLocaleTimeString("en-GB", {
        timeZone: "Asia/Ho_Chi_Minh",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      });

      const targetTimeWithSeconds = `${scheduledTimeStr.trim().substring(0, 5)}:00`;
      // Nếu lúc tạo sự kiện (ví dụ 08:15) đã muộn hơn giờ nhắc (ví dụ 07:00)
      // -> Mốc giờ này đã qua TRƯỚC KHI tạo sự kiện, không được gửi!
      return createdVnTimeStr > targetTimeWithSeconds;
    }

    return false;
  } catch {
    return false;
  }
}

/**
 * Định dạng ngày sự kiện độc lập tuyệt đối với múi giờ client/server
 * Tránh lỗi lệch 1 ngày khi dùng .toISOString() ở múi giờ GMT+7
 */
function formatOccurrenceDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Khóa độc quyền đa tầng (Triple Lock Idempotency) chống gửi trùng lặp tuyệt đối:
 * Ưu tiên gọi hàm RPC bảo mật cron_claim_reminder_lock nếu có, fallback về query trực tiếp.
 */
async function claimReminderLock(
  client: any,
  userId: string,
  eventId: string,
  remindOffset: number,
  occurrenceDateStr: string
): Promise<boolean> {
  // Thử qua RPC trước (hoạt động cho cả anon caller khi không có session)
  try {
    const { data: rpcResult, error: rpcErr } = await client.rpc("cron_claim_reminder_lock", {
      p_user_id: userId,
      p_event_id: eventId,
      p_remind_offset: remindOffset,
      p_occurrence_date: occurrenceDateStr,
    });
    if (!rpcErr && typeof rpcResult === "boolean") {
      return rpcResult;
    }
  } catch {
    // Fallback sang query bảng trực tiếp
  }

  try {
    // LỚP 1: Chống gửi lặp trong vòng 18 giờ qua (ngăn chặn tuyệt đối double email trong cùng 1 ngày)
    const eighteenHoursAgo = new Date(Date.now() - 18 * 60 * 60 * 1000).toISOString();
    const { data: recentSent } = await client
      .from("notification_logs")
      .select("id, status")
      .eq("event_id", eventId)
      .eq("remind_offset", remindOffset)
      .eq("channel", "email")
      .eq("status", "sent")
      .gte("sent_at", eighteenHoursAgo)
      .limit(1);

    if (recentSent && recentSent.length > 0) {
      return false;
    }

    // LỚP 2: Kiểm tra bản ghi cùng mốc occurrence_date
    const { data: existingLogs } = await client
      .from("notification_logs")
      .select("id, status, sent_at")
      .eq("event_id", eventId)
      .eq("remind_offset", remindOffset)
      .eq("occurrence_date", occurrenceDateStr)
      .eq("channel", "email")
      .order("sent_at", { ascending: false })
      .limit(1);

    if (existingLogs && existingLogs.length > 0) {
      const log = existingLogs[0];
      if (log.status === "sent") {
        return false;
      }
      const logTime = new Date(log.sent_at || Date.now()).getTime();
      if (Date.now() - logTime < 3 * 60 * 1000) {
        return false;
      }
      await client.from("notification_logs").delete().eq("id", log.id);
    }

    // LỚP 3: Atomic Insert với status = 'pending'
    const { error: lockErr } = await client.from("notification_logs").insert({
      user_id: userId,
      event_id: eventId,
      remind_offset: remindOffset,
      occurrence_date: occurrenceDateStr,
      channel: "email",
      status: "pending",
    });

    if (lockErr) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Xác nhận đã gửi email thành công -> chuyển 'pending' sang 'sent'
 */
async function commitReminderSent(client: any, events: any[]) {
  for (const ev of events) {
    try {
      const { error: rpcErr } = await client.rpc("cron_commit_reminder_sent", {
        p_event_id: ev.id,
        p_remind_offset: ev.daysRemaining,
        p_occurrence_date: ev.occurrenceDateStr,
      });
      if (rpcErr) {
        await client
          .from("notification_logs")
          .update({
            status: "sent",
            sent_at: new Date().toISOString(),
          })
          .eq("event_id", ev.id)
          .eq("remind_offset", ev.daysRemaining)
          .eq("occurrence_date", ev.occurrenceDateStr)
          .eq("channel", "email");
      }
    } catch {
      try {
        await client
          .from("notification_logs")
          .update({
            status: "sent",
            sent_at: new Date().toISOString(),
          })
          .eq("event_id", ev.id)
          .eq("remind_offset", ev.daysRemaining)
          .eq("occurrence_date", ev.occurrenceDateStr)
          .eq("channel", "email");
      } catch (err) {
        console.warn("Could not commit reminder log status to sent:", err);
      }
    }
  }
}

/**
 * Rollback xóa lock 'pending' nếu gửi email gặp sự cố (để lần quét tiếp theo có thể thử lại)
 */
async function releaseReminderLock(client: any, events: any[]) {
  for (const ev of events) {
    try {
      const { error: rpcErr } = await client.rpc("cron_release_reminder_lock", {
        p_event_id: ev.id,
        p_remind_offset: ev.daysRemaining,
        p_occurrence_date: ev.occurrenceDateStr,
      });
      if (rpcErr) {
        await client
          .from("notification_logs")
          .delete()
          .eq("event_id", ev.id)
          .eq("remind_offset", ev.daysRemaining)
          .eq("occurrence_date", ev.occurrenceDateStr)
          .eq("channel", "email")
          .eq("status", "pending");
      }
    } catch {
      try {
        await client
          .from("notification_logs")
          .delete()
          .eq("event_id", ev.id)
          .eq("remind_offset", ev.daysRemaining)
          .eq("occurrence_date", ev.occurrenceDateStr)
          .eq("channel", "email")
          .eq("status", "pending");
      } catch (err) {
        console.warn("Could not release pending reminder lock:", err);
      }
    }
  }
}

function formatVietnamDateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  const timePart = dt.toLocaleTimeString("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const datePart = dt.toLocaleDateString("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  return `${timePart} • ${datePart}`;
}

/**
 * Quét & gửi email nhắc nhở cho các CÔNG VIỆC chưa hoàn thành đến giờ nhắc (hỗ trợ Catch-up + Atomic Lock chống gửi trùng)
 */
async function checkAndSendDueTaskReminders(
  client: any,
  userId: string,
  targetEmail: string,
  recipientName: string,
  now: Date,
  appUrl: string
): Promise<{ sent: boolean; tasks: { id: string; title: string }[] }> {
  try {
    // Tự động dọn dẹp công việc trong Thùng rác quá 30 ngày + thu hồi dung lượng file trên Storage
    try {
      const cutoffIso = new Date(now.getTime() - 30 * 24 * 60 * 60_000).toISOString();
      const { data: expiredRows } = await (client as any)
        .from("tasks")
        .select("id, attachments")
        .eq("user_id", userId)
        .not("deleted_at", "is", null)
        .lte("deleted_at", cutoffIso);

      if (Array.isArray(expiredRows) && expiredRows.length > 0) {
        const expiredIds = expiredRows.map((row: any) => row.id).filter(Boolean);
        const { error: purgeErr } = await (client as any)
          .from("tasks")
          .delete()
          .eq("user_id", userId)
          .in("id", expiredIds);

        // Chỉ xóa tệp trên Storage sau khi đã xóa thành công bản ghi trên DB (tránh mất dữ liệu nếu DB lỗi)
        if (!purgeErr) {
          const expiredAttachments = expiredRows.flatMap((row: any) =>
            normalizeTaskAttachments(row?.attachments)
          );
          if (expiredAttachments.length > 0) {
            await deleteTaskAttachmentsFromStorage(client, expiredAttachments).catch(() => {});
          }
        }
      }
      await drainStorageCleanupQueue(client, userId).catch(() => {});
    } catch {
      // Bỏ qua nếu cột deleted_at / attachments chưa được migrate
    }

    const { data: candidates, error } = await (client as any)
      .from("tasks")
      .select("*")
      .eq("user_id", userId)
      .eq("status", "in_progress")
      .eq("reminder_enabled", true)
      .is("reminder_sent_at", null)
      .lte("remind_at", now.toISOString());

    // Bỏ qua an toàn nếu bảng tasks hoặc cột nhắc nhở chưa được migrate trên Supabase
    if (error || !candidates || candidates.length === 0) {
      return { sent: false, tasks: [] };
    }

    // isTaskReminderDue tự động lọc bỏ các công việc có deleted_at (đã xóa tạm thời)
    const dueTasks = candidates.filter((t: any) => isTaskReminderDue(t, now));
    if (dueTasks.length === 0) {
      return { sent: false, tasks: [] };
    }

    // Atomic claim: chỉ chiếm quyền gửi cho các task vẫn còn reminder_sent_at IS NULL
    const claimedTasks: any[] = [];
    const sentStamp = now.toISOString();

    for (const task of dueTasks) {
      const { data: claimed, error: claimErr } = await (client as any)
        .from("tasks")
        .update({ reminder_sent_at: sentStamp } as any)
        .eq("id", task.id)
        .eq("user_id", userId)
        .eq("status", "in_progress")
        .eq("reminder_enabled", true)
        .is("reminder_sent_at", null)
        .select("id")
        .maybeSingle();

      if (!claimErr && claimed?.id) {
        claimedTasks.push(task);
      }
    }

    if (claimedTasks.length === 0) {
      return { sent: false, tasks: [] };
    }

    const emailItems: TaskReminderEmailItem[] = claimedTasks.map((t) => {
      const deadlineInfo = getTaskDeadlineInfo(t, now);
      return {
        id: t.id,
        title: t.title,
        contentHtml: sanitizeTaskHtml(t.content_html || ""),
        contentText: t.content_text || "",
        priority: t.priority || "medium",
        dueAtFormatted: t.due_at ? formatVietnamDateTime(t.due_at) : null,
        deadlineBadge: deadlineInfo?.label || null,
        isOverdue: deadlineInfo?.state === "overdue",
        remindAtFormatted: t.remind_at ? formatVietnamDateTime(t.remind_at) : null,
      };
    });

    const subject = formatTaskReminderSubject(emailItems);
    const html = generateTaskReminderEmailHtml({
      userName: recipientName,
      tasks: emailItems,
      appUrl,
      unsubscribeUrl: `${appUrl}/settings`,
    });

    const sendResult = await sendEmail({
      to: targetEmail,
      subject,
      html,
    });

    if (!sendResult.success) {
      // Rollback reminder_sent_at về NULL để chu kỳ tiếp theo thử gửi lại
      const claimedIds = claimedTasks.map((t) => t.id);
      await (client as any)
        .from("tasks")
        .update({ reminder_sent_at: null } as any)
        .in("id", claimedIds)
        .eq("user_id", userId);
      return { sent: false, tasks: [] };
    }

    return {
      sent: true,
      tasks: claimedTasks.map((t) => ({ id: t.id, title: t.title })),
    };
  } catch (err) {
    console.warn("Task reminder check skipped:", err);
    return { sent: false, tasks: [] };
  }
}

/**
 * Dọn sạch toàn hệ thống (24/7) các công việc trong Thùng rác quá 30 ngày + thu hồi 100% ảnh/tệp trên Supabase Storage
 * và xả sạch hàng đợi storage_cleanup_queue do pg_cron / trigger PostgreSQL ghi nhận.
 */
async function purgeAllExpiredTrashedTasksAndDrainStorage(admin: any, now: Date): Promise<void> {
  try {
    const cutoffIso = new Date(now.getTime() - 30 * 24 * 60 * 60_000).toISOString();
    const { data: expiredRows } = await (admin as any)
      .from("tasks")
      .select("id, attachments")
      .not("deleted_at", "is", null)
      .lte("deleted_at", cutoffIso)
      .limit(200);

    if (Array.isArray(expiredRows) && expiredRows.length > 0) {
      const expiredIds = expiredRows.map((row: any) => row.id).filter(Boolean);
      const { error: purgeErr } = await (admin as any)
        .from("tasks")
        .delete()
        .in("id", expiredIds);

      if (!purgeErr) {
        const expiredAttachments = expiredRows.flatMap((row: any) =>
          normalizeTaskAttachments(row?.attachments)
        );
        if (expiredAttachments.length > 0) {
          await deleteTaskAttachmentsFromStorage(admin, expiredAttachments).catch(() => {});
        }
      }
    }

    await drainStorageCleanupQueue(admin, null).catch(() => {});
  } catch {
    // Bỏ qua an toàn nếu bảng/cột chưa migrate
  }
}
