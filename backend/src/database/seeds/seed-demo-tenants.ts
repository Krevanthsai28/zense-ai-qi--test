import "dotenv/config";
import { randomInt } from "node:crypto";
import pg from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, UserRole } from "../../generated/prisma/client.js";
import { hashPassword } from "../../shared/utils/password.util.js";

/**
 * Seed N isolated demo tenants, each with a single ADMIN user.
 *
 * Every tenant is fully isolated by tenantId (projects, LLM/source configs,
 * pipelines, runs, prompts, preferences are all FK-scoped to the tenant), so
 * one demo user's config/projects/runs never leak into another's.
 *
 * Each tenant is wired for immediate use: all active sectors and all agents are
 * enabled via the TenantSector / TenantAgent join tables (mirrors the master
 * seed's per-tenant enablement). Sectors, agents and providers themselves are
 * global master data seeded once by seed-agents-master.ts.
 *
 * Idempotent: re-running upserts the same rows and resets each demo password to
 * the known value below. Env overrides:
 *   DEMO_COUNT         (default 30)
 *   DEMO_EMAIL_DOMAIN  (default "zensar.com")
 *   DRY_RUN=1          validate + print plan, write nothing
 */

const pool = new pg.Pool({ connectionString: process.env["DATABASE_URL"] });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

const COUNT = Number(process.env["DEMO_COUNT"] || 30);
const EMAIL_DOMAIN = process.env["DEMO_EMAIL_DOMAIN"] || "zensar.com";
const DRY_RUN = process.env["DRY_RUN"] === "1";

function tenantSlug(i: number): string { return `zensar${i}`; }
function userEmail(i: number): string { return `user${i}@${EMAIL_DOMAIN}`; }
function userName(i: number): string { return `User ${i}`; }

// Unambiguous alphabet (no 0/O/1/l/I) — copy/paste-safe, no shell/URL specials.
const PW_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
function generatePassword(len = 12): string {
  let s = "";
  for (let n = 0; n < len; n++) s += PW_ALPHABET[randomInt(PW_ALPHABET.length)];
  return s;
}

async function main() {
  if (!process.env["DATABASE_URL"]) throw new Error("DATABASE_URL is not set");

  // Global master data — must already exist (run seed-agents-master.ts first).
  const activeSectors = await prisma.sector.findMany({ where: { isActive: true } });
  const allAgents = await prisma.agent.findMany({});
  if (activeSectors.length === 0) throw new Error("No active sectors found — run the master seed first.");
  if (allAgents.length === 0) throw new Error("No agents found — run the master seed first.");

  console.log(
    `${DRY_RUN ? "[DRY RUN] " : ""}Creating ${COUNT} demo tenants ` +
    `(${activeSectors.length} sectors + ${allAgents.length} agents each), domain=@${EMAIL_DOMAIN}\n`,
  );

  const creds: Array<{ tenant: string; email: string; password: string }> = [];

  for (let i = 1; i <= COUNT; i++) {
    const slug = tenantSlug(i);
    const email = userEmail(i);

    if (DRY_RUN) {
      console.log(`[plan] tenant '${slug}' + user '${email}' (ADMIN) + ${activeSectors.length} sectors + ${allAgents.length} agents`);
      continue;
    }

    const password = generatePassword();

    const tenant = await prisma.tenant.upsert({
      where: { slug },
      update: { name: slug, isActive: true },
      create: { name: slug, slug },
    });

    const passwordHash = await hashPassword(password);
    await prisma.user.upsert({
      where: { email },
      update: { name: userName(i), role: UserRole.ADMIN, isActive: true, passwordHash, tenantId: tenant.id },
      create: { email, name: userName(i), passwordHash, role: UserRole.ADMIN, tenantId: tenant.id },
    });

    for (const sector of activeSectors) {
      await prisma.tenantSector.upsert({
        where: { tenantId_sectorId: { tenantId: tenant.id, sectorId: sector.id } },
        update: { isEnabled: true },
        create: { tenantId: tenant.id, sectorId: sector.id, isEnabled: true },
      });
    }
    for (const agent of allAgents) {
      await prisma.tenantAgent.upsert({
        where: { tenantId_agentId: { tenantId: tenant.id, agentId: agent.id } },
        update: { isEnabled: true },
        create: { tenantId: tenant.id, agentId: agent.id, isEnabled: true },
      });
    }

    creds.push({ tenant: slug, email, password });
    console.log(`✓ ${slug.padEnd(10)} ${email}`);
  }

  if (DRY_RUN) {
    console.log(`\n[DRY RUN] validated — ${COUNT} tenants would be created. No rows written.`);
    return;
  }

  console.log(`\n=== DEMO CREDENTIALS (${creds.length}) ===`);
  console.log("tenant,email,password");
  for (const c of creds) console.log(`${c.tenant},${c.email},${c.password}`);
}

main()
  .catch((e) => { console.error("Seed failed:", e); process.exitCode = 1; })
  .finally(async () => { await prisma.$disconnect(); await pool.end(); });
