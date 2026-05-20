/**
 * Client-side document parser for SecureXi input.
 *
 * Extracts structured fields (endpoints, tech stack, services, etc.) from
 * uploaded text-based documents. Extraction heuristics are ported from the
 * Python agent's `local_docs.py` / `connectors.py`.
 *
 * Supported formats:  .json, .txt, .md, .csv, .yaml/.yml, .html
 * Unsupported (binary): .pdf, .docx, .xlsx — listed for user info only.
 */

import type { SecureXiInput, ArtifactType, DataClassification, BusinessCriticality, DeploymentEnv } from "../types";

// ── Constants ─────────────────────────────────────────────────────────────────

const ENDPOINT_RE = /\/(?:[A-Za-z0-9._{}:\-]+\/)*[A-Za-z0-9._{}:\-]+/g;

const LANGUAGE_KEYWORDS = new Set([
  "python", "java", "kotlin", "go", "golang", "node", "typescript",
  "javascript", "swift", "ruby", "rust", "c#", "csharp", "php", "scala",
  "elixir", "dart", "perl", "r",
]);

const FRAMEWORK_KEYWORDS = new Set([
  "fastapi", "django", "flask", "spring", "springboot", "react", "angular",
  "vue", "express", "nextjs", "next.js", "nuxt", "rails", "laravel",
  "gin", "echo", "fiber", "actix", "rocket", "nest", "nestjs", "svelte",
  "gatsby", "remix", "hono", "fastify",
]);

const AUTH_KEYWORDS = new Set([
  "oauth", "oauth2", "jwt", "mfa", "sso", "apikey", "api-key", "api_key",
  "saml", "oidc", "openid", "kerberos", "ldap", "basic-auth", "bearer",
  "session", "cookie-auth", "hmac", "mtls", "2fa", "totp",
]);

const INFRA_KEYWORDS = new Set([
  "kubernetes", "k8s", "aws", "gcp", "azure", "docker", "terraform",
  "ansible", "cloudflare", "nginx", "apache", "lambda", "ecs", "eks",
  "fargate", "heroku", "vercel", "netlify", "digitalocean", "redis",
  "rabbitmq", "kafka", "elasticsearch", "mongodb", "postgresql", "mysql",
  "dynamodb", "s3", "cloudfront",
]);

const CLASSIFICATION_RESTRICTED = new Set([
  "pci", "pci-dss", "card", "payment", "bank", "financial", "hipaa", "phi",
]);
const CLASSIFICATION_CONFIDENTIAL = new Set([
  "pii", "sensitive", "personal", "confidential", "gdpr", "private",
]);

const CRITICALITY_HIGH = new Set([
  "critical", "p0", "p1", "payment", "transaction", "auth", "authentication",
  "production", "customer-facing",
]);
const CRITICALITY_MEDIUM = new Set([
  "important", "customer", "public", "p2",
]);

const INTERNET_KEYWORDS = new Set([
  "internet", "public", "external", "mobile", "customer-facing",
  "internet-exposed", "publicly-accessible", "public-facing",
]);

const ARTIFACT_MAP: Record<string, ArtifactType> = {
  web_app: "web_app", webapp: "web_app", website: "web_app", frontend: "web_app",
  mobile_app: "mobile_app", mobile: "mobile_app", ios: "mobile_app", android: "mobile_app",
  api: "api", rest: "api", graphql: "api",
  microservice: "microservice", service: "microservice",
  data_pipeline: "data_pipeline", pipeline: "data_pipeline", etl: "data_pipeline",
};

// ── Supported formats ─────────────────────────────────────────────────────────

export const SUPPORTED_TEXT_FORMATS = [".json", ".txt", ".md", ".csv", ".yaml", ".yml", ".html", ".htm", ".xml"];
export const UNSUPPORTED_BINARY_FORMATS = [".pdf", ".docx", ".xlsx", ".doc", ".xls", ".pptx"];
export const ALL_SUPPORTED_FORMATS = [...SUPPORTED_TEXT_FORMATS];

export const FORMAT_DESCRIPTIONS: Record<string, string> = {
  ".json": "JSON — structured payload (best accuracy, use sample template)",
  ".txt": "Plain text — SRS, technical docs",
  ".md": "Markdown — README, design docs",
  ".csv": "CSV — endpoint lists, dependency tables",
  ".yaml": "YAML — config files, OpenAPI specs",
  ".html": "HTML — exported docs, wiki pages",
};

