"use client";

import { useCallback, useEffect, useState } from "react";
import { aiMemesApi } from "@/lib/api/endpoints";
import { ApiError, isCancellation } from "@/lib/api/errors";
import type { PerformanceDashboard } from "@/lib/api/types";

/**
 * Admin AI-meme performance dashboard (latest snapshot per published post).
 * Pass `enabled: false` until the session is confirmed authenticated so
 * the admin endpoint is not called (401 noise) during auth restore.
 */
export function usePerformanceDashboard(enabled = true) {
  const [dashboard, setDashboard] = useState<PerformanceDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);

  const refetch = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    setError(null);
    try {
      const result = await aiMemesApi.getPerformanceDashboard();
      setDashboard(result.dashboard);
    } catch (err) {
      if (!isCancellation(err)) {
        setError(err instanceof ApiError ? err : new ApiError("Failed to load performance data"));
      }
    } finally {
      setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    aiMemesApi
      .getPerformanceDashboard()
      .then((result) => {
        if (cancelled) return;
        setDashboard(result.dashboard);
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled || isCancellation(err)) return;
        setError(err instanceof ApiError ? err : new ApiError("Failed to load performance data"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return { dashboard, loading, error, refetch };
}
