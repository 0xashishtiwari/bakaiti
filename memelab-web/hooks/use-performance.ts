"use client";

import { useCallback, useEffect, useState } from "react";
import { aiMemesApi } from "@/lib/api/endpoints";
import { ApiError, isCancellation } from "@/lib/api/errors";
import type { PerformanceDashboard } from "@/lib/api/types";

/** Admin AI-meme performance dashboard (latest snapshot per published post). */
export function usePerformanceDashboard() {
  const [dashboard, setDashboard] = useState<PerformanceDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);

  const refetch = useCallback(async () => {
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
  }, []);

  useEffect(() => {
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
  }, []);

  return { dashboard, loading, error, refetch };
}
