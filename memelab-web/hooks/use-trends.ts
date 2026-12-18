"use client";

import { useCallback, useEffect, useState } from "react";
import { trendsApi } from "@/lib/api/endpoints";
import { ApiError, isCancellation } from "@/lib/api/errors";
import type { ListCandidatesParams, TrendCandidate, TrendTopic } from "@/lib/api/types";

/** Public trending topics (discovery items, newest scores first). */
export function useTrendingTopics(limit = 10) {
  const [topics, setTopics] = useState<TrendTopic[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);

  useEffect(() => {
    let cancelled = false;
    trendsApi
      .topics(limit)
      .then(({ topics: fetched }) => {
        if (!cancelled) setTopics(fetched);
      })
      .catch((err: unknown) => {
        if (!cancelled && !isCancellation(err)) {
          setError(err instanceof ApiError ? err : new ApiError("Failed to load trending topics"));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [limit]);

  return { topics, loading, error };
}

/**
 * Admin candidate list with status/category/region/search filters.
 * Pass `enabled: false` until the session is confirmed authenticated so
 * the admin endpoint is not called (401 noise) during auth restore.
 */
export function useAdminTrends(params: ListCandidatesParams & { enabled?: boolean }) {
  const { status, category, region, search, page = 1, limit = 20, enabled = true } = params;
  const [candidates, setCandidates] = useState<TrendCandidate[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);

  const queryKey = `${status ?? ""}|${category ?? ""}|${region ?? ""}|${search ?? ""}|${page}|${limit}`;
  const [prevQueryKey, setPrevQueryKey] = useState(queryKey);
  if (prevQueryKey !== queryKey) {
    setPrevQueryKey(queryKey);
    setLoading(true);
  }

  const refetch = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    setError(null);
    try {
      const result = await trendsApi.adminList({ status, category, region, search, page, limit });
      setCandidates(result.candidates);
      setTotal(result.total);
      setTotalPages(result.totalPages);
    } catch (err) {
      if (!isCancellation(err)) {
        setError(err instanceof ApiError ? err : new ApiError("Failed to load trend candidates"));
      }
    } finally {
      setLoading(false);
    }
  }, [enabled, status, category, region, search, page, limit]);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    trendsApi
      .adminList({ status, category, region, search, page, limit })
      .then((result) => {
        if (cancelled) return;
        setCandidates(result.candidates);
        setTotal(result.total);
        setTotalPages(result.totalPages);
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled || isCancellation(err)) return;
        setError(err instanceof ApiError ? err : new ApiError("Failed to load trend candidates"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, queryKey, status, category, region, search, page, limit]);

  return { candidates, total, totalPages, page, limit, loading, error, refetch };
}
