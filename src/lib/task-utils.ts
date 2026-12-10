import { TaskItem, TaskPriority, TaskStatus, TaskTab } from "@/types/tasks";

/** Danh sách thẻ HTML an toàn cho bộ soạn thảo Rich Text công việc */
const ALLOWED_TAGS = new Set([
  "b",
  "strong",
  "i",
  "em",
  "u",
  "s",
  "strike",
  "del",
  "br",
  "p",
  "div",
  "span",
  "ul",
  "ol",
  "li",
  "h1",
  "h2",
  "h3",
  "blockquote",
  "mark",
  "font",
  "code",
]);

const ALLOWED_STYLE_PROPS = new Set([
  "color",
  "background-color",
  "font-size",
  "font-weight",
  "font-style",
  "text-decoration",
  "text-decoration-line",
  "text-align",
]);

const DANGEROUS_STYLE_RE = /expression\s*\(|javascript:|vbscript:|url\s*\(|@import|behavior\s*:/i;

function sanitizeInlineStyle(styleValue: string): string {
  if (!styleValue || DANGEROUS_STYLE_RE.test(styleValue)) return "";
  const safeParts: string[] = [];
  for (const decl of styleValue.split(";")) {
    const colonIdx = decl.indexOf(":");
    if (colonIdx <= 0) continue;
    const prop = decl.slice(0, colonIdx).trim().toLowerCase();
    const val = decl.slice(colonIdx + 1).trim();
    if (!prop || !val) continue;
    if (!ALLOWED_STYLE_PROPS.has(prop)) continue;
    if (DANGEROUS_STYLE_RE.test(val)) continue;
    // Chặn ký tự mở thẻ hoặc quote phá attribute
    const cleanVal = val.replace(/["<>]/g, "");
    if (cleanVal) {
      safeParts.push(`${prop}: ${cleanVal}`);
    }
  }
  return safeParts.join("; ");
}

/**
 * Làm sạch HTML rich-text an toàn chống XSS (hoạt động cả trên Browser lẫn Node/Vitest)
 * Giữ lại định dạng Word: chữ đậm, in nghiêng, gạch chân, gạch ngang, cỡ chữ, màu chữ, highlight, danh sách.
 */
export function sanitizeTaskHtml(rawHtml: string): string {
  if (!rawHtml || typeof rawHtml !== "string") return "";

  // 1. Gỡ bỏ hoàn toàn các khối thẻ nguy hiểm kèm nội dung bên trong
  let cleaned = rawHtml
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|iframe|object|embed|form|meta|link|svg|math)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<(script|style|iframe|object|embed|form|meta|link|svg|math)[^>]*\/?>/gi, "");

  // 2. Lọc từng thẻ HTML: chỉ giữ thẻ nằm trong whitelist và thuộc tính an toàn
  cleaned = cleaned.replace(/<\/?([a-zA-Z0-9-]+)([^>]*)>/g, (match, rawTag: string, rawAttrs: string) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) {
      return "";
    }

    const isClosing = match.startsWith("</");
    if (isClosing) {
      return tag === "br" ? "" : `</${tag}>`;
    }

    if (tag === "br") {
      return "<br>";
    }

    const attrs: string[] = [];

    // Giữ lại style an toàn
    const styleMatch = rawAttrs.match(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    if (styleMatch) {
      const safeStyle = sanitizeInlineStyle(styleMatch[1] ?? styleMatch[2] ?? "");
      if (safeStyle) {
        attrs.push(`style="${safeStyle}"`);
      }
    }

    // Hỗ trợ thẻ <font color="..." size="..."> mà execCommand của trình duyệt thường sinh ra
    if (tag === "font") {
      const colorMatch = rawAttrs.match(/\bcolor\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      if (colorMatch) {
        const col = (colorMatch[1] ?? colorMatch[2] ?? "").trim();
        if (/^(#[0-9a-f]{3,8}|rgb\([\d\s,.%]+\)|rgba\([\d\s,.%]+\)|[a-z]{3,20})$/i.test(col)) {
          attrs.push(`color="${col}"`);
        }
      }
      const sizeMatch = rawAttrs.match(/\bsize\s*=\s*(?:"([1-7])"|'([1-7])'|([1-7]))/i);
      if (sizeMatch) {
        const sz = sizeMatch[1] ?? sizeMatch[2] ?? sizeMatch[3];
        if (sz) attrs.push(`size="${sz}"`);
      }
    }

    return attrs.length > 0 ? `<${tag} ${attrs.join(" ")}>` : `<${tag}>`;
  });

  // Nếu chỉ còn thẻ trống (<br>, <p><br></p>, <div><br></div>) và khoảng trắng -> trả rỗng
  const plain = extractPlainTextFromHtml(cleaned);
  if (!plain) return "";

  return cleaned.trim();
}

/**
 * Rút trích văn bản thuần từ nội dung HTML để phục vụ tìm kiếm & kiểm tra rỗng
 */
export function extractPlainTextFromHtml(html: string): string {
  if (!html || typeof html !== "string") return "";
  return html
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6])[^>]*>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Định dạng mốc thời gian rõ ràng: "16:48 • 10/12/2026"
 */
export function formatTaskDateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  const hh = String(dt.getHours()).padStart(2, "0");
  const mm = String(dt.getMinutes()).padStart(2, "0");
  const dd = String(dt.getDate()).padStart(2, "0");
  const mo = String(dt.getMonth() + 1).padStart(2, "0");
  const yyyy = dt.getFullYear();
  return `${hh}:${mm} • ${dd}/${mo}/${yyyy}`;
}

/**
 * Tính khoảng thời gian từ lúc tạo đến lúc bấm hoàn thành công việc
 */
export function formatTaskDuration(
  createdAt: string | null | undefined,
  completedAt: string | null | undefined
): string {
  if (!createdAt || !completedAt) return "";
  const start = new Date(createdAt).getTime();
  const end = new Date(completedAt).getTime();
  if (Number.isNaN(start) || Number.isNaN(end)) return "";

  const diffMs = Math.max(0, end - start);
  const diffMins = Math.floor(diffMs / 60_000);

  if (diffMins < 1) return "Hoàn thành ngay";
  if (diffMins < 60) return `Sau ${diffMins} phút`;

  const hours = Math.floor(diffMins / 60);
  const remMins = diffMins % 60;
  if (hours < 24) {
    return remMins > 0 ? `Sau ${hours} giờ ${remMins} phút` : `Sau ${hours} giờ`;
  }

  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `Sau ${days} ngày ${remHours} giờ` : `Sau ${days} ngày`;
}

/**
 * Tính trạng thái kế tiếp khi bấm nút tích xanh hoàn thành / bỏ hoàn thành
 */
export function computeNextTaskToggleState(
  task: Pick<TaskItem, "status">,
  nowIso: string = new Date().toISOString()
): { status: TaskStatus; completed_at: string | null } {
  if (task.status === "completed") {
    return {
      status: "in_progress",
      completed_at: null,
    };
  }
  return {
    status: "completed",
    completed_at: nowIso,
  };
}

/**
 * Lọc và sắp xếp danh sách công việc theo Tab, từ khóa và mức độ ưu tiên
 */
export function filterAndSortTasks(
  tasks: TaskItem[],
  options: {
    tab: TaskTab;
    query?: string;
    priority?: TaskPriority | "all";
  }
): TaskItem[] {
  const cleanQuery = (options.query || "").trim().toLowerCase();
  const priorityFilter = options.priority || "all";

  const filtered = tasks.filter((item) => {
    if (options.tab === "in_progress" && item.status !== "in_progress") return false;
    if (options.tab === "completed" && item.status !== "completed") return false;
    if (priorityFilter !== "all" && item.priority !== priorityFilter) return false;
    if (cleanQuery) {
      const inTitle = item.title.toLowerCase().includes(cleanQuery);
      const inBody = (item.content_text || extractPlainTextFromHtml(item.content_html))
        .toLowerCase()
        .includes(cleanQuery);
      if (!inTitle && !inBody) return false;
    }
    return true;
  });

  return [...filtered].sort((a, b) => {
    if (options.tab === "completed") {
      const timeA = new Date(a.completed_at || a.updated_at || a.created_at).getTime();
      const timeB = new Date(b.completed_at || b.updated_at || b.created_at).getTime();
      return timeB - timeA;
    }
    if (options.tab === "all" && a.status !== b.status) {
      return a.status === "in_progress" ? -1 : 1;
    }
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  });
}

export const TASK_PRIORITY_META: Record<
  TaskPriority,
  { label: string; dotClass: string; badgeClass: string; activeClass: string }
> = {
  low: {
    label: "Thấp",
    dotClass: "bg-sky-500",
    badgeClass: "bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/20",
    activeClass: "bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/50",
  },
  medium: {
    label: "Trung bình",
    dotClass: "bg-amber-500",
    badgeClass: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
    activeClass: "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/50",
  },
  high: {
    label: "Ưu tiên cao",
    dotClass: "bg-rose-500",
    badgeClass: "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20",
    activeClass: "bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/50",
  },
};
