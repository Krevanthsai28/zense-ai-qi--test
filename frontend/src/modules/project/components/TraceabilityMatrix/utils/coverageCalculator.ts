/**
 * Coverage calculator
 *
 * Pure functions over ProjectTraceability that produce summaries used by the
 * Coverage panel — heatmap rows, gap lists, orphan TCs, automation breakdowns.
 */

import type { ProjectTraceability, TraceabilityNode } from "../types";

export interface ModuleCoverageRow {
  module: string;
  stories: number;
  acs: number;
  testCases: number;
  automatedTestCases: number;
  automationPct: number;
  openDefects: number;
  defectSeverityP1: number;
  riskScore: number; // 0–100, higher = worse
}

export interface CoverageGap {
  type: "uncovered_ac" | "orphan_tc" | "unautomated_tc" | "story_no_tc";
  nodeId: string;
  label: string;
  module?: string;
  reason: string;
}

export interface CoverageSummary {
  totalStories: number;
  totalAcs: number;
  totalTestCases: number;
  automatedTestCases: number;
  automationPct: number;
  storiesWithoutTcs: number;
  acsWithoutTcs: number;
  orphanTcs: number;
  totalDefects: number;
  openDefects: number;
  modules: ModuleCoverageRow[];
  gaps: CoverageGap[];
}

