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

      // Cập nhật trực tiếp thẻ theme-color đầu tiên (gỡ media query để không bị OS Dark Mode đè)
      const existingMetas = Array.from(
        document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
      );
      if (existingMetas.length > 0) {
        const primary = existingMetas[0];
        primary.removeAttribute("media");
        primary.setAttribute("content", statusBarColor);
        existingMetas.slice(1).forEach((el) => el.remove());
      } else {
        const meta = document.createElement("meta");
        meta.name = "theme-color";
        meta.content = statusBarColor;
        document.head.prepend(meta);
      }

      // Đồng bộ kiểu chữ trên thanh trạng thái iOS PWA
      let appleStatusMeta = document.querySelector<HTMLMetaElement>(
        'meta[name="apple-mobile-web-app-status-bar-style"]'
      );
      if (!appleStatusMeta) {
        appleStatusMeta = document.createElement("meta");
        appleStatusMeta.name = "apple-mobile-web-app-status-bar-style";
        document.head.appendChild(appleStatusMeta);
      }
      appleStatusMeta.content = isDark ? "black" : "default";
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
