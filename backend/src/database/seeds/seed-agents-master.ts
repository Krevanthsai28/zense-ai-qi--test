import "dotenv/config";
import pg from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import {
  PrismaClient,
  AgentTransport,
  UserRole,
  SourceCategory,
  AuthMethod,
} from "../../generated/prisma/client.js";
import { hashPassword } from "../../shared/utils/password.util.js";

const pool = new pg.Pool({ connectionString: process.env["DATABASE_URL"] });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

// ─── Agent registry ───────────────────────────────────────
// `code` is a kebab-case slug used in URLs (`/api/agents/:code/execute`).
// `baseUrlEnv` is the env-var name the backend reads for the upstream URL.
// `transport` is the primary protocol the backend uses to talk to it.

interface AgentSeed {
  code: string;
  name: string;
  description: string;
  baseUrlEnv: string | null;
  transport: AgentTransport;
}

// ─── LLM Provider registry ────────────────────────────────

interface LLMProviderSeed {
  code: string;
  name: string;
  description: string;
  supportedModels: string[];
  defaultModel: string;
  requiresEndpoint?: boolean;
  supportsEmbeddings?: boolean;
}

const LLM_PROVIDERS: LLMProviderSeed[] = [
  {
    code: "google",
    name: "Google Gemini",
    description: "Google's Gemini family of multimodal foundation models",
    supportedModels: ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"],
    defaultModel: "gemini-2.5-flash",
    supportsEmbeddings: true,
  },
  {
    code: "openai",
    name: "OpenAI",
    description: "GPT family — fast, capable, multimodal",
    supportedModels: ["gpt-4o", "gpt-4-turbo", "gpt-3.5-turbo"],
    defaultModel: "gpt-4o",
    supportsEmbeddings: true,
  },
  {
    code: "anthropic",
    name: "Anthropic Claude",
    description: "Claude — long-context, high-quality reasoning",
    supportedModels: ["claude-sonnet-4-6", "claude-opus-4-6", "claude-haiku-4-5"],
    defaultModel: "claude-sonnet-4-6",
  },
  {
    code: "meta-llama",
    name: "Meta Llama",
    description: "Llama open-weight models",
    supportedModels: ["llama-3.3-70b", "llama-3.1-8b"],
    defaultModel: "llama-3.3-70b",
  },
  {
    code: "mistral",
    name: "Mistral AI",
    description: "Mistral hosted models",
    supportedModels: ["mistral-large-latest", "mistral-medium-latest"],
    defaultModel: "mistral-large-latest",
  },
  {
    code: "cohere",
    name: "Cohere",
    description: "Command R family",
    supportedModels: ["command-r-plus", "command-r"],
    defaultModel: "command-r-plus",
    supportsEmbeddings: true,
  },
  {
    code: "azure-foundry",
    name: "Azure AI Foundry",
    description: "Azure-hosted OpenAI / Llama / Claude deployments",
    supportedModels: [
      "gpt-5.4-mini",
      "gpt-5.4-nano",
      "claude-sonnet",
      "claude-opus",
      "Llama-3.3-70B-Instruct",
    ],
    defaultModel: "gpt-5.4-mini",
    requiresEndpoint: true,
    supportsEmbeddings: true,
  },
];

// ─── Source Provider registry ─────────────────────────────

interface SourceProviderSeed {
  code: string;
  name: string;
  description: string;
  category: SourceCategory;
  authMethod?: AuthMethod;
  requiresBaseUrl?: boolean;
  requiresEmail?: boolean;
}

