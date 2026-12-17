"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { motion } from "framer-motion";
import { Monitor, Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

export type Theme = "light" | "dark" | "system";
type ResolvedTheme = "light" | "dark";

const STORAGE_KEY = "bakaiti-theme";

interface ThemeContextValue {
  theme: Theme;
  resolvedTheme: ResolvedTheme;
  setTheme: (theme: Theme) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

/* ------------------------------------------------------------------ */
/* Theme store (external state: localStorage + the <html> class).      */
/* `useSyncExternalStore` reads the server snapshot ("system") during */
/* hydration and then swaps in the stored preference — no mismatch.   */
/* ------------------------------------------------------------------ */

type ThemeListener = () => void;

const listeners = new Set<ThemeListener>();

function readStoredTheme(): Theme {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    if (value === "light" || value === "dark" || value === "system") return value;
  } catch {
    // Storage unavailable (private mode etc.) — fall back to system.
  }
  return "system";
}

let currentTheme: Theme = typeof window === "undefined" ? "system" : readStoredTheme();

function subscribeTheme(listener: ThemeListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getThemeSnapshot(): Theme {
  return currentTheme;
}

function getServerThemeSnapshot(): Theme {
  return "system";
}

function applyTheme(resolved: ResolvedTheme) {
  const root = document.documentElement;
  root.classList.toggle("dark", resolved === "dark");
  root.style.colorScheme = resolved;
}

function resolveTheme(theme: Theme): ResolvedTheme {
  if (theme !== "system") return theme;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/* OS preference as its own external store so "system" stays live. */

function subscribeSystem(listener: ThemeListener): () => void {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}

function getSystemSnapshot(): boolean {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function getServerSystemSnapshot(): boolean {
  return false;
}

/**
 * Light/dark/system theming. The initial class is set before first paint by
 * the blocking `beforeInteractive` script in `app/layout.tsx`; this provider
 * owns subsequent changes.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const theme = useSyncExternalStore(
    subscribeTheme,
    getThemeSnapshot,
    getServerThemeSnapshot,
  );
  const systemDark = useSyncExternalStore(
    subscribeSystem,
    getSystemSnapshot,
    getServerSystemSnapshot,
  );

  const resolvedTheme: ResolvedTheme =
    theme === "system" ? (systemDark ? "dark" : "light") : theme;

  // Keep the <html> class in sync with the resolved theme (also covers the
  // first client render if the init script was somehow skipped).
  useEffect(() => {
    applyTheme(resolvedTheme);
  }, [resolvedTheme]);

  const setTheme = useCallback((next: Theme) => {
    currentTheme = next;
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Non-fatal: the theme still applies for this session.
    }
    applyTheme(resolveTheme(next));
    for (const listener of listeners) listener();
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, resolvedTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used within <ThemeProvider>");
  return ctx;
}

const NEXT_THEME: Record<Theme, Theme> = { light: "dark", dark: "system", system: "light" };
const THEME_LABEL: Record<Theme, string> = { light: "Light", dark: "Dark", system: "System" };

/**
 * Cycles Light → Dark → System. Full-width labelled row in the desktop
 * sidebar; pass `className` (e.g. `size-10 rounded-full p-0`) for an
 * icon-only placement such as the mobile top bar.
 */
export function ThemeToggle({ className }: { className?: string }) {
  const { theme, setTheme } = useTheme();

  const Icon = theme === "system" ? Monitor : theme === "light" ? Sun : Moon;
  const label = THEME_LABEL[theme];

  return (
    <button
      type="button"
      onClick={() => setTheme(NEXT_THEME[theme])}
      title={`Theme: ${label}. Activate to change theme.`}
      aria-label={`Theme setting: ${label}. Activate to change theme.`}
      className={cn(
        "flex h-10 w-full items-center justify-center gap-3 rounded-lg px-3 text-[15px] font-medium text-muted-foreground transition-all duration-150 ease-out hover:bg-muted hover:text-foreground active:scale-[0.98] focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 lg:justify-start",
        className,
      )}
    >
      <motion.span
        key={theme}
        initial={{ scale: 0.5, rotate: -60, opacity: 0 }}
        animate={{ scale: 1, rotate: 0, opacity: 1 }}
        transition={{ type: "spring", stiffness: 500, damping: 24 }}
        className="flex shrink-0"
      >
        <Icon className="size-5" strokeWidth={1.9} aria-hidden />
      </motion.span>
      <span className="hidden lg:inline">Theme</span>
      <span className="ml-auto hidden text-xs font-medium text-muted-foreground/80 lg:inline">
        {label}
      </span>
    </button>
  );
}
