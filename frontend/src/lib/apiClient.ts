/**
 * Backend API client — typed `fetch` wrapper with httpOnly cookie auth.
 *
 * Auth tokens are stored in httpOnly cookies set by the backend on login.
 * All requests use `credentials: "include"` to send cookies automatically.
 *
 * Token refresh: when a request returns 401 (the short-lived access token has
 * expired), the client makes a one-time `POST /api/auth/refresh` call and
 * replays the original request. Concurrent 401s share a single in-flight
 * refresh so the endpoint is hit once. If refresh fails, the 401 propagates and
 * the caller (e.g. AuthProvider via `fetchMe`) treats the user as logged out.
 *
 * Reads:
 *   NEXT_PUBLIC_API_BASE_URL  (default: http://localhost:3001/api)
 */

const DEFAULT_BASE_URL = "http://localhost:3001/api";

export interface ApiError extends Error {
  status: number;
  body: unknown;
}

export class ApiRequestError extends Error implements ApiError {
  status: number;
  body: unknown;
  constructor(message: string, status: number, body: unknown) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
    this.body = body;
  }
}

export interface ApiResponse<T> {
  success: true;
  data: T;
}

export interface ApiPaginatedResponse<T> {
  success: true;
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

function getBaseUrl(): string {
  return process.env.NEXT_PUBLIC_API_BASE_URL ?? DEFAULT_BASE_URL;
}

function buildUrl(path: string, query?: RequestOptions["query"]): string {
  const base = getBaseUrl().replace(/\/$/, "");
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  const url = `${base}${cleanPath}`;
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null) continue;
    params.append(k, String(v));
  }
  const qs = params.toString();
  return qs.length > 0 ? `${url}?${qs}` : url;
}

const REFRESH_PATH = "/auth/refresh";

/**
 * A single in-flight refresh shared across all callers, so a burst of
 * simultaneous 401s triggers exactly one `POST /api/auth/refresh`.
 */
let refreshInFlight: Promise<boolean> | null = null;

/**
 * Paths that must never trigger refresh-and-retry: the refresh endpoint itself
 * (would recurse) and login (a 401 there means bad credentials, not expiry).
 */
function skipsRefresh(path: string): boolean {
  const p = path.startsWith("/") ? path : `/${path}`;
  return p.startsWith("/auth/refresh") || p.startsWith("/auth/login");
}

/**
 * Attempt a one-time silent token refresh. Resolves true if the session was
 * renewed. Exported so other transports (e.g. `agentClient` SSE/multipart,
 * which build their own `fetch`) reuse the SAME in-flight refresh — the backend
 * rotates the refresh token on every call, so two concurrent refreshes would
 * make the second fail with a stale token. One shared singleton prevents that.
 */
export function refreshSession(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = fetch(buildUrl(REFRESH_PATH), {
      method: "POST",
      headers: { accept: "application/json" },
      credentials: "include",
    })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
}

async function rawRequest<T>(
  path: string,
  opts: RequestOptions = {},
  allowRefresh = true,
): Promise<T> {
  const headers: Record<string, string> = {
    accept: "application/json",
    ...(opts.body !== undefined && { "content-type": "application/json" }),
    ...opts.headers,
  };

  const init: RequestInit = {
    method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
    headers,
    credentials: "include",
  };
  if (opts.body !== undefined) init.body = JSON.stringify(opts.body);
  if (opts.signal) init.signal = opts.signal;

  const response = await fetch(buildUrl(path, opts.query), init);

  // Access token expired → silently refresh once, then replay the request.
  // `allowRefresh` is cleared on the replay so a still-401 response can't loop.
  if (response.status === 401 && allowRefresh && !skipsRefresh(path)) {
    const renewed = await refreshSession();
    if (renewed) {
      return rawRequest<T>(path, opts, false);
    }
  }

  // 204 — no body
  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  let parsed: unknown = null;
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { raw: text };
    }
  }

  if (!response.ok) {
    const message =
      (parsed as { message?: string })?.message ?? `Request failed with status ${response.status}`;
    throw new ApiRequestError(message, response.status, parsed);
  }

  return parsed as T;
}

/**
 * GET that unwraps `{ success, data }` envelope and returns the `data`.
 * Use when the endpoint returns a single resource.
 */
export async function apiGet<T>(path: string, query?: RequestOptions["query"]): Promise<T> {
  const response = await rawRequest<ApiResponse<T>>(path, { method: "GET", ...(query && { query }) });
  return response.data;
}

/** GET that unwraps a paginated envelope. */
export async function apiGetPaginated<T>(
  path: string,
  query?: RequestOptions["query"],
): Promise<ApiPaginatedResponse<T>> {
  return rawRequest<ApiPaginatedResponse<T>>(path, { method: "GET", ...(query && { query }) });
}

export async function apiPost<T>(path: string, body?: unknown): Promise<T> {
  const response = await rawRequest<ApiResponse<T>>(path, { method: "POST", body });
  return response.data;
}

export async function apiPut<T>(path: string, body?: unknown): Promise<T> {
  const response = await rawRequest<ApiResponse<T>>(path, { method: "PUT", body });
  return response.data;
}

export async function apiPatch<T>(path: string, body?: unknown): Promise<T> {
  const response = await rawRequest<ApiResponse<T>>(path, { method: "PATCH", body });
  return response.data;
}

export async function apiDelete(path: string): Promise<void> {
  await rawRequest<void>(path, { method: "DELETE" });
}

/** Raw access for streaming or unusual response shapes. */
export const apiClient = {
  baseUrl: getBaseUrl,
  request: rawRequest,
};
