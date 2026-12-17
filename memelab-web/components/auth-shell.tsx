import type { ReactNode } from "react";
import Link from "next/link";
import { AuthBrandPanel } from "@/components/auth-brand-panel";
import { Logo } from "@/components/site-sidebar";

/**
 * Split auth layout: editorial brand panel (desktop) + focused form panel.
 * On mobile the brand panel collapses to a compact logo header.
 */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh w-full lg:grid-cols-[42%_58%]">
      <AuthBrandPanel />

      <main className="flex min-h-dvh flex-col bg-background px-5 py-6 sm:px-10 lg:py-0">
        <div className="flex items-center justify-between lg:hidden">
          <Link href="/" aria-label="BAKAITI home">
            <Logo />
          </Link>
          <Link
            href="/"
            className="text-sm text-muted-foreground transition-colors duration-150 hover:text-foreground"
          >
            Back to feed
          </Link>
        </div>

        <div className="flex flex-1 items-center justify-center py-10 lg:py-14">
          <div className="w-full max-w-[420px]">{children}</div>
        </div>

        <p className="pb-1 text-center text-[13px] text-muted-foreground lg:hidden">
          Internet pe bakaiti, yahan hoti hai.
        </p>
      </main>
    </div>
  );
}
