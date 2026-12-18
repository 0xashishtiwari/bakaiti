"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useAuth } from "@/hooks/use-auth";
import { useAdminGeneratedMemes } from "@/hooks/use-generated-memes";
import { aiMemesApi } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/errors";
import type {
  GeneratedMeme,
  GeneratedMemeEvent,
  MemeIdeaDetail,
  ResearchDetail,
  TrendCandidate,
} from "@/lib/api/types";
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

const STATUS_FILTERS: Array<{ value: string; label: string }> = [
  { value: "", label: "All" },
  { value: "PENDING_REVIEW", label: "Pending review" },
  { value: "APPROVED", label: "Approved" },
  { value: "PUBLISHED", label: "Published" },
  { value: "REJECTED", label: "Rejected" },
  { value: "FAILED", label: "Failed" },
];

const EVENT_LABELS: Record<string, string> = {
  APPROVED: "Approved",
  REJECTED: "Rejected",
  NOTE: "Note",
  PUBLISHED: "Published",
  PUBLISH_FAILED: "Publish failed",
};

const METHOD_LABELS: Record<string, string> = {
  A_TEMPLATE: "Template + captions",
  C_TYPOGRAPHY: "Typography",
};

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

function qualityLine(meme: GeneratedMeme): string {
  const q = meme.qualityScores;
  const parts: string[] = [];
  if (typeof q.dimensionsOk === "boolean") parts.push(q.dimensionsOk ? "dimensions OK" : "dimensions wrong");
  if (typeof q.textFit === "boolean") parts.push(q.textFit ? "text fits" : "text clipped");
  if (typeof q.captionMatch === "boolean") parts.push(q.captionMatch ? "caption matches idea" : "caption mismatch");
  if (typeof q.notBlank === "boolean") parts.push(q.notBlank ? "not blank" : "blank");
  if (typeof q.contrastRatio === "number") parts.push(`contrast ${q.contrastRatio}:1`);
  return parts.join(" · ");
}

