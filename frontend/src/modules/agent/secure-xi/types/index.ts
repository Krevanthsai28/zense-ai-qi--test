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
  services: string[];
  api_inventory: string[];
  tags: string[];
  tech_stack: TechStack;
  security_context: SecurityContext;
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
  run_status: "success" | "partial_success" | "failed";
  failed_agents: string[];
  execution_events: ExecutionEvent[];
  generated_at: string;
}

// ─── Capabilities ──────────────────────────────────────────────────────────────

export type CapabilityId = "asset-discovery" | "threat-modeling" | "sast-dast" | "security-strategy";

export interface Capability {
  id: CapabilityId;
  title: string;
  description: string;
  agents: string[];
  dependencies: CapabilityId[];
  estimatedTime: string;
}

export const CAPABILITIES: Capability[] = [
  {
    id: "asset-discovery",
    title: "Asset Discovery & Attack Surface Mapping",
    description: "Maps services, endpoints, trust boundaries, and internet exposure gaps across your application.",
    agents: ["asset_discovery"],
    dependencies: [],
    estimatedTime: "~15 sec",
  },
  {
    id: "threat-modeling",
    title: "Threat Modeling & Risk Profiling",
    description: "STRIDE threat matrix, authentication gap analysis, data exposure risks, and privilege escalation paths.",
    agents: ["asset_discovery", "threat_modeling"],
    dependencies: ["asset-discovery"],
    estimatedTime: "~30 sec",
  },
  {
    id: "sast-dast",
    title: "SAST / DAST Scan Orchestration",
    description: "Generates scan plans, CI/CD failure gates, and tool recommendations (Semgrep, CodeQL, OWASP ZAP).",
    agents: ["sast_dast_orchestration"],
    dependencies: [],
    estimatedTime: "~15 sec",
  },
  {
    id: "security-strategy",
    title: "Security Strategy & Test Plan",
    description: "Comprehensive security test strategy document with coverage matrix, phased approach, estimation, and exportable test plan.",
    agents: [
      "asset_discovery", "threat_modeling", "sast_dast_orchestration",
      "api_vulnerability_testing", "fuzzing_pentest_automation",
      "dependency_cve_analysis", "security_strategy",
    ],
    dependencies: ["asset-discovery", "threat-modeling", "sast-dast"],
    estimatedTime: "~2 min",
  },
];

/** Resolve selected capabilities into a deduplicated agent list for the backend */
export function resolveAgents(selectedIds: CapabilityId[]): string[] {
  const agents = new Set<string>();
  for (const cap of CAPABILITIES) {
    if (selectedIds.includes(cap.id)) {
      cap.agents.forEach((a) => agents.add(a));
    }
  }
  // Always append remediation if running 2+ agents
  if (agents.size >= 2) {
    agents.add("remediation_dashboarding");
  }
  return Array.from(agents);
}

// ─── UI State ─────────────────────────────────────────────────────────────────

export type WizardStep = "capabilities" | "configure" | "review" | "results";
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
  security_strategy: {
    label: "Security Strategy",
    description: "Multi-format security strategy & test plan document",
  },
  remediation_dashboarding: {
    label: "Remediation Dashboarding",
    description: "Prioritised remediation backlog and progress dashboard",
  },
};
