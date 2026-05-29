/**
 * Default per-agent config blocks.
 *
 * Used when an agent is added to a pipeline without explicit config — either
 * manually via the builder's "Add Agent" picker, or via a template entry that
 * omits a `config` block. Having a default config lets the pipeline mark the
 * agent as "Configured" (green badge) instead of "Pending" (amber) and removes
 * the need for the user to open every step before running.
 *
 * Keep these conservative — they should reflect the safe defaults each agent
 * would otherwise apply server-side. Any agent the user genuinely needs to
 * customise can still be edited from the pipeline-step settings.
 */
export const DEFAULT_AGENT_CONFIGS: Record<string, Record<string, unknown>> = {
  deepspeci: {
    gateComplianceThreshold: 75,
    maxRefinementAttempts: 2,
  },
  casegeni: {
    layers: ["UI", "API"],
    testTypes: ["Functional", "Smoke", "Regression"],
    maxTestCount: 50,
  },
  datageni: {
    rowsPerEntity: 30,
    outputFormats: ["json", "csv"],
    compliancePacks: ["pii"],
  },
  "auto-playpilot": {
    framework: "playwright",
    language: "typescript",
    mode: "test-script",
  },
  "auto-playpilot:execution": {
    browser: "chromium",
    headless: true,
    parallel: 1,
    retries: 0,
  },
  "defect-intelligence": {
    rootCauseDepth: "standard",
    clusterFailures: true,
  },
  "predictive-intelligence": {
    mode: "flake-detection",
    confidenceThreshold: 0.7,
  },
  "test-optimization": {
    strategy: "risk-based",
    maxSuiteRuntimeMinutes: 30,
  },
  "knowledge-graph": {
    extractionDepth: "standard",
    includeEntities: true,
    includeRelations: true,
  },
  "secure-xi": {
    profile: "owasp",
    depth: "standard",
  },
  "accessibility-intelligence": {
    wcagLevel: "AA",
    crawlDepth: 2,
  },
  "perf-xi": {
    mode: "greenfield",
  },
  "game-xi": {
    coverageMode: "player-journey",
    includeRewardBalance: true,
  },
};

/**
 * Resolve the config + configured flag for a pipeline agent given an optional
 * caller-supplied config. Caller config wins; otherwise we fall back to the
 * default-config map. Agents with neither remain unconfigured.
 */
export function resolveAgentConfig(
  agentId: string,
  explicitConfig?: Record<string, unknown>,
): { config?: Record<string, unknown>; configured: boolean } {
  if (explicitConfig && Object.keys(explicitConfig).length > 0) {
    return { config: explicitConfig, configured: true };
  }
  const def = DEFAULT_AGENT_CONFIGS[agentId];
  if (def) {
    return { config: { ...def }, configured: true };
  }
  return { configured: false };
}
