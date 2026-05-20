"use client";

import { createContext, useCallback, useEffect, useState } from "react";
import type { AuthState, Role, User } from "../types";
import { fetchMe, login as apiLogin, logout as apiLogout } from "../services/auth.service";
import { storeUser, clearStoredUser } from "../services/mock-auth.service";

export interface AuthContextValue extends AuthState {
  /**
   * Real login against the backend. Email/password are checked server-side;
   * on success the access token is persisted by the apiClient.
   */
  login: (email: string, password: string) => Promise<User>;
  logout: () => Promise<void>;
  /** Re-fetch the current user (useful after token rotation). */
  refresh: () => Promise<void>;
  hasRole: (roles: Role | Role[]) => boolean;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>({
    user: null,
    isAuthenticated: false,
    isLoading: true,
  });

  const applyUser = useCallback((user: User | null) => {
    if (user) {
      storeUser(user);
      setState({ user, isAuthenticated: true, isLoading: false });
    } else {
      clearStoredUser();
      setState({ user: null, isAuthenticated: false, isLoading: false });
    }
  }, []);

  // Initial load: ask the backend who we are.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const user = await fetchMe();
        if (!cancelled) applyUser(user);
      } catch {
        // Network-level failure — treat as unauthenticated; user can retry.
        if (!cancelled) applyUser(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applyUser]);

  const login = useCallback(
    async (email: string, password: string): Promise<User> => {
      const user = await apiLogin(email, password);
      applyUser(user);
      return user;
    },
    [applyUser],
  );

  const logout = useCallback(async () => {
    await apiLogout();
    applyUser(null);
  }, [applyUser]);

  const refresh = useCallback(async () => {
    const user = await fetchMe();
    applyUser(user);
  }, [applyUser]);

  const hasRole = useCallback(
    (roles: Role | Role[]) => {
      if (!state.user) return false;
      const roleArray = Array.isArray(roles) ? roles : [roles];
      return roleArray.includes(state.user.role);
    },
    [state.user],
  );

  return (
    <AuthContext.Provider value={{ ...state, login, logout, refresh, hasRole }}>
      {children}
    </AuthContext.Provider>
  );
}
