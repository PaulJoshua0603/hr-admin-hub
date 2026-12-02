"use client";

import { useState } from "react";
import { useTheme } from "@/lib/themeContext";
import { MoonIcon, SunIcon } from "@/components/icons";

export default function ThemeToggle({ className = "" }: { className?: string }) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === "dark";
  /** Bumped on each click to replay the glow burst. */
  const [burst, setBurst] = useState(0);

  return (
    <button
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        setBurst((n) => n + 1);
        toggleTheme({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
      }}
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      title={isDark ? "Switch to light mode" : "Switch to dark mode"}
      className={`press-scale relative flex h-9 w-9 items-center justify-center rounded-full border border-border bg-background text-ink-muted transition-colors hover:text-ink ${className}`}
    >
      {burst > 0 && (
        <span
          key={burst}
          aria-hidden
          className={`theme-burst pointer-events-none absolute inset-0 rounded-full ${isDark ? "bg-indigo-400/40" : "bg-amber-300/50"}`}
        />
      )}
      <span className="relative flex h-4 w-4 items-center justify-center">
        <SunIcon
          size={16}
          className={`absolute transition-all duration-300 ${
            isDark ? "rotate-90 scale-0 opacity-0" : "rotate-0 scale-100 text-amber-500 opacity-100"
          }`}
        />
        <MoonIcon
          size={16}
          className={`absolute transition-all duration-300 ${
            isDark ? "rotate-0 scale-100 text-indigo-300 opacity-100" : "-rotate-90 scale-0 opacity-0"
          }`}
        />
      </span>
    </button>
  );
}
