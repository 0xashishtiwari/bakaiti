"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowUpRight, Compass, Flame, ImagePlus, LayoutTemplate, PenSquare, Tag, X } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useCreatePost, useFeed } from "@/hooks/use-posts";
import { useTemplateCategories, useTemplates } from "@/hooks/use-templates";
import { useTrending } from "@/hooks/use-trending";
import { MemeImage } from "@/components/meme-image";
import { PostCard } from "@/components/post-card";
import { StarterCatalogueAside } from "@/components/starter-catalogue";
import { UserAvatar } from "@/components/user-avatar";
import { EmptyState, ErrorState, PostListSkeleton, UnauthenticatedPrompt } from "@/components/feedback-states";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { formatCount } from "@/lib/format";
import { ApiError, isCancellation } from "@/lib/api/errors";
import { trendingApi } from "@/lib/api/endpoints";
import { filterHarnessPosts } from "@/lib/content-filter";
import { cn } from "@/lib/utils";
import type { TemplateItem, TrendingPost } from "@/lib/api/types";

/** Mirrors the backend upload rules (JPEG/PNG/WebP, 5 MB default). */
const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

function Composer({ onCreated }: { onCreated: (postId: string) => void }) {
  const { user } = useAuth();
  const [content, setContent] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { create, pending } = useCreatePost();

  useEffect(() => {
    return () => {
      if (imagePreview) URL.revokeObjectURL(imagePreview);
    };
  }, [imagePreview]);

  const pickImage = (file: File | null) => {
    setImageError(null);
    if (!file) return;
    if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) {
      setImageError("Use a JPEG, PNG or WebP image.");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setImageError("Image is larger than 5 MB.");
      return;
    }
    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
  };

  const removeImage = () => {
    setImageFile(null);
    setImagePreview(null);
    setImageError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const text = content.trim();
    if ((!text && !imageFile) || pending) return;
    setError(null);
    setImageError(null);
    try {
      const post = imageFile
        ? await create({ type: "MEME", content: text || undefined, image: imageFile })
        : await create({ type: "TEXT", content: text });
      setContent("");
      removeImage();
      onCreated(post.id);
    } catch (err) {
      setError(err instanceof ApiError ? err : null);
    }
  };

  const alertMessage = imageError ?? error?.fieldMessage("content") ?? error?.message;

  return (
    <form onSubmit={submit} className="border-b border-border px-4 py-3 sm:px-5" aria-label="Create a post">
      <div className="flex gap-3">
        {user ? <UserAvatar user={user} size="lg" className="mt-0.5 shrink-0" /> : null}
        <div className="min-w-0 flex-1">
          <Textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="Write a post"
            rows={2}
            maxLength={2000}
            aria-label="Post content"
            aria-invalid={!!error?.fieldMessage("content")}
            className="resize-none border-0 bg-transparent px-0 py-1 text-base leading-snug shadow-none placeholder:text-muted-foreground/80 focus-visible:border-transparent focus-visible:ring-0"
          />
          {imagePreview ? (
            <motion.div
              initial={{ opacity: 0, scale: 0.92, y: 4 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={{ type: "spring", stiffness: 400, damping: 26 }}
              className="relative mt-2 w-40 max-w-full"
            >
              <MemeImage src={imagePreview} alt="Selected upload preview" maxHeight={180} eager />
              <button
                type="button"
                onClick={removeImage}
                aria-label="Remove image"
                className="absolute -top-2 -right-2 flex size-6 items-center justify-center rounded-full bg-foreground text-background shadow-sm transition-all duration-150 ease-out hover:bg-foreground/85 hover:rotate-90 active:scale-90 focus-visible:ring-2 focus-visible:ring-ring/70 focus-visible:outline-none"
              >
                <X className="size-3.5" strokeWidth={2} />
              </button>
            </motion.div>
          ) : null}
          {alertMessage ? (
            <p role="alert" className="mt-1 text-sm text-destructive">
              {alertMessage}
            </p>
          ) : null}
          <div className="mt-1 flex flex-wrap items-center gap-1">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              aria-label="Upload image"
              onChange={(e) => pickImage(e.target.files?.[0] ?? null)}
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={() => fileInputRef.current?.click()}
              className="h-8 rounded-full px-3 text-[13px] font-medium text-primary group-hover/button:[&>svg]:scale-110 hover:bg-primary/[0.08] hover:text-primary"
            >
              <ImagePlus className="size-[18px]" strokeWidth={1.9} /> Upload image
            </Button>
            <Link
              href="/editor"
              className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-primary transition-all duration-150 ease-out hover:bg-primary/[0.08] active:scale-[0.96]"
            >
              <PenSquare className="size-[17px]" strokeWidth={1.9} /> Create meme
            </Link>
            <span className="ml-auto text-xs text-muted-foreground tabular-nums">{content.length}/2000</span>
            <Button
              type="submit"
              size="sm"
              className="ml-2 h-9 rounded-full bg-foreground px-5 text-sm font-semibold text-background transition-colors duration-150 hover:bg-foreground/85"
              disabled={(!content.trim() && !imageFile) || pending}
            >
              {pending ? "Posting…" : "Post"}
            </Button>
          </div>
        </div>
      </div>
    </form>
  );
}

/** Discovery-rail panel chrome: every rail section is a raised card. */
const RAIL_PANEL = "rounded-xl border border-border bg-card p-4 shadow-card";

function RailHeading({
  title,
  href,
  linkLabel,
  icon: Icon,
}: {
  title: string;
  href: string;
  linkLabel: string;
  icon: typeof Flame;
}) {
  return (
    <div className="flex items-center justify-between">
      <h2 className="flex items-center gap-2 text-body font-bold tracking-tight">
        <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
          <Icon className="size-3.5" strokeWidth={2.1} aria-hidden />
        </span>
        {title}
      </h2>
      <Link
        href={href}
        className="rounded-sm text-caption font-medium text-muted-foreground transition-all duration-150 ease-out hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/70 focus-visible:outline-none active:scale-95"
      >
        {linkLabel}
      </Link>
    </div>
  );
}

function TrendingAside() {
  const { posts, loading, error, refetch } = useTrending(1, 5);
  return (
    <section aria-label="Trending" className={RAIL_PANEL}>
      <RailHeading title="Trending" href="/explore" linkLabel="See all" icon={Flame} />
      {loading ? (
        <div className="mt-2 space-y-1">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-[52px] w-full rounded-lg" />
          ))}
        </div>
      ) : error ? (
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {error.message}{" "}
          <button
            type="button"
            className="font-medium text-foreground underline underline-offset-2"
            onClick={() => void refetch()}
          >
            Retry
          </button>
        </p>
      ) : posts.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">Nothing trending yet.</p>
      ) : (
        <ol className="mt-1.5">
          {posts.map((post, i) => (
            <li key={post.id}>
              <Link
                href={`/posts/${post.id}`}
                className="group flex items-center gap-3 rounded-lg px-1 py-2 transition-colors duration-150 hover:bg-muted/50"
              >
                <span className="w-4 shrink-0 text-center text-[13px] font-semibold text-muted-foreground/80">
                  {i + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium group-hover:underline group-hover:decoration-foreground/25 group-hover:underline-offset-2">
                    {post.content ? post.content.split("\n")[0] : `Meme by ${post.author.displayName}`}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    @{post.author.username} · {formatCount(post.likeCount)} likes · {formatCount(post.commentCount)}{" "}
                    comments
                  </span>
                </span>
                {post.imageUrl ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={post.imageUrl}
                    alt=""
                    loading="lazy"
                    onError={(e) => {
                      e.currentTarget.style.display = "none";
                    }}
                    className="size-11 shrink-0 rounded-lg border border-border bg-muted object-cover"
                  />
                ) : null}
              </Link>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function TemplateRailItem({ template }: { template: TemplateItem }) {
  const [broken, setBroken] = useState(false);
  return (
    <li>
      <Link
        href={`/editor?templateId=${template.id}`}
        className="group flex items-center gap-3 rounded-lg px-1 py-2 transition-colors duration-150 hover:bg-muted/50"
      >
        {broken ? (
          <span className="flex size-11 shrink-0 items-center justify-center rounded-lg border border-border bg-muted" aria-hidden>
            <LayoutTemplate className="size-4 text-muted-foreground/60" />
          </span>
        ) : (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={template.imageUrl}
            alt=""
            loading="lazy"
            onError={() => setBroken(true)}
            className="size-11 shrink-0 rounded-lg border border-border bg-muted object-cover"
          />
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{template.name}</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">{template.category}</span>
        </span>
        <ArrowUpRight className="size-4 shrink-0 text-muted-foreground opacity-0 transition-all duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100" />
      </Link>
    </li>
  );
}

function TemplatesAside() {
  const { templates, loading, error } = useTemplates({ page: 1, limit: 4 });
  if (!loading && (error || templates.length === 0)) return null;
  return (
    <section aria-label="Popular templates" className={RAIL_PANEL}>
      <RailHeading title="Popular templates" href="/templates" linkLabel="See all" icon={LayoutTemplate} />
      {loading ? (
        <div className="mt-2 space-y-1">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-[52px] w-full rounded-lg" />
          ))}
        </div>
      ) : (
        <ul className="mt-1.5">
          {templates.map((template) => (
            <TemplateRailItem key={template.id} template={template} />
          ))}
        </ul>
      )}
    </section>
  );
}

function CategoriesAside() {
  const { categories } = useTemplateCategories();
  if (categories.length === 0) return null;
  return (
    <section aria-label="Template categories" className={RAIL_PANEL}>
      <h2 className="flex items-center gap-2 text-body font-bold tracking-tight">
        <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
          <Tag className="size-3.5" strokeWidth={2.1} aria-hidden />
        </span>
        Categories
      </h2>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {categories.slice(0, 12).map((category) => (
          <Link
            key={category}
            href={`/templates?category=${encodeURIComponent(category)}`}
            className="rounded-full border border-border px-3 py-1 text-[13px] font-medium text-muted-foreground transition-all duration-150 ease-out hover:-translate-y-px hover:border-foreground/30 hover:text-foreground active:scale-95"
          >
            {category}
          </Link>
        ))}
      </div>
    </section>
  );
}

const FEED_TABS = [
  { value: "for-you", label: "For You" },
  { value: "trending", label: "Trending" },
] as const;

type FeedTab = (typeof FEED_TABS)[number]["value"];

function EndOfFeed({ isAuthenticated }: { isAuthenticated: boolean }) {
  return (
    <div className="flex flex-col items-center px-5 py-10 text-center">
      <motion.span
        initial={{ scale: 0.6, rotate: -12 }}
        whileInView={{ scale: 1, rotate: 0 }}
        viewport={{ once: true }}
        whileHover={{ rotate: -8, scale: 1.1 }}
        transition={{ type: "spring", stiffness: 400, damping: 22 }}
        className="flex size-11 items-center justify-center rounded-full bg-muted"
      >
        <Compass className="size-5 text-muted-foreground" strokeWidth={1.8} aria-hidden />
      </motion.span>
      <h2 className="mt-3 text-body font-semibold">You&apos;re all caught up</h2>
      <p className="mt-1 max-w-sm text-sm leading-relaxed text-muted-foreground">
        New posts will show up here as people share them. Explore what&apos;s trending, pick a template, or make
        the next one yourself.
      </p>
      <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
        <Link href="/explore" className={buttonVariants({ variant: "outline", size: "sm" })}>
          Explore trending
        </Link>
        <Link href="/templates" className={buttonVariants({ size: "sm" })}>
          Browse templates
        </Link>
        {isAuthenticated ? (
          <Link href="/editor" className={buttonVariants({ variant: "ghost", size: "sm" })}>
            Create a meme
          </Link>
        ) : null}
      </div>
    </div>
  );
}

const TRENDING_LIMIT = 20;

/** Trending tab: GET /trending accumulated page by page (rank = position). */
function TrendingFeed() {
  const { user, status } = useAuth();
  const isAuthenticated = status === "authenticated" && !!user;
  const [posts, setPosts] = useState<TrendingPost[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    trendingApi
      .get({ page, limit: TRENDING_LIMIT })
      .then((result) => {
        if (cancelled) return;
        const visible = filterHarnessPosts(result.posts);
        setPosts((prev) =>
          page === 1
            ? visible
            : [...prev, ...visible.filter((p) => !prev.some((x) => x.id === p.id))],
        );
        setTotalPages(result.totalPages);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled && !isCancellation(err)) {
          setError(err instanceof ApiError ? err : new ApiError("Failed to load trending posts"));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
          setLoadingMore(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [page, refreshKey]);

  const retry = () => {
    setPosts([]);
    setPage(1);
    setLoading(true);
    setError(null);
    setRefreshKey((k) => k + 1);
  };

  const loadMore = () => {
    if (page < totalPages && !loading && !loadingMore) {
      setLoadingMore(true);
      setPage((p) => p + 1);
    }
  };

  const applyLike = useCallback((postId: string, liked: boolean, likeCount: number) => {
    setPosts((prev) => prev.map((p) => (p.id === postId ? { ...p, likedByMe: liked, likeCount } : p)));
  }, []);

  const applyCommentDelta = useCallback((postId: string, delta: number) => {
    setPosts((prev) =>
      prev.map((p) => (p.id === postId ? { ...p, commentCount: Math.max(0, p.commentCount + delta) } : p)),
    );
  }, []);

  const removePost = useCallback((postId: string) => {
    setPosts((prev) => prev.filter((p) => p.id !== postId));
  }, []);

  if (loading) return <PostListSkeleton count={3} />;

  if (error && posts.length === 0) {
    return (
      <div className="px-4 py-6 sm:px-5">
        <ErrorState error={error} title="Couldn’t load trending posts" onRetry={retry} />
      </div>
    );
  }

  if (posts.length === 0) {
    return (
      <EmptyState
        title="Nothing trending yet"
        description="Posts with the most likes and comments from the last 30 days will appear here."
      >
        <Link href="/explore" className={buttonVariants({ size: "sm" })}>
          Open Explore
        </Link>
      </EmptyState>
    );
  }

  return (
    <>
      {posts.map((post, i) => (
        <motion.div
          key={post.id}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, delay: Math.min(i * 0.04, 0.25), ease: "easeOut" }}
        >
          <PostCard
            post={post}
            rank={i + 1}
            onLikeChange={applyLike}
            onCommentDelta={applyCommentDelta}
            onDelete={removePost}
          />
        </motion.div>
      ))}
      {error ? (
        <div className="flex flex-col items-center gap-2 px-4 py-4 text-center">
          <p className="text-sm text-muted-foreground">{error.message}</p>
          <Button type="button" variant="outline" size="sm" className="h-8 rounded-full px-4 text-[13px] font-medium" onClick={retry}>
            Try again
          </Button>
        </div>
      ) : page < totalPages ? (
        <div className="flex justify-center px-4 py-5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 rounded-full px-5 text-[13px] font-medium"
            disabled={loadingMore}
            onClick={loadMore}
          >
            {loadingMore ? "Loading…" : "Load more posts"}
          </Button>
        </div>
      ) : (
        <EndOfFeed isAuthenticated={isAuthenticated} />
      )}
    </>
  );
}

export default function FeedPage() {
  const { user, status, error: authError, refresh } = useAuth();
  const isAuthenticated = status === "authenticated" && !!user;
  const {
    posts,
    hasMore,
    loading,
    loadingMore,
    error,
    refetch,
    loadMore,
    applyLike,
    applyCommentDelta,
    removePost,
  } = useFeed();
  const [createdPostId, setCreatedPostId] = useState<string | null>(null);
  const [tab, setTab] = useState<FeedTab>("for-you");

  const handleCreated = (postId: string) => {
    setCreatedPostId(postId);
    void refetch();
  };

  return (
    <div className="grid w-full flex-1 grid-cols-[minmax(0,1fr)] sm:px-5 lg:grid-cols-[minmax(0,680px)_320px] lg:gap-10">
      {/* Timeline — anchored right after the sidebar; leftover viewport
          space sits after the discovery rail, never between sidebar and feed. */}
      <div className="min-w-0 bg-card sm:border-x sm:border-border max-lg:mx-auto max-lg:w-full max-lg:max-w-[680px]">
        <div className="sticky top-14 z-20 border-b border-border bg-card/90 backdrop-blur md:top-0">
          <h1 className="px-4 pt-3.5 text-title leading-title font-bold tracking-[-0.02em] sm:px-5">Home</h1>
          {/* Only tabs backed by real endpoints: For You = GET /posts
              (newest-first; there is no sort param, so a separate Latest
              tab would duplicate it) and Trending = GET /trending.
              Following does not exist in the API yet. */}
          <div role="tablist" aria-label="Home feed" className="mt-1 flex px-2 sm:px-3">
            {FEED_TABS.map(({ value, label }) => {
              const selected = tab === value;
              return (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  id={`feed-tab-${value}`}
                  aria-selected={selected}
                  aria-controls={`feed-panel-${value}`}
                  onClick={() => {
                    setTab(value);
                    setCreatedPostId(null);
                  }}
                  className={cn(
                    "relative flex-1 px-3 py-3 text-sm transition-[color,transform] duration-150 ease-out active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-ring/70 focus-visible:outline-none",
                    selected
                      ? "font-semibold text-foreground"
                      : "font-medium text-muted-foreground hover:text-foreground",
                  )}
                >
                  {label}
                  {selected ? (
                    <motion.span
                      layoutId="feed-tab-underline"
                      className="absolute inset-x-0 -bottom-px mx-auto h-[3px] w-14 rounded-full bg-primary"
                      transition={{ type: "spring", stiffness: 500, damping: 40, mass: 0.6 }}
                    />
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>

        {tab === "for-you" ? (
          status === "loading" ? (
          <div className="border-b border-border px-4 py-4 sm:px-5">
            <Skeleton className="h-24 rounded-lg" />
          </div>
        ) : isAuthenticated ? (
          <>
            <Composer onCreated={handleCreated} />
            {createdPostId ? (
              <motion.p
                role="status"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, ease: "easeOut" }}
                className="border-b border-border px-4 py-2.5 text-sm text-muted-foreground sm:px-5"
              >
                Your post is live.{" "}
                <Link href={`/posts/${createdPostId}`} className="font-semibold text-foreground underline underline-offset-2">
                  View it
                </Link>
              </motion.p>
            ) : null}
          </>
          ) : status === "error" ? (
            <div className="border-b border-border px-4 py-3.5 sm:px-5">
              <ErrorState error={authError} title="Couldn't check your session" onRetry={() => void refresh()} />
            </div>
          ) : (
            <div className="border-b border-border px-4 py-3.5 sm:px-5">
              <UnauthenticatedPrompt message="Log in to post, like and comment. Browsing is open to everyone." />
            </div>
          )
        ) : null}

        {tab === "trending" ? (
          <div role="tabpanel" id="feed-panel-trending" aria-labelledby="feed-tab-trending">
            <TrendingFeed />
          </div>
        ) : (
          <div role="tabpanel" id="feed-panel-for-you" aria-labelledby="feed-tab-for-you">
        {loading ? (
          <PostListSkeleton count={3} />
        ) : error ? (
          <div className="px-4 py-6 sm:px-5">
            <ErrorState error={error} title="Couldn’t load the feed" onRetry={() => void refetch()} />
          </div>
        ) : posts.length === 0 ? (
          <EmptyState title="No posts yet" description="The feed is empty. Publish the first meme or text post.">
            {isAuthenticated ? (
              <Link href="/editor" className={buttonVariants({ size: "sm" })}>
                Create a meme
              </Link>
            ) : (
              <Link href="/register" className={buttonVariants({ size: "sm" })}>
                Create an account
              </Link>
            )}
          </EmptyState>
        ) : (
          <>
            {posts.map((post, i) => (
              <motion.div
                key={post.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, delay: Math.min(i * 0.04, 0.25), ease: "easeOut" }}
              >
                <PostCard
                  post={post}
                  onLikeChange={applyLike}
                  onCommentDelta={applyCommentDelta}
                  onDelete={removePost}
                />
              </motion.div>
            ))}
            {hasMore ? (
              <div className="flex justify-center px-4 py-5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9 rounded-full px-5 text-[13px] font-medium"
                  disabled={loadingMore}
                  onClick={loadMore}
                >
                  {loadingMore ? "Loading…" : "Load more posts"}
                </Button>
              </div>
            ) : (
              <EndOfFeed isAuthenticated={isAuthenticated} />
            )}
          </>
        )}
          </div>
        )}
      </div>

      {/* Discovery: second column on desktop; below the feed on tablet/mobile
          (same single mount — no hidden duplicate fetches). */}
      <aside
        className="mx-auto w-full min-w-0 max-w-[680px] space-y-4 px-4 pt-8 pb-12 sm:px-5 lg:sticky lg:top-6 lg:h-fit lg:max-w-none lg:self-start lg:px-0 lg:pt-1 lg:pb-0"
        aria-label="Discovery"
      >
        <TrendingAside />
        <TemplatesAside />
        <CategoriesAside />
        <StarterCatalogueAside />
      </aside>
    </div>
  );
}
