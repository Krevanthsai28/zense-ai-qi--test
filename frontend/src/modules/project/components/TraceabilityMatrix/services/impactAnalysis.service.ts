/**
 * Impact Analysis service
 *
 * Given a node (story / AC / test case / requirement) compute everything that
 * is downstream-dependent and would need re-running / re-reviewing if it changes.
 *
 * Sources:
 *  1. Local graph traversal over ProjectTraceability edges (always available).
 *  2. Optional KB-backed enrichment via the Common Backend's knowledge endpoint
 *     for semantic similarity (skipped silently when not reachable).
 */

import type { ProjectTraceability, TraceabilityNode } from "../types";

export interface ImpactedItem {
  node: TraceabilityNode;
  depth: number;
  reason: string;
  source: "graph" | "kb";
}

export interface ImpactReport {
  rootNodeId: string;
  rootLabel: string;
  rootType: TraceabilityNode["type"];
  generatedAt: string;
  impactedStories: ImpactedItem[];
  impactedAcs: ImpactedItem[];
  impactedTestCases: ImpactedItem[];
  impactedScripts: ImpactedItem[];
  defectsAffected: number;
  unautomatedAffected: number;
  totalAffected: number;
  recommendations: string[];
}

function traverseDownstream(
  rootId: string,
  data: ProjectTraceability,
  maxDepth = 5,
): Map<string, ImpactedItem> {
  const byId = new Map<string, TraceabilityNode>();
  data.nodes.forEach((n) => byId.set(n.id, n));

  const childrenByParent = new Map<string, string[]>();
  data.edges.forEach((e) => {
    const arr = childrenByParent.get(e.source) ?? [];
    arr.push(e.target);
    childrenByParent.set(e.source, arr);
  });

  const visited = new Map<string, ImpactedItem>();
  const queue: Array<{ id: string; depth: number; parentLabel?: string }> = [{ id: rootId, depth: 0 }];

  while (queue.length) {
    const { id, depth, parentLabel } = queue.shift()!;
    if (visited.has(id) || depth > maxDepth) continue;
    const node = byId.get(id);
    if (!node) continue;
    if (depth > 0) {
      visited.set(id, {
        node,
        depth,
        reason: parentLabel ? `Downstream of "${parentLabel}"` : "Downstream",
        source: "graph",
      });
    }
    const kids = childrenByParent.get(id) ?? [];
    kids.forEach((kid) => queue.push({ id: kid, depth: depth + 1, parentLabel: node.label }));
  }

  return visited;
}

function bucketize(items: ImpactedItem[]): Pick<
  ImpactReport,
  "impactedStories" | "impactedAcs" | "impactedTestCases" | "impactedScripts"
> {
  const out = {
    impactedStories: [] as ImpactedItem[],
    impactedAcs: [] as ImpactedItem[],
    impactedTestCases: [] as ImpactedItem[],
    impactedScripts: [] as ImpactedItem[],
  };
  items.forEach((it) => {
    switch (it.node.type) {
      case "user_story": out.impactedStories.push(it); break;
      case "acceptance_criteria": out.impactedAcs.push(it); break;
      case "test_case": out.impactedTestCases.push(it); break;
      case "test_script": out.impactedScripts.push(it); break;
    }
  });
  Object.values(out).forEach((arr) => arr.sort((a, b) => a.depth - b.depth));
  return out;
}

