import { describe, it, expect } from "vitest";
import {
  parseMoneyInput,
  formatMoneyInput,
  formatVnd,
  readMoneyInVietnamese,
  buildMonthlySavingsTable,
  buildYearlySavingsSummaries,
  generatePasswordSalt,
  getSavingsLockMode,
  hashSavingsPassword,
  verifySavingsPassword,
  buildSavingsExcelSheetsData,
} from "../lib/savings-utils";
import { SavingsEntry } from "../types/savings";

const makeEntry = (overrides: Partial<SavingsEntry>): SavingsEntry => ({
  id: "s-1",
  user_id: "u-1",
  year: 2026,
  month: 1,
  amount: 2_000_000,
  note: "",
  saved_date: "2026-01-15",
  created_at: "2026-01-15T08:00:00.000Z",
  updated_at: "2026-01-15T08:00:00.000Z",
  ...overrides,
});

describe("Savings Module (Tiền tiết kiệm) Utilities", () => {
  it("parseMoneyInput, formatMoneyInput & readMoneyInVietnamese xử lý chính xác tiền tệ VNĐ", () => {
    expect(parseMoneyInput("5.000.000")).toBe(5_000_000);
    expect(parseMoneyInput("1,250,000 đ")).toBe(1_250_000);
    expect(parseMoneyInput("")).toBe(0);
    expect(parseMoneyInput(-500)).toBe(0);

    expect(formatMoneyInput(0)).toBe("");
    expect(formatMoneyInput(2_500_000).replace(/\D/g, "")).toBe("2500000");

    expect(formatVnd(5_000_000, { masked: true })).toBe("•••••••• ₫");
    expect(formatVnd(12_500_000, { compact: true })).toBe("12.5 tr");
    expect(formatVnd(1_500_000_000, { compact: true })).toBe("1.5 tỷ");

    expect(readMoneyInVietnamese(0)).toBe("");
    expect(readMoneyInVietnamese(2_500_000)).toBe("2 triệu 500 nghìn đồng");
    expect(readMoneyInVietnamese(100_000_000)).toBe("100 triệu đồng");
  });

  it("buildMonthlySavingsTable tổng hợp đúng đủ 12 tháng và cộng dồn nhiều khoản trong cùng 1 tháng", () => {
    const entries: SavingsEntry[] = [
      makeEntry({ id: "1", year: 2026, month: 3, amount: 3_000_000, note: "Lương tháng 3" }),
      makeEntry({ id: "2", year: 2026, month: 3, amount: 1_500_000, note: "Thưởng dự án" }),
      makeEntry({ id: "3", year: 2026, month: 12, amount: 5_000_000, note: "Thưởng cuối năm" }),
      makeEntry({ id: "4", year: 2025, month: 3, amount: 9_000_000, note: "Năm khác" }),
    ];

    const table = buildMonthlySavingsTable(entries, 2026);
    expect(table).toHaveLength(12);
    expect(table[0].totalAmount).toBe(0);
    expect(table[2].month).toBe(3);
    expect(table[2].entryCount).toBe(2);
    expect(table[2].totalAmount).toBe(4_500_000);
    expect(table[2].notesPreview).toContain("Lương tháng 3");
    expect(table[2].notesPreview).toContain("Thưởng dự án");
    expect(table[11].totalAmount).toBe(5_000_000);
  });

  it("buildYearlySavingsSummaries đối chiếu nhiều năm và tính đúng % tăng trưởng so với năm trước", () => {
    const entries: SavingsEntry[] = [
      makeEntry({ id: "1", year: 2025, month: 1, amount: 10_000_000 }),
      makeEntry({ id: "2", year: 2025, month: 6, amount: 10_000_000 }), // Tổng 2025: 20tr
      makeEntry({ id: "3", year: 2026, month: 2, amount: 15_000_000 }),
      makeEntry({ id: "4", year: 2026, month: 8, amount: 15_000_000 }), // Tổng 2026: 30tr (+50%)
    ];

    const summaries = buildYearlySavingsSummaries(entries, [2026]);
    expect(summaries.map((s) => s.year)).toEqual([2026, 2025]);
    expect(summaries[0].totalAmount).toBe(30_000_000);
    expect(summaries[0].activeMonths).toBe(2);
    expect(summaries[0].averagePerMonth).toBe(2_500_000);
    expect(summaries[0].averagePerActiveMonth).toBe(15_000_000);
    expect(summaries[0].growthPercent).toBe(50);
    expect(summaries[1].totalAmount).toBe(20_000_000);
    expect(summaries[1].growthPercent).toBeNull();
  });

  it("hashSavingsPassword, verifySavingsPassword & getSavingsLockMode phân biệt chuẩn Mã PIN số vs Mật khẩu chữ", async () => {
    const pinSalt = generatePasswordSalt("pin");
    const pwdSalt = generatePasswordSalt("password");
    expect(pinSalt.startsWith("pin:")).toBe(true);
    expect(pwdSalt.startsWith("pwd:")).toBe(true);
    expect(getSavingsLockMode(pinSalt)).toBe("pin");
    expect(getSavingsLockMode(pwdSalt)).toBe("password");
    expect(getSavingsLockMode("legacy-salt-hex")).toBe("pin");

    const hash = await hashSavingsPassword("246810", pinSalt);
    expect(hash).not.toContain("246810");
    expect(await verifySavingsPassword("246810", pinSalt, hash)).toBe(true);
    expect(await verifySavingsPassword("000000", pinSalt, hash)).toBe(false);
    expect(await verifySavingsPassword("246810", "wrong-salt", hash)).toBe(false);
  });

  it("buildSavingsExcelSheetsData sinh đủ 3 sheet (12 tháng, Đối chiếu các năm, Chi tiết) khớp số tổng", () => {
    const entries: SavingsEntry[] = [
      makeEntry({ id: "1", year: 2025, month: 1, amount: 4_000_000, note: "Mở sổ 2025" }),
      makeEntry({ id: "2", year: 2026, month: 1, amount: 5_000_000, note: "Tháng 1" }),
      makeEntry({ id: "3", year: 2026, month: 5, amount: 7_000_000, note: "Tháng 5" }),
    ];

    const sheets = buildSavingsExcelSheetsData({ entries, selectedYear: 2026 });
    expect(sheets.monthlySheetName).toBe("Nam_2026");
    // 1 tiêu đề + 1 header + 12 tháng + 1 dòng tổng = 15 dòng
    expect(sheets.monthlyRows).toHaveLength(15);
    expect(sheets.monthlyRows[14][2]).toBe(12_000_000);

    // Sheet đối chiếu các năm: dòng cuối là TỔNG TÍCH LŨY = 16.000.000
    const grandTotalRow = sheets.comparisonRows[sheets.comparisonRows.length - 1];
    expect(grandTotalRow[0]).toBe("TỔNG TÍCH LŨY");
    expect(grandTotalRow[13]).toBe(16_000_000);

    // Sheet chi tiết: 2 dòng đầu tiêu đề/header + 3 giao dịch = 5 dòng
    expect(sheets.detailRows).toHaveLength(5);
  });
});
