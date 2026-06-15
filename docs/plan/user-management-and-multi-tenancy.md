# User Management & Multi-Tenancy Plan

**Status:** Draft — 2026-06-11
**Owner:** Lokesh T
**Sibling plan:** [`docs/plan/parallel-execution-remediation.md`](./parallel-execution-remediation.md) (the two should land in this order: identity/tenancy first, parallel-safety second — because the parallel-safety fixes need a trustworthy `tenantId` to scope by)

---

## 1. Why this plan exists

The Azure VM (`ze-az-qilabs1`) is about to be opened to a wider Zensar audience for sales demos. The current model has three constraints that block that rollout:

1. A user belongs to **exactly one** tenant (`User.tenantId` FK + globally-unique email). Two demo officers in different regions cannot use the same VM with their own LLM keys, because they're forced into the same tenant.
2. **Projects are tenant-scoped**, not user-scoped. There is no concept of "User A is a collaborator on a single project owned by Tenant B" — the GitHub outside-collaborator pattern.
3. **LLM keys are tenant-scoped and visible to anyone in the tenant.** A demo officer would have to paste their personal Azure Foundry key into a UI shared with everyone in their tenant.

Beyond the demo, this same VM image is the **base package** that gets cloned for client deployments. So whatever ships here must be production-grade — not a demo-only customization.

This plan describes the target identity, tenancy, and credential architecture, and a phased migration from the current state to it.

---

## 2. Confirmed current state (source-of-truth snapshot)

From a code audit of `backend/prisma/schema.prisma` and `backend/src/modules/`:

| Aspect | Current behavior | File reference |
|---|---|---|
| User → Tenant relation | One-to-many, direct FK `User.tenantId` | `schema.prisma:45` |
| User identity | Globally-unique email (one email = one user, full stop) | `schema.prisma:46` |
| Project → Tenant | Direct FK, tenant-scoped only. No collaborator/ACL table | `schema.prisma:248–274` |
| LLM config | `TenantLLMConfig` keyed by `(tenantId, providerId)`. Encrypted with single env-var `ENCRYPTION_KEY` (AES-256-GCM). Decrypted in-process per request | `schema.prisma:431–460`, `crypto.util.ts:4–24`, `llm.service.ts:34–80` |
| JWT claims | `sub` (userId), `tenantId`, `role`, `sessionId`, `type` | `jwt.util.ts:6–12` |
| Auth method | Local password (bcrypt). **No SSO**. `BYPASS_AUTH=true` dev mode loads a seeded admin user | `auth.service.ts:70–105`, `auth.middleware.ts:9–25` |
| Authorization scope | Every list endpoint filters by `tenantId` from JWT. No project-level filtering. All users in a tenant see all projects | `project.repository.ts:25–42`, `pipeline-run.repository.ts:43–54` |
| Region / workspace / team | None. Tenant is the only multi-tenancy boundary | (no model) |
| Frontend tenant switcher | None. Tenant ID lives only in JWT claim, surfaced as `User.tenantId` in `auth-context.tsx` | `auth-context.tsx:1–87` |

**Implication:** the user's existing mental model is correct — tenants exist, users live under tenants, LLM configs are shared across all users in a tenant. The change needed isn't a rewrite of that model; it's relaxing it (User can be in many tenants) and stacking project-level access on top.

---

## 3. Industry patterns (and what to copy)

Detailed source-cited research lives in the audit transcript; this is the digest:

