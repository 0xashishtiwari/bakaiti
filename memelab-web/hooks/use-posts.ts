"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { postsApi, usersApi } from "@/lib/api/endpoints";
import { ApiError, isCancellation } from "@/lib/api/errors";
import type { CreatePostInput, Post, UpdatePostInput } from "@/lib/api/types";
import { filterHarnessPosts } from "@/lib/content-filter";

interface CursorListState {
  posts: Post[];
  nextCursor: string | null;
  hasMore: boolean;
  loading: boolean;
  loadingMore: boolean;
  error: ApiError | null;
}

const initialState: CursorListState = {
  posts: [],
  nextCursor: null,
  hasMore: false,
  loading: true,
  loadingMore: false,
  error: null,
};

type FetchPage = (cursor: string | undefined, signal: AbortSignal) => Promise<{
  posts: Post[];
  nextCursor: string | null;
  hasMore: boolean;
}>;

function useCursorPosts(fetchPage: FetchPage, limit: number) {
  const fetchRef = useRef(fetchPage);
  fetchRef.current = fetchPage;
  const [state, setState] = useState<CursorListState>(initialState);
  const requestId = useRef(0);

  const load = useCallback(
    async (cursor: string | undefined, append: boolean) => {
      const id = ++requestId.current;
      setState((s) => ({ ...s, loading: !append, loadingMore: append, error: null }));
      try {
        const controller = new AbortController();
        const page = await fetchRef.current(cursor, controller.signal);
        if (id !== requestId.current) return;
        const visible = filterHarnessPosts(page.posts);
        setState((s) => ({
          posts: append
            ? [...s.posts, ...visible.filter((p) => !s.posts.some((x) => x.id === p.id))]
            : visible,
          nextCursor: page.nextCursor,
          hasMore: page.hasMore,
          loading: false,
          loadingMore: false,
          error: null,
        }));
      } catch (err) {
        if (isCancellation(err) || id !== requestId.current) return;
        setState((s) => ({
          ...s,
          loading: false,
          loadingMore: false,
          error: err instanceof ApiError ? err : new ApiError("Failed to load posts"),
        }));
      }
    },
    [],
  );

  useEffect(() => {
    void load(undefined, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [limit]);

  const refetch = useCallback(() => load(undefined, false), [load]);

  const loadMore = useCallback(() => {
    if (state.nextCursor && state.hasMore && !state.loadingMore) {
      void load(state.nextCursor, true);
    }
  }, [load, state.nextCursor, state.hasMore, state.loadingMore]);

  const applyLike = useCallback((postId: string, liked: boolean, likeCount: number) => {
    setState((s) => ({
      ...s,
      posts: s.posts.map((p) => (p.id === postId ? { ...p, likedByMe: liked, likeCount } : p)),
    }));
  }, []);

  const applyCommentDelta = useCallback((postId: string, delta: number) => {
    setState((s) => ({
      ...s,
      posts: s.posts.map((p) =>
        p.id === postId ? { ...p, commentCount: Math.max(0, p.commentCount + delta) } : p,
      ),
    }));
  }, []);

  const prependPost = useCallback((post: Post) => {
    setState((s) => ({ ...s, posts: [post, ...s.posts.filter((p) => p.id !== post.id)] }));
  }, []);

  const replacePost = useCallback((post: Post) => {
    setState((s) => ({ ...s, posts: s.posts.map((p) => (p.id === post.id ? post : p)) }));
  }, []);

  const removePost = useCallback((postId: string) => {
    setState((s) => ({ ...s, posts: s.posts.filter((p) => p.id !== postId) }));
  }, []);

  return { ...state, refetch, loadMore, applyLike, applyCommentDelta, prependPost, replacePost, removePost };
}

/** Home feed: GET /posts with cursor pagination. */
export function useFeed(limit = 20) {
  return useCursorPosts(
    useCallback(
      async (cursor, signal) => postsApi.list({ limit, cursor }, { signal }),
      [limit],
    ),
    limit,
  );
}

/** A user's posts on their profile: GET /users/:username/posts. */
export function useUserPosts(username: string | null, limit = 20) {
  const fetchPage: FetchPage = useCallback(
    async (cursor, signal) => {
      if (!username) return { posts: [], nextCursor: null, hasMore: false };
      return usersApi.listUserPosts(username, { limit, cursor }, { signal });
    },
    [username, limit],
  );
  const result = useCursorPosts(fetchPage, limit);
  // When the username changes, useCursorPosts refetches via its limit effect;
  // force a fresh load here for username switches.
  const previous = useRef(username);
  useEffect(() => {
    if (previous.current !== username) {
      previous.current = username;
      void result.refetch();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [username]);
  return result;
}

/** Single post detail: GET /posts/:postId (public, likedByMe when signed in). */
export function usePost(postId: string | null) {
  const [post, setPost] = useState<Post | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);

  const refetch = useCallback(async () => {
    if (!postId) return;
    setLoading(true);
    setError(null);
    try {
      const { post: fetched } = await postsApi.getById(postId);
      setPost(fetched);
    } catch (err) {
      if (!isCancellation(err)) {
        setError(err instanceof ApiError ? err : new ApiError("Failed to load post"));
      }
    } finally {
      setLoading(false);
    }
  }, [postId]);

  // Reset when navigating between posts (render-phase adjustment).
  const [prevPostId, setPrevPostId] = useState(postId);
  if (prevPostId !== postId) {
    setPrevPostId(postId);
    setPost(null);
    setLoading(true);
    setError(null);
  }

  useEffect(() => {
    if (!postId) return;
    let cancelled = false;
    postsApi
      .getById(postId)
      .then(({ post: fetched }) => {
        if (!cancelled) setPost(fetched);
      })
      .catch((err: unknown) => {
        if (!cancelled && !isCancellation(err)) {
          setError(err instanceof ApiError ? err : new ApiError("Failed to load post"));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [postId]);

  const applyLike = useCallback((liked: boolean, likeCount: number) => {
    setPost((p) => (p ? { ...p, likedByMe: liked, likeCount } : p));
  }, []);

  const applyCommentDelta = useCallback((delta: number) => {
    setPost((p) => (p ? { ...p, commentCount: Math.max(0, p.commentCount + delta) } : p));
  }, []);

  return { post, loading, error, refetch, applyLike, applyCommentDelta, setPost };
}

export function useCreatePost() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const create = useCallback(async (input: CreatePostInput): Promise<Post> => {
    setPending(true);
    setError(null);
    try {
      const { post } = await postsApi.create(input);
      return post;
    } catch (err) {
      const apiError = err instanceof ApiError ? err : new ApiError("Failed to create post");
      setError(apiError);
      throw apiError;
    } finally {
      setPending(false);
    }
  }, []);

  return { create, pending, error };
}

export function useUpdatePost() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  const update = useCallback(async (postId: string, input: UpdatePostInput): Promise<Post> => {
    setPending(true);
    setError(null);
    try {
      const { post } = await postsApi.update(postId, input);
      return post;
    } catch (err) {
      const apiError = err instanceof ApiError ? err : new ApiError("Failed to update post");
      setError(apiError);
      throw apiError;
    } finally {
      setPending(false);
    }
  }, []);

  return { update, pending, error };
}

export function useDeletePost() {
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  const remove = useCallback(async (postId: string): Promise<void> => {
    setPendingId(postId);
    setError(null);
    try {
      await postsApi.remove(postId);
    } catch (err) {
      const apiError = err instanceof ApiError ? err : new ApiError("Failed to delete post");
      setError(apiError);
      throw apiError;
    } finally {
      setPendingId(null);
    }
  }, []);

  return { remove, pendingId, error };
}
