/**
 * Single source of truth for the "Add Capability to Pipeline" catalogue.
 *
 * Includes the Auto-PlayPilot sub-variants (`auto-playpilot:framework-scripts`,
 * `auto-playpilot:test-script`, `auto-playpilot:execution`) which are not in
 * the backend's flat agents-master table.
 *
 * Consumers:
 *   - PipelineBuilder (renders the picker)
 *   - TemplateBrowserModal (shows agent names inside a template card)
 *   - project.service.toFrontendPipelineAgent (overrides the backend's plain
 *     `auto-playpilot` name with the variant label when the agentCode carries
 *     a `:subPath` suffix)
 */
import type { AvailableAgent } from "../types";

export const AVAILABLE_AGENTS: AvailableAgent[] = [
  {
    id: "deepspeci",
    name: "DeepSpeci",
    description: "Transform requirements into refined user stories with quality gate validation",
    route: "/agents/deepspeci",
    category: "generation",
  },
  {
    id: "casegeni",
    name: "CaseGeni",
    description: "Generate comprehensive test cases from user stories",
    route: "/agents/casegeni",
    category: "generation",
  },
  {
    id: "datageni",
    name: "DataGeni",
    description: "Generate test data based on specifications",
    route: "/agents/datageni",
    category: "generation",
  },
  {
    id: "payments-rail",
    name: "Payments Rail QE",
    description:
      "Rail-aware scenario generation (ACH, FedNow, SWIFT, EFT/RTC, ISO 20022) with compliance packs",
    route: "/agents/payments-rail",
    category: "generation",
  },
  {
    id: "test-reviewer",
    name: "AI Test Reviewer",
    description: "Apply policy packs to CaseGeni output and flag gaps before automation",
    route: "/agents/test-reviewer",
    category: "analysis",
  },
  {
    id: "auto-playpilot",
    name: "Auto-PlayPilot",
    description:
      "Generate test scripts — create a new automation framework or use an existing one (upload folder / Git repo connect).",
    route: "/agents/auto-playpilot/test-script",
    category: "generation",
  },
  {
    id: "auto-playpilot:execution",
    name: "Auto-PlayPilot\nTest Execution",
    description: "Execute generated tests and produce execution reports for analysis",
    route: "/agents/auto-playpilot/test-execution",
    category: "execution",
  },
  {
    id: "defect-intelligence",
    name: "Defect Intelligence",
    description: "Analyze defects and identify root causes",
    route: "/agents/defect-intelligence",
    category: "analysis",
  },
  {
    id: "predictive-intelligence",
    name: "Predictive Intelligence",
    description: "Predict test outcomes and optimize test selection",
    route: "/agents/predictive-intelligence",
    category: "analysis",
  },
  {
    id: "test-optimization",
    name: "Test Optimization",
    description: "Optimize test suites for better coverage and efficiency",
    route: "/agents/test-optimization",
    category: "optimization",
  },
  {
    id: "knowledge-graph",
    name: "Knowledge Graph",
    description: "Build and query knowledge graphs from test data",
    route: "/agents/knowledge-graph",
    category: "analysis",
  },
  {
    id: "perf-xi",
    name: "PerfXI",
    description: "Performance testing and optimization",
    route: "/agents/perf-xi",
    category: "execution",
  },
  {
    id: "secure-xi",
    name: "SecureXI",
    description: "Security testing and vulnerability analysis",
    route: "/agents/secure-xi",
    category: "execution",
  },
  {
    id: "visual-detector",
    name: "Visual Xi",
    description: "Figma-to-live visual comparison with AI-powered design analysis",
    route: "/agents/visual-detector",
    category: "execution",
  },
  {
    id: "pdf-validator",
    name: "DocuProof",
    description: "AI-powered PDF validation and comparison with smart exclusions and side-by-side diff reports",
    route: "/agents/pdf-validator",
    category: "execution",
  },
  {
    id: "impact-analyzer",
    name: "Impact Analyzer",
    description: "Analyze change request impact on existing test cases via Knowledge Graph — prioritized impacted tests, coverage gaps, and auto-generated new tests",
    route: "/agents/impact-analyzer",
    category: "analysis",
  },
];

/** Lookup an available agent (including sub-path variants) by id. */
export function findAvailableAgent(id: string): AvailableAgent | undefined {
  return AVAILABLE_AGENTS.find((a) => a.id === id);
}

/**
 * Resolve a user-facing display name for an agentCode that may include a
 * sub-path variant (e.g. `auto-playpilot:framework-scripts`). Falls back to
 * the provided `fallbackName` (typically the backend's `agentName`).
 */
export function resolveAgentDisplayName(
  agentCode: string,
  fallbackName: string,
): string {
  const variant = findAvailableAgent(agentCode);
  if (variant) return variant.name.replace(/\n/g, " — ");
  return fallbackName;
}
