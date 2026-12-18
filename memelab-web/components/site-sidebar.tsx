"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { Compass, Home, Images, LayoutTemplate, LogOut, PenSquare, RefreshCw, ShieldCheck, User } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { UserAvatar } from "@/components/user-avatar";
import { ThemeToggle } from "@/components/theme-provider";
import { BakaitiLoader } from "@/components/app-loader";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/** BAKAITI brand mark: a speech bubble (bakaiti = lively chatter) with a
 * bold "b" and the marigold accent dot. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" className={cn("transition-transform duration-200 ease-out", className)} aria-hidden="true" role="presentation">
      <g fill="currentColor">
        <rect x="2.5" y="3.5" width="31" height="25" rx="7.5" />
        <path d="M9 27.5 L8.4 34.5 L17.5 27.8 Z" />
      </g>
      <text
        x="17"
        y="17"
        textAnchor="middle"
        dominantBaseline="central"
        fontSize="20"
        fontWeight="800"
        fill="#ffffff"
        fontFamily="inherit"
      >
        b
      </text>
      <circle cx="28" cy="9.5" r="2.4" fill="var(--primary)" />
    </svg>
  );
}

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <BrandMark className="size-9 shrink-0 text-foreground" />
      {!compact ? (
        <span className="text-title leading-none font-bold tracking-[-0.03em]">bakaiti</span>
      ) : null}
    </span>
  );
}

interface NavItem {
  href: string;
  label: string;
  icon: typeof Home;
}

export function SiteSidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, status, refresh, logout } = useAuth();
  const isAuthenticated = status === "authenticated" && !!user;

  const mainNav: NavItem[] = [
    { href: "/", label: "Home", icon: Home },
    { href: "/explore", label: "Explore", icon: Compass },
    { href: "/templates", label: "Templates", icon: LayoutTemplate },
    {
      href: isAuthenticated ? `/users/${user.username}` : "/login",
      label: "Profile",
      icon: User,
    },
  ];

  const adminNav: NavItem[] = user?.isAdmin
    ? [
        { href: "/admin/trends", label: "Trend review", icon: ShieldCheck },
        { href: "/admin/ai-memes", label: "AI meme review", icon: Images },
      ]
    : [];

  const handleLogout = async () => {
    await logout();
    router.push("/");
    router.refresh();
  };

  const renderNavItem = ({ href, label, icon: Icon }: NavItem) => {
    const active =
      href === "/"
        ? pathname === "/" || pathname === "/feed"
        : label === "Profile"
          ? isAuthenticated && pathname === href
          : pathname === href || pathname.startsWith(`${href}/`);
    return (
      <Tooltip key={label}>
        <TooltipTrigger
          render={
            <Link
              href={href}
              aria-label={label}
              aria-current={active ? "page" : undefined}
              className={cn(
                "group/nav relative flex h-11 items-center justify-center gap-3 rounded-xl px-3 text-body font-medium text-muted-foreground/90 transition-[color,transform] duration-150 ease-out hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none active:scale-[0.98] lg:justify-start",
                active && "font-semibold text-foreground",
              )}
            />
          }
        >
          {active ? (
            <motion.span
              layoutId="sidebar-nav-pill"
              className="absolute inset-0 rounded-xl bg-primary/10"
              transition={{ type: "spring", stiffness: 500, damping: 42, mass: 0.6 }}
            />
          ) : null}
          <Icon
            className={cn(
              "relative z-10 size-5 shrink-0 transition-all duration-150 ease-out group-hover/nav:scale-110",
              active && "text-primary",
            )}
            strokeWidth={active ? 2.1 : 1.8}
          />
          <span className="relative z-10 hidden lg:inline">{label}</span>
        </TooltipTrigger>
        {/* Icon-rail only: the full sidebar already shows the label. */}
        <TooltipContent side="right" className="lg:hidden">
          {label}
        </TooltipContent>
      </Tooltip>
    );
  };

  const groupLabel = (text: string) => (
    <p className="hidden px-3 pt-5 pb-1.5 text-[11px] font-semibold tracking-[0.14em] text-muted-foreground/70 uppercase lg:block">
      {text}
    </p>
  );

  return (
    <aside className="scrollbar-none sticky top-0 hidden h-dvh w-[76px] shrink-0 flex-col overflow-y-auto border-r border-border bg-linear-to-b from-background via-background to-muted/50 px-3 py-5 md:flex lg:w-[264px]">
      <Link href="/" className="group/logo w-fit rounded-lg px-2 py-1 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none [&_svg]:group-hover/logo:scale-105 [&_svg]:group-hover/logo:-rotate-3" aria-label="BAKAITI home">
        <span className="lg:hidden">
          <Logo compact />
        </span>
        <span className="hidden lg:block">
          <Logo />
        </span>
      </Link>
      <p className="hidden px-2 pt-1.5 text-caption leading-caption text-muted-foreground lg:block">
        Internet pe bakaiti, yahan hoti hai.
      </p>

      <nav className="mt-4 space-y-0.5 lg:mt-2" aria-label="Primary">
        {groupLabel("Menu")}
        {mainNav.map(renderNavItem)}
        {adminNav.length > 0 ? (
          <>
            {groupLabel("Admin")}
            {adminNav.map(renderNavItem)}
          </>
        ) : null}
      </nav>

      <Tooltip>
        <TooltipTrigger
          render={
            <Link
              href="/editor"
              className="group/create mt-5 flex h-11 items-center justify-center gap-2 rounded-xl bg-primary text-body font-semibold text-primary-foreground shadow-sm transition-all duration-150 ease-out hover:bg-primary/85 hover:shadow focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none active:scale-[0.98] lg:w-full"
              aria-label="Create a meme"
            />
          }
        >
          <PenSquare className="size-[18px] transition-transform duration-150 group-hover/create:-rotate-6 group-hover/create:scale-110" strokeWidth={1.9} />
          <span className="hidden lg:inline">Create meme</span>
        </TooltipTrigger>
        <TooltipContent side="right" className="lg:hidden">
          Create meme
        </TooltipContent>
      </Tooltip>

      <div className="mt-auto space-y-3 border-t border-border pt-4">
        <ThemeToggle />
        {status === "loading" ? (
          <div className="flex h-[52px] items-center justify-center rounded-xl border border-border bg-card px-3">
            <BakaitiLoader label="Restoring session…" />
          </div>
        ) : status === "error" ? (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2.5"
          >
            <span className="min-w-0 flex-1 text-xs leading-snug text-muted-foreground">
              Couldn&apos;t restore your session.
            </span>
            <button
              type="button"
              onClick={() => void refresh()}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-border bg-card px-2.5 text-xs font-medium shadow-sm transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <RefreshCw className="size-3.5" aria-hidden />
              Retry
            </button>
          </div>
        ) : isAuthenticated ? (
          <div className="flex items-center gap-1 rounded-xl border border-border bg-card p-1.5 shadow-sm transition-colors duration-150 hover:border-foreground/20">
            <Link
              href={`/users/${user.username}`}
              className="flex min-w-0 flex-1 items-center justify-center gap-2.5 rounded-lg px-1 py-0.5 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none lg:justify-start"
              aria-label={`Profile of ${user.displayName}`}
            >
              <UserAvatar user={user} />
              <span className="hidden min-w-0 lg:block">
                <span className="block truncate text-sm font-semibold">{user.displayName}</span>
                <span className="block truncate text-caption text-muted-foreground">@{user.username}</span>
              </span>
            </Link>
            <button
              type="button"
              onClick={() => void handleLogout()}
              aria-label="Log out"
              className="hidden size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-all duration-150 ease-out hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none active:scale-90 lg:inline-flex"
            >
              <LogOut className="size-4" strokeWidth={1.9} />
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
            <Link
              href="/login"
              aria-label="Log in"
              className="inline-flex h-10 items-center justify-center rounded-xl border border-border bg-card text-sm font-medium shadow-sm transition-all duration-150 ease-out hover:border-foreground/25 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none active:scale-[0.97] lg:flex-1"
            >
              <User className="size-4 lg:hidden" strokeWidth={1.9} />
              <span className="hidden lg:inline">Log in</span>
            </Link>
            <Link
              href="/register"
              aria-label="Create an account"
              className="inline-flex h-10 items-center justify-center rounded-xl bg-primary text-sm font-semibold text-primary-foreground shadow-sm transition-all duration-150 ease-out hover:bg-primary/85 hover:shadow focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none active:scale-[0.97] lg:flex-1"
            >
              <span className="hidden lg:inline">Sign up</span>
              <span className="lg:hidden">Join</span>
            </Link>
          </div>
        )}
      </div>
    </aside>
  );
}