// ── Result types ──────────────────────────────────────────────────────────────

export interface ParseResult {
  success: boolean;
  data: Partial<SecureXiInput>;
  /** Fields that were successfully extracted */
  filledFields: string[];
  /** Human-readable list of what was found */
  extractionSummary: string[];
  /** Warnings for fields that could not be extracted */
  warnings: string[];
  /** Fatal error if parsing failed entirely */
  error?: string;
}

// ── JSON Parsing ──────────────────────────────────────────────────────────────

/**
 * Parse a JSON file and map its fields to SecureXiInput.
 * Accepts both flat payloads and the agent's nested format.
 */
export function parseJsonPayload(raw: string): ParseResult {
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(raw);
  } catch {
    return { success: false, data: {}, filledFields: [], extractionSummary: [], warnings: [], error: "Invalid JSON — could not parse the file." };
  }

  if (typeof obj !== "object" || obj === null || Array.isArray(obj)) {
    return { success: false, data: {}, filledFields: [], extractionSummary: [], warnings: [], error: "JSON must be an object, not an array or primitive." };
  }

  const data: Partial<SecureXiInput> = {};
  const filled: string[] = [];
  const summary: string[] = [];

  // ── Application name
  const appName = firstStr(obj, ["application_name", "app_name", "artifact.name", "service_name", "name"]);
  if (appName) { data.application_name = appName; filled.push("application_name"); summary.push(`Application: ${appName}`); }

  // ── App URL
  const appUrl = firstStr(obj, ["app_url", "url", "target_url", "base_url", "openapi_spec_url"]);
  if (appUrl) { data.app_url = appUrl; filled.push("app_url"); summary.push(`URL: ${appUrl}`); }

  // ── Artifact type
  const artType = firstStr(obj, ["artifact_type", "artifact.type", "asset_type", "application_type"]);
  if (artType) {
    const mapped = ARTIFACT_MAP[artType.toLowerCase()] ?? (["web_app", "mobile_app", "api", "microservice", "data_pipeline"].includes(artType) ? artType as ArtifactType : undefined);
    if (mapped) { data.artifact_type = mapped; filled.push("artifact_type"); summary.push(`Type: ${mapped}`); }
  }

  // ── Summary
  const summaryVal = firstStr(obj, ["summary", "title", "story.summary"]);
  if (summaryVal) { data.summary = summaryVal; filled.push("summary"); summary.push(`Summary: ${truncate(summaryVal, 60)}`); }

  // ── Description
  const desc = firstStr(obj, ["description", "details", "story.description"]);
  if (desc) { data.description = desc; filled.push("description"); summary.push(`Description: ${truncate(desc, 60)}`); }

  // ── Acceptance criteria
  const ac = firstList(obj, ["acceptance_criteria", "acceptanceCriteria", "criteria", "story.acceptance_criteria"]);
  if (ac.length) { data.acceptance_criteria = ac; filled.push("acceptance_criteria"); summary.push(`${ac.length} acceptance criteria`); }

  // ── Services
  const svcs = firstList(obj, ["services", "artifact.services", "service_list"]);
  if (svcs.length) { data.services = svcs; filled.push("services"); summary.push(`${svcs.length} services`); }

  // ── API inventory
  const apis = firstList(obj, ["api_inventory", "endpoints", "artifact.endpoints"]);
  if (apis.length) { data.api_inventory = apis; filled.push("api_inventory"); summary.push(`${apis.length} API endpoints`); }

  // ── Tags
  const tags = firstList(obj, ["tags", "labels", "story.labels"]);
  if (tags.length) { data.tags = tags; filled.push("tags"); summary.push(`${tags.length} tags`); }

  // ── Tech stack
  const ts = extractTechStackFromObj(obj);
  if (ts.languages.length || ts.frameworks.length || ts.infra.length || ts.auth.length) {
    data.tech_stack = ts;
    filled.push("tech_stack");
    const parts: string[] = [];
    if (ts.languages.length) parts.push(`${ts.languages.length} languages`);
    if (ts.frameworks.length) parts.push(`${ts.frameworks.length} frameworks`);
    if (ts.infra.length) parts.push(`${ts.infra.length} infra`);
    if (ts.auth.length) parts.push(`${ts.auth.length} auth`);
    summary.push(`Tech stack: ${parts.join(", ")}`);
  }

  // ── Security context
  const sc = extractSecurityContextFromObj(obj);
  if (sc) { data.security_context = sc; filled.push("security_context"); summary.push("Security context extracted"); }

  // ── Source fields
  const sourceType = firstStr(obj, ["source_type", "source.type"]);
  if (sourceType) { data.source_type = sourceType; filled.push("source_type"); }
  const project = firstStr(obj, ["project", "project_key", "source.project"]);
  if (project) { data.project = project; filled.push("project"); }
  const issueKey = firstStr(obj, ["issue_key", "issue_token", "id", "ticket_id"]);
  if (issueKey) { data.issue_key = issueKey; filled.push("issue_key"); }

  return {
    success: true,
    data,
    filledFields: filled,
    extractionSummary: summary,
    warnings: filled.length === 0 ? ["No recognisable fields found in the JSON file."] : [],
  };
}

