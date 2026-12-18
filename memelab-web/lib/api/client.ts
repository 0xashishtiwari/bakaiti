import axios, { type AxiosRequestConfig } from "axios";
import { ApiError, toApiError } from "./errors";
import type { ApiSuccess } from "./types";

/**
 * Base URL: NEXT_PUBLIC_API_URL (e.g. http://localhost:4000/api/v1).
 * The backend mounts every route under /api/v1, so a bare origin
 * (https://<api>.onrender.com) is normalized by appending it — otherwise
 * requests hit /posts, /auth/me, ... at the root and 404.
 * Authentication is an httpOnly cookie set by the backend, so every
 * request sends credentials and no token is ever stored client-side.
 */
function normalizeApiBaseUrl(raw: string): string {
  const trimmed = raw.replace(/\/+$/, "");
  if (trimmed.endsWith("/api/v1")) return trimmed;
  if (trimmed.endsWith("/api")) return `${trimmed}/v1`;
  return `${trimmed}/api/v1`;
}

const baseURL = normalizeApiBaseUrl(
  process.env.NEXT_PUBLIC_API_URL?.trim() || "http://localhost:4000/api/v1",
);

export const apiClient = axios.create({
  baseURL,
  withCredentials: true,
  timeout: 30_000,
});

/** Registered by the auth provider so any 401 clears session state. */
let unauthorizedHandler: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

function notifyUnauthorized(url: string | undefined): void {
  // Login/register/me already report their own outcome to the caller.
  if (!url || url.includes("/auth/")) return;
  unauthorizedHandler?.();
}

async function request<T>(config: AxiosRequestConfig): Promise<T> {
  try {
    const response = await apiClient.request<ApiSuccess<T>>(config);
    const body = response.data;
    if (!body || body.success !== true || !("data" in body)) {
      throw new ApiError("Unexpected response from the server", { status: response.status });
    }
    return body.data;
  } catch (error) {
    const apiError = toApiError(error);
    if (apiError.isUnauthorized) notifyUnauthorized(config.url);
    throw apiError;
  }
}

export interface RequestOptions {
  signal?: AbortSignal;
  /** Per-request timeout override (ms); defaults to the instance timeout. */
  timeout?: number;
}

export const api = {
  get<T>(url: string, params?: Record<string, unknown>, options?: RequestOptions): Promise<T> {
    return request<T>({ method: "GET", url, params, signal: options?.signal, timeout: options?.timeout });
  },
  post<T>(url: string, data?: unknown, options?: RequestOptions): Promise<T> {
    return request<T>({ method: "POST", url, data, signal: options?.signal, timeout: options?.timeout });
  },
  patch<T>(url: string, data?: unknown, options?: RequestOptions): Promise<T> {
    return request<T>({ method: "PATCH", url, data, signal: options?.signal, timeout: options?.timeout });
  },
  delete<T>(url: string, options?: RequestOptions): Promise<T> {
    return request<T>({ method: "DELETE", url, signal: options?.signal, timeout: options?.timeout });
  },
};