| Pattern | Borrowed from | What we copy |
|---|---|---|
| User identity is global; org membership is a join table | GitHub, Linear, Auth0, Atlassian | Same |
| Outside collaborator = row in `ProjectMembership` *without* a corresponding `TenantMembership` row | GitHub outside collaborators, Linear guests, Notion page guests | Same — exact GitHub semantic |
| Token carries **one** active `org_id` claim at a time; switching org = re-issue token | Auth0 Organizations, GitHub | Same |
| URL contains org slug (`/orgs/acme/projects/123`); server rejects mismatch with token claim | GitHub, Linear (subdomain variant) | Path-based slug, not subdomain (avoids wildcard DNS work) |
| Identify Entra users by `(tid, oid)` not email | Microsoft Entra ID docs, all multi-tenant B2B SaaS | Same |
| JIT-provision an internal tenant on first SSO login from a new Entra tenant | Microsoft ISV automatic provisioning guide | Same |
| Map Entra **App Roles** to internal roles in the JWT (not raw group GUIDs) | Microsoft Zero Trust dev guidance | Same — avoids the 200-group token cap |
| Platform-provided LLM keys via a virtual-key/gateway pattern, regional pools | Portkey, OpenRouter, LiteLLM, Kinde, Augment Code | Same — implement as `TenantLLMConfig` rows seeded from a region's credential pool |
| Envelope encryption with KMS (KEK + per-tenant DEK), not a single env-var key | AWS Well-Architected, Microsoft Azure architecture guide | Use Azure Key Vault (Entra-native) for KEK |
| RBAC tables first, ReBAC (OpenFGA / SpiceDB) later when cross-tenant guest model gets complex | Auth0 blog, Permify | RBAC now; design API to allow swap later |