const SOURCE_PROVIDERS: SourceProviderSeed[] = [
  // ── Project planners ──
  { code: "jira", name: "Jira", description: "Atlassian Jira Cloud / Server", category: SourceCategory.PROJECT_PLANNER, requiresBaseUrl: true, requiresEmail: true },
  { code: "azure-devops", name: "Azure DevOps", description: "Azure Boards & repos", category: SourceCategory.PROJECT_PLANNER, requiresBaseUrl: true },
  { code: "monday-com", name: "Monday.com", description: "Work OS for project tracking", category: SourceCategory.PROJECT_PLANNER },
  { code: "asana", name: "Asana", description: "Team work management", category: SourceCategory.PROJECT_PLANNER },
  { code: "trello", name: "Trello", description: "Kanban boards by Atlassian", category: SourceCategory.PROJECT_PLANNER },
  { code: "clickup", name: "ClickUp", description: "All-in-one productivity platform", category: SourceCategory.PROJECT_PLANNER },

  // ── Testing tools ──
  { code: "testrail", name: "TestRail", description: "Test case management", category: SourceCategory.TESTING, requiresBaseUrl: true, requiresEmail: true },
  { code: "zephyr-scale", name: "Zephyr Scale", description: "SmartBear test management for Jira", category: SourceCategory.TESTING },
  { code: "qtest", name: "qTest", description: "Tricentis test management", category: SourceCategory.TESTING, requiresBaseUrl: true },
  { code: "testmo", name: "Testmo", description: "Unified test management", category: SourceCategory.TESTING, requiresBaseUrl: true },
  { code: "xray", name: "Xray", description: "Xray test management for Jira", category: SourceCategory.TESTING },

  // ── CI/CD ──
  { code: "jenkins", name: "Jenkins", description: "Self-hosted CI server", category: SourceCategory.CICD, requiresBaseUrl: true, requiresEmail: true },
  { code: "github-actions", name: "GitHub Actions", description: "GitHub-hosted CI", category: SourceCategory.CICD },
  { code: "gitlab-ci", name: "GitLab CI", description: "GitLab pipelines", category: SourceCategory.CICD, requiresBaseUrl: true },
  { code: "circleci", name: "CircleCI", description: "Cloud CI platform", category: SourceCategory.CICD },
  { code: "azure-pipelines", name: "Azure Pipelines", description: "Azure DevOps pipelines", category: SourceCategory.CICD, requiresBaseUrl: true },

  // ── Version control ──
  { code: "github", name: "GitHub", description: "GitHub repositories (PAT)", category: SourceCategory.VCS },
  { code: "gitlab", name: "GitLab", description: "GitLab repositories", category: SourceCategory.VCS, requiresBaseUrl: true },
  { code: "bitbucket", name: "Bitbucket", description: "Atlassian Bitbucket repositories", category: SourceCategory.VCS, requiresEmail: true },

  // ── Design tools ──
  { code: "figma", name: "Figma", description: "Design collaboration platform — required for Visual Detector agent", category: SourceCategory.DESIGN_TOOL },

  // ── Cloud devices ──
  { code: "lambdatest", name: "LambdaTest", description: "Cloud cross-browser and real device testing platform", category: SourceCategory.CLOUD_DEVICE, requiresEmail: true },
];

// ─── Sector registry ──────────────────────────────────────
// Master list of industry verticals. Tenants opt into a subset via
// the `tenant_sectors` table.

interface SectorSeed {
  code: string;
  name: string;
  description: string;
}

// Aligned with the frontend's `SECTORS` config (modules/sector/config.ts).
const SECTORS: SectorSeed[] = [
  {
    code: "bfsi",
    name: "Banking, Financial Services & Insurance",
    description: "Digital banking, payments, lending, wealth management, insurance claims and compliance testing",
  },
  {
    code: "mcs",
    name: "Manufacturing, Consumer & Services",
    description: "Supply chain, e-commerce, food delivery, retail platforms and consumer service testing",
  },
  {
    code: "hls",
    name: "Healthcare & Life Sciences",
    description: "Patient portals, clinical workflows, telemedicine, pharmaceutical compliance and EHR testing",
  },
  {
    code: "tmt",
    name: "Telecom, Media & Technology",
    description: "Telecom OSS/BSS, media streaming, content platforms and SaaS technology testing",
  },
];

