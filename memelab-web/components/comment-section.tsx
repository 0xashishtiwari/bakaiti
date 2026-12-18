"use client";

import { useState } from "react";
import Link from "next/link";
import { Send, Trash2 } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useComments } from "@/hooks/use-comments";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { ErrorState, UnauthenticatedPrompt } from "@/components/feedback-states";
import { BakaitiLoader } from "@/components/app-loader";
import { UserAvatar } from "@/components/user-avatar";
import { formatRelativeTime } from "@/lib/format";
import type { ApiError } from "@/lib/api/errors";

export function CommentSection({
  postId,
  enabled,
  onCountDelta,
}: {
  postId: string;
  enabled: boolean;
  onCountDelta: (delta: number) => void;
}) {
  const { user, status, error: authError, refresh } = useAuth();
  const {
    comments,
    hasMore,
    loading,
    loadingMore,
    error,
    loadMore,
    addComment,
    deleteComment,
    pending,
    mutationError,
    refetch,
  } = useComments(postId, enabled);
  const [draft, setDraft] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const content = draft.trim();
    if (!content || pending) return;
    try {
      await addComment(content);
      setDraft("");
      onCountDelta(1);
    } catch {
      // mutationError is rendered below.
    }
  };

  const remove = async (commentId: string) => {
    setDeletingId(commentId);
    try {
      await deleteComment(commentId);
      onCountDelta(-1);
    } catch {
      // mutationError is rendered below.
    } finally {
      setDeletingId(null);
    }
  };

  if (!enabled) return null;

  const showComposer = status === "authenticated" && user;

  return (
    <section aria-label="Comments">
      {mutationError ? (
        <p role="alert" className="mb-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {(mutationError as ApiError).message}
        </p>
      ) : null}

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="flex gap-2.5">
              <Skeleton className="size-7 rounded-full" />
              <div className="flex-1 space-y-1.5">
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-3.5 w-48" />
              </div>
            </div>
          ))}
        </div>
      ) : error ? (
        <ErrorState error={error} title="Could not load comments" onRetry={refetch} />
      ) : comments.length === 0 ? (
        <p className="text-sm text-muted-foreground">No comments yet. Be the first to reply.</p>
      ) : (
        <ul className="space-y-3.5">
          {comments.map((comment) => {
            const isOwn = !!user && comment.author.id === user.id;
            return (
              <li key={comment.id} className="flex gap-2.5">
                <Link href={`/users/${comment.author.username}`} aria-label={`Profile of ${comment.author.displayName}`}>
                  <UserAvatar user={comment.author} size="sm" />
                </Link>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <Link
                      href={`/users/${comment.author.username}`}
                      className="truncate text-sm font-medium hover:underline"
                    >
                      {comment.author.displayName}
                    </Link>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      @{comment.author.username} · {formatRelativeTime(comment.createdAt)}
                    </span>
                  </div>
                  <p className="whitespace-pre-wrap break-words text-sm text-foreground/90">{comment.content}</p>
                </div>
                {isOwn ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label="Delete comment"
                    disabled={deletingId === comment.id}
                    onClick={() => void remove(comment.id)}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {!loading && hasMore ? (
        <Button type="button" variant="outline" size="sm" className="mt-3" disabled={loadingMore} onClick={loadMore}>
          {loadingMore ? "Loading…" : "Load more comments"}
        </Button>
      ) : null}

      <div className="mt-4">
        {showComposer ? (
          <form onSubmit={submit} className="flex items-start gap-2.5">
            <UserAvatar user={user} size="sm" className="mt-1.5" />
            <div className="flex-1">
              <Textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Add a comment…"
                maxLength={500}
                rows={2}
                aria-label="Add a comment"
                className="resize-none rounded-lg border-transparent bg-muted/70 focus-visible:border-primary/40 focus-visible:bg-card"
              />
              <div className="mt-1.5 flex items-center justify-between">
                <span className="text-xs text-muted-foreground">{draft.length}/500</span>
                <Button
                  type="submit"
                  size="sm"
                  className="h-8 rounded-full bg-foreground px-4 text-[13px] font-medium text-background transition-colors duration-150 hover:bg-foreground/85"
                  disabled={!draft.trim() || pending}
                >
                  <Send className="size-3.5" />
                  {pending ? "Posting…" : "Post"}
                </Button>
              </div>
            </div>
          </form>
        ) : status === "loading" ? (
          <BakaitiLoader label="Checking your session…" />
        ) : status === "error" ? (
          <ErrorState error={authError} title="Couldn't check your session" onRetry={() => void refresh()} />
        ) : status === "unauthenticated" ? (
          <UnauthenticatedPrompt message="Log in to join the conversation." />
        ) : null}
      </div>
    </section>
  );
}
