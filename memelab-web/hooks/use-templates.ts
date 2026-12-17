"use client";

import { useCallback, useEffect, useState } from "react";
import { templatesApi } from "@/lib/api/endpoints";
import { ApiError, isCancellation } from "@/lib/api/errors";
import type { ListTemplatesParams, TemplateItem } from "@/lib/api/types";

/** GET /templates with offset pagination, search and category filter. */
export function useTemplates(params: ListTemplatesParams) {
  const { search, category, section, page = 1, limit = 20 } = params;
  const [templates, setTemplates] = useState<TemplateItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);

  const refetch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await templatesApi.list({ search: search || undefined, category: category || undefined, section, page, limit });
      setTemplates(result.templates);
      setTotal(result.total);
      setTotalPages(result.totalPages);
    } catch (err) {
      if (!isCancellation(err)) {
        setError(err instanceof ApiError ? err : new ApiError("Failed to load templates"));
      }
    } finally {
      setLoading(false);
    }
  }, [search, category, section, page, limit]);

  const queryKey = `${search ?? ""}|${category ?? ""}|${section ?? ""}|${page}|${limit}`;
  const [prevQueryKey, setPrevQueryKey] = useState(queryKey);
  if (prevQueryKey !== queryKey) {
    setPrevQueryKey(queryKey);
    setLoading(true);
  }

  useEffect(() => {
    let cancelled = false;
    templatesApi
      .list({ search: search || undefined, category: category || undefined, section, page, limit })
      .then((result) => {
        if (cancelled) return;
        setTemplates(result.templates);
        setTotal(result.total);
        setTotalPages(result.totalPages);
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled || isCancellation(err)) return;
        setError(err instanceof ApiError ? err : new ApiError("Failed to load templates"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [queryKey, search, category, section, page, limit]);

  return { templates, total, totalPages, page, limit, loading, error, refetch };
}

/** GET /templates/categories — distinct active categories. */
export function useTemplateCategories() {
  const [categories, setCategories] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);

  useEffect(() => {
    let cancelled = false;
    templatesApi
      .categories()
      .then(({ categories: cats }) => {
        if (!cancelled) setCategories(cats);
      })
      .catch((err) => {
        if (!cancelled && !isCancellation(err)) {
          setError(err instanceof ApiError ? err : new ApiError("Failed to load categories"));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { categories, loading, error };
}