**Non-obvious finding from the research:** Auth0 (which has the most mature B2B multi-tenancy product) confirmed in [issue #1055](https://github.com/auth0/auth0-spa-js/issues/1055) that they **deliberately** do not allow silent org switching on an existing refresh token. The user must explicitly re-authorize (or hit a switch-org endpoint that mints a new token). This is the conservative choice and the one we should copy — silent context switching is an audit-trail nightmare.

---

## 4. Target architecture

### 4.1 Data model

```text
┌─────────────┐                  ┌──────────────────┐
│   Region    │                  │   IdpProvider    │
│ id, name,   │                  │ id, type=ENTRA   │
│ pool_id     │                  │ entra_tenant_id  │
└──────┬──────┘                  └────────┬─────────┘
       │                                  │
       │ 1                                │ 1
       │                                  │
       │ N                                │ N
┌──────▼──────────────────────┐  ┌────────▼────────────────────┐
│        Tenant                │  │           User               │
│ id, slug, name, region_id,   │  │ id, email, name,             │
│ idp_provider_id (nullable)   │  │ external_subject (nullable), │
│ wrapped_dek (Key Vault ref)  │  │ password_hash (nullable),    │
└──────┬───────────────────────┘  │ status                       │
       │                          └──────┬───────────────────────┘
       │                                 │
       │ many ─┐                  ┌───── many
       │       │                  │
       │       ▼                  ▼
       │  ┌──────────────────────────────────┐
       │  │      TenantMembership            │
       │  │ user_id, tenant_id, role,        │
       │  │ status, created_at               │
       │  │ UNIQUE(user_id, tenant_id)       │
       │  └──────────────────────────────────┘
       │
       │ many
       ▼
┌──────────────────────────────┐
│           Project            │
│ id, tenant_id, name, ...     │
└──────┬───────────────────────┘
       │
       │ many
       ▼
┌──────────────────────────────────┐
│       ProjectMembership          │
│ user_id, project_id, role,       │
│ source (TENANT | INVITE),        │
│ UNIQUE(user_id, project_id)      │
└──────────────────────────────────┘

(separate axis)
┌──────────────────────────────────┐
│        TenantLLMConfig           │
│ tenant_id, provider_id,          │
│ wrapped_dek_id (FK to vault),    │
│ api_key_ciphertext, api_key_hint,│
│ source (PLATFORM_POOL | BYO)     │
└──────────────────────────────────┘
```

### 4.2 Why each new model

- **Region** — names a credential pool. The platform admin pre-registers pool keys (one Azure Foundry key per region resource group) in Azure Key Vault. The `region.pool_id` is the lookup key into Key Vault.
- **IdpProvider** — represents an Entra (or future SAML/OIDC) connection. A tenant can be linked to an Entra directory so users from that directory are auto-onboarded to that tenant. Optional — a tenant can also be password-only.
- **TenantMembership** — many-to-many join with role. Replaces the current direct `User.tenantId` FK. A user can be a member of many tenants with different roles in each.
- **ProjectMembership** — stacks on top of TenantMembership. Two sources:
  - `source = TENANT` — the user is a tenant member, so they implicitly see the project (mirrors current behavior). This row may be **implicit** (computed from TenantMembership) rather than materialized — see §4.5.
  - `source = INVITE` — the user was explicitly invited to *just this project* in a tenant they don't belong to. This is the GitHub outside-collaborator case.
- **TenantLLMConfig.source** — distinguishes a platform-provided pool key (`source = PLATFORM_POOL`, key is hidden from the UI) from a customer's BYO key (`source = BYO`, customer can rotate/replace). Same encryption, different UX.

### 4.3 Identity

#### Login (Azure AD / Entra OIDC)

1. User clicks "Sign in with Microsoft". The frontend redirects to Entra's `/organizations/oauth2/v2.0/authorize` endpoint (multi-tenant app endpoint).
2. User authenticates against their home Entra directory.
3. Entra redirects to our `/auth/sso/callback` with an authorization code.
4. Backend exchanges code for ID token. From the ID token we extract: `tid` (Entra tenant ID), `oid` (Entra object ID), `email`, `name`, `roles[]` (from App Roles configured in the Entra app manifest).
5. Backend looks up `User` by `external_subject = "<tid>:<oid>"`.
   - **Found**: load the user.
   - **Not found**: create one. `password_hash` is null (SSO-only user).
6. Backend looks up `IdpProvider` by `entra_tenant_id = tid`.
   - **Found**: the user joins the tenant linked to that IdP automatically (insert `TenantMembership` if missing).
   - **Not found**: an admin must have pre-registered this Entra tenant. Either reject login with a friendly error, OR auto-create a fresh tenant in the configured region and link it. The choice depends on the deployment mode — see §4.7.
7. Backend issues an access token + refresh token bound to the **default active tenant** (first membership, or last-used tenant if cookie hints it). User can switch later.

#### Login (password — base package / client deployments)

Same as today (`auth.service.ts:70–105`), with two changes:

- Email is no longer globally unique. Login by email returns a list of users (almost always one). If there are two — e.g. the same email registered in two different Entra directories — the user must pick which identity to log in as (rare, but the schema must support it).
- After password verification, the user picks an active tenant from their memberships. If they have only one, skip the picker.

#### JWT shape — GitHub-web pattern

```jsonc
{
  "sub": "<user_id>",                    // platform user ID
  "email": "user@zensar.com",
  "tenant_memberships": [                 // full membership list, used by UI AND for authz
    { "tenant_id": "...", "slug": "acme", "role": "ADMIN" },
    { "tenant_id": "...", "slug": "beta", "role": "MEMBER" }
  ],
  "project_invites": [                    // cross-tenant guest project grants (small set, in token for speed)
    { "project_id": "...", "tenant_slug": "gamma", "role": "VIEWER" }
  ],
  "session_id": "<session_id>",
  "type": "ACCESS"
}
```

Notes:
- The session token identifies the **user**, not the active tenant. This matches GitHub's web session model.
- `tenant_memberships` is the full list. UI uses it to render the org switcher; server uses it to resolve role-in-tenant on every request.
- `project_invites` is the GitHub outside-collaborator data. Kept in the token only if the count is small (< ~30); if a user is a guest on many projects, drop this claim and do a DB lookup per request.
- No `active_tenant_id` claim. The "active tenant" is whatever the **URL** says (next section).

#### Tenant switching

Pure client-side navigation. The org switcher dropdown is just `<Link href={`/orgs/${m.slug}`}>` entries. No backend endpoint to call, no token to re-issue, no logout-loop. Two browser tabs can be in two different tenants simultaneously — they share the same session token; the server resolves the tenant for each request from the URL path.

This is GitHub's web session pattern. (GitHub's *API tokens* are owner-scoped — one token per org — but that's a separate surface; we're modeling the browser session here.)

