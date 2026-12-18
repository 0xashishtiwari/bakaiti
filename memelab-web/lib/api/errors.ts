import axios from "axios";
import type { ApiErrorBody, ApiFieldError } from "./types";

/**
 * Centralized API error type. Every failure from the backend envelope
 * ({ success: false, message, errors? }) and every transport failure is
 * normalized into an ApiError so UI code has one shape to handle.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly errors: ApiFieldError[];
  /** True when the request never reached the API (network / down server). */
  readonly isNetworkError: boolean;
  /** True when the caller aborted the request (AbortController / unmount). */
  readonly isCancelled: boolean;
  /** True when the request exceeded its timeout (e.g. API waking from sleep). */
  readonly isTimeout: boolean;

  constructor(
    message: string,
    options?: {
      status?: number;
      errors?: ApiFieldError[];
      isNetworkError?: boolean;
      isCancelled?: boolean;
      isTimeout?: boolean;
    },
  ) {
    super(message);
    this.name = "ApiError";
    this.status = options?.status ?? 0;
    this.errors = options?.errors ?? [];
    this.isNetworkError = options?.isNetworkError ?? false;
    this.isCancelled = options?.isCancelled ?? false;
    this.isTimeout = options?.isTimeout ?? false;
  }

  get isUnauthorized(): boolean {
    return this.status === 401;
  }

  /**
   * Transient failures worth retrying: network unreachable, timeouts
   * (free-tier API cold starts), rate limiting and 5xx responses.
   * Cancellations and 4xx client errors are never retryable.
   */
  get isRetryable(): boolean {
    return !this.isCancelled && (this.isNetworkError || this.status === 429 || this.status >= 500);
  }

  get isNotFound(): boolean {
    return this.status === 404;
  }

  /** First server message for a form field, if any. */
  fieldMessage(field: string): string | undefined {
    return this.errors.find((e) => e.field === field)?.message;
  }
}

export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;

  if (axios.isAxiosError<ApiErrorBody>(error)) {
    const body = error.response?.data;
    if (body && typeof body.message === "string") {
      return new ApiError(body.message, {
        status: error.response?.status ?? 0,
        errors: body.errors ?? [],
      });
    }
    if (error.code === "ERR_CANCELED") {
      return new ApiError("Request cancelled", { isCancelled: true });
    }
    if (error.code === "ECONNABORTED") {
      return new ApiError(
        "The server took too long to respond — it may be waking up. Please try again in a moment.",
        { isNetworkError: true, isTimeout: true },
      );
    }
    if (!error.response) {
      return new ApiError(
        "Cannot reach the BAKAITI API. Check that the backend is running and NEXT_PUBLIC_API_URL is correct.",
        { isNetworkError: true },
      );
    }
    return new ApiError(error.message || "Request failed", { status: error.response.status });
  }

  return new ApiError(error instanceof Error ? error.message : "Something went wrong");
}

export function isCancellation(error: unknown): boolean {
  // Client code receives ApiError (converted in lib/api/client), never the
  // raw axios cancel — recognize both shapes.
  return axios.isCancel(error) || (error instanceof ApiError && error.isCancelled);
}
