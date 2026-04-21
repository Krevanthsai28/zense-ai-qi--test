import { User, Role } from "../types";

const MOCK_USERS: Record<string, User> = {
  admin: {
    id: "usr_001",
    name: "Admin User",
    email: "admin@zenseai.com",
    role: "admin",
    tenantId: "tenant_001",
  },
  manager: {
    id: "usr_002",
    name: "QA Manager",
    email: "manager@zenseai.com",
    role: "manager",
    tenantId: "tenant_001",
  },
  tester: {
    id: "usr_003",
    name: "QA Tester",
    email: "tester@zenseai.com",
    role: "tester",
    tenantId: "tenant_001",
  },
  viewer: {
    id: "usr_004",
    name: "Viewer",
    email: "viewer@zenseai.com",
    role: "viewer",
    tenantId: "tenant_001",
  },
};

const STORAGE_KEY = "zenseai_mock_auth";

export function getMockUser(role: Role = "admin"): User {
  return MOCK_USERS[role];
}

export function getStoredUser(): User | null {
  if (typeof window === "undefined") return null;
  const stored = localStorage.getItem(STORAGE_KEY);
  if (!stored) return null;
  try {
    return JSON.parse(stored) as User;
  } catch {
    return null;
  }
}

export function storeUser(user: User): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(user));
}

export function clearStoredUser(): void {
  localStorage.removeItem(STORAGE_KEY);
}

export function mockLogin(role: Role = "admin"): User {
  const user = getMockUser(role);
  storeUser(user);
  return user;
}

export function mockLogout(): void {
  clearStoredUser();
}
