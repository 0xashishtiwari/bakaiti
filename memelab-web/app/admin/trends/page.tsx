"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, RefreshCw, Search } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useAdminTrends } from "@/hooks/use-trends";
import { trendsApi } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/errors";
import type { TrendCandidate } from "@/lib/api/types";
import {
  EmptyState,
  ErrorState,
  SectionHeading,
  UnauthenticatedPrompt,
} from "@/components/feedback-states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { AppLoader } from "@/components/app-loader";
import { cn } from "@/lib/utils";

const LIMIT = 20;

const STATUS_FILTERS: Array<{ value: string; label: string }> = [
  { value: "", label: "All" },
  { value: "DISCOVERED", label: "Discovered" },
  { value: "AWAITING_REVIEW", label: "Awaiting review" },
  { value: "APPROVED", label: "Approved" },
  { value: "REJECTED", label: "Rejected" },
  { value: "EXPIRED", label: "Expired" },
];

const SOURCE_LABELS: Record<string, string> = {
  IMGFLIP: "Imgflip",
  REDDIT: "Reddit",
  GOOGLE_TRENDS: "Google Trends",
  X: "X",
};

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function CandidateCard({
  candidate,
  onChanged,
}: {
  candidate: TrendCandidate;
  onChanged: () => void;
}) {
  const [imageUrl, setImageUrl] = useState("");
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [imageBroken, setImageBroken] = useState(false);

  const actionable =
    candidate.status === "DISCOVERED" || candidate.status === "AWAITING_REVIEW";

  const approve = async () => {
    setBusy("approve");
    setActionError(null);
    try {
      const trimmed = imageUrl.trim();
      await trendsApi.approve(candidate.id, trimmed ? { imageUrl: trimmed } : {});
      onChanged();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Approval failed. Please try again.");
    } finally {
      setBusy(null);
    }
  };

  const reject = async () => {
    setBusy("reject");
    setActionError(null);
    try {
      await trendsApi.reject(candidate.id);
      onChanged();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Rejection failed. Please try again.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <article className="rounded-xl border border-border bg-card p-4">
      <div className="flex items-start gap-3">
        {candidate.imageUrl && !imageBroken ? (
          <div className="w-24 shrink-0 overflow-hidden rounded-lg border border-border">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={candidate.imageUrl}
              alt={`${candidate.name} preview`}
              className="aspect-square w-full object-cover"
              loading="lazy"
              onError={() => setImageBroken(true)}
            />
          </div>
        ) : null}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold">{candidate.name}</h3>
            <span className="rounded-full border border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
              {candidate.status.replace(/_/g, " ")}
            </span>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {SOURCE_LABELS[candidate.source] ?? candidate.source}
            {candidate.category ? ` · ${candidate.category}` : ""}
            {candidate.region ? ` · ${candidate.region === "IN" ? "India" : "Global"}` : ""}
            {` · confidence ${Math.round(candidate.confidence * 100)}%`}
            {candidate.trendScore != null ? ` · score ${candidate.trendScore}` : ""}
          </p>
          {candidate.engagementLabel ? (
            <p className="mt-0.5 text-xs text-muted-foreground">{candidate.engagementLabel}</p>
          ) : null}
          <p className="mt-0.5 text-xs text-muted-foreground">
            First seen {formatDate(candidate.firstSeenAt)} · last seen {formatDate(candidate.lastSeenAt)}
            {candidate.sourcesSeen > 1 ? ` · seen on ${candidate.sourcesSeen} sources` : ""}
          </p>
          {candidate.explanation ? (
            <p className="mt-1.5 text-sm text-muted-foreground">{candidate.explanation}</p>
          ) : null}
          {candidate.attribution ? (
            <p className="mt-1 text-xs text-muted-foreground/80">{candidate.attribution}</p>
          ) : null}
          {candidate.sourceUrl ? (
            <a
              href={candidate.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="mt-1 inline-block text-xs font-medium underline-offset-2 hover:underline"
            >
              View source
            </a>
          ) : null}
        </div>
      </div>

      {actionable ? (
        <div className="mt-3 border-t border-border pt-3">
          <label className="block text-xs font-medium" htmlFor={`approve-image-${candidate.id}`}>
            Rights-verified template image URL
          </label>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Required for Reddit and text-only trends. Leave empty to use the discovered Imgflip
            asset. The asset is verified and re-hosted on Cloudinary when configured.
          </p>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <Input
              id={`approve-image-${candidate.id}`}
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
              placeholder="https://…"
              className="h-9 flex-1 rounded-lg"
            />
            <Button
              type="button"
              size="sm"
              className="h-9 rounded-lg"
              disabled={busy !== null}
              onClick={() => void approve()}
            >
              {busy === "approve" ? "Approving…" : "Approve & publish"}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 rounded-lg"
              disabled={busy !== null}
              onClick={() => void reject()}
            >
              {busy === "reject" ? "Rejecting…" : "Reject"}
            </Button>
          </div>
          {actionError ? (
            <p role="alert" className="mt-2 text-sm text-destructive">
              {actionError}
            </p>
          ) : null}
        </div>
      ) : candidate.status === "APPROVED" && candidate.templateId ? (
        <p className="mt-3 border-t border-border pt-3 text-xs text-muted-foreground">
          Published as a template and available in the gallery/editor.
        </p>
      ) : null}
    </article>
  );
}

function AdminTrendsContent() {
  const { user, status, error: authError, refresh } = useAuth();
  const [statusFilter, setStatusFilter] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [discovering, setDiscovering] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [discoverError, setDiscoverError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const isAdmin = status === "authenticated" && !!user?.isAdmin;

  const { candidates, total, totalPages, loading, error, refetch } = useAdminTrends({
    status: statusFilter || undefined,
    search: search || undefined,
    page,
    limit: LIMIT,
    enabled: isAdmin,
  });

  const runDiscovery = async () => {
    setDiscovering(true);
    setNotice(null);
    setDiscoverError(null);
    try {
      const started = await trendsApi.discover();
      setNotice(
        started.status === "already_running"
          ? "Discovery already running — the list will refresh shortly."
          : "Discovery started in the background — the list refreshes automatically these next minutes.",
      );
      // Background pass takes up to a few minutes; refetch on a few timers.
      for (const delayMs of [20_000, 60_000, 120_000]) {
        setTimeout(() => refetch(), delayMs);
      }
    } catch (err) {
      setDiscoverError(err instanceof ApiError ? err.message : "Discovery run failed.");
    } finally {
      setDiscovering(false);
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
        <SectionHeading title="Trend review" description="Review discovered trends before they become templates." />
        <div className="mt-6">
          <ErrorState error={authError} title="Couldn't check your session" onRetry={() => void refresh()} />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6">
        <SectionHeading title="Trend review" description="Review discovered trends before they become templates." />
        <div className="mt-6">
          <UnauthenticatedPrompt message="Log in with an admin account to review trend candidates." />
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6">
        <SectionHeading title="Trend review" description="Review discovered trends before they become templates." />
        <div className="mt-6">
          <EmptyState
            title="Admins only"
            description="This page is restricted to accounts listed in ADMIN_EMAILS."
          />
        </div>
      </div>
    );
  }

  const pillClass = (active: boolean) =>
    cn(
      "rounded-full border px-3 py-1.5 text-sm font-medium transition-colors",
      active
        ? "border-foreground bg-foreground text-background"
        : "border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground",
    );

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6">
      <SectionHeading
        title="Trend review"
        description="Discovered candidates appear here first. Nothing is published until you approve a rights-verified asset."
      />

      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative max-w-md flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search candidates…"
            aria-label="Search trend candidates"
            className="h-10 rounded-lg bg-card pl-10 shadow-none"
          />
        </div>
        <Button
          type="button"
          variant="outline"
          className="h-10 rounded-lg"
          disabled={discovering}
          onClick={() => void runDiscovery()}
        >
          <RefreshCw className={cn("size-4", discovering && "animate-spin")} aria-hidden />
          {discovering ? "Discovering…" : "Run discovery now"}
        </Button>
      </div>

      {notice ? (
        <p role="status" className="mt-3 text-sm text-muted-foreground">
          {notice}
        </p>
      ) : null}
      {discoverError ? (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {discoverError}
        </p>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-1.5" role="group" aria-label="Status filter">
        {STATUS_FILTERS.map(({ value, label }) => (
          <button
            key={label}
            type="button"
            aria-pressed={statusFilter === value}
            className={pillClass(statusFilter === value)}
            onClick={() => {
              setStatusFilter(value);
              setPage(1);
            }}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="mt-6">
        {loading ? (
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-36 rounded-xl" />
            ))}
          </div>
        ) : error ? (
          <ErrorState error={error} title="Could not load trend candidates" onRetry={refetch} />
        ) : candidates.length === 0 ? (
          <EmptyState
            title="No candidates found"
            description="Run discovery to pull the latest trends from configured sources."
          />
        ) : (
          <>
            <p className="pb-3 text-sm text-muted-foreground">
              {total} {total === 1 ? "candidate" : "candidates"}
            </p>
            <div className="space-y-3">
              {candidates.map((candidate) => (
                <CandidateCard key={candidate.id} candidate={candidate} onChanged={refetch} />
              ))}
            </div>
            {totalPages > 1 ? (
              <nav className="flex items-center justify-center gap-3 pt-6" aria-label="Candidate pages">
                <Button type="button" variant="outline" size="sm" className="rounded-lg" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                  <ChevronLeft className="size-4" /> Previous
                </Button>
                <span className="text-sm text-muted-foreground">
                  Page {page} of {totalPages}
                </span>
                <Button type="button" variant="outline" size="sm" className="rounded-lg" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
                  Next <ChevronRight className="size-4" />
                </Button>
              </nav>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

export default function AdminTrendsPage() {
  return <AdminTrendsContent />;
}
