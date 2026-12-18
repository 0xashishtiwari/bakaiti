"use client";

import { motion } from "framer-motion";
import { BrandMark } from "@/components/site-sidebar";
import { cn } from "@/lib/utils";

/**
 * The one BAKAITI loader, used everywhere (route loading, session restore,
 * layout fallback, admin gates) instead of ad-hoc spinners/skeletons:
 * the bouncing speech-bubble mark, an indeterminate progress bar, and the
 * three-dot "chat" pulse. Keep all loading UI on these two components.
 */

/** Inline variant for tight spaces (nav bars, buttons rows, banners). */
export function BakaitiLoader({ label, className }: { label?: string; className?: string }) {
  return (
    <span role="status" aria-label={label ?? "Loading"} className={cn("inline-flex items-center gap-2", className)}>
      <span className="flex items-end gap-1" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <motion.span
            key={i}
            className="size-1.5 rounded-full bg-primary"
            animate={{ y: [0, -4, 0], opacity: [0.35, 1, 0.35] }}
            transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.15, ease: "easeInOut" }}
          />
        ))}
      </span>
      {label ? <span className="text-sm text-muted-foreground">{label}</span> : null}
    </span>
  );
}

/** Full-page variant: route transitions (app/loading.tsx) and session restore. */
export function AppLoader({ message = "Loading bakaiti…", className }: { message?: string; className?: string }) {
  return (
    <div
      role="status"
      aria-label={message}
      className={cn("flex min-h-[50dvh] flex-1 flex-col items-center justify-center gap-5 px-4 py-16", className)}
    >
      <motion.div
        animate={{ y: [0, -6, 0], rotate: [0, -2, 0, 2, 0] }}
        transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
        aria-hidden="true"
      >
        <BrandMark className="size-14 text-foreground" />
      </motion.div>
      <p className="text-title leading-none font-bold tracking-[-0.03em]">bakaiti</p>
      <div className="h-1 w-44 overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <motion.div
          className="h-full w-1/3 rounded-full bg-primary"
          animate={{ x: ["-110%", "320%"] }}
          transition={{ duration: 1.1, repeat: Infinity, ease: "easeInOut" }}
        />
      </div>
      <BakaitiLoader label={message} />
    </div>
  );
}
