import {
  MonthlySavingsRow,
  SavingsEntry,
  YearlySavingsSummary,
} from "../types/savings";

/**
 * Chuẩn hóa chuỗi người dùng nhập thành số nguyên tiền tệ VNĐ (>= 0)
 * VD: "5.000.000" -> 5000000, "1,250,000 đ" -> 1250000
 */
export function parseMoneyInput(raw: string | number): number {
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
  }
  const digits = String(raw || "").replace(/[^0-9]/g, "");
  if (!digits) return 0;
  const parsed = Number(digits);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    return Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.floor(parsed || 0)));
  }
  return parsed;
}

/**
 * Định dạng số tiền nhập trực tiếp trong input theo chuẩn Việt Nam (dấu chấm ngăn hàng nghìn)
 * VD: 5000000 -> "5.000.000"
 */
export function formatMoneyInput(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return "";
  return Math.floor(amount).toLocaleString("vi-VN");
}

/**
 * Định dạng số tiền hiển thị kèm đơn vị VNĐ (hoặc ẩn bảo mật nếu masked = true)
 */
export function formatVnd(amount: number, options?: { masked?: boolean; compact?: boolean }): string {
  if (options?.masked) return "•••••••• ₫";
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  if (options?.compact) {
    const abs = Math.abs(safe);
    const sign = safe < 0 ? "-" : "";
    if (abs >= 1_000_000_000) {
      return `${sign}${(abs / 1_000_000_000).toFixed(2).replace(/\.?0+$/, "")} tỷ`;
    }
    if (abs >= 1_000_000) {
      return `${sign}${(abs / 1_000_000).toFixed(1).replace(/\.0$/, "")} tr`;
    }
    if (abs >= 1_000) {
      return `${sign}${Math.round(abs / 1_000)}k`;
    }
  }
  return `${safe.toLocaleString("vi-VN")} ₫`;
}

/**
 * Đọc số tiền VNĐ bằng chữ tiếng Việt dễ hiểu để chống nhập nhầm số 0
 * VD: 2500000 -> "2 triệu 500 nghìn đồng", 150000000 -> "150 triệu đồng"
 */
export function readMoneyInVietnamese(amount: number): string {
  const safe = Math.floor(Number.isFinite(amount) ? Math.max(0, amount) : 0);
  if (safe === 0) return "";

  const billion = Math.floor(safe / 1_000_000_000);
  const million = Math.floor((safe % 1_000_000_000) / 1_000_000);
  const thousand = Math.floor((safe % 1_000_000) / 1_000);
  const rem = safe % 1_000;

  const parts: string[] = [];
  if (billion > 0) parts.push(`${billion.toLocaleString("vi-VN")} tỷ`);
  if (million > 0) parts.push(`${million} triệu`);
  if (thousand > 0) parts.push(`${thousand} nghìn`);
  if (rem > 0) parts.push(`${rem}`);

  return `${parts.join(" ")} đồng`;
}

/**
 * Xây dựng bảng tổng hợp đủ 12 tháng cho 1 năm cụ thể
 */
export function buildMonthlySavingsTable(
  entries: SavingsEntry[],
  year: number
): MonthlySavingsRow[] {
  const buckets = new Map<number, SavingsEntry[]>();
  for (let m = 1; m <= 12; m += 1) {
    buckets.set(m, []);
  }

  for (const entry of entries) {
    if (entry.year !== year) continue;
    if (entry.month < 1 || entry.month > 12) continue;
    buckets.get(entry.month)?.push(entry);
  }

  const rows: MonthlySavingsRow[] = [];
  for (let m = 1; m <= 12; m += 1) {
    const monthEntries = (buckets.get(m) || []).sort((a, b) =>
      (b.saved_date || b.created_at).localeCompare(a.saved_date || a.created_at)
    );
    const totalAmount = monthEntries.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
    const notesList = monthEntries
      .map((item) => (item.note || "").trim())
      .filter(Boolean);
    const notesPreview =
      notesList.length === 0
        ? ""
        : notesList.length <= 2
          ? notesList.join(" • ")
          : `${notesList.slice(0, 2).join(" • ")} (+${notesList.length - 2})`;

    rows.push({
      month: m,
      year,
      totalAmount,
      entryCount: monthEntries.length,
      notesPreview,
      entries: monthEntries,
    });
  }

  return rows;
}

/**
 * Tổng hợp & đối chiếu theo từng năm (sắp xếp năm mới nhất lên đầu, tính tăng/giảm % so với năm liền trước)
 */
