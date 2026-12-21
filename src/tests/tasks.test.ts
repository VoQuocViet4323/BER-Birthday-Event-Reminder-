import { describe, it, expect } from "vitest";
import {
  sanitizeTaskHtml,
  extractPlainTextFromHtml,
  formatTaskDateTime,
  formatTaskDuration,
  computeNextTaskToggleState,
  filterAndSortTasks,
  computeQuickRemindAt,
  getTaskDeadlineInfo,
  isTaskReminderDue,
  toDateTimeLocalValue,
  fromDateTimeLocalValue,
  TRASH_RETENTION_DAYS,
  isTrashTaskExpired,
  getTrashRemainingDays,
} from "../lib/task-utils";
import {
  formatTaskReminderSubject,
  generateTaskReminderEmailHtml,
} from "../lib/email/template-builder";
import {
  buildSupabaseResumableEndpoints,
  compressFileWithGzipIfBeneficial,
  deleteTaskAttachmentsFromStorage,
  detectAttachmentKind,
  drainStorageCleanupQueue,
  extractClipboardMediaFiles,
  extractTaskAttachmentStoragePaths,
  findRemovedAttachments,
  formatAttachmentSize,
  getAttachmentBadgeTheme,
  getAttachmentExtension,
  getCompressionSavingsPercent,
  isBlockedExecutableFile,
  isGzipCandidateFile,
  MAX_TASK_FILE_SIZE_BYTES,
  normalizeTaskAttachments,
  sanitizeStorageFileName,
  TUS_CHUNK_SIZE_BYTES,
  uploadTaskAttachmentWithFallback,
} from "../lib/task-attachments";
import { TaskItem } from "../types/tasks";

const makeTask = (overrides: Partial<TaskItem>): TaskItem => ({
  id: "t-1",
  user_id: "u-1",
  title: "Công việc mẫu",
  content_html: "",
  content_text: "",
  status: "in_progress",
  priority: "medium",
  created_at: "2026-12-10T08:00:00.000Z",
  completed_at: null,
  updated_at: "2026-12-10T08:00:00.000Z",
  ...overrides,
});

