"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { commentsApi } from "@/lib/api/endpoints";
import { ApiError, isCancellation } from "@/lib/api/errors";
import type { CommentItem } from "@/lib/api/types";

interface CommentsState {
  comments: CommentItem[];
  nextCursor: string | null;
  hasMore: boolean;
  loading: boolean;
  loadingMore: boolean;
  error: ApiError | null;
}

/**
 * Comments for one post: GET /posts/:postId/comments (oldest first,
 * cursor pagination), plus create/delete mutations.
 * `enabled` defers fetching until the section is opened.
 */
export function useComments(postId: string, enabled: boolean, limit = 20) {
  const [state, setState] = useState<CommentsState>({
    comments: [],
    nextCursor: null,
    hasMore: false,
    loading: false,
    loadingMore: false,
    error: null,
  });
  const [pending, setPending] = useState(false);
  const [mutationError, setMutationError] = useState<ApiError | null>(null);
  const fetchedFor = useRef<string | null>(null);

  const load = useCallback(
    async (cursor: string | undefined, append: boolean) => {
      setState((s) => ({ ...s, loading: !append, loadingMore: append, error: null }));
      try {
        const page = await commentsApi.list(postId, { limit, cursor });
        setState((s) => ({
          comments: append ? [...s.comments, ...page.comments] : page.comments,
          nextCursor: page.nextCursor,
          hasMore: page.hasMore,
          loading: false,
          loadingMore: false,
          error: null,
        }));
      } catch (err) {
        if (isCancellation(err)) return;
        setState((s) => ({
          ...s,
          loading: false,
          loadingMore: false,
          error: err instanceof ApiError ? err : new ApiError("Failed to load comments"),
        }));
      }
    },
    [postId, limit],
  );

  useEffect(() => {
    if (enabled && fetchedFor.current !== postId) {
      fetchedFor.current = postId;
      void load(undefined, false);
    }
  }, [enabled, load, postId]);

  const loadMore = useCallback(() => {
    if (state.nextCursor && state.hasMore && !state.loadingMore) {
      void load(state.nextCursor, true);
    }
  }, [load, state.nextCursor, state.hasMore, state.loadingMore]);

  const addComment = useCallback(
    async (content: string): Promise<CommentItem> => {
      setPending(true);
      setMutationError(null);
      try {
        const { comment } = await commentsApi.create(postId, { content });
        setState((s) => ({ ...s, comments: [...s.comments, comment] }));
        return comment;
      } catch (err) {
        const apiError = err instanceof ApiError ? err : new ApiError("Failed to post comment");
        setMutationError(apiError);
        throw apiError;
      } finally {
        setPending(false);
      }
    },
    [postId],
  );

  const deleteComment = useCallback(async (commentId: string): Promise<void> => {
    setMutationError(null);
    try {
      await commentsApi.remove(commentId);
      setState((s) => ({ ...s, comments: s.comments.filter((c) => c.id !== commentId) }));
    } catch (err) {
      const apiError = err instanceof ApiError ? err : new ApiError("Failed to delete comment");
      setMutationError(apiError);
      throw apiError;
    }
  }, []);

  return { ...state, loadMore, addComment, deleteComment, pending, mutationError, refetch: () => load(undefined, false) };
}
