import { test } from "node:test";
import assert from "node:assert/strict";

test("bypass auth login succeeds with the seeded admin credentials", async () => {
  process.env["NODE_ENV"] = "development";
  process.env["BYPASS_AUTH"] = "true";
  process.env["DEFAULT_ADMIN_EMAIL"] = "admin@local.dev";
  process.env["DEFAULT_ADMIN_PASSWORD"] = "admin123";

  const { authService } = await import("./auth.service.js");

  const result = await authService.login({
    email: "admin@local.dev",
    password: "admin123",
  });

  assert.equal(result.user.email, "admin@local.dev");
  assert.equal(result.user.role, "ADMIN");
  assert.ok(result.accessToken);
  assert.ok(result.refreshToken);
});
