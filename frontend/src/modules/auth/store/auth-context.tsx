"use client";

import { createContext, useCallback, useEffect, useState } from "react";
import type { AuthState, Role, User } from "../types";
import {
  getStoredUser,
  mockLogin,
  mockLogout,
} from "../services/mock-auth.service";

export interface AuthContextValue extends AuthState {
  login: (role?: Role) => void;
  logout: () => void;
  hasRole: (roles: Role | Role[]) => boolean;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>({
    user: null,
    isAuthenticated: false,
    isLoading: true,
  });

  useEffect(() => {
    const stored = getStoredUser();
    if (stored) {
      setState({ user: stored, isAuthenticated: true, isLoading: false });
    } else {
      // Auto-login as admin for mock
      const user = mockLogin("admin");
      setState({ user, isAuthenticated: true, isLoading: false });
    }
  }, []);

  const login = useCallback((role: Role = "admin") => {
    const user = mockLogin(role);
    setState({ user, isAuthenticated: true, isLoading: false });
  }, []);

  const logout = useCallback(() => {
    mockLogout();
    setState({ user: null, isAuthenticated: false, isLoading: false });
  }, []);

  const hasRole = useCallback(
    (roles: Role | Role[]) => {
      if (!state.user) return false;
      const roleArray = Array.isArray(roles) ? roles : [roles];
      return roleArray.includes(state.user.role);
    },
    [state.user],
  );

  return (
    <AuthContext.Provider value={{ ...state, login, logout, hasRole }}>
      {children}
    </AuthContext.Provider>
  );
}
