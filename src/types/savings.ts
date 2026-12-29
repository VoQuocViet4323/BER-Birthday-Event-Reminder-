export interface SavingsEntry {
  id: string;
  user_id: string;
  year: number;
  month: number; // 1..12
  /** Số tiền tiết kiệm tính theo VNĐ (số nguyên dương, tránh sai số dấu phẩy động) */
  amount: number;
  note: string;
  /** Ngày gửi tiết kiệm dạng YYYY-MM-DD */
  saved_date: string;
  created_at: string;
  updated_at: string;
}

export interface CreateSavingsEntryInput {
  year: number;
  month: number;
  amount: number;
  note?: string;
  saved_date?: string;
}

export interface UpdateSavingsEntryInput {
  year?: number;
  month?: number;
  amount?: number;
  note?: string;
  saved_date?: string;
}

export interface SavingsSettings {
  user_id: string;
  lock_enabled: boolean;
  password_hash: string | null;
  password_salt: string | null;
  yearly_goal: number;
  updated_at: string;
}

export interface MonthlySavingsRow {
  month: number; // 1..12
  year: number;
  totalAmount: number;
  entryCount: number;
  notesPreview: string;
  entries: SavingsEntry[];
}

export interface YearlySavingsSummary {
  year: number;
  totalAmount: number;
  activeMonths: number;
  averagePerMonth: number; // Chia 12 tháng
  averagePerActiveMonth: number; // Chia số tháng có góp
  entryCount: number;
  bestMonth: { month: number; amount: number } | null;
  growthPercent: number | null; // % tăng/giảm so với năm liền trước (nếu có)
  months: MonthlySavingsRow[];
}
