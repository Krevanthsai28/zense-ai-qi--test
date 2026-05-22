// ─── LLM Config ───────────────────────────────────────────────────────────────

export type SecureXiLLMProvider = "claude" | "openai" | "grok" | "ollama_cli";

export interface LLMOverride {
  provider: SecureXiLLMProvider;
  model: string;
  api_key: string;
  base_url?: string;
}

// ─── Request Payload ─────────────────────────────────────────────────────────

export type ArtifactType = "web_app" | "mobile_app" | "api" | "microservice" | "data_pipeline" | "unknown";
export type DataClassification = "public" | "internal" | "confidential" | "restricted";
export type BusinessCriticality = "low" | "medium" | "high" | "critical";
export type DeploymentEnv = "dev" | "staging" | "production";

export interface TechStack {
  languages: string[];
  frameworks: string[];
  infra: string[];
  auth: string[];
}

export interface SecurityContext {
  data_classification: DataClassification;
  internet_exposed: boolean;
  business_criticality: BusinessCriticality;
  deployment_env: DeploymentEnv;
}

export interface SecureXiInput {
  source_type?: string;
  project?: string;
  issue_key?: string;
  summary: string;
  description: string;
  acceptance_criteria: string[];
  artifact_type: ArtifactType;
  application_name: string;
  app_url?: string;
  services: string[];
  api_inventory: string[];
  tags: string[];
  tech_stack: TechStack;
  security_context: SecurityContext;
  sso_credentials?: SsoCredentials;
  scan_mode?: ScanMode;
  test_credentials?: SsoCredentials; // Alias for backend compatibility
}

export interface SsoCredentials {
  enabled: boolean;
  idp_type?: "oauth2" | "oauth2_password_grant" | "oauth2_implicit" | "oidc" | "saml2" | "basic_auth" | "auth0" | "okta" | "keycloak";
  username?: string;
  password?: string;
  oauth_authorize_url?: string;
  token_url?: string;
  client_id?: string;
  client_secret?: string;
  scope?: string;
}

/** Per-agent scanner configuration: mode + agent-specific options */
export interface AgentScanConfig {
  mode: "dry_run" | "live";
  // Recon-specific
  probe_type?: "passive" | "active";
  // ZAP-specific
  spider_depth?: number;
  active_scan?: boolean;
  // Burp-specific
  scan_type?: "passive" | "active" | "both";
  // API Fuzz-specific
  intensity?: "low" | "medium" | "high";
}

export interface ScanMode {
  dry_run: boolean; // true = synthetic findings, false = real probes
  recon_mode?: "dry_run" | "live"; // For recon agent specifically (legacy compat)
  /** Per-agent overrides. Global dry_run = true only when ALL agent modes are dry_run. */
  per_agent?: Partial<Record<SecureXiAgentId, AgentScanConfig>>;
}

// ─── Response: Findings ────────────────────────────────────────────────────────

export type FindingSeverity = "critical" | "high" | "medium" | "low" | "info";
export type RemediationPriority = "p0" | "p1" | "p2" | "p3";

export interface Finding {
  finding_id: string;
  agent_id: string;
  severity: FindingSeverity;
  confidence: number;
  title: string;
  description: string;
  category: string;
  asset_token?: string;
  endpoint_token?: string;
  cwe_ids: string[];
  cve_ids: string[];
  standards_mapping: string[];
  evidence_refs: string[];
  remediation: string;
  needs_human_review: boolean;
}

// ─── Response: Remediation ────────────────────────────────────────────────────

export interface RemediationItem {
  finding_id: string;
  priority: RemediationPriority;
  title: string;
  category: string;
  severity: FindingSeverity;
  remediation: string;
  estimated_effort?: string;
  assigned_to?: string;
  related_findings?: string[];
}

// ─── Response: Agent Results ──────────────────────────────────────────────────

export type AgentStatus = "completed" | "failed" | "skipped";

export interface AgentExecutionResult {
  agent_id: string;
  run_id: string;
  started_at: string;
  finished_at: string;
  status: AgentStatus;
  attempts: number;
  error: string;
  findings: Finding[];
  outputs: Record<string, unknown>;
  prompt_used?: string;
}