### 4.4 Tenant context in the URL

The URL slug is the **authoritative source** of which tenant a request is for. Path shape: `https://app.zenseai-qi.com/orgs/<slug>/...` for both pages and API (`/api/orgs/<slug>/projects/...`).

Middleware on every API route:

```ts
// pseudocode
const slugFromUrl = req.params.orgSlug;
const membership = req.user.tenant_memberships.find(m => m.slug === slugFromUrl);
if (!membership) {
  // also check project_invites — user may be a cross-tenant guest on a single project in this org
  const isInvitedGuest = req.user.project_invites.some(p => p.tenant_slug === slugFromUrl);
  if (!isInvitedGuest) return res.status(403).json({ error: 'not_a_member' });
}
req.context = { tenantId: membership?.tenant_id, role: membership?.role ?? 'GUEST' };
```

Two consequences:
1. **Bookmarks just work.** `/orgs/acme/projects/123` is a stable, shareable link. If the user lands there and isn't a member of acme, they get a 403 — exactly like GitHub.
2. **Multi-tab works.** Tab A on `/orgs/acme`, Tab B on `/orgs/beta`. Same session cookie. Each request carries its own URL; the server resolves the tenant per request.

There is **no** `active_tenant_id` in the token, and no need to keep frontend state in sync with token state.

### 4.5 Project access — three layers stacked

A user can access a project if **any** of these hold:

1. `Project.tenant_id == req.user.active_tenant_id` AND the user has any `TenantMembership` for that tenant. (Implicit project membership via tenant — current behavior.)
2. There is a `ProjectMembership` row for `(user_id, project_id)` with `source = INVITE`. (GitHub outside collaborator — even if the user is not a tenant member.)
3. The user has a `TenantMembership.role = SUPER_ADMIN` for the tenant. (Platform admins / tenant owners.)

Implementation: a single helper `canAccessProject(user, project) -> bool` consulted by every project/pipeline endpoint. Today's `project.repository.ts:25–42` filters only by tenant — replace with this helper.

For list endpoints (`GET /api/projects`), the query becomes:

```sql
SELECT * FROM project p
WHERE
  -- direct tenant membership
  (p.tenant_id = $active_tenant_id AND EXISTS (
     SELECT 1 FROM tenant_membership tm
     WHERE tm.tenant_id = p.tenant_id AND tm.user_id = $user_id
  ))
  -- OR explicit project invite (across tenants)
  OR EXISTS (
     SELECT 1 FROM project_membership pm
     WHERE pm.project_id = p.id AND pm.user_id = $user_id AND pm.source = 'INVITE'
  );
```

For collaborator-only projects, the project lives in *another* tenant — when the user opens it, the URL still uses the project's actual tenant slug. The UI shows "Guest" badge instead of the user's normal role.

### 4.6 Regional LLM credential pools

#### Storage

- Azure Key Vault holds one KEK per environment (`zenseai-prod-kek`).
- Each region's pool key is stored as a **secret** in Key Vault: `llm-pool-eu-gemini`, `llm-pool-apac-azure`, etc.
- `Region` table maps region name → pool ID (the Key Vault secret name prefix).
- When the platform creates a `TenantLLMConfig` row from a pool, the actual key bytes are pulled from Key Vault, encrypted with the tenant's DEK, and stored as `api_key_ciphertext` in Postgres. The Key Vault is the source of truth for rotation; the Postgres row is a derived cache.

#### Provisioning flow (demo VM)

