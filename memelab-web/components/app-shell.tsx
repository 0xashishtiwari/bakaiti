"use client";

import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import type { ReactNode } from "react";
import { SiteSidebar } from "@/components/site-sidebar";
import { MobileNav } from "@/components/mobile-nav";
import { ScrollToTop } from "@/components/scroll-to-top";

/**
 * App frame: desktop/tablet sidebar + mobile top/bottom nav. The feed
 * at `/` is a social route and gets the full shell; only the editor and
 * auth screens are full-bleed (they carry their own focused chrome).
 */
const BARE_PREFIXES = ["/editor", "/login", "/register"];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const bare = BARE_PREFIXES.some((prefix) => pathname.startsWith(prefix));

  if (bare) {
    return (
      <motion.main
        key={pathname}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, ease: "easeOut" }}
        className="flex flex-1 flex-col"
      >
        {children}
      </motion.main>
    );
  }

  return (
    <div className="flex flex-1">
      <SiteSidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <MobileNav />
        <motion.main
          key={pathname}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18, ease: "easeOut" }}
          className="flex flex-1 flex-col pb-20 md:pb-0"
        >
          {children}
        </motion.main>
        <ScrollToTop />
      </div>
    </div>
  );
}
