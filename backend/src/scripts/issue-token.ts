/**
 * Issue a fresh access + refresh token pair for the seeded admin user.
 *
 * Usage:
 *   npm run auth:issue-token
 *   npm run auth:issue-token -- --email=other@local.dev
 *
 * Paste the printed access token into the frontend `.env.local`:
 *   NEXT_PUBLIC_API_BASE_URL=http://localhost:3001/api
 *   NEXT_PUBLIC_API_TOKEN=<accessToken>
 */
import "dotenv/config";
import pg from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";
import { signAccessToken, generateOpaqueToken, sha256Hex, dateAfter } from "../shared/utils/index.js";
import { jwtConfig } from "../config/jwt.config.js";

const pool = new pg.Pool({ connectionString: process.env["DATABASE_URL"] });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

function parseArgs(): { email?: string } {
  const out: { email?: string } = {};
  for (const arg of process.argv.slice(2)) {
    const m = /^--email=(.+)$/.exec(arg);
    if (m && m[1]) out.email = m[1];
  }
  return out;
}

async function main() {
  const { email: argEmail } = parseArgs();
  const email = argEmail || process.env["DEFAULT_ADMIN_EMAIL"] || "admin@local.dev";

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !user.isActive) {
    console.error(`✗ User '${email}' not found or inactive. Run \`npm run prisma:seed\` first.`);
    process.exit(1);
  }

  const refreshExpiresAt = dateAfter(jwtConfig.refreshTtl);
  const session = await prisma.session.create({
    data: {
      userId: user.id,
      tenantId: user.tenantId,
      expiresAt: refreshExpiresAt,
      userAgent: "cli/issue-token",
    },
  });

  const accessToken = signAccessToken({
    sub: user.id,
    tenantId: user.tenantId,
    role: user.role,
    sessionId: session.id,
  });

  const refreshToken = generateOpaqueToken();
  await prisma.refreshToken.create({
    data: {
      sessionId: session.id,
      userId: user.id,
      tokenHash: sha256Hex(refreshToken),
      expiresAt: refreshExpiresAt,
    },
  });

  const accessExpiresAt = dateAfter(jwtConfig.accessTtl);

  console.log("");
  console.log("┌─────────────────────────────────────────────────────────────");
  console.log("│ Issued tokens for");
  console.log(`│   user:      ${user.email} (${user.id})`);
  console.log(`│   tenantId:  ${user.tenantId}`);
  console.log(`│   role:      ${user.role}`);
  console.log(`│   sessionId: ${session.id}`);
  console.log("└─────────────────────────────────────────────────────────────");
  console.log("");
  console.log(`Access token (expires ${accessExpiresAt.toISOString()}):`);
  console.log(accessToken);
  console.log("");
  console.log(`Refresh token (expires ${refreshExpiresAt.toISOString()}):`);
  console.log(refreshToken);
  console.log("");
  console.log("Add to frontend/.env.local:");
  console.log("  NEXT_PUBLIC_API_BASE_URL=http://localhost:3001/api");
  console.log(`  NEXT_PUBLIC_API_TOKEN=${accessToken}`);
  console.log("");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => {
    pool.end();
  });
