import type { Metadata, Viewport } from "next";
import { Be_Vietnam_Pro } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { AppQueryProvider } from "@/components/providers/query-provider";
import { ToastProvider } from "@/components/ui/toast";
import { NavigationProgress } from "@/components/common/navigation-progress";
import { UserHeartbeatProvider } from "@/components/providers/user-heartbeat-provider";

const beVietnamPro = Be_Vietnam_Pro({
  subsets: ["latin", "vietnamese"],
  weight: ["300", "400", "500", "600", "700", "800"],
  variable: "--font-be-vietnam-pro",
  display: "swap",
});

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f9f8fc" },
    { media: "(prefers-color-scheme: dark)", color: "#0f0f15" },
  ],
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  title: "Ber",
  description:
    "Ứng dụng lưu trữ và tự động nhắc nhở sinh nhật, ngày kỷ niệm, ngày giỗ của người thân, bạn bè qua email với giao diện trẻ trung, hỗ trợ cả âm lịch và dương lịch.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Ber",
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/favicon-32x32.png", type: "image/png", sizes: "32x32" },
      { url: "/favicon-16x16.png", type: "image/png", sizes: "16x16" },
      { url: "/icon.png", type: "image/png" },
    ],
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
    shortcut: "/favicon.ico",
  },
  openGraph: {
    title: "Ber",
    description: "Không bao giờ bỏ lỡ sinh nhật của những người bạn yêu thương",
    type: "website",
    locale: "vi_VN",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi" suppressHydrationWarning>
      <body className={`${beVietnamPro.className} min-h-screen bg-background text-foreground antialiased`}>
        <ThemeProvider>
          <AppQueryProvider>
            <UserHeartbeatProvider>
              <ToastProvider>
                <NavigationProgress />
                {children}
              </ToastProvider>
            </UserHeartbeatProvider>
          </AppQueryProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
