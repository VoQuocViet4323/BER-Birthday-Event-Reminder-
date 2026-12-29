"use client";

import { SavingsEntry } from "@/types/savings";
import { buildSavingsExcelSheetsData } from "@/lib/savings-utils";

/**
 * Xuất báo cáo Tiền tiết kiệm ra tệp Excel (.xlsx) chuẩn 3 Sheet bằng dynamic import('xlsx')
 * (không tăng dung lượng tải trang ban đầu):
 * - Sheet 1: Bảng tổng hợp 12 tháng năm đang chọn
 * - Sheet 2: Bảng ma trận đối chiếu các năm (Năm x 12 Tháng + Tổng cả năm + Tổng tích lũy)
 * - Sheet 3: Nhật ký chi tiết từng khoản tiết kiệm
 */
export async function exportSavingsToExcel(params: {
  entries: SavingsEntry[];
  selectedYear: number;
}): Promise<string> {
  const XLSX = await import("xlsx");
  const {
    monthlySheetName,
    monthlyRows,
    comparisonSheetName,
    comparisonRows,
    detailSheetName,
    detailRows,
  } = buildSavingsExcelSheetsData(params);

  const wb = XLSX.utils.book_new();

  // Sheet 1: Tổng hợp 12 tháng của năm đang chọn
  const wsMonthly = XLSX.utils.aoa_to_sheet(monthlyRows);
  wsMonthly["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 4 } }];
  wsMonthly["!cols"] = [
    { wch: 24 }, // Tháng
    { wch: 13 }, // Số lần góp
    { wch: 26 }, // Tổng tiền
    { wch: 15 }, // Tỷ trọng
    { wch: 42 }, // Ghi chú
  ];
  for (let r = 2; r < monthlyRows.length; r += 1) {
    const moneyCell = wsMonthly[XLSX.utils.encode_cell({ r, c: 2 })];
    if (moneyCell && typeof moneyCell.v === "number") {
      moneyCell.z = "#,##0";
    }
    const pctCell = wsMonthly[XLSX.utils.encode_cell({ r, c: 3 })];
    if (pctCell && typeof pctCell.v === "number") {
      pctCell.z = '0.0"%"';
    }
  }
  XLSX.utils.book_append_sheet(wb, wsMonthly, monthlySheetName);

  // Sheet 2: Đối chiếu từng năm
  const wsCompare = XLSX.utils.aoa_to_sheet(comparisonRows);
  wsCompare["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 14 } }];
  wsCompare["!cols"] = [
    { wch: 16 }, // Năm
    ...Array.from({ length: 12 }, () => ({ wch: 15 })), // Tháng 1..12
    { wch: 22 }, // Tổng cả năm
    { wch: 20 }, // TB/tháng
  ];
  for (let r = 2; r < comparisonRows.length; r += 1) {
    for (let c = 1; c <= 14; c += 1) {
      const cell = wsCompare[XLSX.utils.encode_cell({ r, c })];
      if (cell && typeof cell.v === "number") {
        cell.z = "#,##0";
      }
    }
  }
  XLSX.utils.book_append_sheet(wb, wsCompare, comparisonSheetName);

  // Sheet 3: Chi tiết từng khoản nhập
  const wsDetail = XLSX.utils.aoa_to_sheet(detailRows);
  wsDetail["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 5 } }];
  wsDetail["!cols"] = [
    { wch: 8 },  // STT
    { wch: 14 }, // Ngày gửi
    { wch: 10 }, // Tháng
    { wch: 10 }, // Năm
    { wch: 22 }, // Số tiền
    { wch: 44 }, // Ghi chú
  ];
  for (let r = 2; r < detailRows.length; r += 1) {
    const moneyCell = wsDetail[XLSX.utils.encode_cell({ r, c: 4 })];
    if (moneyCell && typeof moneyCell.v === "number") {
      moneyCell.z = "#,##0";
    }
  }
  XLSX.utils.book_append_sheet(wb, wsDetail, detailSheetName);

  const fileName = `Tien_Tiet_Kiem_${params.selectedYear}.xlsx`;
  XLSX.writeFile(wb, fileName);
  return fileName;
}
