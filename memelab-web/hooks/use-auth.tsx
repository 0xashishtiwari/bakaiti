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
  /** Resolve the session from GET /auth/me again. */
  refresh: () => Promise<void>;
  login: (input: LoginInput) => Promise<PublicUser>;
  register: (input: RegisterInput) => Promise<PublicUser>;
  logout: () => Promise<void>;
  setUser: (user: PublicUser | null) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [error, setError] = useState<ApiError | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    try {
      const { user: me } = await authApi.me();
      if (!mounted.current) return;
      setUser(me);
      setStatus("authenticated");
      setError(null);
    } catch (err) {
      if (isCancellation(err) || !mounted.current) return;
      const apiError = err instanceof ApiError ? err : new ApiError("Failed to load session");
      setUser(null);
      setError(apiError);
      // 401 simply means "not logged in"; anything else is a real failure.
      setStatus(apiError.isUnauthorized ? "unauthenticated" : "error");
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    authApi
      .me()
      .then(({ user: me }) => {
        if (cancelled || !mounted.current) return;
        setUser(me);
        setStatus("authenticated");
        setError(null);
      })
      .catch((err: unknown) => {
        if (cancelled || isCancellation(err) || !mounted.current) return;
        const apiError = err instanceof ApiError ? err : new ApiError("Failed to load session");
        setUser(null);
        setError(apiError);
        setStatus(apiError.isUnauthorized ? "unauthenticated" : "error");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      if (!mounted.current) return;
      setUser(null);
      setStatus("unauthenticated");
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  const login = useCallback(async (input: LoginInput) => {
    const { user: loggedIn } = await authApi.login(input);
    setUser(loggedIn);
    setStatus("authenticated");
    setError(null);
    return loggedIn;
  }, []);

  const register = useCallback(async (input: RegisterInput) => {
    const { user: created } = await authApi.register(input);
    setUser(created);
    setStatus("authenticated");
    setError(null);
    return created;
  }, []);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } finally {
      setUser(null);
      setStatus("unauthenticated");
      setError(null);
    }
  }, []);

  const updateUser = useCallback((next: PublicUser | null) => {
    setUser(next);
    setStatus(next ? "authenticated" : "unauthenticated");
  }, []);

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
