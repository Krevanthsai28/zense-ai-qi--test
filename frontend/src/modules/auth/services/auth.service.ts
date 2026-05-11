/**
 * Real auth service — backed by the Node/Express backend.
 *
 * Flow:
 *   - On app start, AuthProvider calls `fetchMe()` with whatever token is
 *     available (env-hardcoded or stored from a prior login). If valid,
 *     returns the user; if 401, the user is unauthenticated.
 *   - `login(email, password)` issues a real session and stores the access
 *     token in localStorage. The apiClient picks it up on the next request.
 *   - `logout()` revokes the session server-side and clears the local token.
 *
 * Backend role enum (`ADMIN`|`MANAGER`|...) is normalised to the frontend's
 * lowercase `Role` so consumer components don't change.
 */

import {
  apiGet,
  apiPost,
  setAuthToken,
  clearAuthToken,
  ApiRequestError,
} from "@/lib/apiClient";
import type { Role, User } from "../types";

interface BackendUserDTO {
  id: string;
  email: string;
  name: string;
  role: "ADMIN" | "MANAGER" | "TESTER" | "VIEWER";
  tenantId: string;
}

interface LoginResponse {
  user: BackendUserDTO;
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: string;
  refreshTokenExpiresAt: string;
}

const ROLE_MAP: Record<BackendUserDTO["role"], Role> = {
  ADMIN: "admin",
  MANAGER: "manager",
  TESTER: "tester",
  VIEWER: "viewer",
};

function toUser(dto: BackendUserDTO): User {
  return {
    id: dto.id,
    name: dto.name,
    email: dto.email,
    role: ROLE_MAP[dto.role],
    tenantId: dto.tenantId,
  };
}

/**
 * Fetch the current user. Returns `null` on 401 (no/invalid token) — anything
 * else (network error, 500, ...) is rethrown so the caller can decide.
 */
export async function fetchMe(): Promise<User | null> {
  try {
    const dto = await apiGet<BackendUserDTO>("/auth/me");
    return toUser(dto);
  } catch (err) {
    if (err instanceof ApiRequestError && err.status === 401) return null;
    throw err;
  }
}

export async function login(email: string, password: string): Promise<User> {
  const result = await apiPost<LoginResponse>("/auth/login", { email, password });
  setAuthToken(result.accessToken);
  return toUser(result.user);
}

export async function logout(): Promise<void> {
  try {
    await apiPost<void>("/auth/logout");
  } catch {
    // Best-effort — even if the server call fails, clear locally so the UI updates.
  }
  clearAuthToken();
}
