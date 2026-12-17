"use client";

import { useCallback, useState } from "react";
import { likesApi } from "@/lib/api/endpoints";
import { ApiError } from "@/lib/api/errors";
import type { Post } from "@/lib/api/types";

type OnLikeChange = (postId: string, liked: boolean, likeCount: number) => void;

/**
 * Optimistic like/unlike for a single post. The parent owns the post
 * list; this hook applies the optimistic update, reconciles with the
 * server's authoritative likeCount, and rolls back on failure.
 */
export function useLikeToggle(post: Post, onLikeChange?: OnLikeChange) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const toggle = useCallback(async () => {
    if (pending) return;
    const nextLiked = !post.likedByMe;
    const optimisticCount = Math.max(0, post.likeCount + (nextLiked ? 1 : -1));
    onLikeChange?.(post.id, nextLiked, optimisticCount);
    setPending(true);
    setError(null);
    try {
      const result = nextLiked ? await likesApi.like(post.id) : await likesApi.unlike(post.id);
      onLikeChange?.(result.postId, result.liked, result.likeCount);
    } catch (err) {
      onLikeChange?.(post.id, post.likedByMe, post.likeCount);
      setError(err instanceof ApiError ? err : new ApiError("Failed to update like"));
    } finally {
      setPending(false);
    }
  }, [pending, post, onLikeChange]);

  return { toggle, pending, error };
}