// ─── Response: Risk ────────────────────────────────────────────────────────────

export interface CorrelatedRisk {
  severity: FindingSeverity;
  score: number;
  rationale: string[];
}

// ─── Response: Route Plan ─────────────────────────────────────────────────────

export interface RoutePlan {
  run_id: string;
  selected_agents: string[];
  dependencies: Record<string, string[]>;
  sla_target_hours?: number;
  review_gates?: string[];
}

// ─── Response: Execution Event ────────────────────────────────────────────────

export interface ExecutionEvent {
  stage: string;
  run_id: string;
  tenant_id: string;
  timestamp_utc: string;
  message?: string;
  [key: string]: unknown;
}

// ─── Response: Full Report ────────────────────────────────────────────────────

export interface FindingsBySeverity {
  critical: number;
  high: number;
  medium: number;
  low: number;
  info: number;
}

export interface PipelineReport {
  run_id: string;
  metadata: Record<string, unknown>;
  route_plan?: RoutePlan;
  agent_results: AgentExecutionResult[];
  total_findings: number;
  findings_by_severity: FindingsBySeverity;
  correlated_risk: CorrelatedRisk;
  remediation_backlog: RemediationItem[];
  content_source_mode?: string;
  llm_provider?: string;
  llm_model?: string;
  started_at: string;
  finished_at: string;
  duration_seconds: number;
  run_status: "success" | "partial_success" | "failed" | "aborted";
  failed_agents: string[];
  execution_events: ExecutionEvent[];
  generated_at: string;
}

// ─── Agent Registry ───────────────────────────────────────────────────────────

export type SecureXiAgentId =
  | "asset_discovery"
  | "threat_modeling"
  | "sast_dast_orchestration"
  | "api_vulnerability_testing"
  | "fuzzing_pentest_automation"
  | "dependency_cve_analysis"
  | "recon"
    | "sso_auth_executor"
    | "authenticated_api_testing"
  | "zap_scan"
  | "burp_scan"
  | "api_fuzz"
  | "findings_analysis"
  | "security_strategy"
  | "remediation_dashboarding";

export type AgentCategory = "advisory" | "execution" | "strategy";

/**
 * Describes which input fields each agent needs. Used to drive the dynamic
 * input panel — only fields referenced by at least one selected agent are shown.
 *
 * Field keys correspond to top-level `SecureXiInput` keys. Nested keys use
 * dot notation (e.g. "tech_stack") and are resolved to the full sub-object.
 */
export type InputFieldKey =
  | "application_name"
  | "artifact_type"
  | "description"
  | "summary"
  | "acceptance_criteria"
  | "app_url"
  | "services"
  | "api_inventory"
  | "tags"
  | "tech_stack"
  | "security_context";

export interface SecureXiAgentDef {
  id: SecureXiAgentId;
  label: string;
  description: string;
  category: AgentCategory;
  requiredFields: InputFieldKey[];
  requiresIntegration?: "owasp-zap" | "burp-suite" | "nuclei";
  estimatedTime: string;
  auto?: boolean;
  /** Agent IDs that must be selected before this one becomes available. */
  dependsOn?: SecureXiAgentId[];
}

