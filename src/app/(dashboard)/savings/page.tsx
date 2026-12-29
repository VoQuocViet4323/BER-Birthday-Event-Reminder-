import type { Metadata } from "next";
import { SavingsWorkspace } from "@/components/savings/savings-workspace";

export const metadata: Metadata = {
  title: "Tiền tiết kiệm | Nhắc Sự Kiện (BER)",
  description:
    "Quản lý tiền tiết kiệm hàng tháng, khóa bảo mật mật khẩu riêng, bảng tổng hợp đối chiếu theo năm và xuất Excel.",
};

export default function SavingsPage() {
  return <SavingsWorkspace />;
}