export function buildYearlySavingsSummaries(
  entries: SavingsEntry[],
  ensureYears: number[] = []
): YearlySavingsSummary[] {
  const yearSet = new Set<number>(ensureYears);
  for (const e of entries) {
    if (Number.isFinite(e.year)) yearSet.add(e.year);
  }
  const sortedAsc = Array.from(yearSet).sort((a, b) => a - b);

  const ascSummaries: YearlySavingsSummary[] = sortedAsc.map((year, idx) => {
    const months = buildMonthlySavingsTable(entries, year);
    const totalAmount = months.reduce((sum, r) => sum + r.totalAmount, 0);
    const entryCount = months.reduce((sum, r) => sum + r.entryCount, 0);
    const activeMonths = months.filter((r) => r.totalAmount > 0).length;
    const averagePerMonth = Math.round(totalAmount / 12);
    const averagePerActiveMonth = activeMonths > 0 ? Math.round(totalAmount / activeMonths) : 0;

    let bestMonth: { month: number; amount: number } | null = null;
    for (const row of months) {
      if (row.totalAmount > 0 && (!bestMonth || row.totalAmount > bestMonth.amount)) {
        bestMonth = { month: row.month, amount: row.totalAmount };
      }
    }

    // So sánh với năm liền trước (year - 1) nếu năm trước có dữ liệu > 0
    let growthPercent: number | null = null;
    if (idx > 0) {
      const prevYear = sortedAsc[idx - 1];
      if (prevYear === year - 1) {
        const prevTotal = months.length > 0
          ? entries
              .filter((e) => e.year === prevYear)
              .reduce((s, e) => s + (Number(e.amount) || 0), 0)
          : 0;
        if (prevTotal > 0) {
          growthPercent = Math.round(((totalAmount - prevTotal) / prevTotal) * 100);
        }
      }
    }

    return {
      year,
      totalAmount,
      activeMonths,
      averagePerMonth,
      averagePerActiveMonth,
      entryCount,
      bestMonth,
      growthPercent,
      months,
    };
  });

  return ascSummaries.reverse();
}

export type SavingsLockMode = "pin" | "password";

/**
 * Xác định chế độ khóa hiện tại từ salt (không cần thêm cột SQL mới):
 * - "pwd:..." -> Mật khẩu chữ & số đầy đủ
 * - "pin:..." hoặc salt cũ -> Chế độ mã PIN số (có nút chuyển bàn phím chữ dự phòng nếu cần)
 */
export function getSavingsLockMode(salt?: string | null): SavingsLockMode {
  if (typeof salt === "string" && salt.startsWith("pwd:")) {
    return "password";
  }
  return "pin";
}

/**
 * Tạo chuỗi salt ngẫu nhiên có gắn tiền tố chế độ khóa ("pin:" hoặc "pwd:")
 */
export function generatePasswordSalt(mode: SavingsLockMode = "pin"): string {
  const prefix = mode === "password" ? "pwd:" : "pin:";
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    const hex = Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    return `${prefix}${hex}`;
  }
  return `${prefix}${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * Băm mật khẩu khóa module bằng SHA-256 kèm salt (Web Crypto API)
 * Không bao giờ lưu mật khẩu dạng văn bản thuần vào Database hay localStorage
 */
export async function hashSavingsPassword(password: string, salt: string): Promise<string> {
  const payload = `${salt}:${password}`;
  if (typeof crypto !== "undefined" && crypto.subtle && typeof TextEncoder !== "undefined") {
    const data = new TextEncoder().encode(payload);
    const hashBuf = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  // Fallback deterministic hash cho môi trường không có Web Crypto subtle
  let h1 = 0xdeadbeef ^ payload.length;
  let h2 = 0x41c6ce57 ^ payload.length;
  for (let i = 0; i < payload.length; i += 1) {
    const ch = payload.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, "0")}${(h1 >>> 0).toString(16).padStart(8, "0")}`;
}

/**
 * Kiểm tra mật khẩu nhập vào có khớp hash đã lưu hay không
 */
export async function verifySavingsPassword(
  password: string,
  salt: string | null | undefined,
  expectedHash: string | null | undefined
): Promise<boolean> {
  if (!password || !salt || !expectedHash) return false;
  const computed = await hashSavingsPassword(password, salt);
  return computed === expectedHash;
}

