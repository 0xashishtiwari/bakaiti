"use client";

import { useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { ChevronLeft, ChevronRight, Heart, MessageCircle } from "lucide-react";
import { useTrending } from "@/hooks/use-trending";
import { useLikeToggle } from "@/hooks/use-likes";
import { MemeImage } from "@/components/meme-image";
import { UserAvatar } from "@/components/user-avatar";
import { EmptyState, ErrorState, SectionHeading } from "@/components/feedback-states";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCount, formatRelativeTime } from "@/lib/format";
import type { TrendingPost } from "@/lib/api/types";
import { cn } from "@/lib/utils";

const LIMIT = 12;

function ExploreTile({
  post,
  rank,
  onLikeChange,
}: {
  post: TrendingPost;
  rank: number;
  onLikeChange: (postId: string, liked: boolean, likeCount: number) => void;
}) {
  const { toggle, pending } = useLikeToggle(post, onLikeChange);

  return (
    <motion.article
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      whileHover={{ y: -3, transition: { duration: 0.18, ease: "easeOut" } }}
      transition={{ duration: 0.22, delay: Math.min(rank * 0.04, 0.3), ease: "easeOut" }}
      className="group relative mb-4 break-inside-avoid overflow-hidden rounded-xl border border-border bg-card transition-shadow duration-200 hover:shadow-card"
    >
      <Link href={`/posts/${post.id}`} className="relative block" aria-label={`View post by ${post.author.displayName}`}>
        {post.imageUrl ? (
          <MemeImage
            src={post.imageUrl}
            alt={post.content ? `Meme by ${post.author.displayName}: ${post.content}` : "Trending meme"}
            maxHeight={480}
            eager={rank <= 2}
            hoverZoom
            className="rounded-none border-0 bg-muted"
          />
        ) : (
          <span className="block bg-muted px-4 py-6 text-base leading-snug font-semibold whitespace-pre-wrap text-foreground">
            {post.content}
          </span>
        )}
        <span className="absolute top-2.5 left-2.5 rounded-md bg-foreground px-2 py-0.5 text-xs font-semibold text-background shadow-sm">
          #{rank}
        </span>
        <span className="absolute top-2.5 right-2.5 rounded-md bg-card/90 px-2 py-0.5 text-xs font-medium text-muted-foreground shadow-sm backdrop-blur">
          Score {post.score.toFixed(2)}
        </span>
      </Link>

      <div className="flex items-center gap-2.5 px-3.5 py-3">
        <Link href={`/users/${post.author.username}`} aria-label={`Profile of ${post.author.displayName}`}>
          <UserAvatar user={post.author} size="sm" />
        </Link>
        <div className="min-w-0 flex-1">
          <Link href={`/posts/${post.id}`} className="block truncate text-sm font-semibold hover:underline">
            {post.content ? post.content.split("\n")[0] : `Meme by ${post.author.displayName}`}
          </Link>
          <p className="truncate text-xs text-muted-foreground">
            @{post.author.username} · {formatRelativeTime(post.createdAt)}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void toggle()}
          disabled={pending}
          aria-pressed={post.likedByMe}
          aria-label={post.likedByMe ? "Unlike post" : "Like post"}
          className={cn(
            "inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-all duration-150 ease-out hover:bg-primary/10 hover:text-primary active:scale-90",
            post.likedByMe && "font-semibold text-primary",
          )}
        >
          <motion.span
            key={String(post.likedByMe)}
            initial={{ scale: 0.5 }}
            animate={{ scale: 1 }}
            transition={{ type: "spring", stiffness: 600, damping: 18 }}
            className="flex"
          >
            <Heart className={cn("size-3.5", post.likedByMe && "fill-primary text-primary")} />
          </motion.span>
          {formatCount(post.likeCount)}
        </button>
        <Link
          href={`/posts/${post.id}`}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-all duration-150 ease-out hover:bg-primary/10 hover:text-primary active:scale-90"
          aria-label="View comments"
        >
          <MessageCircle className="size-3.5" />
          {formatCount(post.commentCount)}
        </Link>
      </div>
    </motion.article>
  );
}

export default function ExplorePage() {
  const [page, setPage] = useState(1);
  const { posts, totalPages, loading, error, refetch, applyLike } = useTrending(page, LIMIT);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6">
      <SectionHeading
        title="Explore"
        description="Trending posts from the last 30 days, ranked by likes and comments with older posts decaying over time."
      />

      <div className="mt-6">
        {loading ? (
          <div className="columns-1 gap-4 sm:columns-2 lg:columns-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="mb-4 aspect-[4/3] break-inside-avoid rounded-xl" />
            ))}
          </div>
        ) : error ? (
          <ErrorState error={error} title="Could not load trending posts" onRetry={refetch} />
        ) : posts.length === 0 ? (
          <EmptyState title="Nothing trending yet" description="Trending appears once posts start getting likes and comments." />
        ) : (
          <>
            <div className="columns-1 gap-4 sm:columns-2 lg:columns-3">
              {posts.map((post, i) => (
                <ExploreTile
                  key={post.id}
                  post={post}
                  rank={(page - 1) * LIMIT + i + 1}
                  onLikeChange={applyLike}
                />
              ))}
            </div>

            {totalPages > 1 ? (
              <nav className="flex items-center justify-center gap-3 pt-4" aria-label="Trending pages">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-lg"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="size-4" /> Previous
                </Button>
                <span className="text-sm text-muted-foreground">
                  Page {page} of {totalPages}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-lg"
                  disabled={page >= totalPages || loading}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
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
