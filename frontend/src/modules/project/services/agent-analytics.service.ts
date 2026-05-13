/**
 * ZenseAI.QI — Agent Analytics Parser Service
 *
 * Parses agent output data from localStorage into structured metrics
 * for the analytics dashboard. Each agent has its own parser that
 * safely extracts metrics from the stored output shape.
 */

import {
  getAllPipelineData,
  getProjectPipelineData,
  getAgentRunHistory,
  type AgentOutput,
  type PipelineRun,
} from "./pipeline-data.service";

const PROJECTS_KEY = "zenseai_projects";

// ── Common Types ──────────────────────────────────────────────────

export interface AgentMetric {
  label: string;
  value: number | string;
  unit?: string;
  color?: string;
}

// ── DeepSpeci Metrics ─────────────────────────────────────────────

export interface DeepSpeciMetrics {
  totalStories: number;
  totalACs: number;
  avgACsPerStory: number;
  overallQualityScore: number;
  llmPreScore: number;
  llmPostScore: number;
  improvementPct: number;
  totalTimeSeconds: number;
  gateResults: { name: string; passed: boolean; score: number; maxScore: number }[];
  refinement: {
    targetThreshold: number;
    achievedScore: number;
    attemptsMade: number;
    maxAttempts: number;
    thresholdMet: boolean;
  } | null;
  storyQualities: { id: string; title: string; preScore: number; postScore: number }[];
  investCompliance: { story: string; scores: Record<string, number> }[];
}