const AGENTS: AgentSeed[] = [
  {
    code: "deepspeci",
    name: "DeepSpeci",
    description: "AI-driven requirement analysis — gap, ambiguity, inconsistency detection",
    baseUrlEnv: "DEEPSPECI_URL",
    transport: AgentTransport.SSE,
  },
  {
    code: "casegeni",
    name: "CaseGeni",
    description: "Transforms requirements into structured, execution-ready test cases",
    baseUrlEnv: "CASEGENI_URL",
    transport: AgentTransport.SSE,
  },
  {
    code: "auto-playpilot",
    name: "Auto-PlayPilot",
    description: "Accelerates test automation with guided script creation",
    baseUrlEnv: "AUTO_PLAYPILOT_URL",
    transport: AgentTransport.HTTP,
  },
  {
    code: "defect-intelligence",
    name: "Defect Intelligence",
    description: "Test failure root cause analysis",
    baseUrlEnv: "OTHER_AGENTS_URL",
    transport: AgentTransport.HTTP,
  },
  {
    code: "predictive-intelligence",
    name: "Predictive Intelligence",
    description: "Test outcome prediction and recommendations",
    baseUrlEnv: "OTHER_AGENTS_URL",
    transport: AgentTransport.HTTP,
  },
  {
    code: "test-optimization",
    name: "Test Optimization",
    description: "Test suite optimization and redundancy removal",
    baseUrlEnv: "OTHER_AGENTS_URL",
    transport: AgentTransport.HTTP,
  },
  {
    code: "knowledge-graph",
    name: "Knowledge Graph",
    description: "Knowledge extraction from documentation",
    baseUrlEnv: "OTHER_AGENTS_URL",
    transport: AgentTransport.HTTP,
  },
  {
    code: "secure-xi",
    name: "Secure-Xi",
    description: "Security vulnerability detection and threat analysis",
    baseUrlEnv: "SECURE_XI_URL",
    transport: AgentTransport.HTTP,
  },
  {
    code: "accessibility-intelligence",
    name: "Accessibility-Intelligence",
    description: "WCAG accessibility auditing and AI-powered remediation",
    baseUrlEnv: "ACCESSIBILITY_URL",
    transport: AgentTransport.HTTP,
  },
  {
    code: "game-xi",
    name: "Game-Xi",
    description: "Gamification testing — player journeys, progression, game balance",
    baseUrlEnv: "GAME_XI_URL",
    transport: AgentTransport.HTTP,
  },
  {
    code: "perf-xi",
    name: "Perf-Xi",
    description: "Performance bottleneck detection — greenfield, brownfield, script automation",
    baseUrlEnv: "PERF_XI_URL",
    transport: AgentTransport.HTTP,
  },
  {
    code: "knowledge-base",
    name: "Knowledge Base",
    description: "RAG service — document ingestion, vector search, domain knowledge (backend-only)",
    baseUrlEnv: "KNOWLEDGE_BASE_URL",
    transport: AgentTransport.HTTP,
  },
  {
    code: "insights360",
    name: "Insights360",
    description: "Quality insights, trends, and observability",
    baseUrlEnv: null,
    transport: AgentTransport.HTTP,
  },
  {
    code: "datageni",
    name: "DataGeni",
    description: "Data generation and management",
    baseUrlEnv: "DATAGENI_URL",
    transport: AgentTransport.HTTP,
  },
  {
    code: "payments-rail",
    name: "Payments Rail QE",
    description: "Rail-aware test scenario generation for ACH, FedNow, SWIFT, EFT/RTC, ISO 20022",
    baseUrlEnv: "PAYMENTS_RAIL_URL",
    transport: AgentTransport.HTTP,
  },
  {
    code: "visual-detector",
    name: "Visual Detector",
    description: "Figma-to-live visual comparison with AI-powered design analysis and visual regression testing",
    baseUrlEnv: "VISUAL_DETECTOR_URL",
    transport: AgentTransport.HTTP,
  },
  {
    code: "test-reviewer",
    name: "AI Test Reviewer",
    description: "Apply policy packs to CaseGeni output and flag gaps before automation (frontend-only)",
    baseUrlEnv: null,
    transport: AgentTransport.HTTP,
  },
  {
    code: "pdf-validator",
    name: "DocuProof",
    description: "AI-powered PDF validation and comparison with smart exclusion rules and side-by-side diff reports",
    baseUrlEnv: "PDF_VALIDATOR_URL",
    transport: AgentTransport.SSE,
  },
  {
    code: "impact-analyzer",
    name: "Impact Analyzer",
    description: "AI-powered change request impact analysis — identifies impacted test cases, coverage gaps, and generates new tests via Knowledge Graph relations",
    baseUrlEnv: "IMPACT_ANALYZER_URL",
    transport: AgentTransport.SSE,
  },
];

