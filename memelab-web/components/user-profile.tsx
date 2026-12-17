"use client";

import { useEffect, useState } from "react";
import { CalendarDays, Pencil } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { useUserPosts } from "@/hooks/use-posts";
import { usersApi } from "@/lib/api/endpoints";
import { ApiError, isCancellation } from "@/lib/api/errors";
import type { PublicUser, UpdateMeInput } from "@/lib/api/types";
import { PostCard } from "@/components/post-card";
import { UserAvatar } from "@/components/user-avatar";
import { EmptyState, ErrorState, PostListSkeleton } from "@/components/feedback-states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

function EditProfileForm({
  user,
  onSaved,
  onCancel,
}: {
  user: PublicUser;
  onSaved: (user: PublicUser) => void;
  onCancel: () => void;
}) {
  const [username, setUsername] = useState(user.username);
  const [displayName, setDisplayName] = useState(user.displayName);
  const [bio, setBio] = useState(user.bio ?? "");
  const [avatarUrl, setAvatarUrl] = useState(user.avatarUrl ?? "");
  const [error, setError] = useState<ApiError | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const input: UpdateMeInput = {};
    if (username.trim().toLowerCase() !== user.username) input.username = username.trim();
    if (displayName.trim() !== user.displayName) input.displayName = displayName.trim();
    const nextBio = bio.trim() || null;
    if (nextBio !== user.bio) input.bio = nextBio;
    const nextAvatar = avatarUrl.trim() || null;
    if (nextAvatar !== user.avatarUrl) input.avatarUrl = nextAvatar;
    if (Object.keys(input).length === 0) {
      onCancel();
      return;
    }
    setPending(true);
    setError(null);
    try {
      const { user: updated } = await usersApi.updateMe(input);
      onSaved(updated);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError("Failed to save profile"));
    } finally {
      setPending(false);
    }
  };

  return (
    <form onSubmit={submit} className="mt-4 space-y-3 rounded-xl border border-border bg-card p-4">
      {error ? (
        <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {error.errors.length > 0 ? "Please fix the highlighted fields." : error.message}
        </p>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="profile-username">Username</Label>
          <Input id="profile-username" value={username} onChange={(e) => setUsername(e.target.value)} aria-invalid={!!error?.fieldMessage("username")} className="h-9" />
          {error?.fieldMessage("username") ? <p className="text-xs text-destructive">{error.fieldMessage("username")}</p> : null}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="profile-displayName">Display name</Label>
          <Input id="profile-displayName" value={displayName} onChange={(e) => setDisplayName(e.target.value)} aria-invalid={!!error?.fieldMessage("displayName")} className="h-9" />
          {error?.fieldMessage("displayName") ? <p className="text-xs text-destructive">{error.fieldMessage("displayName")}</p> : null}
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="profile-bio">Bio</Label>
        <Textarea id="profile-bio" value={bio} onChange={(e) => setBio(e.target.value)} maxLength={160} rows={2} aria-invalid={!!error?.fieldMessage("bio")} />
        <div className="flex items-center justify-between">
          <span className="text-xs text-destructive">{error?.fieldMessage("bio")}</span>
          <span className="text-xs text-muted-foreground">{bio.length}/160</span>
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="profile-avatar">Avatar URL</Label>
        <Input id="profile-avatar" value={avatarUrl} onChange={(e) => setAvatarUrl(e.target.value)} placeholder="https://…" aria-invalid={!!error?.fieldMessage("avatarUrl")} className="h-9" />
        {error?.fieldMessage("avatarUrl") ? <p className="text-xs text-destructive">{error.fieldMessage("avatarUrl")}</p> : null}
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Saving…" : "Save changes"}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function UserProfile({ username }: { username: string }) {
  const { user: me, setUser } = useAuth();
  const [profile, setProfile] = useState<PublicUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  const [editing, setEditing] = useState(false);

  const {
    posts,
    hasMore,
    loading: postsLoading,
    loadingMore,
    error: postsError,
    loadMore,
    refetch: refetchPosts,
    applyLike,
    applyCommentDelta,
    removePost,
  } = useUserPosts(username);

  const loadProfile = async () => {
    setLoading(true);
    setError(null);
    try {
      const { user } = await usersApi.getByUsername(username);
      setProfile(user);
    } catch (err) {
      if (!isCancellation(err)) {
        setError(err instanceof ApiError ? err : new ApiError("Failed to load profile"));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    usersApi
      .getByUsername(username)
      .then(({ user }) => {
        if (!cancelled) setProfile(user);
      })
      .catch((err: unknown) => {
        if (cancelled || isCancellation(err)) return;
        setError(err instanceof ApiError ? err : new ApiError("Failed to load profile"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [username]);

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-[640px] px-4 py-6 sm:py-8">
        <PostListSkeleton count={2} />
      </div>
    );
  }

  if (error?.isNotFound) {
    return (
      <div className="mx-auto w-full max-w-[640px] px-4 py-6 sm:py-8">
        <EmptyState title="User not found" description={`@${username} doesn't exist on BAKAITI yet.`} />
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="mx-auto w-full max-w-[640px] px-4 py-6 sm:py-8">
        <ErrorState error={error} title="Could not load this profile" onRetry={loadProfile} />
      </div>
    );
  }

  const isOwn = !!me && me.id === profile.id;
  const joined = new Date(profile.createdAt).toLocaleDateString(undefined, {
    month: "long",
    day: "numeric",
    year: "numeric",
  });

  return (
    <div className="mx-auto w-full max-w-[640px] px-4 py-6 sm:py-8">
      <header className="flex items-start gap-4">
        <UserAvatar user={profile} size="xl" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-lg font-semibold tracking-tight">{profile.displayName}</h1>
          <p className="text-sm text-muted-foreground">@{profile.username}</p>
          {profile.bio ? <p className="mt-1.5 whitespace-pre-wrap text-sm">{profile.bio}</p> : null}
          <p className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            <CalendarDays className="size-3.5" /> Joined {joined}
          </p>
        </div>
        {isOwn ? (
          <Button type="button" variant="outline" size="sm" onClick={() => setEditing((v) => !v)}>
            <Pencil className="size-3.5" /> {editing ? "Close" : "Edit profile"}
          </Button>
        ) : null}
      </header>

      {isOwn && editing ? (
        <EditProfileForm
          user={profile}
          onCancel={() => setEditing(false)}
          onSaved={(updated) => {
            setProfile(updated);
            setUser(updated);
            setEditing(false);
          }}
        />
      ) : null}

      <section className="mt-8 space-y-4" aria-label="Posts">
        <h2 className="text-sm font-semibold">Posts</h2>
        {postsLoading ? (
          <PostListSkeleton count={2} />
        ) : postsError ? (
          <ErrorState error={postsError} title="Could not load posts" onRetry={refetchPosts} />
        ) : posts.length === 0 ? (
          <EmptyState
            title="No posts yet"
            description={isOwn ? "Share your first meme or text post." : "This user hasn't posted anything yet."}
          />
        ) : (
          <>
            <div className="overflow-hidden rounded-xl border border-border bg-card">
              {posts.map((post) => (
                <PostCard
                  key={post.id}
                  post={post}
                  onLikeChange={applyLike}
                  onCommentDelta={applyCommentDelta}
                  onDelete={removePost}
                />
              ))}
            </div>
            {hasMore ? (
              <div className="flex justify-center pt-2">
                <Button type="button" variant="outline" size="sm" disabled={loadingMore} onClick={loadMore}>
                  {loadingMore ? "Loading…" : "Load more posts"}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
}