1. Admin pre-registers regions and their pool secrets (one-time setup).
2. A new tenant is created (either by admin invite, or JIT on first SSO login).
3. The tenant is assigned a `region_id` (admin sets this; default to a fallback region if SSO doesn't tell us).
4. Backend fetches all configured pool keys for that region, generates DEK-wrapped `TenantLLMConfig` rows.
5. The tenant's first user logs in. The agents UI shows the LLM provider as "configured by your administrator" with `apiKeyHint: "••••••••azfd"`. The user cannot read the raw key; they can only un-link (which deletes the row) or override with BYO.

#### Provisioning flow (client deployment, BYO)

1. The same `TenantLLMConfig` table is used.
2. `source = BYO`. The customer pastes their own key into the settings page. Same encryption path, just different `source` label and the user CAN see `apiKeyHint`.

#### Why this works for both demo and product

The exact same code path is used. The only difference is whether `tenant.region_id` resolves to a pool with a registered Key Vault secret. The demo VM has pools registered for `EU`, `APAC`, `US`; client deployments leave them empty. Same product, same code.

### 4.7 Encryption upgrade — envelope encryption with Azure Key Vault

Current state: single `ENCRYPTION_KEY` env var, AES-256-GCM, every `TenantLLMConfig` row encrypted under the same key.

Target state:

- **KEK**: stored in Azure Key Vault. The backend's Managed Identity (or service principal) is granted `wrapKey` / `unwrapKey` permissions only — never `read`. The KEK never leaves Key Vault.
- **DEK**: a 32-byte AES key generated per tenant on tenant creation. Plaintext DEK lives in process memory; wrapped DEK is stored on the tenant row as `wrapped_dek` (binary).
- To encrypt a value: load wrapped DEK from Postgres → ask Key Vault to unwrap it → encrypt the value with the plaintext DEK using AES-256-GCM → store ciphertext in Postgres → optionally cache the plaintext DEK in process memory for 5 minutes.
- To decrypt: same in reverse.

Migration: dual-write. For one week the backend supports BOTH old `v1:...` ciphertext (legacy ENCRYPTION_KEY) and new `v2:...` ciphertext (envelope). Lazy-migrate: on every read, re-encrypt under v2 and save back. After 7 days, all rows are v2 and the v1 code path can be deleted.

Compliance: this matches SOC 2 CC6.1 and ISO 27001 Annex A 8.24 requirements for tamper-resistant key storage. Today's single-env-var approach does not.

---

## 5. API surface changes

| Endpoint | Status | Purpose |
|---|---|---|
| `POST /api/auth/login` | Modified | Returns a list of tenant memberships; client picks active tenant on first login (or auto-picks if only one). |
| `POST /api/auth/sso/login` | New | Initiates Entra OIDC flow. |
| `GET  /api/auth/sso/callback` | New | Handles Entra redirect, JIT-creates user/tenant, issues tokens. |
| `GET  /api/auth/me` | Modified | Returns user + list of memberships. (No "active tenant" concept on the server — that's just the URL.) |
| `GET  /api/tenants` | New | Lists tenants the current user belongs to (for switcher UI). |
| `POST /api/tenants` | New | Admin creates a tenant (sets region, IdP, initial members). |
| `POST /api/tenants/:id/members` | New | Invite a user (by email) to a tenant. |
| `DELETE /api/tenants/:id/members/:userId` | New | Remove a user from a tenant. |
| `POST /api/projects/:id/collaborators` | New | Invite a user (by email) to a single project, even if they're not a tenant member (GitHub outside-collab). |
| `DELETE /api/projects/:id/collaborators/:userId` | New | Remove a collaborator. |
| `GET /api/regions` | New | Admin endpoint — lists regions and which pools are configured. |
| `POST /api/admin/regions/:id/pools/:provider` | New | Admin uploads a pool key (writes the secret to Key Vault). |
| Existing project/pipeline/agent endpoints | Modified | Switch from `tenantId`-only filter to the `canAccessProject` helper. |

---

## 6. Frontend changes

- **Org switcher** in the top nav, like GitHub's. Shows the current org (parsed from the URL slug) + a dropdown of all memberships. Selecting one is a pure `<Link href={`/orgs/${m.slug}`}>` navigation — no backend call.
- **Tenant slug in every URL** (`/orgs/<slug>/projects/123`). All `Link` components updated.
- **Onboarding flow** when an SSO user lands in a fresh tenant: a one-time setup wizard that lets them pick a region (if not auto-detected) and confirms their tenant name.
- **Project settings → Collaborators tab**: invite by email, manage roles. Hidden for non-admins.
- **Settings → LLM** changes when `source = PLATFORM_POOL`: read-only display, "Provided by your administrator", no edit button.

---

## 7. Migration from current state

Sequenced so each step is independently shippable and reversible. Use feature flags (`FEATURE_MULTI_TENANT_MEMBERSHIP`, `FEATURE_SSO`, `FEATURE_PROJECT_COLLAB`) so production traffic isn't disrupted.

### Phase 0 — Prerequisites (1 day)

- Create an Entra app registration (multi-tenant, redirect URI = `https://app.zenseai-qi.com/api/auth/sso/callback`).
- Provision an Azure Key Vault and grant the backend's Managed Identity `wrapKey`/`unwrapKey` (and `get` for region pool secrets).
- Document expected `region` values and which Azure Foundry resource group each maps to.

### Phase 1 — Schema migration without behavior change (3 days)

1. Add `TenantMembership` table. For every existing User, insert a row `(user_id, tenant_id=user.tenant_id, role=user.role, status=ACTIVE)`.
2. Add `ProjectMembership` table (empty for now — `source=TENANT` rows are implicit).
3. Add `Region`, `IdpProvider`, `wrapped_dek` columns; `region_id` on Tenant.
4. Drop the globally-unique email constraint; add a unique constraint on `(external_subject)` (nullable until SSO ships).
5. Keep the legacy `User.tenantId` column as a denormalized "home tenant" for now (we'll drop it later); add `Tenant.region_id`.

Code-side: keep using `User.tenantId` everywhere. New tables exist but aren't read yet. Deploy. Verify nothing broke.

### Phase 2 — Encryption envelope (2 days)

1. Implement the Key Vault wrap/unwrap helpers.
2. Wire dual-read: `decryptSecret` accepts both `v1:` and `v2:` formats.
3. On every TenantLLMConfig read, lazy-rewrite to `v2:`.
4. New writes are `v2:` only.
5. Deploy. After a week, drop `v1:` support and delete `ENCRYPTION_KEY` env var.

### Phase 3 — URL-based tenant context + org switcher UI (2 days)

GitHub-web pattern.

1. Add `tenant_memberships: [{tenant_id, slug, role}, ...]` claim to the JWT (refreshed on every token refresh, so role changes propagate within the refresh window).
2. Add the org slug to API URLs (`/api/orgs/:slug/projects/...`). Middleware reads the slug, finds the membership in the JWT, sets `req.context.tenantId` and `req.context.role`. Reject with 403 if no membership.
3. Migrate page URLs from `/projects/123` to `/orgs/<slug>/projects/123`. All frontend `Link`s updated.
4. Add the org-switcher dropdown in the top nav — pure client-side `<Link>` navigation, no backend call.
5. (Deferred to Phase 5) handle `project_invites` claim for cross-tenant collaborators.

After this phase a user can switch tenants. Multi-tenancy isn't useful yet because no user has more than one membership — that changes in Phase 4.

### Phase 4 — SSO + JIT tenant provisioning (5 days)

1. Implement `/auth/sso/login` and `/auth/sso/callback`.
2. JIT-create `User` from Entra `(tid, oid)`.
3. Look up `IdpProvider` by `tid`; if missing, create a fresh `Tenant` (region defaulted; admin can change later), link the IdP, add the user as `ADMIN`.
4. Backfill `external_subject` for existing users where possible (admin task — match by email).

### Phase 5 — Project collaborators (3 days)

1. Implement collaborator invite/remove endpoints.
2. Replace `tenant.repository.ts` access checks with the `canAccessProject` helper.
3. Build the "Collaborators" tab in the project settings UI.

### Phase 6 — Regional credential pools (2 days)

1. Admin UI for registering region pool keys (writes to Key Vault).
2. On tenant creation, auto-seed `TenantLLMConfig` rows from the region's pool.
3. Settings UI shows `PLATFORM_POOL` configs as read-only.

### Phase 7 — Cleanup (1 day)

1. Drop `User.tenantId` column (its data is in `TenantMembership` now).
2. Drop legacy `BYPASS_AUTH` behavior or restrict to a "demo" tenant only.
3. Delete v1 encryption helpers.

**Total ETA:** 19 engineering days. With 2 engineers in parallel where possible (Phase 2 and Phase 3 are independent), ≈ 3 calendar weeks.

---

## 8. How this satisfies each of the original requirements

| Requirement | How this plan satisfies it |
|---|---|
| Demo officers in different regions have their own LLM keys | Each region's officer gets their own tenant (JIT-created at SSO login). Region → credential pool seeds the tenant's `TenantLLMConfig` automatically. Keys never appear in the UI. |
| One user can be added as a contributor to another user's project | `ProjectMembership` with `source = INVITE`. The invited user sees the project under the *original* tenant when they switch to it from their org switcher. |
| User can switch between tenants/orgs in the UI | Phase 3 — org switcher in nav + `/auth/switch-tenant`. |
| Region-based LLM keys auto-provisioned, never shown to user | Phase 6 — `source = PLATFORM_POOL` configs are read-only in the UI; `apiKeyHint` only. |
| Same code base for demo AND productized client deployments | Demo VM has pool secrets registered in Key Vault; client deployments leave them empty and the customer pastes their own (`source = BYO`). Same model, same code. |
| Production-grade — no demo-only hacks | All changes are real schema migrations, not feature flags hiding bad code. Encryption upgraded to envelope/Key Vault to pass SOC2/ISO27001. |

---

## 9. Open questions

1. **Authz engine** — Stay on RBAC tables, or invest in OpenFGA / SpiceDB from day one? My recommendation is RBAC now (it's enough for 3 roles × 2 scope levels) but design the `canAccessProject` helper as the single chokepoint so a future swap to OpenFGA is contained. The trigger to switch: when we have >5 distinct project roles or cross-tenant guest access becomes a top-5 query in production logs.
2. **IdP scope** — Entra only, or also support Google Workspace / Okta? Entra-only is easiest given Zensar's environment. SAML support adds 5 engineering days.
3. **Real-time membership revocation.** If an admin removes a user from a tenant, the user's JWT still carries the membership until refresh (TTL ≈ 15 min). Two options: accept the window (simple, most B2B SaaS does this); or hit the DB to re-validate membership on sensitive endpoints (slower, stronger). Pick during Phase 3.
4. **Demo VM cleanup policy** — when a demo officer leaves Zensar, what happens to their tenant? Auto-archive after 90 days of inactivity? Manual prune? Decide before launch.
5. **Cross-tenant collaborator notification** — when user A invites user B to a project in tenant X, does B get an email? An in-app notification? The pattern most users expect is both. Adds ~2 days for an email/notification service if one isn't already in place.

Resolve (1)–(3) before Phase 1 starts. (4) and (5) before Phase 5.

---

## 10. Companion to the parallel-execution plan

The parallel-execution remediation in [`parallel-execution-remediation.md`](./parallel-execution-remediation.md) explicitly assumes this plan ships first. Without per-user JWT and `tenant_id` populated on every domain row, even the agents I labeled "SAFE" leak data across users (e.g., one user reading another's pipeline runs).

The correct sequencing is:

1. **This plan, Phases 1–3** (schema migration + envelope encryption + URL-based tenant + org switcher) — ≈ 7 engineering days. After this, `req.context.tenantId` is trustworthy and the parallel-safety fixes have something to scope by.
2. **Parallel-execution remediation, Wave 1** (the four small fixes) — ≈ 8 engineering days. They consume the now-trustworthy `tenantId`.
3. **This plan, Phases 4–6** (SSO, project collaborators, regional pools) — ≈ 10 days. Can run in parallel with parallel-execution Waves 2 and 3.
4. **Parallel-execution Waves 2 + 3** — ≈ 45 engineering days (15 + 30).

End-to-end with 2 engineers: ≈ 8 calendar weeks. With 4 engineers split between the two workstreams: ≈ 4–5 weeks.
