/**
 * Multi-run diff
 *
 * Compare two pipeline runs within a project. We bucket nodes by stable identity:
 *  - test cases: prefer metadata.testCaseId, fallback to label
 *  - stories: prefer metadata.storyId, fallback to label
 *  - ACs: prefer metadata.acId, fallback to label
 *  - scripts: label
 *
 * Output: added / removed / changed / unchanged per type.
 */

import type { ProjectTraceability, TraceabilityNode } from "../types";

export interface NodeDiffEntry {
  identity: string;
  type: TraceabilityNode["type"];
  status: "added" | "removed" | "changed" | "unchanged";
  before?: TraceabilityNode;
  after?: TraceabilityNode;
  changedFields?: string[];
}

export interface RunDiffResult {
  runA: string;
  runB: string;
  byType: Record<TraceabilityNode["type"], NodeDiffEntry[]>;
  totals: { added: number; removed: number; changed: number; unchanged: number };
}

function identityFor(n: TraceabilityNode): string {
  const m = n.metadata;
  if (n.type === "test_case") return `tc:${m.testCaseId || n.label}`;
  if (n.type === "user_story") return `us:${m.storyId || n.label}`;
  if (n.type === "acceptance_criteria") return `ac:${m.acId || n.label}`;
  return `${n.type}:${n.label}`;
}

function changedFields(a: TraceabilityNode, b: TraceabilityNode): string[] {
  const out: string[] = [];
  if (a.label !== b.label) out.push("label");
  if ((a.description || "") !== (b.description || "")) out.push("description");
  const ma = a.metadata;
  const mb = b.metadata;
  if (ma.priority !== mb.priority) out.push("priority");
  if (ma.module !== mb.module) out.push("module");
  if (ma.layer !== mb.layer) out.push("layer");
  if (ma.approvalState !== mb.approvalState) out.push("approvalState");
  if (JSON.stringify(ma.steps || []) !== JSON.stringify(mb.steps || [])) out.push("steps");
  if ((ma.expectedResult || "") !== (mb.expectedResult || "")) out.push("expectedResult");
  if ((ma.qualityScore || 0) !== (mb.qualityScore || 0)) out.push("qualityScore");
  return out;
}

export function diffRuns(
  data: ProjectTraceability,
  runIdA: string,
  runIdB: string,
): RunDiffResult {
  const nodesA = data.nodes.filter((n) => n.pipelineRunId === runIdA);
  const nodesB = data.nodes.filter((n) => n.pipelineRunId === runIdB);

  const byA = new Map<string, TraceabilityNode>();
  const byB = new Map<string, TraceabilityNode>();
  nodesA.forEach((n) => byA.set(identityFor(n), n));
  nodesB.forEach((n) => byB.set(identityFor(n), n));

  const ids = new Set([...byA.keys(), ...byB.keys()]);
  const byType: Record<TraceabilityNode["type"], NodeDiffEntry[]> = {
    requirement: [],
    user_story: [],
    acceptance_criteria: [],
    test_case: [],
    test_script: [],
  };

  const totals = { added: 0, removed: 0, changed: 0, unchanged: 0 };

  ids.forEach((id) => {
    const a = byA.get(id);
    const b = byB.get(id);
    if (a && !b) {
      byType[a.type].push({ identity: id, type: a.type, status: "removed", before: a });
      totals.removed++;
    } else if (!a && b) {
      byType[b.type].push({ identity: id, type: b.type, status: "added", after: b });
      totals.added++;
    } else if (a && b) {
      const fields = changedFields(a, b);
      if (fields.length > 0) {
        byType[a.type].push({ identity: id, type: a.type, status: "changed", before: a, after: b, changedFields: fields });
        totals.changed++;
      } else {
        byType[a.type].push({ identity: id, type: a.type, status: "unchanged", before: a, after: b });
        totals.unchanged++;
      }
    }
  });

  return { runA: runIdA, runB: runIdB, byType, totals };
}
