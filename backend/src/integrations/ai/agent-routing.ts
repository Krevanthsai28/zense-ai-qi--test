/**
 * Per-agent routing metadata for upstream Python/Node services.
 *
 * `baseUrlEnv` resolves at runtime via `process.env`. `syncPath` is the
 * default HTTP endpoint. `streamPath` is the SSE endpoint. `altPaths` is a
 * whitelist of named sub-routes — callers pass `?subPath=<name>` to select
 * one (e.g., perf-xi has greenfield/brownfield/script-* on the same service).
 *
 * Agents missing from this map fall back to a "no upstream configured" error.
 * That's intentional — placeholder agents (insights360, datageni) shouldn't be
 * silently routed somewhere wrong.
 */

export interface AgentRouting {
  baseUrlEnv: string;
  syncPath: string;
  streamPath?: string | undefined;
  cancelPath?: string | undefined;
  /** Named alternate paths — selected via `?subPath=<key>` on execute calls. */
  altPaths?: Record<string, string> | undefined;
  /**
   * Per-agent sync HTTP timeout in ms. Overrides the default 5-min upstream
   * timeout in `upstream-http.client.ts`. Use for long-running generators
   * (e.g. auto-playpilot framework-scripts can take 10-15 min for 30+ TCs).
   */
  timeoutMs?: number | undefined;
}

export const AGENT_ROUTING: Record<string, AgentRouting> = {
  deepspeci: {
    baseUrlEnv: "DEEPSPECI_URL",
    syncPath: "/process",
    streamPath: "/process/stream",
    cancelPath: "/process/cancel",
  },
  casegeni: {
    baseUrlEnv: "CASEGENI_URL",
    syncPath: "/generate",
    streamPath: "/generate/stream",
    cancelPath: "/generate/cancel",
  },
  "auto-playpilot": {
    baseUrlEnv: "AUTO_PLAYPILOT_URL",
    syncPath: "/api/generate",
    // Framework-script generation runs one LLM call per test case; 30+ TCs
    // can take 10-15 min wall-clock. Default 5-min timeout is too tight.
    timeoutMs: 20 * 60 * 1000,
    altPaths: {
      generate: "/api/generate",
      "save-config": "/api/save-config",
      "detect-framework": "/api/detect-framework",
      "list-branches": "/api/list-branches",
    },
  },
  "defect-intelligence": {
    baseUrlEnv: "DEFECT_INTELLIGENCE_URL",
    syncPath: "/analyze",
    streamPath: "/analyze/stream",
    cancelPath: "/analyze/cancel",
  },
  "predictive-intelligence": {
    baseUrlEnv: "OTHER_AGENTS_URL",
    syncPath: "/api/predictive-intelligence",
  },
  "test-optimization": {
    baseUrlEnv: "OTHER_AGENTS_URL",
    syncPath: "/api/test-case-optimization",
  },
  "knowledge-graph": {
    baseUrlEnv: "OTHER_AGENTS_URL",
    syncPath: "/api/knowledge-graph",
  },
  "secure-xi": {
    baseUrlEnv: "SECURE_XI_URL",
    syncPath: "/run",
  },
  "accessibility-intelligence": {
    baseUrlEnv: "ACCESSIBILITY_URL",
    syncPath: "/api/accessibility/audit",
    // Crawl-mode scans audit every discovered page sequentially (nav + axe
    // per page, up to 50 pages). A deep crawl (e.g. depth 5, 60+ pages) can
    // take 10+ min wall-clock, well past the default 5-min upstream timeout.
    timeoutMs: 20 * 60 * 1000,
  },
  "perf-xi": {
    baseUrlEnv: "PERF_XI_URL",
    syncPath: "/greenfield/run",
    altPaths: {
      greenfield: "/greenfield/run",
      brownfield: "/brownfield/analyze",
      "script-logic": "/script-automation/logic",
      "script-generate": "/script-automation/generate",
      "script-fix": "/script-automation/fix",
      "script-crawl": "/script-automation/crawl",
      "script-capture-har": "/script-automation/capture-har",
    },
  },
  "game-xi": {
    baseUrlEnv: "GAME_XI_URL",
    syncPath: "/validate",
    streamPath: "/validate/stream",
    cancelPath: "/validate/cancel",
  },
  "knowledge-base": {
    baseUrlEnv: "KNOWLEDGE_BASE_URL",
    syncPath: "/query",
  },
  datageni: {
    baseUrlEnv: "DATAGENI_URL",
    syncPath: "/generate",
    streamPath: "/generate/stream",
    cancelPath: "/generate/cancel",
  },
  "payments-rail": {
    baseUrlEnv: "PAYMENTS_RAIL_URL",
    syncPath: "/generate",
    streamPath: "/generate/stream",
    cancelPath: "/generate/cancel",
    altPaths: {
      chat: "/chat/stream",
    },
  },
  "impact-analyzer": {
    baseUrlEnv: "IMPACT_ANALYZER_URL",
    syncPath: "/analyze",
    streamPath: "/analyze/stream",
  },
  "visual-detector": {
    baseUrlEnv: "VISUAL_DETECTOR_URL",
    syncPath: "/run",
    streamPath: "/run/stream",
    altPaths: {
      // Batch (multi-run) execution — the workspace submits more than one
      // Figma/URL pair in a single Execute click and gets back per-run SSE
      // events tagged with run_id.
      "batch-stream": "/run/stream/batch",
      "batch-sync": "/run/batch",
      // Run management
      "runs-list": "/api/runs",
      "run-status": "/api/runs",
      "run-cancel": "/api/runs",
      // AI Analysis
      analysis: "/api/analysis",
      // Visual Eyes
      comparison: "/api/comparison",
      "comparison-onion": "/api/comparison",
      "comparison-heatmap": "/api/comparison",
      // Reports
      "report-summary": "/api/reports",
      "report-html": "/api/reports",
      // Artifacts (image/file serving)
      artifacts: "/api/artifacts",
      // Ignore regions
      "ignore-regions": "/api/ignore-regions",
      // Snapshots
      snapshots: "/api/snapshots",
      // Cloud device catalog
      "cloud-devices": "/api/cloud-devices",
    },
  },
  // insights360 is a placeholder — no upstream wired yet.
  "pdf-validator": {
    baseUrlEnv: "PDF_VALIDATOR_URL",
    syncPath: "/compare/stream",
    streamPath: "/compare/stream",
  },
};

export function getRouting(agentCode: string): AgentRouting | undefined {
  // Fall back to the base code (strip ":subPath") so sub-flow agents like
  // "auto-playpilot:framework-scripts" resolve to the "auto-playpilot" routing.
  return AGENT_ROUTING[agentCode] ?? AGENT_ROUTING[agentCode.split(":")[0]!];
}

/**
 * Resolve the upstream sync path for an agent, optionally selecting an alt
 * path. Returns null if `subPath` is given but not in the agent's altPaths.
 */
export function resolveSyncPath(
  routing: AgentRouting,
  subPath?: string | null,
): string | null {
  if (!subPath) return routing.syncPath;
  return routing.altPaths?.[subPath] ?? null;
}

/**
 * Resolve the upstream SSE stream path. When `subPath` is provided, look it
 * up in `altPaths` (so sub-flows like `/chat/stream` can share the routing
 * record). Returns null if the agent has no stream path at all, or if
 * `subPath` is given but not registered.
 */
export function resolveStreamPath(
  routing: AgentRouting,
  subPath?: string | null,
): string | null {
  if (subPath) return routing.altPaths?.[subPath] ?? null;
  return routing.streamPath ?? null;
}
