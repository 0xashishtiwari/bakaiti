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

  constructor(message: string, options?: { status?: number; errors?: ApiFieldError[]; isNetworkError?: boolean }) {
    super(message);
    this.name = "ApiError";
    this.status = options?.status ?? 0;
    this.errors = options?.errors ?? [];
    this.isNetworkError = options?.isNetworkError ?? false;
  }

  get isUnauthorized(): boolean {
    return this.status === 401;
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
      return new ApiError("Request cancelled", { isNetworkError: true });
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
  return axios.isCancel(error);
}
