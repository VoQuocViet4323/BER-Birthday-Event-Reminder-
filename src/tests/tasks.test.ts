import { describe, it, expect } from "vitest";
import {
  sanitizeTaskHtml,
  extractPlainTextFromHtml,
  formatTaskDateTime,
  formatTaskDuration,
  computeNextTaskToggleState,
  filterAndSortTasks,
} from "../lib/task-utils";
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
});
