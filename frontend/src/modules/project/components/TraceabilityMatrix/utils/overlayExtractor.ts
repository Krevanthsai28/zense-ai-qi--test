import type { PipelineData } from "@/modules/project/services/pipeline-data.service";
import type {
  DefectItem,
  DefectOverlay,
  DefectSeverity,
  DefectStatus,
  TraceabilityNode,
  SecurityOverlay,
  AccessibilityOverlay,
  PerfOverlay,
  PredictiveOverlay,
  RiaOverlay,
} from "../types";

// ─── Defects ─────────────────────────────────────────────────────────────────

function normalizeSeverity(raw: unknown): DefectSeverity {
  const s = String(raw ?? "").toLowerCase();
  if (s.includes("p1") || s === "critical" || s === "blocker") return "p1";
  if (s.includes("p2") || s === "high" || s === "major") return "p2";
  if (s.includes("p3") || s === "medium" || s === "minor") return "p3";
  return "p4";
}

function normalizeStatus(raw: unknown): DefectStatus {
  const s = String(raw ?? "open").toLowerCase();
  if (s === "fixed" || s === "closed" || s === "resolved") return "fixed";
  if (s === "wontfix" || s === "won't fix" || s === "rejected") return "wontfix";
  if (s === "flaky" || s.includes("intermittent")) return "flaky";
  return "open";
}

interface RawDefect {
  id?: string;
  defect_id?: string;
  defectId?: string;
  title?: string;
  description?: string;
  severity?: string;
  priority?: string;
  status?: string;
  state?: string;
  flaky?: boolean;
  traceability?: {
    userStoryId?: string;
    user_story_id?: string;
    acceptanceCriteria?: string;
    acceptance_criteria?: string;
    testCaseId?: string;
    test_case_id?: string;
    automationSpec?: string;
    automation_spec?: string;
  };
  test_case_id?: string;
  testCaseId?: string;
  user_story_id?: string;
  userStoryId?: string;
  timestamp?: string;
  created_at?: string;
}

/**
 * Extract defects from defect-intelligence agent output and group them by testCaseId.
 * Handles multiple possible output shapes (defects[], findings[], items[]).
 */
function extractDefects(data: unknown, runId: string): DefectItem[] {
  if (!data || typeof data !== "object") return [];
  const root = data as Record<string, unknown>;
  // Try common containers
  const candidates: RawDefect[] = [
    ...((root.defects as RawDefect[]) || []),
    ...((root.findings as RawDefect[]) || []),
    ...((root.items as RawDefect[]) || []),
    ...((root.bugs as RawDefect[]) || []),
    ...(((root.report as Record<string, unknown>)?.defects as RawDefect[]) || []),
  ];

  return candidates
    .map((d, idx): DefectItem => {
      const trace = d.traceability ?? {};
      const testCaseId = trace.testCaseId ?? trace.test_case_id ?? d.testCaseId ?? d.test_case_id;
      const userStoryId = trace.userStoryId ?? trace.user_story_id ?? d.userStoryId ?? d.user_story_id;
      const acceptanceCriteria = trace.acceptanceCriteria ?? trace.acceptance_criteria;
      const status = d.flaky ? "flaky" : normalizeStatus(d.status ?? d.state);
      return {
        id: d.id ?? d.defect_id ?? d.defectId ?? `DEF-${String(idx + 1).padStart(3, "0")}`,
        title: d.title ?? d.description ?? "Untitled defect",
        severity: normalizeSeverity(d.severity ?? d.priority),
        status,
        runId,
        timestamp: d.timestamp ?? d.created_at ?? new Date().toISOString(),
        userStoryId,
        acceptanceCriteria,
        testCaseId,
        automationSpec: trace.automationSpec ?? trace.automation_spec,
      };
    })
    .filter((d) => d.title);
}

function summarizeDefects(items: DefectItem[]): DefectOverlay {
  const bySeverity = { p1: 0, p2: 0, p3: 0, p4: 0 };
  let open = 0;
  let flaky = false;
  items.forEach((d) => {
    bySeverity[d.severity]++;
    if (d.status === "open") open++;
    if (d.status === "flaky") flaky = true;
  });
  return { total: items.length, open, bySeverity, flaky, items };
}

// ─── Security ────────────────────────────────────────────────────────────────

