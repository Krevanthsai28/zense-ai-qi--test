/**
 * Real auth service — backed by the Node/Express backend.
 *
 * Flow:
 *   - On app start, AuthProvider calls `fetchMe()` using the httpOnly cookie.
 *     If valid, returns the user; if 401, the user is unauthenticated.
 *   - `login(email, password)` issues a real session — the backend sets
 *     httpOnly cookies on the response. No tokens are stored client-side.
 *   - `logout()` revokes the session server-side and clears cookies.
 */

import {
  apiGet,
  apiPost,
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
  accessTokenExpiresAt: string;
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
 * Fetch the current user. Returns `null` on 401 (no/invalid cookie) — anything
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
  return toUser(result.user);
}

export async function logout(): Promise<void> {
  try {
    await apiPost<void>("/auth/logout");
  } catch {
    // Best-effort — cookie is cleared server-side.
  }
}