/**
 * Xây dựng dữ liệu 3 sheet chuẩn để xuất ra Excel (.xlsx):
 * - Sheet 1: Tổng hợp 12 tháng của năm đang chọn
 * - Sheet 2: Đối chiếu tổng tiền tiết kiệm từng năm (có ma trận 12 tháng x các năm)
 * - Sheet 3: Nhật ký chi tiết từng khoản đã nhập
 */
export function buildSavingsExcelSheetsData(params: {
  entries: SavingsEntry[];
  selectedYear: number;
}) {
  const { entries, selectedYear } = params;
  const yearlySummaries = buildYearlySavingsSummaries(entries, [selectedYear]);
  const selectedSummary =
    yearlySummaries.find((s) => s.year === selectedYear) ||
    buildYearlySavingsSummaries([], [selectedYear])[0];

  // Sheet 1: Tổng hợp 12 tháng năm đang chọn
  const monthlyRows: (string | number)[][] = [
    [`BẢNG TỔNG HỢP TIỀN TIẾT KIỆM NĂM ${selectedYear}`],
    ["Tháng", "Số lần góp", "Tổng tiền tiết kiệm (VNĐ)", "Tỷ trọng (%)", "Ghi chú"],
  ];

  for (const row of selectedSummary.months) {
    const ratio =
      selectedSummary.totalAmount > 0
        ? Number(((row.totalAmount / selectedSummary.totalAmount) * 100).toFixed(1))
        : 0;
    monthlyRows.push([
      `Tháng ${row.month}/${selectedYear}`,
      row.entryCount,
      row.totalAmount,
      ratio,
      row.notesPreview,
    ]);
  }
  monthlyRows.push([
    `TỔNG CỘNG NĂM ${selectedYear}`,
    selectedSummary.entryCount,
    selectedSummary.totalAmount,
    selectedSummary.totalAmount > 0 ? 100 : 0,
    `Trung bình ${formatVnd(selectedSummary.averagePerMonth)}/tháng`,
  ]);

  // Sheet 2: Ma trận đối chiếu theo từng năm (Năm x 12 Tháng + Tổng cả năm)
  const comparisonRows: (string | number)[][] = [
    ["BẢNG ĐỐI CHIẾU TIỀN TIẾT KIỆM THEO TỪNG NĂM"],
    [
      "Năm",
      "Tháng 1",
      "Tháng 2",
      "Tháng 3",
      "Tháng 4",
      "Tháng 5",
      "Tháng 6",
      "Tháng 7",
      "Tháng 8",
      "Tháng 9",
      "Tháng 10",
      "Tháng 11",
      "Tháng 12",
      "Tổng cả năm (VNĐ)",
      "TB / tháng (VNĐ)",
    ],
  ];

  let grandTotal = 0;
  for (const summary of yearlySummaries) {
    grandTotal += summary.totalAmount;
    comparisonRows.push([
      summary.year,
      ...summary.months.map((m) => m.totalAmount),
      summary.totalAmount,
      summary.averagePerMonth,
    ]);
  }
  comparisonRows.push([
    "TỔNG TÍCH LŨY",
    ...Array.from({ length: 12 }, (_, idx) =>
      yearlySummaries.reduce((sum, y) => sum + (y.months[idx]?.totalAmount || 0), 0)
    ),
    grandTotal,
    yearlySummaries.length > 0 ? Math.round(grandTotal / (yearlySummaries.length * 12)) : 0,
  ]);

  // Sheet 3: Chi tiết từng giao dịch tiết kiệm
  const sortedEntries = [...entries].sort((a, b) =>
    (b.saved_date || b.created_at).localeCompare(a.saved_date || a.created_at)
  );
  const detailRows: (string | number)[][] = [
    ["CHI TIẾT CÁC KHOẢN TIỀN TIẾT KIỆM ĐÃ NHẬP"],
    ["STT", "Ngày gửi", "Tháng", "Năm", "Số tiền (VNĐ)", "Ghi chú"],
  ];
  sortedEntries.forEach((entry, idx) => {
    detailRows.push([
      idx + 1,
      entry.saved_date || "",
      entry.month,
      entry.year,
      entry.amount,
      entry.note || "",
    ]);
  });

  return {
    monthlySheetName: `Nam_${selectedYear}`,
    monthlyRows,
    comparisonSheetName: "Doi_Chieu_Cac_Nam",
    comparisonRows,
    detailSheetName: "Chi_Tiet_Giao_Dich",
    detailRows,
  };
}