function extractSecurity(data: unknown): SecurityOverlay | undefined {
  if (!data || typeof data !== "object") return undefined;
  const root = data as Record<string, unknown>;
  const findings = (root.findings as Array<Record<string, unknown>>) || (root.vulnerabilities as Array<Record<string, unknown>>) || [];
  if (findings.length === 0) return undefined;
  let critical = 0;
  let high = 0;
  findings.forEach((f) => {
    const sev = String(f.severity ?? f.risk ?? "").toLowerCase();
    if (sev === "critical") critical++;
    else if (sev === "high") high++;
  });
  return {
    count: findings.length,
    critical,
    high,
    items: findings.slice(0, 10).map((f, i) => ({
      id: String(f.id ?? `SEC-${i + 1}`),
      title: String(f.title ?? f.description ?? "Finding"),
      severity: String(f.severity ?? f.risk ?? "low"),
    })),
  };
}

// ─── Accessibility ───────────────────────────────────────────────────────────

function extractAccessibility(data: unknown): AccessibilityOverlay | undefined {
  if (!data || typeof data !== "object") return undefined;
  const root = data as Record<string, unknown>;
  const violations = (root.violations as Array<Record<string, unknown>>) || (root.issues as Array<Record<string, unknown>>) || [];
  if (violations.length === 0) return undefined;
  let critical = 0;
  let serious = 0;
  violations.forEach((v) => {
    const impact = String(v.impact ?? "").toLowerCase();
    if (impact === "critical") critical++;
    else if (impact === "serious") serious++;
  });
  return {
    count: violations.length,
    critical,
    serious,
    items: violations.slice(0, 10).map((v, i) => ({
      id: String(v.id ?? `A11Y-${i + 1}`),
      rule: String(v.id ?? v.rule ?? "rule"),
      impact: String(v.impact ?? "minor"),
    })),
  };
}

// ─── Perf ────────────────────────────────────────────────────────────────────

function extractPerf(data: unknown): PerfOverlay | undefined {
  if (!data || typeof data !== "object") return undefined;
  const root = data as Record<string, unknown>;
  const metrics = (root.metrics as Array<Record<string, unknown>>) || (root.measurements as Array<Record<string, unknown>>) || [];
  const score = typeof root.score === "number" ? (root.score as number) : undefined;
  let regressions = 0;
  metrics.forEach((m) => {
    if (m.regression || m.failed) regressions++;
  });
  if (metrics.length === 0 && score === undefined) return undefined;
  return {
    score,
    regressions,
    items: metrics.slice(0, 10).map((m) => ({
      metric: String(m.name ?? m.metric ?? "metric"),
      value: Number(m.value ?? 0),
      threshold: typeof m.threshold === "number" ? (m.threshold as number) : undefined,
    })),
  };
}

// ─── Predictive / RIA ────────────────────────────────────────────────────────

function extractPredictive(data: unknown): Record<string, PredictiveOverlay> {
  const map: Record<string, PredictiveOverlay> = {};
  if (!data || typeof data !== "object") return map;
  const root = data as Record<string, unknown>;
  const items = (root.predictions as Array<Record<string, unknown>>) || (root.items as Array<Record<string, unknown>>) || [];
  items.forEach((p) => {
    const id = String(p.testCaseId ?? p.test_case_id ?? p.storyId ?? p.story_id ?? "");
    if (!id) return;
    map[id] = { risk: Number(p.risk ?? p.score ?? 0), reason: p.reason as string | undefined };
  });
  return map;
}

function extractRia(data: unknown): Record<string, RiaOverlay> {
  const map: Record<string, RiaOverlay> = {};
  if (!data || typeof data !== "object") return map;
  const root = data as Record<string, unknown>;
  const items = (root.assessments as Array<Record<string, unknown>>) || (root.items as Array<Record<string, unknown>>) || [];
  items.forEach((r) => {
    const id = String(r.storyId ?? r.story_id ?? r.requirementId ?? r.requirement_id ?? "");
    if (!id) return;
    map[id] = { score: Number(r.score ?? r.risk ?? 0), impact: r.impact as string | undefined };
  });
  return map;
}

// ─── Public API ──────────────────────────────────────────────────────────────

export interface OverlayMaps {
  defectsByTcId: Record<string, DefectItem[]>;
  defectsByStoryId: Record<string, DefectItem[]>;
  defectsByAcId: Record<string, DefectItem[]>;
  security?: SecurityOverlay;
  accessibility?: AccessibilityOverlay;
  perf?: PerfOverlay;
  predictiveByNodeId: Record<string, PredictiveOverlay>;
  riaByStoryId: Record<string, RiaOverlay>;
}

/**
 * Build overlay lookup maps from all configured-agent outputs in the pipeline data.
 */
