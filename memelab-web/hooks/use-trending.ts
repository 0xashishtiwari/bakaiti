"use client";

import { useCallback, useEffect, useState } from "react";
import { trendingApi } from "@/lib/api/endpoints";
import { ApiError, isCancellation } from "@/lib/api/errors";
import type { TrendingPost } from "@/lib/api/types";
import { filterHarnessPosts } from "@/lib/content-filter";

/** GET /trending with offset pagination; posts carry a ranking score. */
export function useTrending(page = 1, limit = 20) {
  const [posts, setPosts] = useState<TrendingPost[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);

  const refetch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await trendingApi.get({ page, limit });
      setPosts(filterHarnessPosts(result.posts));
      setTotal(result.total);
      setTotalPages(result.totalPages);
    } catch (err) {
      if (!isCancellation(err)) {
        setError(err instanceof ApiError ? err : new ApiError("Failed to load trending posts"));
      }
    } finally {
      setLoading(false);
    }
  }, [page, limit]);

  const queryKey = `${page}|${limit}`;
  const [prevQueryKey, setPrevQueryKey] = useState(queryKey);
  if (prevQueryKey !== queryKey) {
    setPrevQueryKey(queryKey);
    setLoading(true);
  }

  useEffect(() => {
    let cancelled = false;
    trendingApi
      .get({ page, limit })
      .then((result) => {
        if (cancelled) return;
        setPosts(filterHarnessPosts(result.posts));
        setTotal(result.total);
        setTotalPages(result.totalPages);
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled || isCancellation(err)) return;
        setError(err instanceof ApiError ? err : new ApiError("Failed to load trending posts"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [queryKey, page, limit]);

  const applyLike = useCallback((postId: string, liked: boolean, likeCount: number) => {
    setPosts((posts) =>
      posts.map((p) => (p.id === postId ? { ...p, likedByMe: liked, likeCount } : p)),
    );
  }, []);

  const applyCommentDelta = useCallback((postId: string, delta: number) => {
    setPosts((posts) =>
      posts.map((p) => (p.id === postId ? { ...p, commentCount: Math.max(0, p.commentCount + delta) } : p)),
    );
  }, []);

  return { posts, total, totalPages, page, limit, loading, error, refetch, applyLike, applyCommentDelta };
}