// ── Text Document Parsing ─────────────────────────────────────────────────────

/**
 * Parse a text-based document (TXT, MD, HTML, CSV, YAML) and extract
 * structured fields using keyword detection and regex patterns.
 */
export function parseTextDocument(text: string, filename: string): ParseResult {
  if (!text.trim()) {
    return { success: false, data: {}, filledFields: [], extractionSummary: [], warnings: [], error: "File is empty." };
  }

  // Strip HTML tags for .html files
  const ext = filename.toLowerCase().split(".").pop() ?? "";
  let cleanText = text;
  if (ext === "html" || ext === "htm") {
    cleanText = text.replace(/<[^>]+>/g, " ").replace(/&[a-z]+;/gi, " ");
  }

  // Try YAML as key-value first
  if (ext === "yaml" || ext === "yml") {
    const yamlResult = parseYamlLike(cleanText);
    if (yamlResult.filledFields.length > 0) return yamlResult;
  }

  const lower = cleanText.toLowerCase();
  const data: Partial<SecureXiInput> = {};
  const filled: string[] = [];
  const summary: string[] = [];

  // ── Endpoints
  const endpoints = extractEndpoints(cleanText);
  if (endpoints.length) {
    data.api_inventory = endpoints;
    filled.push("api_inventory");
    summary.push(`${endpoints.length} API endpoints detected`);
  }

  // ── Tech stack via keywords
  const languages = matchKeywords(lower, LANGUAGE_KEYWORDS);
  const frameworks = matchKeywords(lower, FRAMEWORK_KEYWORDS);
  const infra = matchKeywords(lower, INFRA_KEYWORDS);
  const auth = matchKeywords(lower, AUTH_KEYWORDS);
  if (languages.length || frameworks.length || infra.length || auth.length) {
    data.tech_stack = { languages, frameworks, infra, auth };
    filled.push("tech_stack");
    const parts: string[] = [];
    if (languages.length) parts.push(`${languages.length} languages`);
    if (frameworks.length) parts.push(`${frameworks.length} frameworks`);
    if (infra.length) parts.push(`${infra.length} infra`);
    if (auth.length) parts.push(`${auth.length} auth`);
    summary.push(`Tech stack: ${parts.join(", ")}`);
  }

  // ── Acceptance criteria (bulleted/numbered lines)
  const criteria = extractAcceptanceCriteria(cleanText);
  if (criteria.length) {
    data.acceptance_criteria = criteria;
    filled.push("acceptance_criteria");
    summary.push(`${criteria.length} acceptance criteria`);
  }

  // ── Services (heuristic: capitalised compound names ending in Service/Manager/Controller)
  const services = extractServiceNames(cleanText);
  if (services.length) {
    data.services = services;
    filled.push("services");
    summary.push(`${services.length} services detected`);
  }

  // ── Application name (first heading or first significant line)
  const appName = extractAppName(cleanText);
  if (appName) {
    data.application_name = appName;
    filled.push("application_name");
    summary.push(`Application: ${appName}`);
  }

  // ── Description (first paragraph or first 500 chars)
  const desc = extractDescription(cleanText);
  if (desc) {
    data.description = desc;
    filled.push("description");
    summary.push(`Description extracted (${desc.length} chars)`);
  }

  // ── Security context from keywords
  const sc = detectSecurityContext(lower);
  if (sc) {
    data.security_context = sc;
    filled.push("security_context");
    summary.push("Security context inferred from keywords");
  }

  // ── Artifact type heuristic
  const artType = detectArtifactType(lower);
  if (artType) {
    data.artifact_type = artType;
    filled.push("artifact_type");
    summary.push(`Artifact type: ${artType}`);
  }

  return {
    success: true,
    data,
    filledFields: filled,
    extractionSummary: summary,
    warnings: filled.length === 0
      ? ["Could not extract any structured fields from this document. Try a more detailed document or use the JSON import instead."]
      : [],
  };
}