export function buildOverlayMaps(pipelineData: PipelineData | undefined): OverlayMaps {
  const maps: OverlayMaps = {
    defectsByTcId: {},
    defectsByStoryId: {},
    defectsByAcId: {},
    predictiveByNodeId: {},
    riaByStoryId: {},
  };
  if (!pipelineData) return maps;

  Object.entries(pipelineData.outputs).forEach(([agentId, output]) => {
    const base = agentId.split(":")[0];
    const runId = output.runId || pipelineData.currentPipelineRunId || "PIP001";

    if (base === "defect-intelligence") {
      const defects = extractDefects(output.data, runId);
      defects.forEach((d) => {
        if (d.testCaseId) (maps.defectsByTcId[d.testCaseId] ||= []).push(d);
        if (d.userStoryId) (maps.defectsByStoryId[d.userStoryId] ||= []).push(d);
        if (d.acceptanceCriteria) (maps.defectsByAcId[d.acceptanceCriteria] ||= []).push(d);
      });
    } else if (base === "secure-xi") {
      maps.security = extractSecurity(output.data);
    } else if (base === "accessibility") {
      maps.accessibility = extractAccessibility(output.data);
    } else if (base === "perf-xi") {
      maps.perf = extractPerf(output.data);
    } else if (base === "predictive-intelligence") {
      Object.assign(maps.predictiveByNodeId, extractPredictive(output.data));
    } else if (base === "ria") {
      Object.assign(maps.riaByStoryId, extractRia(output.data));
    }
  });

  return maps;
}

/**
 * Attach overlays to nodes in-place.
 */
export function attachOverlays(nodes: TraceabilityNode[], maps: OverlayMaps): void {
  // Build child-relations: storyId → tcIds (derived from nodes themselves via edge lookup is more accurate,
  // but we can simply use the metadata storyId on TC nodes if present).
  const tcsByStory: Record<string, string[]> = {};
  nodes.forEach((n) => {
    if (n.type === "test_case") {
      const sid = n.metadata.storyId;
      if (sid) (tcsByStory[sid] ||= []).push(n.id);
    }
  });

  nodes.forEach((node) => {
    const overlays = node.metadata.overlays ?? {};

    if (node.type === "test_case") {
      const tcId = node.metadata.testCaseId ?? extractIdFromNodeId(node.id);
      const defects = tcId ? maps.defectsByTcId[tcId] : undefined;
      if (defects && defects.length) overlays.defects = summarizeDefects(defects);
    }

    if (node.type === "acceptance_criteria") {
      const acId = node.metadata.acId ?? extractIdFromNodeId(node.id);
      const defects = acId ? maps.defectsByAcId[acId] : undefined;
      if (defects && defects.length) overlays.defects = summarizeDefects(defects);
    }

    if (node.type === "user_story") {
      const storyId = node.metadata.storyId ?? extractIdFromNodeId(node.id);
      const direct = storyId ? maps.defectsByStoryId[storyId] || [] : [];
      // Roll up from child TCs
      const childTcIds = storyId ? tcsByStory[storyId] || [] : [];
      const rolled: DefectItem[] = [...direct];
      childTcIds.forEach((tcNodeId) => {
        const tcNode = nodes.find((n) => n.id === tcNodeId);
        const tcKey = tcNode?.metadata.testCaseId ?? extractIdFromNodeId(tcNodeId);
        if (tcKey && maps.defectsByTcId[tcKey]) rolled.push(...maps.defectsByTcId[tcKey]);
      });
      if (rolled.length) {
        // Dedupe by defect id
        const dedup = new Map<string, DefectItem>();
        rolled.forEach((d) => dedup.set(d.id, d));
        overlays.defects = summarizeDefects(Array.from(dedup.values()));
      }
      if (storyId && maps.riaByStoryId[storyId]) overlays.ria = maps.riaByStoryId[storyId];
      if (storyId && maps.predictiveByNodeId[storyId]) overlays.predictive = maps.predictiveByNodeId[storyId];
    }

    if (node.type === "test_script") {
      // Inherit from parent TC if available — we don't have edges here, so we
      // leave the script overlay empty. It will be rendered via parent TC in the UI.
    }

    if (Object.keys(overlays).length > 0) {
      node.metadata.overlays = overlays;
    }
  });
}

/**
 * Helper: derive the artifact id (US-001, TC-045, AC-...) from a node id like "PIP001-US-001".
 */
function extractIdFromNodeId(nodeId: string): string | undefined {
  // Node IDs are constructed as `${runId}-${artifactId}` where artifactId itself contains hyphens.
  // We can't deterministically split without runId knowledge; use a heuristic by matching common prefixes.
  const m = nodeId.match(/((?:US|TC|TS|AC)-[A-Za-z0-9_-]+)/);
  return m ? m[1] : undefined;
}
