"use client";

// The light/dark switch and «follow the device» (src/app/theme.tsx). A display preference in this
// browser only.
import { useEffect, useState } from "react";
import { THEME_KEY } from "../../theme";

type Mode = "light" | "dark";
const current = (): Mode => (document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light");
const apply = (m: Mode) => {
  document.documentElement.setAttribute("data-theme", m);
  document.documentElement.style.colorScheme = m;
};

function useTheme() {
  const [mode, setMode] = useState<Mode>("light");
  const [stored, setStored] = useState<string | null>(null);
  useEffect(() => {
    setMode(current());
    let saved: string | null = null;
    try { saved = localStorage.getItem(THEME_KEY); } catch { /* private window */ }
    setStored(saved);
    // While the person has not chosen, follow the device when it changes.
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      let s: string | null = null;
      try { s = localStorage.getItem(THEME_KEY); } catch { /* ignore */ }
      if (s !== "light" && s !== "dark") { const m: Mode = mq.matches ? "dark" : "light"; apply(m); setMode(m); }
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  const choose = (m: Mode | null) => {
    const next: Mode = m ?? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    try { if (m) localStorage.setItem(THEME_KEY, m); else localStorage.removeItem(THEME_KEY); } catch { /* ignore */ }
    apply(next); setMode(next); setStored(m);
  };
  return { mode, stored, choose };
}

/** The button in the top bar and on the signed-out pages. */
export function ThemeToggle({ className = "icon-btn" }: { className?: string }) {
  const { mode, choose } = useTheme();
  const dark = mode === "dark";
  return (
    <button type="button" className={`${className} theme-toggle`} aria-pressed={dark} aria-label={dark ? "الوضع الداكن شغّال. حوّل للفاتح" : "الوضع الفاتح شغّال. حوّل للداكن"} title={dark ? "الوضع الفاتح" : "الوضع الداكن"} onClick={() => choose(dark ? "light" : "dark")}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        {dark ? (
          <><circle cx="12" cy="12" r="4.2" /><path d="M12 2.8v2.2M12 19v2.2M2.8 12H5M19 12h2.2M5.5 5.5l1.6 1.6M16.9 16.9l1.6 1.6M5.5 18.5l1.6-1.6M16.9 7.1l1.6-1.6" /></>
        ) : (
          <path d="M20 14.2A8.2 8.2 0 1 1 9.8 4a6.5 6.5 0 0 0 10.2 10.2z" />
        )}
      </svg>
    </button>
  );
}

/** «Follow the device», in the person's menu. */
export function ThemeFollowDevice() {
  const { stored, choose } = useTheme();
  return (
    <button type="button" className="theme-follow" aria-pressed={stored === null} onClick={() => choose(null)}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <rect x="3.5" y="4.5" width="17" height="12" rx="2" /><path d="M9 20h6M12 16.5V20" />
      </svg>
      المظهر زي الجهاز{stored === null ? " ✓" : ""}
    </button>
  );
}