export const SECUREXI_AGENTS: SecureXiAgentDef[] = [
  // ── Advisory Agents ─────────────────────────────────────────────────────
  {
    id: "asset_discovery",
    label: "Asset Discovery & Attack Surface",
    description: "Maps services, endpoints, trust boundaries, and internet exposure across your application.",
    category: "advisory",
    requiredFields: ["application_name", "artifact_type", "services", "api_inventory"],
    estimatedTime: "~15 sec",
  },
  {
    id: "threat_modeling",
    label: "Threat Modeling & Risk Profiling",
    description: "STRIDE threat matrix, authentication gap analysis, data exposure risks, and privilege escalation paths.",
    category: "advisory",
    requiredFields: ["application_name", "api_inventory", "description", "acceptance_criteria", "tech_stack"],
    estimatedTime: "~20 sec",
    dependsOn: ["asset_discovery"],
  },
  {
    id: "sast_dast_orchestration",
    label: "SAST / DAST Orchestration",
    description: "Generates scan plans, CI/CD failure gates, and tool recommendations (Semgrep, CodeQL, OWASP ZAP).",
    category: "advisory",
    requiredFields: ["application_name", "tech_stack"],
    estimatedTime: "~15 sec",
  },
  {
    id: "api_vulnerability_testing",
    label: "API & Endpoint Vulnerability Testing",
    description: "OWASP API Top 10 test case generation — BOLA, BFLA, injection, rate-limit bypass.",
    category: "advisory",
    requiredFields: ["app_url", "application_name", "api_inventory", "description", "services", "acceptance_criteria"],
    estimatedTime: "~20 sec",
  },
  {
    id: "fuzzing_pentest_automation",
    label: "Fuzzing & Pen Test Automation",
    description: "Fuzzing strategy, payload classes, and automated penetration test scenarios.",
    category: "advisory",
    requiredFields: ["app_url", "acceptance_criteria"],
    estimatedTime: "~15 sec",
  },
  {
    id: "dependency_cve_analysis",
    label: "Dependency & CVE Analysis",
    description: "Supply chain CVE analysis, SBOM requirements, and upgrade path recommendations.",
    category: "advisory",
    requiredFields: ["application_name", "api_inventory", "description", "tags", "tech_stack"],
    estimatedTime: "~15 sec",
  },

  // ── Execution Agents ────────────────────────────────────────────────────
  {
    id: "recon",
    label: "Recon & Endpoint Discovery",
    description: "HTTP probing, DNS enumeration, and OpenAPI specification discovery.",
    category: "execution",
    requiredFields: ["app_url", "application_name"],
    estimatedTime: "~30 sec",
    dependsOn: ["api_vulnerability_testing"],
  },
  {
    id: "sso_auth_executor",
    label: "SSO Authentication Executor",
    description: "Automates OAuth 2.0 / OIDC / SAML / Basic Auth login flows to obtain authenticated session tokens for downstream testing.",
    category: "execution",
    requiredFields: ["app_url"],
    estimatedTime: "~30 sec",
    dependsOn: ["recon"],
  },
  {
    id: "authenticated_api_testing",
    label: "Authenticated API Testing",
    description: "Tests authenticated REST APIs for IDOR, privilege escalation, authorization bypass, and business logic flaws using SSO-obtained tokens.",
    category: "execution",
    requiredFields: ["app_url", "api_inventory"],
    estimatedTime: "~1 min",
    dependsOn: ["sso_auth_executor"],
  },
  {
    id: "zap_scan",
    label: "OWASP ZAP Scan",
    description: "Spider crawl + active vulnerability scan using OWASP ZAP proxy.",
    category: "execution",
    requiredFields: ["app_url"],
    requiresIntegration: "owasp-zap",
    estimatedTime: "~2 min",
    dependsOn: ["api_vulnerability_testing"],
  },
  {
    id: "burp_scan",
    label: "Burp Suite Enterprise Scan",
    description: "Automated web vulnerability scan using Burp Suite Enterprise API.",
    category: "execution",
    requiredFields: ["app_url"],
    requiresIntegration: "burp-suite",
    estimatedTime: "~3 min",
    dependsOn: ["api_vulnerability_testing"],
  },
  {
    id: "api_fuzz",
    label: "API Fuzzing",
    description: "OpenAPI-driven fuzzing with payload mutation and response analysis.",
    category: "execution",
    requiredFields: ["app_url", "api_inventory"],
    estimatedTime: "~1 min",
    dependsOn: ["api_vulnerability_testing"],
  },

  // ── Strategy / Auto Agents ──────────────────────────────────────────────
  {
    id: "findings_analysis",
    label: "Findings Aggregation & Analysis",
    description: "Deduplication, correlation, and enrichment of all agent findings.",
    category: "strategy",
    requiredFields: [],
    estimatedTime: "~10 sec",
    auto: true,
  },
  {
    id: "security_strategy",
    label: "Security Strategy & Test Plan",
    description: "Comprehensive security strategy document with coverage matrix, estimation, and exportable plans.",
    category: "strategy",
    requiredFields: ["application_name", "description", "acceptance_criteria", "services", "api_inventory", "tech_stack", "security_context"],
    estimatedTime: "~30 sec",
  },
  {
    id: "remediation_dashboarding",
    label: "Remediation & Security Dashboarding",
    description: "Prioritised P0–P3 remediation backlog with estimated effort and assigned roles.",
    category: "strategy",
    requiredFields: ["application_name", "description"],
    estimatedTime: "~10 sec",
  },
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

export function getAgentDef(id: SecureXiAgentId): SecureXiAgentDef | undefined {
  return SECUREXI_AGENTS.find((a) => a.id === id);
}

/**
 * Resolve selected agent IDs into the final list sent to the backend,
 * including auto-added agents (findings_analysis, remediation_dashboarding).
 */
export function resolveAgents(selected: SecureXiAgentId[]): string[] {
  const agents = new Set<string>(selected);

  // Auto-add findings_analysis if any execution agent is selected
  const hasExecution = selected.some(
    (id) => SECUREXI_AGENTS.find((a) => a.id === id)?.category === "execution",
  );
  if (hasExecution) agents.add("findings_analysis");

  // Auto-add remediation_dashboarding if 2+ non-auto agents selected
  if (selected.filter((id) => !SECUREXI_AGENTS.find((a) => a.id === id)?.auto).length >= 2) {
    agents.add("remediation_dashboarding");
  }

  return Array.from(agents);
}

/**
 * Compute the union of all required input fields for the selected agents.
 */
export function getRequiredFields(selected: SecureXiAgentId[]): Set<InputFieldKey> {
  const fields = new Set<InputFieldKey>();
  for (const id of selected) {
    const agent = SECUREXI_AGENTS.find((a) => a.id === id);
    if (agent) {
      for (const f of agent.requiredFields) fields.add(f);
    }
  }
  return fields;
}

// ─── UI State ─────────────────────────────────────────────────────────────────

export type WizardStep = "agents" | "configure" | "review" | "results";
export type SecureXiStatus = "idle" | "running" | "complete" | "error";

// ─── Agent display metadata ───────────────────────────────────────────────────

export const AGENT_DISPLAY: Record<string, { label: string; description: string }> = {
  asset_discovery: {
    label: "Asset Discovery",
    description: "Application assets, endpoints, attack surface mapping",
  },
  threat_modeling: {
    label: "Threat Modeling",
    description: "STRIDE analysis, threat matrix, risk profiling",
  },
  sast_dast_orchestration: {
    label: "SAST / DAST",
    description: "Static & dynamic scan orchestration plan",
  },
  api_vulnerability_testing: {
    label: "API Vulnerability Testing",
    description: "BOLA, BFLA, injection, rate-limit test cases",
  },
  fuzzing_pentest_automation: {
    label: "Fuzzing & Pen Test",
    description: "Fuzzing payloads and penetration test scenarios",
  },
  dependency_cve_analysis: {
    label: "Dependency & CVE Analysis",
    description: "Known CVEs, SBOM requirements, upgrade paths",
  },
  recon: {
    label: "Recon & Discovery",
    description: "HTTP probing, DNS enum, OpenAPI discovery",
  },
  zap_scan: {
    label: "OWASP ZAP Scan",
    description: "Spider + active scan via ZAP proxy",
  },
  nuclei_scan: {
    label: "Nuclei Scan",
    description: "Template-based CVE & config scanning",
  },
  burp_scan: {
    label: "Burp Suite Scan",
    description: "Automated vulnerability scanning via Burp Enterprise",
  },
  api_fuzz: {
    label: "API Fuzzing",
    description: "OpenAPI-driven fuzz testing with payload mutation",
  },
  findings_analysis: {
    label: "Findings Analysis",
    description: "Deduplication & correlation of all findings",
  },
  security_strategy: {
    label: "Security Strategy",
    description: "Multi-format security strategy & test plan document",
  },
  remediation_dashboarding: {
    label: "Remediation Dashboarding",
    description: "Prioritised remediation backlog and progress dashboard",
  },
};
