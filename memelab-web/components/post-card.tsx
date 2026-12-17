"use client";

import { useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { Check, Heart, ImageOff, MessageCircle, PenSquare, Share2, Trash2 } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useLikeToggle } from "@/hooks/use-likes";
import { useDeletePost } from "@/hooks/use-posts";
import { CommentSection } from "@/components/comment-section";
import { MemeImage } from "@/components/meme-image";
import { UserAvatar } from "@/components/user-avatar";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { UnauthenticatedPrompt } from "@/components/feedback-states";
import { formatCount, formatRelativeTime } from "@/lib/format";
import type { Post, TrendingPost } from "@/lib/api/types";
import { cn } from "@/lib/utils";

interface PostCardProps {
  post: Post | TrendingPost;
  rank?: number;
  showCommentsByDefault?: boolean;
  onLikeChange?: (postId: string, liked: boolean, likeCount: number) => void;
  onCommentDelta?: (postId: string, delta: number) => void;
  onDelete?: (postId: string) => void;
}

export function PostCard({
  post,
  rank,
  showCommentsByDefault = false,
  onLikeChange,
  onCommentDelta,
  onDelete,
}: PostCardProps) {
  const { user, status } = useAuth();
  const isAuthenticated = status === "authenticated" && !!user;
  const isOwn = !!user && post.author.id === user.id;
  const [commentsOpen, setCommentsOpen] = useState(showCommentsByDefault);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [likePrompt, setLikePrompt] = useState(false);
  const [copied, setCopied] = useState(false);
  const [imageOpen, setImageOpen] = useState(false);

  const { toggle, pending: likePending, error: likeError } = useLikeToggle(post, onLikeChange);
  const { remove: deletePost, pendingId } = useDeletePost();
  const deleting = pendingId === post.id;

  const handleLike = () => {
    if (!isAuthenticated) {
      setLikePrompt(true);
      return;
    }
    setLikePrompt(false);
    void toggle();
  };

  const handleShare = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/posts/${post.id}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard unavailable (permissions/insecure context) — no-op.
    }
  };

  const handleDelete = async () => {
    try {
      await deletePost(post.id);
      onDelete?.(post.id);
    } catch {
      setConfirmDelete(false);
    }
  };

  return (
    <article className="border-b border-border px-4 py-4 transition-colors duration-150 last:border-b-0 hover:bg-muted/40 sm:px-5">
      {/* Header */}
      <div className="flex items-start gap-3">
        <Link href={`/users/${post.author.username}`} aria-label={`Profile of ${post.author.displayName}`} className="shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70">
          <UserAvatar user={post.author} size="lg" />
        </Link>
        <div className="min-w-0 flex-1 pt-0.5">
          <div className="flex flex-wrap items-baseline gap-x-1.5">
            <Link
              href={`/users/${post.author.username}`}
              className="max-w-full truncate rounded-sm text-[15px] font-semibold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
            >
              {post.author.displayName}
            </Link>
            <span className="truncate text-[13px] text-muted-foreground">
              @{post.author.username} ·{" "}
              <Link href={`/posts/${post.id}`} className="rounded-sm hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70">
                {formatRelativeTime(post.createdAt)}
              </Link>
            </span>
            {typeof rank === "number" ? (
              <span className="ml-auto inline-flex items-center rounded-md bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">
                #{rank}
              </span>
            ) : null}
          </div>
        </div>
      </div>

      {/* Body — full content width so memes get the whole column, not the
          avatar-indented gutter. */}
      <div className="mt-2">
        {post.type === "TEXT" ? (
          <Link
            href={`/posts/${post.id}`}
            className="block rounded-sm whitespace-pre-wrap text-body leading-[1.5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
          >
            {post.content}
          </Link>
        ) : (
          <>
            {post.content ? (
              <p className="whitespace-pre-wrap text-body leading-[1.5]">{post.content}</p>
            ) : null}
            {post.imageUrl ? (
              <>
                {/* Natural-aspect frame (see MemeImage): the box hugs the
                    bitmap — no letterbox bands, no distortion, no cropping. */}
                <button
                  type="button"
                  onClick={() => setImageOpen(true)}
                  aria-label="View image"
                  className="group mt-2.5 block w-full cursor-zoom-in rounded-lg transition-shadow duration-200 hover:shadow-card focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
                >
                  <MemeImage
                    src={post.imageUrl}
                    alt={post.content ? `Meme by ${post.author.displayName}: ${post.content}` : "Meme"}
                    hoverZoom
                  />
                </button>
                <Dialog open={imageOpen} onOpenChange={setImageOpen}>
                  <DialogContent className="max-h-[94vh] max-w-[min(94vw,880px)] gap-0 overflow-y-auto p-2 sm:max-w-[min(94vw,880px)]">
                    <DialogTitle className="sr-only">
                      {post.content
                        ? `Meme by ${post.author.displayName}: ${post.content}`
                        : "Meme image"}
                    </DialogTitle>
                    <MemeImage
                      src={post.imageUrl}
                      alt={post.content ? `Meme by ${post.author.displayName}: ${post.content}` : "Meme"}
                      maxHeight="82vh"
                      className="border-0 bg-transparent"
                      eager
                    />
                    {post.content ? (
                      <p className="px-2 pt-2 pb-1 text-sm whitespace-pre-wrap text-muted-foreground">
                        {post.content}
                      </p>
                    ) : null}
                  </DialogContent>
                </Dialog>
              </>
            ) : (
              <div
                className="mt-2.5 flex h-36 w-full flex-col items-center justify-center gap-1.5 rounded-lg border border-border bg-muted/40 text-muted-foreground"
                role="img"
                aria-label="Image unavailable"
              >
                <ImageOff className="size-5" strokeWidth={1.8} aria-hidden />
                <span className="text-caption">Image unavailable</span>
              </div>
            )}
          </>
        )}
      </div>

      {/* Actions */}
      <div className="mt-2.5 -mb-1 flex items-center gap-0.5">
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={likePending}
                    onClick={handleLike}
                    aria-pressed={post.likedByMe}
                    aria-label={post.likedByMe ? "Unlike post" : "Like post"}
                    className={cn(
                      "-ml-2 h-8 rounded-full px-2.5 text-[13px] text-muted-foreground transition-colors duration-150 hover:bg-primary/10 hover:text-primary",
                      post.likedByMe && "font-semibold text-primary hover:text-primary",
                    )}
                  />
                }
              >
                <motion.span
                  key={String(post.likedByMe)}
                  initial={{ scale: 0.5 }}
                  animate={{ scale: 1 }}
                  transition={{ type: "spring", stiffness: 600, damping: 18 }}
                  className="flex"
                >
                  <Heart className={cn("size-[18px]", post.likedByMe && "fill-primary text-primary")} strokeWidth={1.9} />
                </motion.span>
                {formatCount(post.likeCount)}
              </TooltipTrigger>
              <TooltipContent>{post.likedByMe ? "Unlike" : "Like"}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setCommentsOpen((open) => !open)}
                    aria-expanded={commentsOpen}
                    aria-label="Toggle comments"
                    className="h-8 rounded-full px-2.5 text-[13px] text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-foreground"
                  />
                }
              >
                <motion.span
                  key={String(commentsOpen)}
                  initial={{ scale: 0.6 }}
                  animate={{ scale: 1 }}
                  transition={{ type: "spring", stiffness: 550, damping: 20 }}
                  className="flex"
                >
                  <MessageCircle className={cn("size-[18px]", commentsOpen && "fill-muted-foreground/20")} strokeWidth={1.9} />
                </motion.span>
                {formatCount(post.commentCount)}
              </TooltipTrigger>
              <TooltipContent>Comment</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void handleShare()}
                    aria-label="Copy post link"
                    className={cn(
                      "h-8 rounded-full px-2.5 text-[13px] text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-foreground",
                      copied && "text-foreground",
                    )}
                  />
                }
              >
                <motion.span
                  key={copied ? "copied" : "share"}
                  initial={{ scale: 0.5, rotate: -30 }}
                  animate={{ scale: 1, rotate: 0 }}
                  transition={{ type: "spring", stiffness: 550, damping: 20 }}
                  className="flex"
                >
                  {copied ? (
                    <Check className="size-[17px]" strokeWidth={2} />
                  ) : (
                    <Share2 className="size-[17px]" strokeWidth={1.9} />
                  )}
                </motion.span>
                {copied ? <span className="font-medium">Copied</span> : null}
              </TooltipTrigger>
              <TooltipContent>{copied ? "Copied" : "Copy link"}</TooltipContent>
            </Tooltip>
            {"score" in post ? (
              <span className="ml-auto text-xs font-medium text-muted-foreground">
                Trending score {(post as TrendingPost).score.toFixed(2)}
              </span>
            ) : null}
            {isOwn ? (
              <span className={cn("flex shrink-0 items-center gap-0.5", !("score" in post) && "ml-auto")}>
                <Link
                  href={`/editor?postId=${post.id}`}
                  aria-label="Edit post"
                  className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }), "group/edit")}
                >
                  <PenSquare className="size-4 text-muted-foreground transition-transform duration-150 group-hover/edit:-rotate-6" />
                </Link>
                {confirmDelete ? (
                  <motion.span
                    initial={{ opacity: 0, x: 6 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.16, ease: "easeOut" }}
                    className="flex items-center gap-0.5"
                  >
                    <Button variant="destructive" size="sm" disabled={deleting} onClick={() => void handleDelete()}>
                      {deleting ? "Deleting…" : "Confirm delete"}
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
                      Cancel
                    </Button>
                  </motion.span>
                ) : (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Delete post"
                    className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    onClick={() => setConfirmDelete(true)}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                )}
              </span>
            ) : null}
      </div>

      {likePrompt ? (
        <div className="pt-3">
          <UnauthenticatedPrompt message="Log in to like this post." />
        </div>
      ) : null}
      {likeError && !likeError.isUnauthorized ? (
        <p role="alert" className="pt-2 text-sm text-destructive">
          {likeError.message}
        </p>
      ) : null}

      {commentsOpen ? (
        <motion.div
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18, ease: "easeOut" }}
          className="pt-3"
        >
          <CommentSection
            postId={post.id}
            enabled={commentsOpen}
            onCountDelta={(delta) => onCommentDelta?.(post.id, delta)}
          />
        </motion.div>
      ) : null}
    </article>
  );
}
