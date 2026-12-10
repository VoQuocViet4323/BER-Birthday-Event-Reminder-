export type TaskStatus = "in_progress" | "completed";
export type TaskPriority = "low" | "medium" | "high";
export type TaskTab = "in_progress" | "completed" | "all";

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
  created_at: string;
  completed_at: string | null;
  updated_at: string;
}

export interface CreateTaskInput {
  title: string;
  content_html: string;
  priority?: TaskPriority;
}

export interface UpdateTaskInput {
  title?: string;
  content_html?: string;
  priority?: TaskPriority;
  status?: TaskStatus;
  completed_at?: string | null;
}
