"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { AlertCircle, Inbox, Lock } from "lucide-react";
import { fadeUp, popSpring } from "@/lib/motion";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { ApiError } from "@/lib/api/errors";
import { cn } from "@/lib/utils";

export function ErrorState({
  error,
  title = "Something went wrong",
  onRetry,
  className,
}: {
  error: ApiError | null;
  title?: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <motion.div
      role="alert"
      variants={fadeUp}
      initial="hidden"
      animate="show"
      className={cn("flex items-start gap-3.5 rounded-xl border border-border bg-card px-4 py-4", className)}
    >
      <motion.span
        initial={{ scale: 0.6 }}
        animate={{ scale: 1 }}
        transition={popSpring}
        className="flex size-9 shrink-0 items-center justify-center rounded-full bg-destructive/10"
      >
        <AlertCircle className="size-[18px] text-destructive" strokeWidth={1.9} />
      </motion.span>
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-semibold">{title}</p>
        <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
          {error?.message ?? "Please try again."}
        </p>
        {onRetry ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onRetry}
            className="mt-3 h-8 rounded-full px-4 text-[13px] font-medium"
          >
            Try again
          </Button>
        ) : null}
      </div>
    </motion.div>
  );
}

export function EmptyState({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description?: string;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      variants={fadeUp}
      initial="hidden"
      animate="show"
      className={cn("flex flex-col items-center gap-2 px-5 py-12 text-center", className)}
    >
      <motion.span
        initial={{ scale: 0.6, rotate: -8 }}
        animate={{ scale: 1, rotate: 0 }}
        whileHover={{ rotate: -6, scale: 1.08 }}
        transition={popSpring}
        className="mb-1 flex size-11 items-center justify-center rounded-full bg-muted"
      >
        <Inbox className="size-5 text-muted-foreground" strokeWidth={1.8} />
      </motion.span>
      <p className="text-[15px] font-semibold">{title}</p>
      {description ? <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">{description}</p> : null}
      {children ? <div className="mt-2">{children}</div> : null}
    </motion.div>
  );
}

/** Shown wherever an action requires a session. */
export function UnauthenticatedPrompt({
  message = "Log in to continue.",
  className,
}: {
  message?: string;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-2.5 text-sm", className)}>
      <Lock className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.9} />
      <span className="text-muted-foreground">{message}</span>
      <span className="ml-auto flex items-center gap-3.5">
        <Link
          href="/login"
          className="font-medium text-foreground underline-offset-2 transition-colors hover:underline"
        >
          Log in
        </Link>
        <Link
          href="/register"
          className={cn(
            buttonVariants({ size: "sm" }),
            "h-8 rounded-full bg-foreground px-3.5 text-[13px] font-medium text-background hover:bg-foreground/85",
          )}
        >
          Create account
        </Link>
      </span>
    </div>
  );
}

export function PostCardSkeleton({ className }: { className?: string }) {
  return (
    <div className={cn("flex gap-3 border-b border-border px-4 py-4 sm:px-5", className)} aria-hidden>
      <Skeleton className="size-10 shrink-0 rounded-full" />
      <div className="min-w-0 flex-1 space-y-2.5">
        <Skeleton className="h-3.5 w-44 max-w-full" />
        <Skeleton className="h-3.5 w-3/4" />
        <Skeleton className="h-3.5 w-1/2" />
        <Skeleton className="mt-1 h-56 w-full rounded-lg" />
        <div className="flex gap-3 pt-1">
          <Skeleton className="h-7 w-16 rounded-full" />
          <Skeleton className="h-7 w-16 rounded-full" />
        </div>
      </div>
    </div>
  );
}

export function PostListSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div>
      {Array.from({ length: count }).map((_, i) => (
        <PostCardSkeleton key={i} />
      ))}
    </div>
  );
}

export function SectionHeading({ title, description }: { title: string; description?: string }) {
  return (
    <motion.div variants={fadeUp} initial="hidden" animate="show" className="space-y-1">
      <h1 className="text-display leading-display font-bold tracking-[-0.02em]">{title}</h1>
      {description ? <p className="max-w-2xl text-body leading-body text-muted-foreground">{description}</p> : null}
    </motion.div>
  );
}
