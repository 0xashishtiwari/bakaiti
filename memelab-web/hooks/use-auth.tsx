"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { authApi } from "@/lib/api/endpoints";
import { setUnauthorizedHandler } from "@/lib/api/client";
import { ApiError, isCancellation } from "@/lib/api/errors";
import type { LoginInput, PublicUser, RegisterInput } from "@/lib/api/types";

export type AuthStatus = "loading" | "authenticated" | "unauthenticated" | "error";

interface AuthContextValue {
  user: PublicUser | null;
  status: AuthStatus;
  error: ApiError | null;
  /** Resolve the session from GET /auth/me again (with retries on transient failures). */
  refresh: () => Promise<void>;
  login: (input: LoginInput) => Promise<PublicUser>;
  register: (input: RegisterInput) => Promise<PublicUser>;
  logout: () => Promise<void>;
  setUser: (user: PublicUser | null) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Backoff between session-restore attempts (ms). The deployed API runs on
 * a free Render plan that sleeps when idle: the first /auth/me after a
 * reload can time out or 502 while the service wakes up. Those failures
 * are transient — retry them instead of treating the user as logged out.
 * Only a definitive 401 from /auth/me means "no valid session".
 */
const SESSION_RETRY_DELAYS_MS = [800, 2_000, 5_000];

/** Minimum gap between silent focus revalidations. */
const FOCUS_REVALIDATE_MIN_INTERVAL_MS = 30_000;

interface LoadSessionOptions {
  signal?: AbortSignal;
  /**
   * Background re-check (focus regain, 401 notifications): never flips the
   * UI to loading/error and ignores transient failures. Only a definitive
   * 401 from /auth/me changes state.
   */
  silent?: boolean;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<PublicUser | null>(null);
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [error, setError] = useState<ApiError | null>(null);

  const userRef = useRef<PublicUser | null>(null);
  const inFlightRef = useRef<{ promise: Promise<boolean>; signal?: AbortSignal } | null>(null);
  const lastCheckedRef = useRef(0);

  const applyUser = useCallback((next: PublicUser | null, nextStatus: AuthStatus) => {
    userRef.current = next;
    setUserState(next);
    setStatus(nextStatus);
  }, []);

  /**
   * Single session loader used by mount, refresh(), focus revalidation and
   * 401 notifications. Resolves true when the session state is definitively
   * known (authenticated or unauthenticated), false on transient failure
   * or cancellation. Concurrent calls share one in-flight request.
   */
  const loadSession = useCallback(
    (options: LoadSessionOptions = {}): Promise<boolean> => {
      const inFlight = inFlightRef.current;
      if (inFlight && !inFlight.signal?.aborted) return inFlight.promise;

      const promise = (async (): Promise<boolean> => {
        const delays = options.silent ? [] : SESSION_RETRY_DELAYS_MS;
        for (let attempt = 0; ; attempt += 1) {
          if (options.signal?.aborted) return false;
          try {
            const { user: me } = await authApi.me({ signal: options.signal });
            if (options.signal?.aborted) return false;
            lastCheckedRef.current = Date.now();
            applyUser(me, "authenticated");
            setError(null);
            return true;
          } catch (err) {
            if (options.signal?.aborted || isCancellation(err)) return false;
            const apiError = err instanceof ApiError ? err : new ApiError("Failed to load session");
            lastCheckedRef.current = Date.now();
            if (apiError.isUnauthorized) {
              // Definitive answer from the API: no valid session cookie.
              applyUser(null, "unauthenticated");
              setError(null);
              return true;
            }
            if (!options.silent && apiError.isRetryable && attempt < delays.length) {
              await new Promise<void>((resolve) => setTimeout(resolve, delays[attempt]));
              continue;
            }
            if (options.silent) return false;
            setError(apiError);
            // Keep any existing session: a transient failure must never
            // visually log the user out. Only a failed initial restore
            // (no user yet) surfaces the error status with a retry affordance.
            if (!userRef.current) setStatus("error");
            return false;
          }
        }
      })();

      inFlightRef.current = { promise, signal: options.signal };
      void promise.finally(() => {
        if (inFlightRef.current?.promise === promise) inFlightRef.current = null;
      });
      return promise;
    },
    [applyUser],
  );

  const refresh = useCallback(async () => {
    // Show the loader only when there is no session to preserve; a
    // background refresh of an authenticated session must not flash UI.
    if (!userRef.current) setStatus("loading");
    await loadSession();
  }, [loadSession]);

  // Initial session restore on mount/reload (aborted on unmount/remount).
  useEffect(() => {
    const controller = new AbortController();
    void loadSession({ signal: controller.signal });
    return () => controller.abort();
  }, [loadSession]);

  // Any 401 from a non-auth endpoint asks for re-verification; only
  // /auth/me itself may clear the session, so a stale in-flight request
  // fired during reload cannot log the user out on its own.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      void loadSession({ silent: true });
    });
    return () => setUnauthorizedHandler(null);
  }, [loadSession]);

  // Returning to the tab silently revalidates an authenticated session
  // (catches server-side expiry); transient failures keep the session.
  useEffect(() => {
    const revalidate = () => {
      if (document.visibilityState !== "visible") return;
      if (!userRef.current) return;
      if (Date.now() - lastCheckedRef.current < FOCUS_REVALIDATE_MIN_INTERVAL_MS) return;
      void loadSession({ silent: true });
    };
    window.addEventListener("focus", revalidate);
    document.addEventListener("visibilitychange", revalidate);
    return () => {
      window.removeEventListener("focus", revalidate);
      document.removeEventListener("visibilitychange", revalidate);
    };
  }, [loadSession]);

  const login = useCallback(
    async (input: LoginInput) => {
      const { user: loggedIn } = await authApi.login(input);
      lastCheckedRef.current = Date.now();
      applyUser(loggedIn, "authenticated");
      setError(null);
      return loggedIn;
    },
    [applyUser],
  );

  const register = useCallback(
    async (input: RegisterInput) => {
      const { user: registered } = await authApi.register(input);
      lastCheckedRef.current = Date.now();
      applyUser(registered, "authenticated");
      setError(null);
      return registered;
    },
    [applyUser],
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // The user asked to log out; clear local state even if the request
      // failed (e.g. the API was unreachable). A still-valid cookie would
      // be re-detected by the next session restore.
    } finally {
      applyUser(null, "unauthenticated");
      setError(null);
    }
  }, [applyUser]);

  const updateUser = useCallback(
    (next: PublicUser | null) => {
      applyUser(next, next ? "authenticated" : "unauthenticated");
    },
    [applyUser],
  );

  return (
    <AuthContext.Provider value={{ user, status, error, refresh, login, register, logout, setUser: updateUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within <AuthProvider>");
  return ctx;
}