export function computeImpact(rootId: string, data: ProjectTraceability): ImpactReport {
  const root = data.nodes.find((n) => n.id === rootId);
  if (!root) {
    return {
      rootNodeId: rootId,
      rootLabel: rootId,
      rootType: "requirement",
      generatedAt: new Date().toISOString(),
      impactedStories: [],
      impactedAcs: [],
      impactedTestCases: [],
      impactedScripts: [],
      defectsAffected: 0,
      unautomatedAffected: 0,
      totalAffected: 0,
      recommendations: [],
    };
  }

  const items = Array.from(traverseDownstream(rootId, data).values());
  const buckets = bucketize(items);

  // Affected defects = sum of open defects on impacted test cases
  let defectsAffected = 0;
  let unautomatedAffected = 0;
  const scriptsByTc = new Set<string>();
  data.edges.forEach((e) => {
    const src = data.nodes.find((n) => n.id === e.source);
    const tgt = data.nodes.find((n) => n.id === e.target);
    if (src?.type === "test_case" && tgt?.type === "test_script") scriptsByTc.add(src.id);
  });
  buckets.impactedTestCases.forEach((it) => {
    const ov = it.node.metadata.overlays?.defects;
    if (ov) defectsAffected += ov.open;
    if (!scriptsByTc.has(it.node.id)) unautomatedAffected++;
  });

  const totalAffected = items.length;

  // Recommendations
  const recommendations: string[] = [];
  if (buckets.impactedTestCases.length > 0) {
    recommendations.push(`Re-run ${buckets.impactedTestCases.length} downstream test case${buckets.impactedTestCases.length === 1 ? "" : "s"}.`);
  }
  if (buckets.impactedScripts.length > 0) {
    recommendations.push(`Re-verify ${buckets.impactedScripts.length} automation script${buckets.impactedScripts.length === 1 ? "" : "s"}.`);
  }
  if (unautomatedAffected > 0) {
    recommendations.push(`${unautomatedAffected} impacted test case${unautomatedAffected === 1 ? " has" : "s have"} no automation — schedule manual verification.`);
  }
  if (defectsAffected > 0) {
    recommendations.push(`${defectsAffected} open defect${defectsAffected === 1 ? "" : "s"} cluster on impacted test cases — confirm fixes before regression.`);
  }
  if (root.type === "user_story" && buckets.impactedAcs.length === 0) {
    recommendations.push("Story has no acceptance criteria yet — run DeepSpeci to expand it before estimating impact.");
  }
  if (totalAffected === 0) {
    recommendations.push("No downstream artifacts found. This node is isolated or a leaf — change has no traced impact.");
  }

  return {
    rootNodeId: rootId,
    rootLabel: root.label,
    rootType: root.type,
    generatedAt: new Date().toISOString(),
    ...buckets,
    defectsAffected,
    unautomatedAffected,
    totalAffected,
    recommendations,
  };
}

/**
 * Optional: enrich impact with semantically similar items from the KB.
 * No-ops cleanly if the backend is unreachable.
 */
export async function enrichImpactWithKb(
  base: ImpactReport,
  data: ProjectTraceability,
  fetchUrl: string,
  token?: string,
): Promise<ImpactReport> {
  try {
    const root = data.nodes.find((n) => n.id === base.rootNodeId);
    if (!root) return base;
    const res = await fetch(fetchUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        query: root.label,
        node_type: root.type,
        top_k: 10,
      }),
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return base;
    const data_ = await res.json();
    const ids: string[] = (data_?.results ?? data_?.items ?? [])
      .map((r: { id?: string; node_id?: string }) => r.id || r.node_id)
      .filter(Boolean);
    if (!ids.length) return base;

    const known = new Set<string>([
      base.rootNodeId,
      ...base.impactedStories.map((x) => x.node.id),
      ...base.impactedAcs.map((x) => x.node.id),
      ...base.impactedTestCases.map((x) => x.node.id),
      ...base.impactedScripts.map((x) => x.node.id),
    ]);

    const extras: ImpactedItem[] = [];
    ids.forEach((id) => {
      if (known.has(id)) return;
      const node = data.nodes.find((n) => n.id === id);
      if (!node) return;
      extras.push({ node, depth: 0, reason: "Semantically similar (KB)", source: "kb" });
    });

    const bucketed = bucketize([
      ...base.impactedStories,
      ...base.impactedAcs,
      ...base.impactedTestCases,
      ...base.impactedScripts,
      ...extras,
    ]);

    return { ...base, ...bucketed, totalAffected: base.totalAffected + extras.length };
  } catch {
    return base;
  }
}
