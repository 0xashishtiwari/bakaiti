"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import { Compass, Home, LayoutTemplate, PenSquare, RefreshCw, User } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { BakaitiLoader } from "@/components/app-loader";
import { Logo } from "@/components/site-sidebar";
import { UserAvatar } from "@/components/user-avatar";
import { ThemeToggle } from "@/components/theme-provider";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/", label: "Home", icon: Home },
  { href: "/explore", label: "Explore", icon: Compass },
  { href: "/editor", label: "Create", icon: PenSquare, center: true },
  { href: "/templates", label: "Templates", icon: LayoutTemplate },
] as const;

export function MobileNav() {
  const pathname = usePathname();
  const { user, status, refresh } = useAuth();
  const isAuthenticated = status === "authenticated" && !!user;
  const profileHref = isAuthenticated ? `/users/${user.username}` : "/login";

  return (
    <>
      {/* Compact top bar */}
      <header className="sticky top-0 z-40 flex h-14 items-center gap-3 border-b border-border bg-background/90 px-4 backdrop-blur md:hidden">
        <Link href="/" aria-label="BAKAITI home">
          <Logo />
        </Link>
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle className="size-10 rounded-full p-0" />
          {isAuthenticated ? (
            <Link href={profileHref} aria-label="Your profile">
              <UserAvatar user={user} size="sm" />
            </Link>
          ) : status === "loading" ? (
            <BakaitiLoader />
          ) : status === "error" ? (
            <button
              type="button"
              onClick={() => void refresh()}
              aria-label="Retry session check"
              className="inline-flex size-10 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <RefreshCw className="size-4" aria-hidden />
            </button>
          ) : (
            <Link href="/login" className={buttonVariants({ variant: "ghost", size: "sm" })}>
              Log in
            </Link>
          )}
        </div>
      </header>

      {/* Bottom navigation */}
      <nav
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
        aria-label="Primary mobile"
      >
        <div className="grid grid-cols-5">
          {ITEMS.map(({ href, label, icon: Icon, ...rest }) => {
            const center = "center" in rest && rest.center;
            const active = pathname === href || pathname.startsWith(`${href}/`);
            if (center) {
              return (
                <Link
                  key={label}
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className="flex flex-col items-center justify-end gap-0.5 pb-2.5"
                  aria-label={`${label} a meme`}
                >
                  <motion.span
                    whileTap={{ scale: 0.9 }}
                    className="-mt-4 flex size-11 items-center justify-center rounded-full bg-foreground text-background shadow-md"
                  >
                    <Icon className="size-5" />
                  </motion.span>
                  <span className="text-[10px] font-medium text-muted-foreground">{label}</span>
                </Link>
              );
            }
            return (
              <Link
                key={label}
                href={href}
                aria-current={active ? "page" : undefined}
                className="relative flex min-h-14 flex-col items-center justify-center gap-0.5"
              >
                {active ? (
                  <motion.span
                    layoutId="mobile-nav-pill"
                    className="absolute inset-x-3 inset-y-1.5 rounded-lg bg-accent"
                    transition={{ type: "spring", stiffness: 500, damping: 40, mass: 0.6 }}
                  />
                ) : null}
                <motion.span
                  key={String(active)}
                  initial={{ scale: 0.65 }}
                  animate={{ scale: 1 }}
                  transition={{ type: "spring", stiffness: 550, damping: 20 }}
                  className="relative z-10 flex"
                >
                  <Icon className={cn("size-5", active ? "text-foreground" : "text-muted-foreground")} />
                </motion.span>
                <span
                  className={cn(
                    "relative z-10 text-[10px]",
                    active ? "font-semibold text-foreground" : "font-medium text-muted-foreground",
                  )}
                >
                  {label}
                </span>
              </Link>
            );
          })}
          <Link
            href={profileHref}
            aria-current={pathname === profileHref ? "page" : undefined}
            className="relative flex min-h-14 flex-col items-center justify-center gap-0.5"
          >
            {pathname === profileHref ? (
              <motion.span
                layoutId="mobile-nav-pill"
                className="absolute inset-x-3 inset-y-1.5 rounded-lg bg-accent"
                transition={{ type: "spring", stiffness: 500, damping: 40, mass: 0.6 }}
              />
            ) : null}
            <motion.span
              key={String(pathname === profileHref)}
              initial={{ scale: 0.65 }}
              animate={{ scale: 1 }}
              transition={{ type: "spring", stiffness: 550, damping: 20 }}
              className="relative z-10 flex"
            >
              {isAuthenticated ? (
                <UserAvatar user={user} size="sm" className="size-5" />
              ) : (
                <User className="size-5 text-muted-foreground" />
              )}
            </motion.span>
            <span className="relative z-10 text-[10px] font-medium text-muted-foreground">Profile</span>
          </Link>
        </div>
      </nav>
    </>
  );
}
