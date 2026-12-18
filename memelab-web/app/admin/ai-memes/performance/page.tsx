"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { usePerformanceDashboard } from "@/hooks/use-performance";
import { aiMemesApi } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/errors";
import type { DimensionAggregate } from "@/lib/api/types";
import {
  EmptyState,
  ErrorState,
  SectionHeading,
  UnauthenticatedPrompt,
} from "@/components/feedback-states";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { AppLoader } from "@/components/app-loader";
import { cn } from "@/lib/utils";

function DimensionTable({ title, rows }: { title: string; rows: DimensionAggregate[] }) {
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <h3 className="text-sm font-semibold">{title}</h3>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">No snapshots yet — collect performance first.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border text-xs text-muted-foreground">
                <th className="pb-2 pr-3 font-medium">{title.replace(/s$/, "").replace(/^By /, "")}</th>
                <th className="pb-2 pr-3 font-medium">Posts</th>
                <th className="pb-2 pr-3 font-medium">Avg likes</th>
                <th className="pb-2 pr-3 font-medium">Avg comments</th>
                <th className="pb-2 pr-3 font-medium">Avg engagement</th>
                <th className="pb-2 font-medium">Median</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key} className="border-b border-border/60 last:border-0">
                  <td className="py-2 pr-3 font-medium">
                    {row.key}
                    {row.lowSample ? (
                      <span className="ml-2 rounded-full border border-border px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                        low sample
                      </span>
                    ) : null}
                  </td>
                  <td className="py-2 pr-3">{row.posts}</td>
                  <td className="py-2 pr-3">{row.avgLikes}</td>
                  <td className="py-2 pr-3">{row.avgComments}</td>
                  <td className="py-2 pr-3">{row.avgEngagement}</td>
                  <td className="py-2">{row.medianEngagement}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function AdminPerformanceContent() {
  const { user, status, error: authError, refresh } = useAuth();
  const { dashboard, loading, error, refetch } = usePerformanceDashboard(status === "authenticated" && !!user?.isAdmin);
  const [collecting, setCollecting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [collectError, setCollectError] = useState<string | null>(null);

  const isAdmin = status === "authenticated" && !!user?.isAdmin;

  const collect = async () => {
    setCollecting(true);
    setNotice(null);
    setCollectError(null);
    try {
      const result = await aiMemesApi.collectPerformance();
      setNotice(
        `Collected ${result.collected} snapshot${result.collected === 1 ? "" : "s"} for ${result.posts} published meme${result.posts === 1 ? "" : "s"} (window ${new Date(result.windowStart).toLocaleString("en-IN")}).`,
      );
      await refetch();
    } catch (err) {
      setCollectError(err instanceof ApiError ? err.message : "Collection failed. Please try again.");
    } finally {
      setCollecting(false);
    }
  };

  if (status === "loading") {
    return (
      <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6">
        <AppLoader message="Checking your session…" className="min-h-[40dvh]" />
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6">
        <SectionHeading title="AI meme performance" description="Engagement of published AI memes over time." />
        <div className="mt-6">
          <ErrorState error={authError} title="Couldn't check your session" onRetry={() => void refresh()} />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6">
        <SectionHeading title="AI meme performance" description="Engagement of published AI memes over time." />
        <div className="mt-6">
          <UnauthenticatedPrompt message="Log in with an admin account to view performance." />
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6">
        <SectionHeading title="AI meme performance" description="Engagement of published AI memes over time." />
        <div className="mt-6">
          <EmptyState
            title="Admins only"
            description="This page is restricted to accounts listed in ADMIN_EMAILS."
          />
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6">
      <Link href="/admin/ai-memes" className="inline-flex items-center gap-1 text-sm font-medium underline-offset-2 hover:underline">
        <ArrowLeft className="size-4" /> Back to meme review
      </Link>
      <div className="mt-3">
        <SectionHeading
          title="AI meme performance"
          description="Likes and comments on published AI memes, snapshotted hourly. Views and shares are not tracked by BAKAITI, so they are shown as unavailable — never as zero. Averages describe correlation on small samples, not causation."
        />
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-3">
        <Button type="button" className="h-9 rounded-lg" disabled={collecting} onClick={() => void collect()}>
          <RefreshCw className={cn("size-4", collecting && "animate-spin")} aria-hidden />
          {collecting ? "Collecting…" : "Collect snapshots now"}
        </Button>
        {notice ? (
          <p role="status" className="text-sm text-muted-foreground">
            {notice}
          </p>
        ) : null}
        {collectError ? (
          <p role="alert" className="text-sm text-destructive">
            {collectError}
          </p>
        ) : null}
      </div>

      <div className="mt-6">
        {loading ? (
          <div className="space-y-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-32 rounded-xl" />
            ))}
          </div>
        ) : error ? (
          <ErrorState error={error} title="Could not load performance data" onRetry={refetch} />
        ) : !dashboard || dashboard.publishedMemes === 0 ? (
          <EmptyState
            title="No published-meme snapshots yet"
            description="Publish an approved meme, then collect snapshots to start tracking its likes and comments over time."
          />
        ) : (
          <div className="space-y-3">
            <section className="rounded-xl border border-border bg-card p-4">
              <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                <div>
                  <p className="text-xs text-muted-foreground">Published AI memes</p>
                  <p className="mt-0.5 text-lg font-semibold">{dashboard.publishedMemes}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Total likes</p>
                  <p className="mt-0.5 text-lg font-semibold">{dashboard.totalLikes}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Total comments</p>
                  <p className="mt-0.5 text-lg font-semibold">{dashboard.totalComments}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Avg engagement / post</p>
                  <p className="mt-0.5 text-lg font-semibold">{dashboard.avgEngagement}</p>
                </div>
              </div>
              <p className="mt-3 text-xs text-muted-foreground">
                Snapshots stored: {dashboard.snapshots} · Views: unavailable (not tracked) · Shares: unavailable
                (not tracked)
              </p>
            </section>

            <DimensionTable title="By format" rows={dashboard.byFormat} />
            <DimensionTable title="By language" rows={dashboard.byLanguage} />
            <DimensionTable title="By humor style" rows={dashboard.byHumorStyle} />
            <DimensionTable title="By category" rows={dashboard.byCategory} />

            <section className="rounded-xl border border-border bg-card p-4">
              <h3 className="text-sm font-semibold">Latest snapshot per post</h3>
              <ul className="mt-2 space-y-1.5 text-sm">
                {dashboard.latestByPost.map((snap) => (
                  <li key={snap.postId} className="flex flex-wrap items-center gap-x-2 text-muted-foreground">
                    <Link href={`/posts/${snap.postId}`} className="font-medium text-foreground underline-offset-2 hover:underline">
                      {snap.format ?? "AI meme"}
                    </Link>
                    <span>
                      · {snap.likes} likes · {snap.comments} comments · views —
                    </span>
                    <span className="text-xs">
                      captured {new Date(snap.capturedAt).toLocaleString("en-IN")}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

export default function AdminPerformancePage() {
  return <AdminPerformanceContent />;
}