// ── YAML-like parsing ─────────────────────────────────────────────────────────

function parseYamlLike(text: string): ParseResult {
  // Simple YAML key: value parser (not a full YAML parser)
  const obj: Record<string, unknown> = {};
  const lines = text.split("\n");
  let currentKey = "";
  let currentList: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const kvMatch = trimmed.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*:\s*(.*)$/);
    if (kvMatch) {
      if (currentKey && currentList.length) {
        obj[currentKey] = currentList;
        currentList = [];
      }
      currentKey = kvMatch[1];
      const val = kvMatch[2].trim();
      if (val && !val.startsWith("[")) {
        obj[currentKey] = val.replace(/^["']|["']$/g, "");
        currentKey = "";
      } else if (val.startsWith("[")) {
        // Inline list: [a, b, c]
        const items = val.replace(/^\[|\]$/g, "").split(",").map((s) => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
        obj[currentKey] = items;
        currentKey = "";
      }
      continue;
    }

    // List items under a key
    const listMatch = trimmed.match(/^-\s+(.+)$/);
    if (listMatch && currentKey) {
      currentList.push(listMatch[1].replace(/^["']|["']$/g, ""));
    }
  }
  if (currentKey && currentList.length) obj[currentKey] = currentList;

  if (Object.keys(obj).length === 0) {
    return { success: true, data: {}, filledFields: [], extractionSummary: [], warnings: [] };
  }

  return parseJsonPayload(JSON.stringify(obj));
}

// ── Extraction helpers ────────────────────────────────────────────────────────

function extractEndpoints(text: string): string[] {
  const matches = text.match(ENDPOINT_RE) ?? [];
  // Deduplicate and filter out common false positives
  const seen = new Set<string>();
  const result: string[] = [];
  for (const m of matches) {
    if (m.length < 3) continue;
    // Skip common file paths
    if (/\.(js|ts|css|png|jpg|svg|ico|html|py|go|java|rb|rs|woff|ttf)$/i.test(m)) continue;
    if (/^\/\/(#|$)/.test(m)) continue;
    const normalized = m.toLowerCase();
    if (!seen.has(normalized)) {
      seen.add(normalized);
      result.push(m);
    }
  }
  return result.slice(0, 50); // cap at 50
}

function extractAcceptanceCriteria(text: string): string[] {
  const lines = text.split("\n");
  const criteria: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    // Bulleted or numbered lines
    const match = trimmed.match(/^(?:[-*•]\s+|\d+[.)]\s+)(.{5,})$/);
    if (match) {
      criteria.push(match[1].trim());
    }
  }
  return criteria.slice(0, 30);
}

function extractServiceNames(text: string): string[] {
  const re = /\b([A-Z][a-zA-Z0-9]*(?:Service|Manager|Controller|Handler|Gateway|Proxy|Worker|Provider|Client|Engine|Processor|Adapter))\b/g;
  const matches = text.match(re) ?? [];
  return [...new Set(matches)].slice(0, 20);
}

function extractAppName(text: string): string {
  // Try markdown heading
  const headingMatch = text.match(/^#{1,3}\s+(.{3,60})$/m);
  if (headingMatch) return headingMatch[1].trim();

  // Try first non-empty line that looks like a title
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  for (const line of lines.slice(0, 5)) {
    if (line.length >= 3 && line.length <= 80 && !line.startsWith("-") && !line.startsWith("*")) {
      return line;
    }
  }
  return "";
}

function extractDescription(text: string): string {
  const lines = text.split("\n");
  let started = false;
  let desc = "";
  for (const line of lines) {
    const trimmed = line.trim();
    if (!started) {
      // Skip headings/blanks
      if (!trimmed || /^#{1,3}\s+/.test(trimmed)) continue;
      started = true;
    }
    if (started) {
      if (!trimmed && desc.length > 50) break; // stop at first blank after enough content
      desc += (desc ? " " : "") + trimmed;
      if (desc.length > 500) break;
    }
  }
  return desc.slice(0, 500);
}

function matchKeywords(lower: string, keywords: Set<string>): string[] {
  const found: string[] = [];
  for (const kw of keywords) {
    // Word-boundary match
    const re = new RegExp(`\\b${kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
    if (re.test(lower)) found.push(kw);
  }
  return found;
}

function detectSecurityContext(lower: string): SecureXiInput["security_context"] | null {
  let classification: DataClassification = "internal";
  let criticality: BusinessCriticality = "medium";
  let exposed = false;
  let env: DeploymentEnv = "production";
  let detected = false;

  for (const kw of CLASSIFICATION_RESTRICTED) {
    if (lower.includes(kw)) { classification = "restricted"; detected = true; break; }
  }
  if (classification === "internal") {
    for (const kw of CLASSIFICATION_CONFIDENTIAL) {
      if (lower.includes(kw)) { classification = "confidential"; detected = true; break; }
    }
  }

  for (const kw of CRITICALITY_HIGH) {
    if (lower.includes(kw)) { criticality = "high"; detected = true; break; }
  }
  if (criticality === "medium") {
    for (const kw of CRITICALITY_MEDIUM) {
      if (lower.includes(kw)) { detected = true; break; }
    }
  }

  for (const kw of INTERNET_KEYWORDS) {
    if (lower.includes(kw)) { exposed = true; detected = true; break; }
  }

  if (lower.includes("staging")) env = "staging";
  if (lower.includes("development") || lower.includes("dev environment")) env = "dev";

  return detected ? { data_classification: classification, business_criticality: criticality, internet_exposed: exposed, deployment_env: env } : null;
}

function detectArtifactType(lower: string): ArtifactType | null {
  if (/\brest\s*api\b|\bgraphql\b|\bapi\s+gateway\b|\bopenapi\b/.test(lower)) return "api";
  if (/\bweb\s*app\b|\bfrontend\b|\bsingle.page\b|\bweb\s*application\b/.test(lower)) return "web_app";
  if (/\bmobile\s*app\b|\bios\b|\bandroid\b|\breact.native\b|\bflutter\b/.test(lower)) return "mobile_app";
  if (/\bmicroservice\b|\bservice.mesh\b|\bcontainerized\b/.test(lower)) return "microservice";
  if (/\bdata\s*pipeline\b|\betl\b|\bbatch\s*process\b|\bstreaming\b/.test(lower)) return "data_pipeline";
  return null;
}

// ── Object traversal helpers ──────────────────────────────────────────────────

function getNestedValue(obj: Record<string, unknown>, path: string): unknown {
  const parts = path.split(".");
  let current: unknown = obj;
  for (const part of parts) {
    if (current === null || current === undefined || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function firstStr(obj: Record<string, unknown>, paths: string[]): string {
  for (const p of paths) {
    const v = getNestedValue(obj, p);
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

function firstList(obj: Record<string, unknown>, paths: string[]): string[] {
  for (const p of paths) {
    const v = getNestedValue(obj, p);
    if (Array.isArray(v) && v.length > 0) {
      return v.map((i) => String(i)).filter(Boolean);
    }
    if (typeof v === "string" && v.includes(",")) {
      return v.split(",").map((s) => s.trim()).filter(Boolean);
    }
  }
  return [];
}

function extractTechStackFromObj(obj: Record<string, unknown>): SecureXiInput["tech_stack"] {
  return {
    languages: firstList(obj, ["tech_stack.languages", "tech_context.languages", "languages"]),
    frameworks: firstList(obj, ["tech_stack.frameworks", "tech_context.frameworks", "frameworks"]),
    infra: firstList(obj, ["tech_stack.infra", "tech_context.infra", "infra", "infrastructure"]),
    auth: firstList(obj, ["tech_stack.auth", "tech_context.auth", "auth", "authentication_type"]),
  };
}

function extractSecurityContextFromObj(obj: Record<string, unknown>): SecureXiInput["security_context"] | null {
  const classification = firstStr(obj, ["security_context.data_classification", "data_classification", "classification"]);
  const criticality = firstStr(obj, ["security_context.business_criticality", "business_criticality", "criticality"]);
  const envStr = firstStr(obj, ["security_context.deployment_env", "deployment_env", "environment"]);
  const exposedVal = getNestedValue(obj, "security_context.internet_exposed") ?? getNestedValue(obj, "internet_exposed");

  if (!classification && !criticality && exposedVal === undefined) return null;

  return {
    data_classification: (["public", "internal", "confidential", "restricted"].includes(classification) ? classification : "internal") as DataClassification,
    business_criticality: (["low", "medium", "high", "critical"].includes(criticality) ? criticality : "medium") as BusinessCriticality,
    deployment_env: (["dev", "staging", "production"].includes(envStr) ? envStr : "production") as DeploymentEnv,
    internet_exposed: exposedVal === true || exposedVal === "true" || false,
  };
}

function truncate(s: string, max: number): string {
  return s.length > max ? s.slice(0, max) + "…" : s;
}

// ── Sample JSON ───────────────────────────────────────────────────────────────

export const SAMPLE_JSON: SecureXiInput = {
  source_type: "custom",
  project: "MY-PROJECT",
  issue_key: "PROJ-100",
  summary: "Implement user authentication with OAuth 2.0 and MFA",
  description: "Build a secure authentication system supporting OAuth 2.0 authorization code flow with PKCE. Admin users must complete MFA. Rate-limit login attempts to prevent brute force attacks.",
  acceptance_criteria: [
    "OAuth 2.0 tokens expire after 15 minutes",
    "MFA is required for admin accounts",
    "Failed login attempts are rate-limited to 5 per minute",
    "All auth events are logged to an audit trail",
  ],
  artifact_type: "api",
  application_name: "PaymentsAPI",
  app_url: "https://api.payments.example.com",
  services: ["AuthService", "PaymentService", "NotificationService"],
  api_inventory: [
    "/v1/auth/login",
    "/v1/auth/refresh",
    "/v1/auth/logout",
    "/v1/users/{id}",
    "/v1/payments/transfer",
    "/v1/admin/users",
  ],
  tags: ["pci", "internet-exposed", "oauth2"],
  tech_stack: {
    languages: ["python", "typescript"],
    frameworks: ["fastapi", "react"],
    infra: ["kubernetes", "aws", "docker"],
    auth: ["oauth2", "jwt", "mfa"],
  },
  security_context: {
    data_classification: "confidential",
    internet_exposed: true,
    business_criticality: "critical",
    deployment_env: "production",
  },
};

export function downloadSampleJson(): void {
  const content = JSON.stringify(SAMPLE_JSON, null, 2);
  const blob = new Blob([content], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "securexi-sample-input.json";
  a.click();
  URL.revokeObjectURL(url);
}

// ── Validation against selected agents ────────────────────────────────────────

export interface FieldValidation {
  field: string;
  label: string;
  filled: boolean;
  required: boolean;
}

/**
 * Validate parsed data against the fields required by the selected agents.
 */
export function validateAgainstAgents(
  data: Partial<SecureXiInput>,
  requiredFields: Set<string>,
): { validations: FieldValidation[]; allRequiredFilled: boolean } {
  const FIELD_LABELS: Record<string, string> = {
    application_name: "Application Name",
    app_url: "Application URL",
    artifact_type: "Artifact Type",
    summary: "Feature Summary",
    description: "Description",
    acceptance_criteria: "Acceptance Criteria",
    services: "Services",
    api_inventory: "API Endpoints",
    tags: "Tags / Labels",
    tech_stack: "Tech Stack",
    security_context: "Security Context",
  };

  const checkFields = [
    "application_name", "app_url", "artifact_type", "summary", "description",
    "acceptance_criteria", "services", "api_inventory", "tags", "tech_stack", "security_context",
  ];

  const validations: FieldValidation[] = [];
  let allFilled = true;

  for (const field of checkFields) {
    const required = requiredFields.has(field);
    let filled = false;
    const val = data[field as keyof SecureXiInput];
    if (typeof val === "string") filled = val.trim().length > 0;
    else if (Array.isArray(val)) filled = val.length > 0;
    else if (typeof val === "object" && val !== null) {
      // Tech stack or security context — check if any sub-field is populated
      filled = Object.values(val).some((v) =>
        Array.isArray(v) ? v.length > 0 : typeof v === "string" ? v.trim().length > 0 : v !== undefined,
      );
    }

    if (required && !filled) allFilled = false;
    validations.push({ field, label: FIELD_LABELS[field] ?? field, filled, required });
  }

  return { validations, allRequiredFilled: allFilled };
}