describe("Tasks Module Utilities & Rich Text Sanitizer", () => {
  describe("sanitizeTaskHtml", () => {
    it("giữ nguyên các định dạng Word an toàn (đậm, nghiêng, gạch chân, gạch ngang, danh sách, màu sắc, cỡ chữ)", () => {
      const input =
        '<p><b>Đậm</b> <i>Nghiêng</i> <u>Gạch chân</u> <s>Gạch ngang</s> <font color="#f43f5e" size="4">Đỏ lớn</font></p><ul><li>Mục 1</li><li><span style="background-color: rgba(250, 204, 21, 0.30); color: #a855f7">Mục 2</span></li></ul>';
      const out = sanitizeTaskHtml(input);
      expect(out).toContain("<b>Đậm</b>");
      expect(out).toContain("<i>Nghiêng</i>");
      expect(out).toContain("<u>Gạch chân</u>");
      expect(out).toContain("<s>Gạch ngang</s>");
      expect(out).toContain('color="#f43f5e"');
      expect(out).toContain('size="4"');
      expect(out).toContain("<ul><li>Mục 1</li>");
      expect(out).toContain("background-color: rgba(250, 204, 21, 0.30)");
    });

    it("loại bỏ hoàn toàn thẻ nguy hiểm XSS (<script>, <iframe>, on* handlers, javascript: style)", () => {
      const malicious =
        '<b>An toàn</b><script>alert("xss")</script><iframe src="https://evil.com"></iframe><img src="x" onerror="alert(1)" /><span onclick="steal()" style="background-image: url(javascript:alert(1)); color: #10b981">Text</span>';
      const out = sanitizeTaskHtml(malicious);
      expect(out).not.toContain("<script");
      expect(out).not.toContain("alert(");
      expect(out).not.toContain("<iframe");
      expect(out).not.toContain("<img");
      expect(out).not.toContain("onerror");
      expect(out).not.toContain("onclick");
      expect(out).not.toContain("javascript:");
      expect(out).toContain("<b>An toàn</b>");
      expect(out).toContain("Text");
    });

    it("trả về chuỗi rỗng khi editor chỉ có thẻ trống như <br> hoặc <div><br></div>", () => {
      expect(sanitizeTaskHtml("<br>")).toBe("");
      expect(sanitizeTaskHtml("<div><br></div>")).toBe("");
      expect(sanitizeTaskHtml("<p>&nbsp;   </p>")).toBe("");
    });
  });

  describe("extractPlainTextFromHtml", () => {
    it("rút trích văn bản thuần sạch thẻ HTML và entity", () => {
      const html = "<p><b>Báo cáo</b> &amp; <i>kế hoạch</i></p><ul><li>Mục 1</li><li>Mục 2</li></ul>";
      expect(extractPlainTextFromHtml(html)).toBe("Báo cáo & kế hoạch Mục 1 Mục 2");
    });
  });

  describe("formatTaskDateTime & formatTaskDuration", () => {
    it("định dạng rõ ràng HH:mm • dd/MM/yyyy và xử lý chuỗi rỗng an toàn", () => {
      const formatted = formatTaskDateTime("2026-12-10T09:05:00.000Z");
      expect(formatted).toMatch(/^\d{2}:\d{2} • \d{2}\/\d{2}\/\d{4}$/);
      expect(formatTaskDateTime(null)).toBe("");
      expect(formatTaskDateTime("invalid-date")).toBe("");
    });

    it("tính đúng khoảng thời gian hoàn thành (ngay lập tức, phút, giờ, ngày)", () => {
      expect(
        formatTaskDuration("2026-12-10T08:00:00.000Z", "2026-12-10T08:00:30.000Z")
      ).toBe("Hoàn thành ngay");
      expect(
        formatTaskDuration("2026-12-10T08:00:00.000Z", "2026-12-10T08:25:00.000Z")
      ).toBe("Sau 25 phút");
      expect(
        formatTaskDuration("2026-12-10T08:00:00.000Z", "2026-12-10T10:15:00.000Z")
      ).toBe("Sau 2 giờ 15 phút");
      expect(
        formatTaskDuration("2026-12-10T08:00:00.000Z", "2026-12-12T11:00:00.000Z")
      ).toBe("Sau 2 ngày 3 giờ");
    });
  });

  describe("computeNextTaskToggleState", () => {
    it("chuyển Đang làm -> Đã hoàn thành và ghi nhận chính xác completed_at", () => {
      const fixedNow = "2026-12-10T10:30:00.000Z";
      const next = computeNextTaskToggleState({ status: "in_progress" }, fixedNow);
      expect(next.status).toBe("completed");
      expect(next.completed_at).toBe(fixedNow);
    });

    it("chuyển Đã hoàn thành -> Đang làm và xóa completed_at về null", () => {
      const next = computeNextTaskToggleState({ status: "completed" });
      expect(next.status).toBe("in_progress");
      expect(next.completed_at).toBeNull();
    });
  });

  describe("filterAndSortTasks", () => {
    const t1 = makeTask({
      id: "1",
      title: "Viết báo cáo tuần",
      content_text: "Gửi sếp trước 17h",
      status: "in_progress",
      priority: "high",
      created_at: "2026-12-10T08:00:00.000Z",
    });
    const t2 = makeTask({
      id: "2",
      title: "Mua quà sinh nhật",
      content_text: "Đặt bánh kem và hoa",
      status: "in_progress",
      priority: "low",
      created_at: "2026-12-10T09:00:00.000Z",
    });
    const t3 = makeTask({
      id: "3",
      title: "Gửi email khách hàng",
      content_text: "Xác nhận lịch họp",
      status: "completed",
      priority: "medium",
      created_at: "2026-12-09T08:00:00.000Z",
      completed_at: "2026-12-10T07:00:00.000Z",
    });
    const t4 = makeTask({
      id: "4",
      title: "Kiểm tra hóa đơn",
      content_text: "Thanh toán điện nước",
      status: "completed",
      priority: "high",
      created_at: "2026-12-08T08:00:00.000Z",
      completed_at: "2026-12-10T11:00:00.000Z",
    });
    const allTasks = [t1, t2, t3, t4];

    it("lọc đúng tab Đang làm và sắp xếp mới tạo lên đầu", () => {
      const res = filterAndSortTasks(allTasks, { tab: "in_progress" });
      expect(res.map((t) => t.id)).toEqual(["2", "1"]);
    });

    it("lọc đúng tab Đã hoàn thành và sắp xếp mới hoàn thành lên đầu", () => {
      const res = filterAndSortTasks(allTasks, { tab: "completed" });
      expect(res.map((t) => t.id)).toEqual(["4", "3"]);
    });

    it("lọc kết hợp từ khóa trong nội dung và mức ưu tiên chính xác", () => {
      const byQuery = filterAndSortTasks(allTasks, { tab: "all", query: "bánh kem" });
      expect(byQuery.map((t) => t.id)).toEqual(["2"]);

      const byPriority = filterAndSortTasks(allTasks, { tab: "all", priority: "high" });
      expect(byPriority.map((t) => t.id)).toEqual(["1", "4"]);
    });
  });

  describe("Deadline & Email Reminder Utilities", () => {
    it("computeQuickRemindAt tính đúng các mốc nhắc nhanh trước hạn hoàn thành", () => {
      const due = "2026-12-12T10:00:00.000Z";
      expect(computeQuickRemindAt(due, "15m")).toBe("2026-12-12T09:45:00.000Z");
      expect(computeQuickRemindAt(due, "1h")).toBe("2026-12-12T09:00:00.000Z");
      expect(computeQuickRemindAt(due, "3h")).toBe("2026-12-12T07:00:00.000Z");
      expect(computeQuickRemindAt(due, "1d")).toBe("2026-12-11T10:00:00.000Z");
      expect(computeQuickRemindAt(due, "at_due")).toBe("2026-12-12T10:00:00.000Z");
    });

    it("getTaskDeadlineInfo phân biệt chính xác quá hạn, sắp đến hạn (<24h), còn xa và bỏ qua việc đã xong", () => {
      const now = new Date("2026-12-10T10:00:00.000Z");

      const overdue = getTaskDeadlineInfo(
        { status: "in_progress", due_at: "2026-12-10T08:00:00.000Z" },
        now
      );
      expect(overdue?.state).toBe("overdue");
      expect(overdue?.label).toContain("Quá hạn 2 giờ");

      const dueSoon = getTaskDeadlineInfo(
        { status: "in_progress", due_at: "2026-12-10T13:30:00.000Z" },
        now
      );
      expect(dueSoon?.state).toBe("due_soon");
      expect(dueSoon?.label).toContain("Còn 3 giờ 30 phút");

      const upcoming = getTaskDeadlineInfo(
        { status: "in_progress", due_at: "2026-12-13T10:00:00.000Z" },
        now
      );
      expect(upcoming?.state).toBe("upcoming");
      expect(upcoming?.label).toContain("Còn 3 ngày");

      expect(
        getTaskDeadlineInfo({ status: "completed", due_at: "2026-12-10T08:00:00.000Z" }, now)
      ).toBeNull();
    });

    it("isTaskReminderDue kích hoạt đúng Catch-up khi đến/qua giờ nhắc và chặn gửi trùng", () => {
      const now = new Date("2026-12-10T10:00:00.000Z");

      // Đến/qua giờ nhắc + đang làm + bật nhắc + chưa gửi -> TRUE
      expect(
        isTaskReminderDue(
          {
            status: "in_progress",
            reminder_enabled: true,
            remind_at: "2026-12-10T09:55:00.000Z",
            reminder_sent_at: null,
          },
          now
        )
      ).toBe(true);

      // Chưa đến giờ nhắc -> FALSE
      expect(
        isTaskReminderDue(
          {
            status: "in_progress",
            reminder_enabled: true,
            remind_at: "2026-12-10T10:05:00.000Z",
            reminder_sent_at: null,
          },
          now
        )
      ).toBe(false);

      // Đã gửi rồi -> FALSE (chống trùng lặp)
      expect(
        isTaskReminderDue(
          {
            status: "in_progress",
            reminder_enabled: true,
            remind_at: "2026-12-10T09:00:00.000Z",
            reminder_sent_at: "2026-12-10T09:00:05.000Z",
          },
          now
        )
      ).toBe(false);

      // Công việc đã hoàn thành -> FALSE
      expect(
        isTaskReminderDue(
          {
            status: "completed",
            reminder_enabled: true,
            remind_at: "2026-12-10T09:00:00.000Z",
            reminder_sent_at: null,
          },
          now
        )
      ).toBe(false);
    });

    it("toDateTimeLocalValue & fromDateTimeLocalValue chuyển đổi 2 chiều không lệch phút", () => {
      const localStr = "2026-12-15T14:30";
      const iso = fromDateTimeLocalValue(localStr);
      expect(iso).toBeTruthy();
      expect(toDateTimeLocalValue(iso)).toBe(localStr);
    });

    it("formatTaskReminderSubject và generateTaskReminderEmailHtml sinh email nhắc việc chuẩn xác, an toàn XSS", () => {
      const items = [
        {
          id: "t-1",
          title: 'Nộp hợp đồng <script>alert(1)</script>',
          contentHtml: "<b>Đưa sang kế toán</b>",
          priority: "high" as const,
          dueAtFormatted: "17:00 • 10/12/2026",
          deadlineBadge: "Còn 2 giờ",
          isOverdue: false,
          remindAtFormatted: "15:00 • 10/12/2026",
        },
      ];
      expect(formatTaskReminderSubject(items)).toContain("[Nhắc công việc]:");
      const html = generateTaskReminderEmailHtml({
        userName: "Việt",
        tasks: items,
      });
      expect(html).not.toContain("<script>");
      expect(html).toContain("&lt;script&gt;");
      expect(html).toContain("17:00 • 10/12/2026");
      expect(html).toContain("Còn 2 giờ");
      expect(html).toContain("/tasks");
      expect(html).not.toContain("công việc đến giờ nhắc nhở");
      expect(html).not.toContain("đây là thông báo nhắc nhở tự động");
    });
  });

  describe("Soft Delete (Thùng rác 30 ngày)", () => {
    it("isTrashTaskExpired kiểm tra đúng mốc 30 ngày tự xóa vĩnh viễn", () => {
      const now = new Date("2026-12-31T10:00:00.000Z");

      // Chưa bị xóa -> FALSE
      expect(isTrashTaskExpired(null, now)).toBe(false);
      expect(isTrashTaskExpired(undefined, now)).toBe(false);

      // Xóa được 29 ngày -> vẫn còn hạn -> FALSE
      expect(isTrashTaskExpired("2026-12-02T10:00:00.000Z", now)).toBe(false);

      // Xóa đúng 30 ngày -> hết hạn -> TRUE
      expect(isTrashTaskExpired("2026-12-01T10:00:00.000Z", now)).toBe(true);

      // Xóa 35 ngày -> hết hạn -> TRUE
      expect(isTrashTaskExpired("2026-11-26T10:00:00.000Z", now)).toBe(true);
    });

    it("getTrashRemainingDays tính chính xác số ngày còn lại trong Thùng rác (0..30)", () => {
      const now = new Date("2026-12-31T10:00:00.000Z");
      expect(TRASH_RETENTION_DAYS).toBe(30);

      // Vừa xóa xong -> còn 30 ngày
      expect(getTrashRemainingDays("2026-12-31T10:00:00.000Z", now)).toBe(30);

      // Đã xóa 20 ngày -> còn 10 ngày
      expect(getTrashRemainingDays("2026-12-11T10:00:00.000Z", now)).toBe(10);

      // Đã xóa 29 ngày 12 giờ -> còn 1 ngày (ceil)
      expect(getTrashRemainingDays("2026-12-01T22:00:00.000Z", now)).toBe(1);

      // Đã quá 30 ngày -> 0 ngày
      expect(getTrashRemainingDays("2026-11-25T10:00:00.000Z", now)).toBe(0);
    });

    it("filterAndSortTasks sắp xếp chính xác theo mức độ ưu tiên từ Cao đến Thấp (priority_desc)", () => {
      const sample: TaskItem[] = [
        {
          id: "low-1",
          user_id: "u1",
          title: "Việc thấp",
          content_html: "",
          content_text: "",
          status: "in_progress",
          priority: "low",
          completed_at: null,
          created_at: "2026-12-10T10:00:00.000Z",
          updated_at: "2026-12-10T10:00:00.000Z",
        },
        {
          id: "high-1",
          user_id: "u1",
          title: "Việc cao",
          content_html: "",
          content_text: "",
          status: "in_progress",
          priority: "high",
          completed_at: null,
          created_at: "2026-12-10T08:00:00.000Z",
          updated_at: "2026-12-10T08:00:00.000Z",
        },
        {
          id: "med-1",
          user_id: "u1",
          title: "Việc trung bình",
          content_html: "",
          content_text: "",
          status: "in_progress",
          priority: "medium",
          completed_at: null,
          created_at: "2026-12-10T09:00:00.000Z",
          updated_at: "2026-12-10T09:00:00.000Z",
        },
      ];

      const sorted = filterAndSortTasks(sample, {
        tab: "in_progress",
        priority: "priority_desc",
      });
      expect(sorted.map((t) => t.id)).toEqual(["high-1", "med-1", "low-1"]);
    });

    it("filterAndSortTasks loại bỏ việc đã xóa tạm khỏi tab chính và chỉ hiện việc còn hạn ở tab Thùng rác", () => {
      const now = new Date("2026-12-31T10:00:00.000Z");
      const activeTask = makeTask({
        id: "active",
        status: "in_progress",
        deleted_at: null,
      });
      const doneTask = makeTask({
        id: "done",
        status: "completed",
        completed_at: "2026-12-30T10:00:00.000Z",
        deleted_at: null,
      });
      const trashedRecent = makeTask({
        id: "trash-recent",
        status: "in_progress",
        deleted_at: "2026-12-30T10:00:00.000Z",
      });
      const trashedOlder = makeTask({
        id: "trash-older",
        status: "completed",
        deleted_at: "2026-12-15T10:00:00.000Z",
      });
      const trashedExpired = makeTask({
        id: "trash-expired",
        status: "in_progress",
        deleted_at: "2026-11-20T10:00:00.000Z",
      });

      const list = [activeTask, doneTask, trashedRecent, trashedOlder, trashedExpired];

      expect(filterAndSortTasks(list, { tab: "in_progress", now }).map((t) => t.id)).toEqual([
        "active",
      ]);
      expect(filterAndSortTasks(list, { tab: "completed", now }).map((t) => t.id)).toEqual([
        "done",
      ]);
      expect(filterAndSortTasks(list, { tab: "all", now }).map((t) => t.id)).toEqual([
        "active",
        "done",
      ]);
      // Tab Thùng rác: mới xóa lên đầu, loại bỏ bản ghi đã quá 30 ngày
      expect(filterAndSortTasks(list, { tab: "trash", now }).map((t) => t.id)).toEqual([
        "trash-recent",
        "trash-older",
      ]);
    });

    it("isTaskReminderDue luôn trả về FALSE nếu công việc đang nằm trong Thùng rác", () => {
      const now = new Date("2026-12-31T10:00:00.000Z");
      expect(
        isTaskReminderDue(
          {
            status: "in_progress",
            reminder_enabled: true,
            remind_at: "2026-12-31T09:00:00.000Z",
            reminder_sent_at: null,
            deleted_at: "2026-12-30T10:00:00.000Z",
          },
          now
        )
      ).toBe(false);
    });
  });

  describe("Task Attachments (Tải ảnh & tệp tin đính kèm)", () => {
    it("detectAttachmentKind & getAttachmentExtension phân loại chính xác ảnh vs tài liệu", () => {
      expect(detectAttachmentKind({ name: "photo.jpg", type: "image/jpeg" })).toBe("image");
      expect(detectAttachmentKind({ name: "screenshot.WEBP" })).toBe("image");
      expect(detectAttachmentKind({ name: "hop-dong.pdf", type: "application/pdf" })).toBe("file");
      expect(detectAttachmentKind({ name: "bao-cao.docx" })).toBe("file");
      expect(getAttachmentExtension("hop-dong-starlink.pdf")).toBe("PDF");
      expect(getAttachmentExtension("README")).toBe("FILE");
    });

    it("isBlockedExecutableFile chặn các tệp thực thi nguy hiểm và cho phép tài liệu hợp lệ", () => {
      expect(isBlockedExecutableFile("virus.exe")).toBe(true);
      expect(isBlockedExecutableFile("script.bat")).toBe(true);
      expect(isBlockedExecutableFile("run.ps1")).toBe(true);
      expect(isBlockedExecutableFile("hop-dong.pdf")).toBe(false);
      expect(isBlockedExecutableFile("bang-luong.xlsx")).toBe(false);
      expect(isBlockedExecutableFile("anh-chup.png")).toBe(false);
    });

    it("formatAttachmentSize & sanitizeStorageFileName chuẩn hóa dung lượng và tên tệp tiếng Việt", () => {
      expect(formatAttachmentSize(512)).toBe("512 B");
      expect(formatAttachmentSize(2560)).toBe("2.5 KB");
      expect(formatAttachmentSize(3 * 1024 * 1024)).toBe("3.0 MB");
      expect(sanitizeStorageFileName("Hợp đồng thanh toán (Đợt 1).pdf")).toBe(
        "Hop_dong_thanh_toan_Dot_1_.pdf"
      );
      expect(getAttachmentBadgeTheme("ke-hoach.xlsx").ext).toBe("XLSX");
      expect(getAttachmentBadgeTheme("de-xuat.pdf").label).toBe("Tài liệu PDF");
    });

    it("normalizeTaskAttachments lọc bỏ URL nguy hiểm (javascript:) và giữ dữ liệu hợp lệ", () => {
      const normalized = normalizeTaskAttachments([
        {
          id: "a1",
          name: "hop-dong.pdf",
          url: "https://example.supabase.co/storage/v1/object/public/task-attachments/u1/hop-dong.pdf",
          type: "application/pdf",
          size: 102400,
          kind: "file",
        },
        {
          id: "a2",
          name: "xss.html",
          url: "javascript:alert(1)",
          type: "text/html",
          size: 50,
          kind: "file",
        },
        {
          id: "a3",
          name: "anh.png",
          url: "data:image/png;base64,iVBORw0KGgo=",
          type: "image/png",
          size: 2048,
        },
      ]);

      expect(normalized).toHaveLength(2);
      expect(normalized[0].id).toBe("a1");
      expect(normalized[1].kind).toBe("image");
    });

    it("filterAndSortTasks hỗ trợ tìm kiếm công việc theo tên tệp đính kèm", () => {
      const taskWithFile = makeTask({
        id: "with-file",
        title: "Chờ duyệt hồ sơ",
        attachments: [
          {
            id: "f1",
            name: "HopDong_STARLINK_2026.pdf",
            url: "https://example.com/file.pdf",
            type: "application/pdf",
            size: 50000,
            kind: "file",
          },
        ],
      });
      const res = filterAndSortTasks([taskWithFile], { tab: "all", query: "starlink_2026" });
      expect(res.map((t) => t.id)).toEqual(["with-file"]);
    });

    it("isGzipCandidateFile & compressFileWithGzipIfBeneficial nén tốt tệp văn bản/CSV và bỏ qua tệp đã nén sẵn", async () => {
      // Định dạng đã nén sẵn -> FALSE
      expect(isGzipCandidateFile("archive.zip", 500_000)).toBe(false);
      expect(isGzipCandidateFile("report.docx", 500_000)).toBe(false);
      expect(isGzipCandidateFile("video.mp4", 2_000_000)).toBe(false);
      // Tệp quá nhỏ (< 16KB) -> FALSE
      expect(isGzipCandidateFile("notes.txt", 4_000)).toBe(false);
      // Tệp văn bản/CSV/PDF lớn -> TRUE
      expect(isGzipCandidateFile("du-lieu.csv", 120_000)).toBe(true);
      expect(isGzipCandidateFile("hop-dong.pdf", 250_000)).toBe(true);

      // Kiểm chứng thực tế nén Gzip với tệp CSV tiếng Việt (~50KB -> < 2KB) và giải nén khớp 100% từng ký tự
      const repetitiveCsv = "STT,Họ và Tên,Trạng Thái,Ghi Chú\n".repeat(1600);
      const csvBlob = new Blob([repetitiveCsv], { type: "text/csv;charset=utf-8" });
      const result = await compressFileWithGzipIfBeneficial(csvBlob, "bao-cao.csv");
      expect(result.compressed).toBe(true);
      expect(result.blob.size).toBeLessThan(csvBlob.size * 0.2);

      // Giải nén ngược lại phải khớp tuyệt đối 100% nội dung gốc (0 mất dữ liệu)
      const restoredStream = result.blob.stream().pipeThrough(new DecompressionStream("gzip"));
      const restoredText = await new Response(restoredStream).text();
      expect(restoredText).toBe(repetitiveCsv);
    });

    it("getCompressionSavingsPercent & findRemovedAttachments tính đúng % tiết kiệm và lọc file bị gỡ khi sửa", () => {
      expect(getCompressionSavingsPercent({ size: 120_000, original_size: 1_200_000 })).toBe(90);
      expect(getCompressionSavingsPercent({ size: 98_000, original_size: 100_000 })).toBe(0);

      const prev = [
        {
          id: "a1",
          name: "giu-lai.pdf",
          url: "https://example.com/a1.pdf",
          type: "application/pdf",
          size: 1000,
          kind: "file" as const,
        },
        {
          id: "a2",
          name: "da-go.jpg",
          url: "https://example.com/a2.jpg",
          type: "image/jpeg",
          size: 2000,
          kind: "image" as const,
        },
      ];
      const removed = findRemovedAttachments(prev, [prev[0]]);
      expect(removed.map((r) => r.id)).toEqual(["a2"]);
    });

    it("extractClipboardMediaFiles trích xuất ảnh chụp màn hình, đổi tên theo thời gian và loại bỏ trùng lặp", () => {
      const fixedNow = new Date(2026, 11, 16, 7, 30, 5);
      const screenshot = new File([new Uint8Array([1, 2, 3, 4])], "image.png", {
        type: "image/png",
        lastModified: 1700000000000,
      });
      const namedPhoto = new File([new Uint8Array([5, 6, 7])], "so-thu-tien.jpg", {
        type: "image/jpeg",
        lastModified: 1700000000001,
      });
      const textFile = new File(["hello"], "note.txt", { type: "text/plain" });

      const fakeClipboard = {
        items: [
          { kind: "file", getAsFile: () => screenshot },
          { kind: "file", getAsFile: () => screenshot }, // Trùng lặp -> phải loại bỏ
          { kind: "file", getAsFile: () => namedPhoto },
          { kind: "file", getAsFile: () => textFile }, // Không phải ảnh -> bỏ qua
          { kind: "string", getAsFile: () => null },
        ],
        files: [screenshot, namedPhoto],
      } as unknown as DataTransfer;

      const extracted = extractClipboardMediaFiles(fakeClipboard, fixedNow);
      expect(extracted).toHaveLength(2);
      expect(extracted[0].name).toBe("anh-dan-20261216-073005.png");
      expect(extracted[1].name).toBe("so-thu-tien.jpg");
    });

    it("mở rộng giới hạn tệp < 50MB và chặn tệp >= 50MB rõ ràng", async () => {
      expect(MAX_TASK_FILE_SIZE_BYTES).toBe(50 * 1024 * 1024);
      // Chấp nhận tên file nén dạng .exe.zip (đuôi cuối là .zip)
      expect(isBlockedExecutableFile("KSK_VanTay_Offline.exe.zip")).toBe(false);

      // Tạo đối tượng File giả lập kích thước đúng 50MB -> phải bị chặn
      const oversizedFile = new File(["x"], "huge.zip", { type: "application/zip" });
      Object.defineProperty(oversizedFile, "size", { value: 50 * 1024 * 1024 });

      await expect(
        uploadTaskAttachmentWithFallback(null, "u-1", oversizedFile)
      ).rejects.toThrow("nhỏ hơn 50 MB");
    });

    it("extractTaskAttachmentStoragePaths, deleteTaskAttachmentsFromStorage và drainStorageCleanupQueue xóa đúng tệp trên Storage", async () => {
      const paths = extractTaskAttachmentStoragePaths([
        {
          id: "1",
          name: "a.zip",
          url: "https://demo.supabase.co/storage/v1/object/public/task-attachments/u1/file-1-a.zip",
          type: "application/zip",
          size: 1000,
          kind: "file",
          storage_path: "u1/file-1-a.zip",
        },
        {
          id: "2",
          name: "b.png",
          url: "https://demo.supabase.co/storage/v1/object/public/task-attachments/u1/img-2-b.png?t=123",
          type: "image/png",
          size: 500,
          kind: "image",
        },
        {
          id: "3",
          name: "local.png",
          url: "data:image/png;base64,abc",
          type: "image/png",
          size: 100,
          kind: "image",
        },
      ]);
      expect(paths).toEqual(["u1/file-1-a.zip", "u1/img-2-b.png"]);

      const removedBatches: string[][] = [];
      const clearedQueueIds: string[][] = [];
      const fakeSupabase = {
        storage: {
          from: () => ({
            remove: async (batch: string[]) => {
              removedBatches.push(batch);
              return { error: null };
            },
          }),
        },
        from: () => ({
          select: () => ({
            order: () => ({
              limit: () => ({
                eq: async () => ({
                  data: [
                    { id: "q1", bucket_id: "task-attachments", object_path: "u1/expired-1.zip" },
                    { id: "q2", bucket_id: "task-attachments", object_path: "u1/expired-2.png" },
                  ],
                  error: null,
                }),
              }),
            }),
          }),
          delete: () => ({
            eq: () => ({
              in: async () => ({ error: null }),
            }),
            in: async (_col: string, ids: string[]) => {
              clearedQueueIds.push(ids);
              return { error: null };
            },
          }),
        }),
      };

      const directRemoved = await deleteTaskAttachmentsFromStorage(fakeSupabase, [
        {
          id: "1",
          name: "a.zip",
          url: "https://demo.supabase.co/storage/v1/object/public/task-attachments/u1/file-1-a.zip",
          type: "application/zip",
          size: 1000,
          kind: "file",
          storage_path: "u1/file-1-a.zip",
        },
      ]);
      expect(directRemoved).toEqual(["u1/file-1-a.zip"]);

      const drainedCount = await drainStorageCleanupQueue(fakeSupabase, "u1");
      expect(drainedCount).toBe(2);
      expect(removedBatches).toEqual([
        ["u1/file-1-a.zip"],
        ["u1/expired-1.zip", "u1/expired-2.png"],
      ]);
      expect(clearedQueueIds).toEqual([["q1", "q2"]]);
    });

    it("buildSupabaseResumableEndpoints ưu tiên direct storage host (*.storage.supabase.co) và mảnh chuẩn 6MB", () => {
      expect(TUS_CHUNK_SIZE_BYTES).toBe(6 * 1024 * 1024);
      expect(buildSupabaseResumableEndpoints("https://xyzproj.supabase.co")).toEqual([
        "https://xyzproj.storage.supabase.co/storage/v1/upload/resumable",
        "https://xyzproj.supabase.co/storage/v1/upload/resumable",
      ]);
      expect(buildSupabaseResumableEndpoints("https://custom.domain.vn")).toEqual([
        "https://custom.domain.vn/storage/v1/upload/resumable",
      ]);
    });
  });
});
