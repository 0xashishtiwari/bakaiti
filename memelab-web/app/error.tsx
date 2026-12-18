"use client";

import { useEffect } from "react";
import Link from "next/link";
import { ErrorState } from "@/components/feedback-states";
import { ApiError } from "@/lib/api/errors";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Route-level error boundary: renders instead of crashing to a blank page. */
export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-4 py-16 sm:px-6">
      <ErrorState
        error={new ApiError(error.message || "Unexpected error")}
        title="Something went wrong"
        onRetry={reset}
      />
      <Link
        href="/"
        className={cn(buttonVariants({ variant: "outline", size: "sm" }), "mt-4 h-9 self-start rounded-full px-4 text-[13px]")}
      >
        Back to home
      </Link>
    </div>
  );
}
