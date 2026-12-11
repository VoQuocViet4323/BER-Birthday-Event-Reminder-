export type TaskStatus = "in_progress" | "completed";
export type TaskPriority = "low" | "medium" | "high";
export type TaskTab = "in_progress" | "completed" | "all" | "trash";
export type TaskAttachmentKind = "image" | "file";

export interface TaskAttachment {
  id: string;
  name: string;
  url: string;
  type: string;
  /** Dung lượng thực tế đang lưu trên Storage/DB (bytes) */
  size: number;
  /** Dung lượng gốc trước khi nén (bytes) để hiển thị mức tiết kiệm */
  original_size?: number;
  /** True nếu tệp tài liệu (kind === "file") được nén Gzip trên Storage (tự giải nén khi tải xuống) */
  compressed?: boolean;
  kind: TaskAttachmentKind;
  storage_path?: string;
  uploaded_at?: string;
}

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
  /** Danh sách hình ảnh & tệp tin đính kèm công việc */
  attachments?: TaskAttachment[];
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
  attachments?: TaskAttachment[];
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
  attachments?: TaskAttachment[];
}