export function calculateCoverage(data: ProjectTraceability): CoverageSummary {
  const { nodes, edges } = data;
  const stories = nodes.filter((n) => n.type === "user_story");
  const acs = nodes.filter((n) => n.type === "acceptance_criteria");
  const tcs = nodes.filter((n) => n.type === "test_case");

  // Build relationship maps
  const tcsByStory = new Map<string, Set<string>>();
  const tcsByAc = new Map<string, Set<string>>();
  const scriptsByTc = new Map<string, Set<string>>();
  const acsByStory = new Map<string, Set<string>>();
  const tcParents = new Map<string, Set<string>>(); // tc → stories or ACs

  const byId = new Map<string, TraceabilityNode>();
  nodes.forEach((n) => byId.set(n.id, n));

  edges.forEach((e) => {
    const src = byId.get(e.source);
    const tgt = byId.get(e.target);
    if (!src || !tgt) return;
    if (src.type === "user_story" && tgt.type === "acceptance_criteria") {
      (acsByStory.get(src.id) ?? acsByStory.set(src.id, new Set()).get(src.id)!).add(tgt.id);
    } else if (src.type === "user_story" && tgt.type === "test_case") {
      (tcsByStory.get(src.id) ?? tcsByStory.set(src.id, new Set()).get(src.id)!).add(tgt.id);
      (tcParents.get(tgt.id) ?? tcParents.set(tgt.id, new Set()).get(tgt.id)!).add(src.id);
    } else if (src.type === "acceptance_criteria" && tgt.type === "test_case") {
      (tcsByAc.get(src.id) ?? tcsByAc.set(src.id, new Set()).get(src.id)!).add(tgt.id);
      (tcParents.get(tgt.id) ?? tcParents.set(tgt.id, new Set()).get(tgt.id)!).add(src.id);
      // Roll up to parent story
      edges.forEach((p) => {
        if (p.target === src.id && byId.get(p.source)?.type === "user_story") {
          (tcsByStory.get(p.source) ?? tcsByStory.set(p.source, new Set()).get(p.source)!).add(tgt.id);
        }
      });
    } else if (src.type === "test_case" && tgt.type === "test_script") {
      (scriptsByTc.get(src.id) ?? scriptsByTc.set(src.id, new Set()).get(src.id)!).add(tgt.id);
    }
  });

  const isAutomated = (tcId: string) => (scriptsByTc.get(tcId)?.size ?? 0) > 0;
  const orphanTcs = tcs.filter((tc) => !tcParents.has(tc.id) || tcParents.get(tc.id)!.size === 0);

  // Module aggregation
  const moduleMap = new Map<string, ModuleCoverageRow>();
  const ensureRow = (mod: string): ModuleCoverageRow => {
    let r = moduleMap.get(mod);
    if (!r) {
      r = {
        module: mod,
        stories: 0,
        acs: 0,
        testCases: 0,
        automatedTestCases: 0,
        automationPct: 0,
        openDefects: 0,
        defectSeverityP1: 0,
        riskScore: 0,
      };
      moduleMap.set(mod, r);
    }
    return r;
  };

  stories.forEach((s) => ensureRow(s.metadata.module || "Unspecified").stories++);
  acs.forEach((a) => ensureRow(a.metadata.module || "Unspecified").acs++);
  tcs.forEach((tc) => {
    const row = ensureRow(tc.metadata.module || "Unspecified");
    row.testCases++;
    if (isAutomated(tc.id)) row.automatedTestCases++;
    const ov = tc.metadata.overlays?.defects;
    if (ov) {
      row.openDefects += ov.open;
      row.defectSeverityP1 += ov.bySeverity.p1 || 0;
    }
  });

  moduleMap.forEach((row) => {
    row.automationPct = row.testCases ? Math.round((row.automatedTestCases / row.testCases) * 100) : 0;
    // Risk: lower automation + more open defects ⇒ higher risk.
    const automationRisk = 100 - row.automationPct;
    const defectRisk = Math.min(row.openDefects * 8 + row.defectSeverityP1 * 20, 100);
    row.riskScore = Math.round(automationRisk * 0.4 + defectRisk * 0.6);
  });

  // Gaps
  const gaps: CoverageGap[] = [];

  stories.forEach((s) => {
    if (!tcsByStory.has(s.id) || tcsByStory.get(s.id)!.size === 0) {
      gaps.push({
        type: "story_no_tc",
        nodeId: s.id,
        label: s.label,
        module: s.metadata.module,
        reason: "Story has no linked test cases",
      });
    }
  });

  acs.forEach((a) => {
    if (!tcsByAc.has(a.id) || tcsByAc.get(a.id)!.size === 0) {
      gaps.push({
        type: "uncovered_ac",
        nodeId: a.id,
        label: a.label,
        module: a.metadata.module,
        reason: "Acceptance criterion has no linked test cases",
      });
    }
  });

  tcs.forEach((tc) => {
    if (!isAutomated(tc.id)) {
      gaps.push({
        type: "unautomated_tc",
        nodeId: tc.id,
        label: tc.label,
        module: tc.metadata.module,
        reason: "Test case has no automation script",
      });
    }
  });

  orphanTcs.forEach((tc) => {
    gaps.push({
      type: "orphan_tc",
      nodeId: tc.id,
      label: tc.label,
      module: tc.metadata.module,
      reason: "Test case is not linked to any story or AC",
    });
  });

  // Defect totals
  let totalDefects = 0;
  let openDefects = 0;
  tcs.forEach((tc) => {
    const ov = tc.metadata.overlays?.defects;
    if (ov) {
      totalDefects += ov.total;
      openDefects += ov.open;
    }
  });

  const automatedCount = tcs.filter((tc) => isAutomated(tc.id)).length;

  return {
    totalStories: stories.length,
    totalAcs: acs.length,
    totalTestCases: tcs.length,
    automatedTestCases: automatedCount,
    automationPct: tcs.length ? Math.round((automatedCount / tcs.length) * 100) : 0,
    storiesWithoutTcs: gaps.filter((g) => g.type === "story_no_tc").length,
    acsWithoutTcs: gaps.filter((g) => g.type === "uncovered_ac").length,
    orphanTcs: orphanTcs.length,
    totalDefects,
    openDefects,
    modules: Array.from(moduleMap.values()).sort((a, b) => b.riskScore - a.riskScore),
    gaps,
  };
}

export function riskBucket(score: number): "low" | "med" | "high" | "critical" {
  if (score >= 75) return "critical";
  if (score >= 50) return "high";
  if (score >= 25) return "med";
  return "low";
}
