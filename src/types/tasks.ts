export type TaskStatus = "in_progress" | "completed";
export type TaskPriority = "low" | "medium" | "high";
export type TaskTab = "in_progress" | "completed" | "all" | "trash";

export interface TaskItem {
  id: string;
  user_id: string;
  title: string;
  /** Nội dung Rich Text đã được làm sạch XSS (bold, italic, underline, list, màu chữ, cỡ chữ...) */
  content_html: string;
  /** Nội dung văn bản thuần dùng để tìm kiếm và kiểm tra rỗng */
  content_text: string;
  status: TaskStatus;
  priority: TaskPriority;
  /** Hạn cần hoàn thành công việc (ISO timestamp) */
  due_at?: string | null;
  /** Thời điểm hẹn gửi email nhắc nhở (ISO timestamp) */
  remind_at?: string | null;
  /** Bật/tắt gửi email nhắc nhở cho công việc này */
  reminder_enabled?: boolean;
  /** Thời điểm hệ thống đã gửi email nhắc thành công (chống gửi trùng lặp) */
  reminder_sent_at?: string | null;
  /** Thời điểm xóa tạm thời vào Thùng rác (tự động xóa vĩnh viễn sau 30 ngày) */
  deleted_at?: string | null;
  created_at: string;
  completed_at: string | null;
  updated_at: string;
}

export interface CreateTaskInput {
  title: string;
  content_html: string;
  priority?: TaskPriority;
  due_at?: string | null;
  remind_at?: string | null;
  reminder_enabled?: boolean;
}

export interface UpdateTaskInput {
  title?: string;
  content_html?: string;
  priority?: TaskPriority;
  status?: TaskStatus;
  completed_at?: string | null;
  due_at?: string | null;
  remind_at?: string | null;
  reminder_enabled?: boolean;
  reminder_sent_at?: string | null;
  deleted_at?: string | null;
}
