"use client";

import { useCallback, useEffect, useState } from "react";
import { aiMemesApi } from "@/lib/api/endpoints";
import { ApiError, isCancellation } from "@/lib/api/errors";
import type { GeneratedMeme } from "@/lib/api/types";

/**
 * Admin generated-meme list (Phase 4 review queue), newest first.
 * Pass `enabled: false` until the session is confirmed authenticated so
 * the admin endpoint is not called (401 noise) during auth restore.
 */
export function useAdminGeneratedMemes(status?: string, limit = 20, enabled = true) {
  const [memes, setMemes] = useState<GeneratedMeme[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);

  const queryKey = `${status ?? ""}|${limit}`;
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
      const result = await aiMemesApi.listGenerated({ status, limit });
      setMemes(result.memes);
    } catch (err) {
      if (!isCancellation(err)) {
        setError(err instanceof ApiError ? err : new ApiError("Failed to load generated memes"));
      }
    } finally {
      setLoading(false);
    }
  }, [enabled, status, limit]);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    aiMemesApi
      .listGenerated({ status, limit })
      .then((result) => {
        if (cancelled) return;
        setMemes(result.memes);
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled || isCancellation(err)) return;
        setError(err instanceof ApiError ? err : new ApiError("Failed to load generated memes"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, queryKey, status, limit]);

  return { memes, loading, error, refetch };
}