async function main() {
  // ── 1. Default tenant ──────────────────────────────────
  const tenantSlug = process.env["DEFAULT_TENANT_SLUG"] || "default";
  const tenantName = process.env["DEFAULT_TENANT_NAME"] || "Default Tenant";

  const tenant = await prisma.tenant.upsert({
    where: { slug: tenantSlug },
    update: { name: tenantName },
    create: { name: tenantName, slug: tenantSlug },
  });
  console.log(`✓ Tenant: ${tenant.name} (${tenant.id})`);

  // ── 2. Default admin user ──────────────────────────────
  const adminEmail = process.env["DEFAULT_ADMIN_EMAIL"] || "admin@local.dev";
  const adminName = process.env["DEFAULT_ADMIN_NAME"] || "Default Admin";
  const adminPassword = process.env["DEFAULT_ADMIN_PASSWORD"];

  if (!adminPassword) {
    throw new Error(
      "DEFAULT_ADMIN_PASSWORD env var is required. Run install.sh to generate one, " +
        "or set it manually before seeding.",
    );
  }
  if (process.env["NODE_ENV"] === "production" && adminPassword === "admin") {
    throw new Error(
      "DEFAULT_ADMIN_PASSWORD=admin is rejected in production. Set a strong, random password.",
    );
  }
  const passwordHash = await hashPassword(adminPassword);

  const admin = await prisma.user.upsert({
    where: { email: adminEmail },
    update: { name: adminName, role: UserRole.ADMIN, isActive: true },
    create: {
      email: adminEmail,
      name: adminName,
      passwordHash,
      role: UserRole.ADMIN,
      tenantId: tenant.id,
    },
  });
  console.log(`✓ Admin user: ${admin.email} (${admin.id})`);

  // ── 3. Sectors ─────────────────────────────────────────
  for (const s of SECTORS) {
    await prisma.sector.upsert({
      where: { code: s.code },
      update: { name: s.name, description: s.description, isActive: true },
      create: { code: s.code, name: s.name, description: s.description },
    });
  }
  // Disable any sector code that's no longer in the master list (preserves
  // referential integrity if existing projects pointed at old sectors).
  const wantedCodes = SECTORS.map((s) => s.code);
  const removed = await prisma.sector.updateMany({
    where: { code: { notIn: wantedCodes } },
    data: { isActive: false },
  });
  if (removed.count > 0) {
    console.log(`  • Deactivated ${removed.count} sector(s) no longer in the master list`);
  }
  console.log(`✓ Upserted ${SECTORS.length} sectors`);

  // Enable all active sectors for the default tenant; disable inactive ones.
  const activeSectors = await prisma.sector.findMany({ where: { isActive: true } });
  for (const sector of activeSectors) {
    await prisma.tenantSector.upsert({
      where: { tenantId_sectorId: { tenantId: tenant.id, sectorId: sector.id } },
      update: { isEnabled: true },
      create: { tenantId: tenant.id, sectorId: sector.id, isEnabled: true },
    });
  }
  await prisma.tenantSector.updateMany({
    where: { tenantId: tenant.id, sector: { isActive: false } },
    data: { isEnabled: false },
  });
  console.log(`✓ Enabled ${activeSectors.length} sectors for tenant '${tenant.name}'`);

  // ── 4. Agents ──────────────────────────────────────────
  for (const a of AGENTS) {
    await prisma.agent.upsert({
      where: { code: a.code },
      update: {
        name: a.name,
        description: a.description,
        baseUrlEnv: a.baseUrlEnv,
        transport: a.transport,
      },
      create: {
        code: a.code,
        name: a.name,
        description: a.description,
        baseUrlEnv: a.baseUrlEnv,
        transport: a.transport,
      },
    });
  }
  console.log(`✓ Upserted ${AGENTS.length} agents`);

  // ── 5. Enable all agents for the default tenant ────────
  const allAgents = await prisma.agent.findMany({});
  for (const agent of allAgents) {
    await prisma.tenantAgent.upsert({
      where: { tenantId_agentId: { tenantId: tenant.id, agentId: agent.id } },
      update: { isEnabled: true },
      create: { tenantId: tenant.id, agentId: agent.id, isEnabled: true },
    });
  }
  console.log(`✓ Enabled ${allAgents.length} agents for tenant '${tenant.name}'`);

  // ── 6. LLM providers (master) ──────────────────────────
  for (const p of LLM_PROVIDERS) {
    await prisma.lLMProvider.upsert({
      where: { code: p.code },
      update: {
        name: p.name,
        description: p.description,
        supportedModels: p.supportedModels,
        defaultModel: p.defaultModel,
        requiresEndpoint: p.requiresEndpoint ?? false,
        supportsEmbeddings: p.supportsEmbeddings ?? false,
      },
      create: {
        code: p.code,
        name: p.name,
        description: p.description,
        supportedModels: p.supportedModels,
        defaultModel: p.defaultModel,
        requiresEndpoint: p.requiresEndpoint ?? false,
        supportsEmbeddings: p.supportsEmbeddings ?? false,
      },
    });
  }
  console.log(`✓ Upserted ${LLM_PROVIDERS.length} LLM providers`);

  // ── 7. Source providers (master) ───────────────────────
  for (const s of SOURCE_PROVIDERS) {
    await prisma.sourceProvider.upsert({
      where: { code: s.code },
      update: {
        name: s.name,
        description: s.description,
        category: s.category,
        authMethod: s.authMethod ?? AuthMethod.TOKEN,
        requiresBaseUrl: s.requiresBaseUrl ?? false,
        requiresEmail: s.requiresEmail ?? false,
      },
      create: {
        code: s.code,
        name: s.name,
        description: s.description,
        category: s.category,
        authMethod: s.authMethod ?? AuthMethod.TOKEN,
        requiresBaseUrl: s.requiresBaseUrl ?? false,
        requiresEmail: s.requiresEmail ?? false,
      },
    });
  }
  console.log(`✓ Upserted ${SOURCE_PROVIDERS.length} source providers`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => {
    pool.end();
  });