function GeneratedMemeCard({
  meme,
  onChanged,
}: {
  meme: GeneratedMeme;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState<"approve" | "reject" | "idea" | "publish" | "note" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [imageBroken, setImageBroken] = useState(false);
  const [idea, setIdea] = useState<MemeIdeaDetail | null>(null);
  const [trend, setTrend] = useState<TrendCandidate | null>(null);
  const [research, setResearch] = useState<ResearchDetail | null>(null);
  const [events, setEvents] = useState<GeneratedMemeEvent[] | null>(null);
  const [ideaOpen, setIdeaOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [confirmingPublish, setConfirmingPublish] = useState(false);

  const actionable = meme.status === "PENDING_REVIEW";
  const publishable = meme.status === "APPROVED";

  const approve = async () => {
    setBusy("approve");
    setActionError(null);
    try {
      await aiMemesApi.approveGenerated(meme.id, reason.trim() || undefined);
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
      await aiMemesApi.rejectGenerated(meme.id, reason.trim() || undefined);
      onChanged();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Rejection failed. Please try again.");
    } finally {
      setBusy(null);
    }
  };

  const toggleIdea = async () => {
    if (ideaOpen) {
      setIdeaOpen(false);
      return;
    }
    setIdeaOpen(true);
    if (events || busy === "idea") return;
    setBusy("idea");
    setActionError(null);
    try {
      const detail = await aiMemesApi.getGenerated(meme.id);
      setIdea(detail.idea);
      setTrend(detail.trend);
      setResearch(detail.research);
      setEvents(detail.events);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Could not load the source idea.");
    } finally {
      setBusy(null);
    }
  };

  const publish = async () => {
    setBusy("publish");
    setActionError(null);
    try {
      await aiMemesApi.publishGenerated(meme.id);
      onChanged();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Publishing failed. Please try again.");
    } finally {
      setBusy(null);
      setConfirmingPublish(false);
    }
  };

  const addNote = async () => {
    const trimmed = note.trim();
    if (!trimmed) return;
    setBusy("note");
    setActionError(null);
    try {
      const { event } = await aiMemesApi.addGeneratedNote(meme.id, trimmed);
      setEvents((prev) => [...(prev ?? []), event]);
      setNote("");
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Could not add the note.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <article className="rounded-xl border border-border bg-card p-4">
      <div className="flex items-start gap-3">
        {meme.imageUrl && !imageBroken ? (
          <div className="w-28 shrink-0 overflow-hidden rounded-lg border border-border">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={meme.imageUrl}
              alt="Generated meme preview"
              className="aspect-square w-full object-cover"
              loading="lazy"
              onError={() => setImageBroken(true)}
            />
          </div>
        ) : null}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
              {meme.status.replace(/_/g, " ")}
            </span>
            <span className="rounded-full border border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
              {METHOD_LABELS[meme.method] ?? meme.method}
            </span>
            {meme.width && meme.height ? (
              <span className="text-[11px] text-muted-foreground">
                {meme.width}×{meme.height}
                {meme.format ? ` · ${meme.format}` : ""}
              </span>
            ) : null}
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">
            {qualityLine(meme) || "No quality scores recorded"}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Rights: {meme.rightsStatus}
            {meme.rightsBasis ? ` (${meme.rightsBasis})` : ""}
            {meme.attribution ? ` · ${meme.attribution}` : ""}
          </p>
          {meme.templateSourceUrl ? (
            <a
              href={meme.templateSourceUrl}
              target="_blank"
              rel="noreferrer"
              className="mt-0.5 inline-block text-xs font-medium underline-offset-2 hover:underline"
            >
              Template source
            </a>
          ) : null}
          <p className="mt-0.5 text-xs text-muted-foreground">
            Generated {formatDate(meme.createdAt)}
            {meme.generationProvider ? ` · ${meme.generationProvider}` : ""}
            {meme.reviewedAt ? ` · reviewed ${formatDate(meme.reviewedAt)}` : ""}
          </p>
          {meme.status === "PUBLISHED" ? (
            <p className="mt-0.5 text-xs text-muted-foreground">
              Published {meme.publishedAt ? formatDate(meme.publishedAt) : ""}
              {meme.postId ? (
                <>
                  {" · "}
                  <Link href={`/posts/${meme.postId}`} className="font-medium underline-offset-2 hover:underline">
                    View live post
                  </Link>
                </>
              ) : null}
            </p>
          ) : null}
          {meme.rejectionReasons && meme.rejectionReasons.length > 0 ? (
            <p role="alert" className="mt-1 text-xs text-destructive">
              {meme.rejectionReasons.join(", ")}
            </p>
          ) : null}
          {meme.reviewReason ? (
            <p className="mt-0.5 text-xs text-muted-foreground">Review note: {meme.reviewReason}</p>
          ) : null}
          <button
            type="button"
            className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium underline-offset-2 hover:underline"
            onClick={() => void toggleIdea()}
            aria-expanded={ideaOpen}
          >
            {ideaOpen ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
            {busy === "idea" ? "Loading idea…" : ideaOpen ? "Hide source idea" : "View source idea"}
          </button>
          {ideaOpen && events === null ? (
            <p className="mt-2 text-xs text-muted-foreground">Loading source idea, trend, research and history…</p>
          ) : null}
          {ideaOpen && idea ? (
            <div className="mt-2 rounded-lg border border-border bg-muted/40 p-3 text-sm">
              <p className="font-semibold">{idea.title}</p>
              <p className="mt-1 text-muted-foreground">
                <span className="font-medium text-foreground">Caption:</span> {idea.caption}
              </p>
              <p className="mt-0.5 text-muted-foreground">
                <span className="font-medium text-foreground">Punchline:</span> {idea.punchline}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {idea.language} · {idea.format} · idea confidence {Math.round(idea.confidence * 100)}%
              </p>
              {trend ? (
                <p className="mt-2 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">Source trend:</span> {trend.name}
                  {trend.category ? ` · ${trend.category}` : ""}
                  {trend.sourceUrl ? (
                    <>
                      {" · "}
                      <a href={trend.sourceUrl} target="_blank" rel="noreferrer" className="font-medium underline-offset-2 hover:underline">
                        source
                      </a>
                    </>
                  ) : null}
                </p>
              ) : null}
              {research ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">Research ({research.status}):</span> {research.summary}
                </p>
              ) : null}
              {events && events.length > 0 ? (
                <div className="mt-3 border-t border-border pt-2">
                  <p className="text-xs font-medium">Review history</p>
                  <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                    {events.map((event) => (
                      <li key={event.id}>
                        <span className="font-medium text-foreground">{EVENT_LABELS[event.action] ?? event.action}</span>{" "}
                        · {formatDate(event.createdAt)}
                        {event.reason ? ` — ${event.reason}` : ""}
                        {event.postId ? (
                          <>
                            {" · "}
                            <Link href={`/posts/${event.postId}`} className="font-medium underline-offset-2 hover:underline">
                              view post
                            </Link>
                          </>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <div className="mt-3 flex flex-col gap-2 border-t border-border pt-2 sm:flex-row">
                <Input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Internal reviewer note…"
                  aria-label="Reviewer note"
                  className="h-9 flex-1 rounded-lg"
                  maxLength={500}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9 rounded-lg"
                  disabled={busy !== null || !note.trim()}
                  onClick={() => void addNote()}
                >
                  {busy === "note" ? "Adding…" : "Add note"}
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {actionable ? (
        <div className="mt-3 border-t border-border pt-3">
          <label className="block text-xs font-medium" htmlFor={`review-reason-${meme.id}`}>
            Review note (optional)
          </label>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <Input
              id={`review-reason-${meme.id}`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Why approve/reject? Recorded with your review."
              className="h-9 flex-1 rounded-lg"
            />
            <Button
              type="button"
              size="sm"
              className="h-9 rounded-lg"
              disabled={busy !== null}
              onClick={() => void approve()}
            >
              {busy === "approve" ? "Approving…" : "Approve"}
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
          <p className="mt-1.5 text-xs text-muted-foreground">
            Approval alone does not publish — after approval, use the explicit Publish action.
          </p>
          {actionError ? (
            <p role="alert" className="mt-2 text-sm text-destructive">
              {actionError}
            </p>
          ) : null}
        </div>
      ) : publishable ? (
        <div className="mt-3 border-t border-border pt-3">
          {confirmingPublish ? (
            <div className="flex flex-col gap-2">
              <p role="alert" className="text-sm">
                Publish this meme to BAKAITI as <span className="font-medium">@bakaiti</span>? It becomes a live
                public post with the idea caption{relevantAttribution(meme)}.
              </p>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  className="h-9 rounded-lg"
                  disabled={busy !== null}
                  onClick={() => void publish()}
                >
                  {busy === "publish" ? "Publishing…" : "Confirm publish"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9 rounded-lg"
                  disabled={busy !== null}
                  onClick={() => setConfirmingPublish(false)}
                >
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <Button
              type="button"
              size="sm"
              className="h-9 rounded-lg"
              disabled={busy !== null}
              onClick={() => setConfirmingPublish(true)}
            >
              Publish meme
            </Button>
          )}
          {actionError ? (
            <p role="alert" className="mt-2 text-sm text-destructive">
              {actionError}
            </p>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

function relevantAttribution(meme: GeneratedMeme): string {
  return meme.method === "A_TEMPLATE" && meme.attribution ? ` and template credit “${meme.attribution}”` : "";
}

function AdminAiMemesContent() {
  const { user, status, error: authError, refresh } = useAuth();
  const [statusFilter, setStatusFilter] = useState("");

  const isAdmin = status === "authenticated" && !!user?.isAdmin;
  const { memes, loading, error, refetch } = useAdminGeneratedMemes(statusFilter || undefined, 20, isAdmin);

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
        <SectionHeading title="AI meme review" description="Generated meme images awaiting admin approval." />
        <div className="mt-6">
          <ErrorState error={authError} title="Couldn't check your session" onRetry={() => void refresh()} />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6">
        <SectionHeading title="AI meme review" description="Generated meme images awaiting admin approval." />
        <div className="mt-6">
          <UnauthenticatedPrompt message="Log in with an admin account to review generated memes." />
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6">
        <SectionHeading title="AI meme review" description="Generated meme images awaiting admin approval." />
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
        title="AI meme review"
        description="Images generated from accepted ideas. Every meme needs your approval here before anything can be published."
      />
      <Link
        href="/admin/ai-memes/performance"
        className="mt-2 inline-block text-sm font-medium underline-offset-2 hover:underline"
      >
        View published-meme performance →
      </Link>

      <div className="mt-6 flex flex-wrap items-center gap-1.5" role="group" aria-label="Status filter">
        {STATUS_FILTERS.map(({ value, label }) => (
          <button
            key={label}
            type="button"
            aria-pressed={statusFilter === value}
            className={pillClass(statusFilter === value)}
            onClick={() => setStatusFilter(value)}
          >
            {label}
          </button>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="ml-auto h-8 rounded-lg"
          disabled={loading}
          onClick={() => void refetch()}
        >
          <RefreshCw className={cn("size-4", loading && "animate-spin")} aria-hidden />
          Refresh
        </Button>
      </div>

      <div className="mt-6">
        {loading ? (
          <div className="space-y-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-36 rounded-xl" />
            ))}
          </div>
        ) : error ? (
          <ErrorState error={error} title="Could not load generated memes" onRetry={refetch} />
        ) : memes.length === 0 ? (
          <EmptyState
            title="No generated memes"
            description="Accepted ideas become images during AI meme runs; generated memes will appear here for review."
          />
        ) : (
          <>
            <p className="pb-3 text-sm text-muted-foreground">
              {memes.length} {memes.length === 1 ? "generated meme" : "generated memes"}
            </p>
            <div className="space-y-3">
              {memes.map((meme) => (
                <GeneratedMemeCard key={meme.id} meme={meme} onChanged={refetch} />
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export default function AdminAiMemesPage() {
  return <AdminAiMemesContent />;
}
