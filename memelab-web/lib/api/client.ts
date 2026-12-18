import axios, { type AxiosRequestConfig } from "axios";
import { ApiError, toApiError } from "./errors";
import type { ApiSuccess } from "./types";

/**
 * Base URL: same-origin "/api/v1". Requests are proxied server-side to
 * the Render API by the rewrite in next.config.ts (backend-for-frontend),
 * so the httpOnly session cookie is first-party to this origin. Calling
 * the API cross-origin from the browser makes the cookie third-party:
 * browsers drop it unless SameSite=None; Secure (the deployed API sets
 * SameSite=Lax, which is never sent on cross-site fetch), so every
 * reload looked logged out with a 401 from /auth/me.
 * Authentication is an httpOnly cookie set by the backend, so every
 * request sends credentials and no token is ever stored client-side.
 */
const baseURL = "/api/v1";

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
