"use client";

import React, { createContext, useContext, useEffect, useState } from "react";

type Theme = "light" | "dark" | "system";

interface ThemeContextType {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  resolvedTheme: "light" | "dark";
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<Theme>("system");
  const [resolvedTheme, setResolvedTheme] = useState<"light" | "dark">("light");

  useEffect(() => {
    const savedTheme = (localStorage.getItem("ber-theme") as Theme) || "system";
    setThemeState(savedTheme);
  }, []);

  useEffect(() => {
    const root = window.document.documentElement;
    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");

    function applyTheme() {
      const isDark =
        theme === "dark" || (theme === "system" && mediaQuery.matches);

      root.classList.remove("light", "dark");
      root.classList.add(isDark ? "dark" : "light");
      root.style.colorScheme = isDark ? "dark" : "light";
      setResolvedTheme(isDark ? "dark" : "light");

      // Đồng bộ màu thanh trạng thái / tai thỏ (iOS Safari, Mobile Simulator, Android Chrome)
      const statusBarColor = isDark ? "#0f0f15" : "#f9f8fc";
      root.style.backgroundColor = statusBarColor;
      if (document.body) {
        document.body.style.backgroundColor = statusBarColor;
      }

      // Cập nhật trực tiếp thuộc tính content (TUYỆT ĐỐI KHÔNG gọi .remove() lên node do React/Next.js quản lý để tránh lỗi removeChild)
      const existingMetas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
      if (existingMetas.length > 0) {
        existingMetas.forEach((el) => {
          el.removeAttribute("media");
          el.setAttribute("content", statusBarColor);
        });
      } else {
        const meta = document.createElement("meta");
        meta.name = "theme-color";
        meta.content = statusBarColor;
        document.head.appendChild(meta);
      }

      // Giữ black-translucent cho iOS PWA để nền ứng dụng tràn liền mạch lên vùng tai thỏ, không tạo dải trắng
      const appleStatusMeta = document.querySelector<HTMLMetaElement>(
        'meta[name="apple-mobile-web-app-status-bar-style"]'
      );
      if (appleStatusMeta) {
        appleStatusMeta.setAttribute("content", "black-translucent");
      }
    }

    applyTheme();
    mediaQuery.addEventListener("change", applyTheme);
    return () => mediaQuery.removeEventListener("change", applyTheme);
  }, [theme]);

  const setTheme = (newTheme: Theme) => {
    setThemeState(newTheme);
    localStorage.setItem("ber-theme", newTheme);
  };

  return (
    <ThemeContext.Provider value={{ theme, setTheme, resolvedTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error("useTheme must be used within a ThemeProvider");
  }
  return context;
}
