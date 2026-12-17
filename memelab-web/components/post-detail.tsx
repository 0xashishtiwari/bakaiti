"use client";

import { usePost } from "@/hooks/use-posts";
import { PostCard } from "@/components/post-card";
import { EmptyState, ErrorState, PostCardSkeleton } from "@/components/feedback-states";
import { buttonVariants } from "@/components/ui/button";
import Link from "next/link";

export function PostDetail({ postId }: { postId: string }) {
  const { post, loading, error, refetch, applyLike, applyCommentDelta, setPost } = usePost(postId);

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-xl px-4 py-8">
        <PostCardSkeleton />
      </div>
    );
  }

  if (error?.isNotFound) {
    return (
      <div className="mx-auto w-full max-w-xl px-4 py-8">
        <EmptyState title="Post not found" description="This post may have been deleted.">
          <Link href="/" className={buttonVariants({ variant: "outline", size: "sm" })}>
            Back to feed
          </Link>
        </EmptyState>
      </div>
    );
  }

  if (error || !post) {
    return (
      <div className="mx-auto w-full max-w-xl px-4 py-8">
        <ErrorState error={error} title="Could not load this post" onRetry={refetch} />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[640px] px-4 py-6 sm:py-8">
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <PostCard
        post={post}
        showCommentsByDefault
        onLikeChange={(_id, liked, likeCount) => applyLike(liked, likeCount)}
        onCommentDelta={(_id, delta) => applyCommentDelta(delta)}
          onDelete={() => setPost(null)}
        />
      </div>
    </div>
  );
}