export function parseDeepSpeciOutput(data: unknown): DeepSpeciMetrics | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const stories = (d.user_stories as any[]) || [];

  let totalACs = 0;
  const storyQualities: DeepSpeciMetrics["storyQualities"] = [];

  for (const s of stories) {
    const acs = s?.acceptance_criteria || s?.acceptanceCriteria || [];
    totalACs += Array.isArray(acs) ? acs.length : 0;
    storyQualities.push({
      id: s?.id || s?.story_id || "",
      title: (s?.title || s?.story_title || "").slice(0, 60),
      preScore: s?.pre_score ?? s?.preScore ?? 0,
      postScore: s?.post_score ?? s?.postScore ?? s?.quality_score ?? 0,
    });
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const postGates = d.post_gate_results as any;
  const gateResults: DeepSpeciMetrics["gateResults"] = [];
  if (postGates?.gate_details || postGates?.gateDetails) {
    const details = postGates.gate_details || postGates.gateDetails || {};
    for (const [name, info] of Object.entries(details)) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const g = info as any;
      gateResults.push({
        name,
        passed: g?.passed ?? g?.status === "pass",
        score: g?.score ?? 0,
        maxScore: g?.max_score ?? g?.maxScore ?? 10,
      });
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const gates = (d.gates || d.gate_comparison) as any[];
  if (gateResults.length === 0 && Array.isArray(gates)) {
    for (const g of gates) {
      gateResults.push({
        name: g?.gate || g?.name || "",
        passed: g?.passed ?? g?.post_passed ?? false,
        score: g?.post_score ?? g?.score ?? 0,
        maxScore: g?.max_score ?? 10,
      });
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ref = d.refinement_metadata as any;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const invest = ((d.invest_compliance || []) as any[]).map((ic) => {
    // Backend returns boolean fields: independent, negotiable, valuable, estimable, small, testable
    // Convert to { I: score, N: score, ... } format for the chart (10 = true, 0 = false)
    const raw = ic?.scores;
    if (raw && typeof raw === 'object' && Object.keys(raw).length > 0) {
      return { story: ic?.story_id || ic?.storyId || "", scores: raw };
    }
    // Boolean format from backend
    const boolToScore = (key: string): number => {
      const v = ic?.[key];
      if (typeof v === 'boolean') return v ? 10 : 0;
      if (typeof v === 'number') return v;
      return 0;
    };
    return {
      story: ic?.story_id || ic?.storyId || "",
      scores: {
        I: boolToScore('independent'),
        N: boolToScore('negotiable'),
        V: boolToScore('valuable'),
        E: boolToScore('estimable'),
        S: boolToScore('small'),
        T: boolToScore('testable'),
      } as Record<string, number>,
    };
  });

  return {
    totalStories: stories.length,
    totalACs,
    avgACsPerStory: stories.length > 0 ? Math.round((totalACs / stories.length) * 10) / 10 : 0,
    overallQualityScore: (d.overall_quality_score ?? d.overallQualityScore ?? d.overall_score ?? 0) as number,
    llmPreScore: (d.llm_pre_score ?? d.llmPreScore ?? 0) as number,
    llmPostScore: (d.llm_post_score ?? d.llmPostScore ?? 0) as number,
    improvementPct: (d.improvement_percentage ?? d.improvementPercentage ?? 0) as number,
    totalTimeSeconds: (d.total_time_seconds ?? d.totalTimeSeconds ?? 0) as number,
    gateResults,
    refinement: ref
      ? {
          targetThreshold: ref.target_threshold ?? ref.targetThreshold ?? 0,
          achievedScore: ref.achieved_score ?? ref.achievedScore ?? 0,
          attemptsMade: ref.attempts_made ?? ref.attemptsMade ?? 0,
          maxAttempts: ref.max_attempts ?? ref.maxAttempts ?? 0,
          thresholdMet: ref.threshold_met ?? ref.thresholdMet ?? false,
        }
      : null,
    storyQualities,
    investCompliance: invest,
  };
}

// ── CaseGeni Metrics ──────────────────────────────────────────────

export interface CaseGeniMetrics {
  totalTestCases: number;
  byPriority: Record<string, number>;
  byType: Record<string, number>;
  byLayer: Record<string, number>;
  automationReady: number;
  traceabilityCoverage: number;
  overallQualityScore: number;
  releaseReadiness: string;
  optimizationReduction: number;
  reviewQuality: { excellent: number; good: number; acceptable: number; poor: number };
}

export function parseCaseGeniOutput(data: unknown): CaseGeniMetrics | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const testCases = (d.test_cases ?? d.testCases ?? []) as any[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const dashboard = (d.dashboard ?? {}) as any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const traceability = (d.traceability ?? {}) as any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const review = (d.review_summary ?? d.reviewSummary ?? {}) as any;

  const byPriority: Record<string, number> = {};
  const byType: Record<string, number> = {};
  const byLayer: Record<string, number> = {};
  let automationCount = 0;

  for (const tc of testCases) {
    const p = tc?.priority || "unknown";
    byPriority[p] = (byPriority[p] || 0) + 1;
    const t = tc?.scenario_type || tc?.scenarioType || tc?.type || "unknown";
    byType[t] = (byType[t] || 0) + 1;
    const l = tc?.test_layer || tc?.testLayer || "unknown";
    byLayer[l] = (byLayer[l] || 0) + 1;
    if (tc?.automation_ready || tc?.automationReady) automationCount++;
  }

  const opt = dashboard?.optimization ?? dashboard?.optimization_impact ?? dashboard?.test_optimization ?? {};
  const quality = dashboard?.final_verdict ?? dashboard?.quality ?? dashboard?.quality_assessment ?? {};
  const summaryBlock = dashboard?.summary ?? {};

  return {
    totalTestCases: testCases.length,
    byPriority,
    byType,
    byLayer,
    automationReady: automationCount,
    traceabilityCoverage:
      traceability?.coverage_percentage ?? traceability?.coveragePercentage ??
      traceability?.summary?.traceability_coverage_percent ??
      summaryBlock?.traceability_coverage_percent ?? 0,
    overallQualityScore:
      quality?.overall_quality_score ?? quality?.overallQualityScore ??
      dashboard?.quality_gaps?.overall_quality_score ?? 0,
    releaseReadiness: quality?.release_readiness ?? quality?.releaseReadiness ?? "unknown",
    optimizationReduction: opt?.reduction_percent ?? opt?.reductionPercent ?? summaryBlock?.reduction_percent ?? 0,
    reviewQuality: {
      excellent: review?.quality_distribution?.excellent ?? review?.qualityDistribution?.excellent ?? 0,
      good: review?.quality_distribution?.good ?? review?.qualityDistribution?.good ?? 0,
      acceptable: review?.quality_distribution?.acceptable ?? review?.qualityDistribution?.acceptable ?? 0,
      poor: review?.quality_distribution?.poor ?? review?.qualityDistribution?.poor ?? 0,
    },
  };
}

// ── Secure-Xi Metrics ─────────────────────────────────────────────

export interface SecureXiMetrics {
  totalVulnerabilities: number;
  bySeverity: Record<string, number>;
  byCategory: Record<string, number>;
  overallRiskScore: number;
  riskLevel: string;
  needsHumanReview: number;
  remediationByPriority: Record<string, number>;
  cwes: string[];
  status: string;
}

export function parseSecureXiOutput(data: unknown): SecureXiMetrics | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const findings = (d.findings ?? d.vulnerabilities ?? []) as any[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const summary = (d.severity_summary ?? d.severitySummary ?? {}) as any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const risk = (d.risk_assessment ?? d.riskAssessment ?? {}) as any;

  const bySeverity: Record<string, number> = summary.critical != null
    ? { critical: summary.critical || 0, high: summary.high || 0, medium: summary.medium || 0, low: summary.low || 0, info: summary.info || 0 }
    : {};
  const byCategory: Record<string, number> = {};
  let humanReview = 0;
  const cwes = new Set<string>();

  for (const f of findings) {
    if (Object.keys(bySeverity).length === 0) {
      const sev = (f?.severity || "unknown").toLowerCase();
      bySeverity[sev] = (bySeverity[sev] || 0) + 1;
    }
    const cat = f?.category || "unknown";
    byCategory[cat] = (byCategory[cat] || 0) + 1;
    if (f?.needs_human_review || f?.needsHumanReview) humanReview++;
    for (const c of f?.cwe_ids || f?.cweIds || []) cwes.add(c);
  }

  return {
    totalVulnerabilities: findings.length || Object.values(bySeverity).reduce((a, b) => a + b, 0),
    bySeverity,
    byCategory,
    overallRiskScore: risk?.score ?? risk?.overall_score ?? 0,
    riskLevel: risk?.severity ?? risk?.level ?? "unknown",
    needsHumanReview: humanReview,
    remediationByPriority: {},
    cwes: Array.from(cwes),
    status: (d.status as string) || "unknown",
  };
}

// ── Perf-Xi Metrics ───────────────────────────────────────────────

export interface PerfXiMetrics {
  mode: "greenfield" | "brownfield" | "script" | "unknown";
  totalScenarios: number;
  scenarioTypes: Record<string, number>;
  qualityAssessments: { category: string; quality: string }[];
  peakTps: number;
  concurrentUsers: number;
  scriptsGenerated: number;
}

export function parsePerfXiOutput(data: unknown): PerfXiMetrics | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;

  // Detect mode
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const scenarios = (d.scenarios ?? d.test_scenarios ?? []) as any[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const analysis = d.analysis as any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const scriptResult = d.script_result ?? d.scriptResult;

  let mode: PerfXiMetrics["mode"] = "unknown";
  if (d.workload_model || d.workloadModel) mode = "greenfield";
  else if (analysis?.traffic_stats || analysis?.trafficStats) mode = "brownfield";
  else if (scriptResult) mode = "script";

  const scenarioTypes: Record<string, number> = {};
  let peakTps = 0;
  let concurrentUsers = 0;

  for (const s of scenarios) {
    const t = s?.type || s?.criticality || "unknown";
    scenarioTypes[t] = (scenarioTypes[t] || 0) + 1;
    const wp = s?.workload_profile || s?.workloadProfile || {};
    peakTps = Math.max(peakTps, wp?.target_tps || 0);
    concurrentUsers = Math.max(concurrentUsers, wp?.concurrent_users || 0);
  }

  if (mode === "brownfield" && analysis) {
    const stats = analysis.traffic_stats || analysis.trafficStats || {};
    peakTps = stats.peak_tps_1h || stats.peakTps1h || peakTps;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const qa = (d.quality_assessment ?? d.qualityAssessment ?? {}) as any;
  const qualityAssessments: PerfXiMetrics["qualityAssessments"] = [];
  if (qa?.categories) {
    for (const [cat, info] of Object.entries(qa.categories)) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      qualityAssessments.push({ category: cat, quality: (info as any)?.quality || "unknown" });
    }
  }

  return {
    mode,
    totalScenarios: scenarios.length,
    scenarioTypes,
    qualityAssessments,
    peakTps,
    concurrentUsers,
    scriptsGenerated: scriptResult ? 1 : 0,
  };
}

// ── Game-Xi Metrics ───────────────────────────────────────────────

export interface GameXiMetrics {
  totalScenarios: number;
  overallRisk: string;
  riskScore: number;
  bySeverity: Record<string, number>;
  byCategory: Record<string, number>;
  automationFeasibility: Record<string, number>;
  testExecution: { total: number; tested: number; passed: number; passRate: number };
  complianceSummary: { totalRules: number; rulesPassed: number; rulesViolated: number; p0Violations: number };
}

export function parseGameXiOutput(data: unknown): GameXiMetrics | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const scenarios = (d.scenarios ?? d.edge_cases ?? []) as any[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const exec = (d.test_execution ?? d.testExecution ?? {}) as any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const compliance = (d.compliance_summary ?? d.complianceSummary ?? {}) as any;

  const bySeverity: Record<string, number> = {};
  const byCategory: Record<string, number> = {};
  const autoFeasibility: Record<string, number> = {};

  for (const s of scenarios) {
    const sev = (s?.severity || "unknown").toLowerCase();
    bySeverity[sev] = (bySeverity[sev] || 0) + 1;
    const cat = s?.category || "unknown";
    byCategory[cat] = (byCategory[cat] || 0) + 1;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recs = (d.recommendations ?? []) as any[];
  for (const r of recs) {
    const f = r?.automation_feasibility || r?.automationFeasibility || "unknown";
    autoFeasibility[f] = (autoFeasibility[f] || 0) + 1;
  }

  return {
    totalScenarios: scenarios.length,
    overallRisk: (d.overall_risk ?? d.overallRisk ?? "unknown") as string,
    riskScore: (d.risk_score ?? d.riskScore ?? 0) as number,
    bySeverity,
    byCategory,
    automationFeasibility: autoFeasibility,
    testExecution: {
      total: exec?.total ?? 0,
      tested: exec?.tested ?? 0,
      passed: exec?.passed ?? 0,
      passRate: exec?.pass_rate ?? exec?.passRate ?? 0,
    },
    complianceSummary: {
      totalRules: compliance?.total_rules ?? compliance?.totalRules ?? 0,
      rulesPassed: compliance?.rules_passed ?? compliance?.rulesPassed ?? 0,
      rulesViolated: compliance?.rules_violated ?? compliance?.rulesViolated ?? 0,
      p0Violations: compliance?.p0_violations ?? compliance?.p0Violations ?? 0,
    },
  };
}

// ── Defect Intelligence Metrics ───────────────────────────────────

export interface DefectMetrics {
  totalCases: number;
  passed: number;
  failed: number;
  blocked: number;
  passRate: number;
  topFailureCategories: { category: string; count: number; percentage: number }[];
  rootCauses: { rootCause: string; count: number; impactLevel: string }[];
  hotspots: { module: string; failureCount: number; percentage: number }[];
}

export function parseDefectOutput(data: unknown): DefectMetrics | null {
  if (!data || typeof data !== "object") return null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const d = data as any;
  const analysis = d.analysis || d;
  const summary = analysis?.executionSummary || analysis?.execution_summary || {};
  const categories = analysis?.failureCategories || analysis?.failure_categories || [];
  const roots = analysis?.rootCauseAnalysis || analysis?.root_cause_analysis || [];
  const hotspots = analysis?.hotspotModules || analysis?.hotspot_modules || [];

  return {
    totalCases: summary?.totalCases ?? summary?.total_cases ?? 0,
    passed: summary?.passed ?? 0,
    failed: summary?.failed ?? 0,
    blocked: summary?.blocked ?? 0,
    passRate: summary?.passRate ?? summary?.pass_rate ?? 0,
    topFailureCategories: categories.slice(0, 10).map((c: Record<string, unknown>) => ({
      category: c.category || "",
      count: c.count || 0,
      percentage: c.percentage || 0,
    })),
    rootCauses: roots.slice(0, 10).map((r: Record<string, unknown>) => ({
      rootCause: r.rootCause || r.root_cause || "",
      count: r.count || 0,
      impactLevel: r.impactLevel || r.impact_level || "",
    })),
    hotspots: hotspots.slice(0, 10).map((h: Record<string, unknown>) => ({
      module: h.module || "",
      failureCount: h.failureCount || h.failure_count || 0,
      percentage: h.percentage || 0,
    })),
  };
}

// ── Auto-PlayPilot Metrics ────────────────────────────────────────

export interface PlayPilotMetrics {
  filesCreated: number;
  framework: string;
  language: string;
  validationScore: number;
  validationMaxScore: number;
  validationChecks: { name: string; score: number; maxScore: number; passed: boolean }[];
}

export function parsePlayPilotOutput(data: unknown): PlayPilotMetrics | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const files = (d.filesCreated ?? d.files_created ?? []) as any[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const config = (d.config ?? {}) as any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const validation = (d.validation ?? {}) as any;

  const checks: PlayPilotMetrics["validationChecks"] = [];
  for (const c of validation?.checks || validation?.validationChecks || []) {
    checks.push({
      name: c?.name || "",
      score: c?.score ?? 0,
      maxScore: c?.maxScore ?? c?.max_score ?? 10,
      passed: (c?.score ?? 0) >= (c?.maxScore ?? c?.max_score ?? 10) * 0.5,
    });
  }

  return {
    filesCreated: files.length,
    framework: config?.framework || "unknown",
    language: config?.language || "unknown",
    validationScore: validation?.totalScore ?? validation?.total_score ?? 0,
    validationMaxScore: validation?.maxScore ?? validation?.max_score ?? 0,
    validationChecks: checks,
  };
}

// ── Pipeline Efficiency Metrics ───────────────────────────────────

export interface PipelineEfficiencyMetrics {
  totalRuns: number;
  completedRuns: number;
  completionRate: number;
  avgDurationMs: number;
  fastestRunMs: number;
  slowestRunMs: number;
  agentBottleneck: { agentId: string; avgRuns: number } | null;
  reRunRate: number; // agents re-executed > 1 time per pipeline run
  runsPerProject: Record<string, number>;
}

export function computePipelineEfficiency(projectIds?: string[]): PipelineEfficiencyMetrics {
  let totalRuns = 0;
  let completedRuns = 0;
  const durations: number[] = [];
  const agentRunCounts: Record<string, number[]> = {};
  let totalReRuns = 0;
  let totalAgentSlots = 0;
  const runsPerProject: Record<string, number> = {};

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const projects = getProjectsMap();

  for (const [projectId, proj] of Object.entries(projects)) {
    if (projectIds && !projectIds.includes(projectId)) continue;
    const pd = getProjectPipelineData(projectId);
    if (!pd) continue;
    const pName = proj.name || projectId;
    for (const run of pd.pipelineRuns) {
      totalRuns++;
      runsPerProject[pName] = (runsPerProject[pName] || 0) + 1;

      if (run.status === "completed") {
        completedRuns++;
        if (run.completedAt && run.startedAt) {
          const dur = new Date(run.completedAt).getTime() - new Date(run.startedAt).getTime();
          if (dur > 0) durations.push(dur);
        }
      }

      for (const [agentId, runIds] of Object.entries(run.agentRuns)) {
        if (!agentRunCounts[agentId]) agentRunCounts[agentId] = [];
        agentRunCounts[agentId].push(runIds.length);
        totalAgentSlots++;
        if (runIds.length > 1) totalReRuns++;
      }
    }
  }

  // Find bottleneck: agent with highest average runs per pipeline (indicates re-runs)
  let bottleneck: PipelineEfficiencyMetrics["agentBottleneck"] = null;
  let maxAvg = 0;
  for (const [agentId, counts] of Object.entries(agentRunCounts)) {
    const avg = counts.reduce((a, b) => a + b, 0) / counts.length;
    if (avg > maxAvg) {
      maxAvg = avg;
      bottleneck = { agentId, avgRuns: Math.round(avg * 10) / 10 };
    }
  }

  return {
    totalRuns,
    completedRuns,
    completionRate: totalRuns > 0 ? Math.round((completedRuns / totalRuns) * 100) : 0,
    avgDurationMs: durations.length > 0 ? durations.reduce((a, b) => a + b, 0) / durations.length : 0,
    fastestRunMs: durations.length > 0 ? Math.min(...durations) : 0,
    slowestRunMs: durations.length > 0 ? Math.max(...durations) : 0,
    agentBottleneck: bottleneck,
    reRunRate: totalAgentSlots > 0 ? Math.round((totalReRuns / totalAgentSlots) * 100) : 0,
    runsPerProject,
  };
}

// ── QI Score Computation ──────────────────────────────────────────

export interface QIScoreBreakdown {
  overall: number; // 0-100
  requirements: number; // from DeepSpeci
  testing: number;      // from CaseGeni
  security: number;     // from Secure-Xi
  performance: number;  // from Perf-Xi/Game-Xi
  accessibility: number; // placeholder
  coverage: number;     // from CaseGeni traceability
}

/**
 * Compute a composite QI score from the latest outputs of all agents
 * for a given project. Each dimension is 0-100.
 */
export function computeQIScore(projectId: string): QIScoreBreakdown {
  const pd = getProjectPipelineData(projectId);
  if (!pd) return { overall: 0, requirements: 0, testing: 0, security: 0, performance: 0, accessibility: 0, coverage: 0 };

  // DeepSpeci → requirements quality
  const ds = pd.outputs["deepspeci"]?.data;
  const dsMetrics = parseDeepSpeciOutput(ds);
  const requirements = dsMetrics ? Math.min(100, dsMetrics.overallQualityScore <= 10 ? dsMetrics.overallQualityScore * 10 : dsMetrics.overallQualityScore) : 0;

  // CaseGeni → testing quality + coverage
  const cg = pd.outputs["casegeni"]?.data;
  const cgMetrics = parseCaseGeniOutput(cg);
  const testing = cgMetrics ? Math.min(100, cgMetrics.overallQualityScore <= 10 ? cgMetrics.overallQualityScore * 10 : cgMetrics.overallQualityScore) : 0;
  const coverage = cgMetrics ? Math.min(100, cgMetrics.traceabilityCoverage) : 0;

  // Secure-Xi → security score (inverse of risk)
  const sx = pd.outputs["secure-xi"]?.data;
  const sxMetrics = parseSecureXiOutput(sx);
  const security = sxMetrics ? Math.max(0, 100 - sxMetrics.overallRiskScore * 10) : 0;

  // Game-Xi → performance/edge-case quality
  const gx = pd.outputs["game-xi"]?.data;
  const gxMetrics = parseGameXiOutput(gx);
  const performance = gxMetrics ? Math.min(100, gxMetrics.testExecution.passRate) : 0;

  // Accessibility (placeholder — no pipeline data yet)
  const accessibility = 0;

  // ── Adaptive weighted overall ──
  // Only include dimensions that have actual agent data.
  // This way, running only DeepSpeci + CaseGeni still gives a meaningful score
  // instead of being dragged down to ~25% by empty dimensions.
  const dimensionWeights: { key: string; score: number; baseWeight: number; hasData: boolean }[] = [
    { key: "requirements", score: requirements, baseWeight: 0.25, hasData: !!dsMetrics },
    { key: "testing",      score: testing,      baseWeight: 0.20, hasData: !!cgMetrics },
    { key: "security",     score: security,     baseWeight: 0.20, hasData: !!sxMetrics },
    { key: "performance",  score: performance,  baseWeight: 0.15, hasData: !!gxMetrics },
    { key: "coverage",     score: coverage,     baseWeight: 0.15, hasData: !!cgMetrics }, // same source as testing
    { key: "accessibility",score: accessibility,baseWeight: 0.05, hasData: false },
  ];

  const activeDimensions = dimensionWeights.filter((d) => d.hasData);
  let overall = 0;

  if (activeDimensions.length > 0) {
    // Re-normalize weights so active dimensions sum to 1.0
    const totalWeight = activeDimensions.reduce((s, d) => s + d.baseWeight, 0);
    overall = Math.round(
      activeDimensions.reduce((s, d) => s + d.score * (d.baseWeight / totalWeight), 0),
    );
  }

  return { overall, requirements, testing, security, performance, accessibility, coverage };
}

// ── Aggregate cross-project stats ─────────────────────────────────

export interface AggregateStats {
  totalProjects: number;
  totalPipelineRuns: number;
  totalAgentExecutions: number;
  agentExecutionCounts: Record<string, number>;
  latestActivities: { timestamp: string; description: string; projectName: string }[];
}

export function computeAggregateStats(): AggregateStats {
  const projects = getProjectsMap();
  let totalRuns = 0;
  let totalExecs = 0;
  const agentCounts: Record<string, number> = {};
  const activities: AggregateStats["latestActivities"] = [];

  for (const [projectId, proj] of Object.entries(projects)) {
    const pd = getProjectPipelineData(projectId);
    if (!pd) continue;
    const pName = proj.name || projectId;
    totalRuns += pd.pipelineRuns.length;

    if (pd.runHistory) {
      for (const [agentId, history] of Object.entries(pd.runHistory)) {
        const count = history.runs.length;
        totalExecs += count;
        agentCounts[agentId] = (agentCounts[agentId] || 0) + count;

        for (const run of history.runs.slice(0, 5)) {
          activities.push({
            timestamp: run.timestamp,
            description: `${formatAgentName(agentId)} executed`,
            projectName: pName,
          });
        }
      }
    }
  }

  activities.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  return {
    totalProjects: Object.keys(projects).length,
    totalPipelineRuns: totalRuns,
    totalAgentExecutions: totalExecs,
    agentExecutionCounts: agentCounts,
    latestActivities: activities.slice(0, 15),
  };
}

// ── Helpers ───────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function getProjectsMap(): Record<string, any> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(PROJECTS_KEY);
    if (!raw) return {};
    const list = JSON.parse(raw);
    const map: Record<string, unknown> = {};
    for (const p of list) map[p.id] = p;
    return map;
  } catch {
    return {};
  }
}

function formatAgentName(agentId: string): string {
  const names: Record<string, string> = {
    deepspeci: "DeepSpeci",
    casegeni: "CaseGeni",
    "auto-playpilot": "Auto-PlayPilot",
    "secure-xi": "Secure-Xi",
    "perf-xi": "Perf-Xi",
    "game-xi": "Game-Xi",
    accessibility: "Accessibility",
    "defect-intelligence": "Defect Intelligence",
    "predictive-intelligence": "Predictive Intelligence",
    "test-optimization": "Test Optimization",
    "knowledge-graph": "Knowledge Graph",
  };
  return names[agentId] || agentId;
}
