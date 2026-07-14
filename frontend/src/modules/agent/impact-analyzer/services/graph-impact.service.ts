import { getCurrentProjectId } from "@/lib/agentClient";
import { apiPost } from "@/lib/apiClient";
import type { GraphEdge, GraphNode, KnowledgeGraph } from "@/app/(dashboard)/knowledge/types";
import type {
  AnalysisResult,
  ImpactedTestCase,
  SummaryStats,
  CoverageGap,
  GraphTraceSegment,
  TraceNodeRef,
  ImpactPriority,
  GeneratedTestCase,
  BDDScenario,
} from "../types";

const NON_PROJECT_PREFIX = "connector::";
const DEFAULT_MAX_HOPS = (() => {
  const configured = Number(process.env.NEXT_PUBLIC_IMPACT_ANALYZER_MAX_HOPS);
  if (Number.isFinite(configured) && configured > 0) return configured;
  return 7;
})();
const CR_SCENARIO_TIMEOUT_MS = 15000;
const KEY_FINDINGS_TIMEOUT_MS = 12000;
const MAX_GRAPH_NODES_FOR_IMPACT = (() => {
  const configured = Number(process.env.NEXT_PUBLIC_IMPACT_ANALYZER_MAX_GRAPH_NODES);
  if (Number.isFinite(configured) && configured > 0) return configured;
  return 10000;
})();
const MAX_GRAPH_EDGES_FOR_IMPACT = (() => {
  const configured = Number(process.env.NEXT_PUBLIC_IMPACT_ANALYZER_MAX_GRAPH_EDGES);
  if (Number.isFinite(configured) && configured > 0) return configured;
  return 60000;
})();
const MAX_BFS_NODE_EXPANSIONS = (() => {
  const configured = Number(process.env.NEXT_PUBLIC_IMPACT_ANALYZER_MAX_BFS_EXPANSIONS);
  if (Number.isFinite(configured) && configured > 0) return configured;
  return 35000;
})();
const MAX_CHANGE_REQUEST_HINTS = (() => {
  const configured = Number(process.env.NEXT_PUBLIC_IMPACT_ANALYZER_MAX_HINTS);
  if (Number.isFinite(configured) && configured > 0) return configured;
  return 25;
})();
const MAX_SEED_MATCHES = (() => {
  const configured = Number(process.env.NEXT_PUBLIC_IMPACT_ANALYZER_MAX_SEEDS);
  if (Number.isFinite(configured) && configured > 0) return configured;
  return 30;
})();

const PRIORITY_ORDER: Record<ImpactPriority, number> = {
  Mandatory: 0,
  High: 1,
  Medium: 2,
  Low: 3,
  Exclusions: 4,
};
const IMPACT_ORDER: Record<string, number> = { High: 0, Medium: 1, Low: 2 };

const ALLOWED_EDGE_RELATIONSHIPS = new Set<string>([
  "HAS_AC",
  "IMPLEMENTS",
  "CONSTRAINED_BY",
  "BINDS_TO",
  "TRIGGERS",
  "TESTS",
  "VALIDATES",
  "PROVES_PROTECTION_OF",
  "TESTS_OPERATION",
  "FOUND_IN",
  "VIOLATES",
  "BROKE",
  "REVEALED_BY",
]);

const ELIGIBLE_SEED_TYPES = new Set<GraphNode["type"]>([
  "user_story",
  "business_capability",
  "business_rule",
  "acceptance_criteria",
  "bug",
  "system_operation",
  "test_case",
]);

const ELIGIBLE_PATH_TYPES = new Set<GraphNode["type"]>([
  "user_story",
  "business_capability",
  "business_rule",
  "acceptance_criteria",
  "bug",
  "system_operation",
  "test_case",
  "entity",
  "state",
  "business_process",
  "role",
  "configuration",
  "api",
]);

type CanonicalType = "user_story" | "acceptance_criteria" | "business_rule" | "test_case" | "bug";

type PathStep = {
  nodeId: string;
  via?: {
    edgeKey: string;
    relationship: string;
    fromNodeId: string;
    toNodeId: string;
    traversedForward: boolean;
  };
};

type GraphImpactCandidate = {
  testCaseId: string;
  testCaseNodeId: string;
  testCaseTitle: string;
  testCaseSummary?: string;
  testCaseScenario?: string;
  testCaseDescription?: string;
  preconditions?: string[];
  testData?: string[];
  expectedResult?: string;
  testSteps?: string[];
  sourceProjectId: string;
  hops: number;
  matchConfidence: number;
  relationshipStrength: number;
  pathNodes: TraceNodeRef[];
  tracePath: GraphTraceSegment[];
  linkedUserStoryIds: string[];
  linkedBusinessCapabilities: string[];
  linkedBusinessRules: string[];
  linkedAcceptanceCriteriaIds: string[];
  linkedDefectIds: string[];
  linkedSystemOperationIds: string[];
  impactReason: string;
  impactLevel: ImpactedTestCase["impact_level"];
  priority: ImpactedTestCase["priority"];
  priorityScore: number;
  priorityFactors: string[];
  excludedFromPrimaryRegression: boolean;
  exclusionReason?: string;
  coverageType: string;
  determinedImpactScore?: number;
};

type NodeMatch = {
  nodeId: string;
  score: number;
  reason: string;
};

type PriorityComputation = {
  priority: ImpactPriority;
  score: number;
  factors: string[];
  excludedFromPrimaryRegression: boolean;
  exclusionReason?: string;
};

type HiddenTestCaseMetadata = {
  title?: string;
  summary?: string;
  scenario?: string;
  description?: string;
  preconditions?: string[];
  testData?: string[];
  expectedResult?: string;
  testSteps?: string[];
};

type ProjectGraphSnapshotResponse = {
  success?: boolean;
  data?: {
    enabled: boolean;
    found: boolean;
    fingerprint?: string;
    updatedAt?: string;
    source?: string;
    schemaVersion?: string;
    graph: KnowledgeGraph | null;
  };
};

async function fetchPersistedKnowledgeGraph(projectId: string): Promise<KnowledgeGraph | null> {
  const baseApiUrl = process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:3001/api";
  const url = `${baseApiUrl.replace(/\/$/, "")}/projects/${encodeURIComponent(projectId)}/knowledge-graph`;

  try {
    const response = await fetch(url, {
      method: "GET",
      credentials: "include",
      cache: "no-store",
      headers: {
        accept: "application/json",
        "cache-control": "no-cache",
        pragma: "no-cache",
      },
    });

    if (response.status === 304) {
      return null;
    }

    if (!response.ok) {
      return null;
    }

    const envelope = (await response.json()) as ProjectGraphSnapshotResponse;
    const snapshot = envelope?.data;
    if (!snapshot?.enabled || !snapshot.found || !snapshot.graph) {
      return null;
    }

    return snapshot.graph;
  } catch {
    return null;
  }
}

function normalizeToken(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function normalizeCompact(value: string): string {
  return normalizeToken(value).replace(/\s+/g, "");
}

function normalizeBusinessCapabilityToken(value: string): string {
  return normalizeToken(value)
    .replace(/\b(business|capability|capabilities|module|modules|feature|features|system|platform|application|workflow|journey|process|management)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function businessCapabilityTokenSet(value: string): Set<string> {
  return new Set(
    normalizeBusinessCapabilityToken(value)
      .split(/\s+/)
      .map((token) => token.trim())
      .filter((token) => token.length > 1),
  );
}

function jaccardSimilarity(left: Set<string>, right: Set<string>): number {
  if (left.size === 0 || right.size === 0) return 0;
  let intersection = 0;
  left.forEach((token) => {
    if (right.has(token)) intersection += 1;
  });
  const union = left.size + right.size - intersection;
  return union > 0 ? intersection / union : 0;
}

function hasBusinessCapabilityTokenMatch(left: string, right: string): boolean {
  if (!left || !right) return false;
  if (left === right) return true;
  if (left.length >= 5 && right.length >= 5) {
    return left.startsWith(right.slice(0, 5)) || right.startsWith(left.slice(0, 5));
  }
  return false;
}

function businessCapabilitySemanticSimilarity(reference: string, candidateLabel: string): number {
  const referenceTokens = Array.from(businessCapabilityTokenSet(reference));
  const candidateTokens = Array.from(businessCapabilityTokenSet(candidateLabel));
  if (referenceTokens.length === 0 || candidateTokens.length === 0) return 0;

  let overlap = 0;
  const usedCandidateTokenIndexes = new Set<number>();

  for (const referenceToken of referenceTokens) {
    for (let index = 0; index < candidateTokens.length; index += 1) {
      if (usedCandidateTokenIndexes.has(index)) continue;
      if (!hasBusinessCapabilityTokenMatch(referenceToken, candidateTokens[index])) continue;
      usedCandidateTokenIndexes.add(index);
      overlap += 1;
      break;
    }
  }

  return overlap / Math.max(referenceTokens.length, candidateTokens.length);
}

function areBusinessCapabilityLabelsEquivalent(leftLabel: string, rightLabel: string): boolean {
  const left = normalizeToken(leftLabel);
  const right = normalizeToken(rightLabel);
  if (!left || !right) return false;
  if (left === right) return true;

  const leftCompact = normalizeCompact(left);
  const rightCompact = normalizeCompact(right);
  if (!leftCompact || !rightCompact) return false;
  if (leftCompact.includes(rightCompact) || rightCompact.includes(leftCompact)) return true;

  const leftTokens = businessCapabilityTokenSet(left);
  const rightTokens = businessCapabilityTokenSet(right);
  return jaccardSimilarity(leftTokens, rightTokens) >= 0.8;
}

function extractBusinessCapabilityHints(changeRequest: string): string[] {
  const hints: string[] = [];
  const addHint = (value: string | null | undefined): void => {
    if (!value) return;
    const cleaned = normalizeToken(value);
    if (!cleaned || cleaned.length < 8) return;
    hints.push(cleaned);
  };

  const explicitPatterns = [
    /\bbusiness\s+capability\s*[:\-]\s*([^\n.;]{4,220})/gi,
    /\bcapability\s*[:\-]\s*([^\n.;]{4,220})/gi,
  ];

  for (const pattern of explicitPatterns) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(changeRequest)) !== null) {
      addHint(match[1]);
    }
  }

  const userStoryIntent = /\bi\s+want\s+(?:to\s+)?([^\n.;]{6,220})/gi;
  let storyIntentMatch: RegExpExecArray | null;
  while ((storyIntentMatch = userStoryIntent.exec(changeRequest)) !== null) {
    addHint(storyIntentMatch[1]);
  }

  addHint(changeRequest);

  const deduped = new Map<string, string>();
  for (const hint of hints) {
    const compact = normalizeCompact(hint);
    if (!compact || deduped.has(compact)) continue;
    deduped.set(compact, hint);
  }

  return Array.from(deduped.values()).slice(0, MAX_CHANGE_REQUEST_HINTS);
}

function slugTail(value: string): string {
  return value.includes(":") ? value.split(":").slice(1).join(":") : value;
}

function extractCanonicalEntityIds(value: string, type: Exclude<CanonicalType, "bug">): Set<string> {
  const refs = new Set<string>();
  const normalizeDigits = (raw: string): string => {
    const normalized = String(parseInt(raw, 10));
    return Number.isNaN(Number(normalized)) ? raw : normalized;
  };
  const pushMatches = (regex: RegExp, prefix: string) => {
    let match: RegExpExecArray | null;
    while ((match = regex.exec(value)) !== null) {
      const digits = match[1];
      if (!digits) continue;
      refs.add(`${prefix}-${normalizeDigits(digits)}`);
    }
  };

  if (type === "user_story") {
    pushMatches(/\b(?:US|STORY)[-_\s]?(\d{1,8})\b/gi, "US");
  } else if (type === "acceptance_criteria") {
    pushMatches(/\b(?:AC|ACCEPTANCE(?:[_\s-]?CRITERIA|[_\s-]?CRITERION)?)[-_\s]?(\d{1,8})\b/gi, "AC");
  } else if (type === "business_rule") {
    pushMatches(/\b(?:BR|RULE)[-_\s]?(\d{1,8})\b/gi, "BR");
  } else if (type === "test_case") {
    pushMatches(/\b(?:TC|TEST(?:[_\s-]?CASE)?)[-_\s]?(\d{1,10})\b/gi, "TC");
  }

  return refs;
}

function extractCanonicalDefectId(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = value.match(/\b(?:DF|BUG|DEFECT|ISSUE)[-_\s]?(\d{1,10})\b/i);
  if (!match?.[1]) return null;
  const digits = String(parseInt(match[1], 10));
  if (!digits || Number.isNaN(Number(digits))) return null;
  return `DF-${digits}`;
}

function canonicalIdsForNode(node: GraphNode): Set<string> {
  const ids = new Set<string>();
  if (node.type === "user_story" || node.type === "acceptance_criteria" || node.type === "business_rule" || node.type === "test_case") {
    extractCanonicalEntityIds(node.label, node.type).forEach((id) => ids.add(id));
    extractCanonicalEntityIds(node.id, node.type).forEach((id) => ids.add(id));
    extractCanonicalEntityIds(slugTail(node.id), node.type).forEach((id) => ids.add(id));
  }
  if (node.type === "bug") {
    const defectId = extractCanonicalDefectId(node.label) ?? extractCanonicalDefectId(node.id) ?? extractCanonicalDefectId(slugTail(node.id));
    if (defectId) ids.add(defectId);
  }
  return ids;
}

function canonicalIdsFromRequest(changeRequest: string): Record<CanonicalType, Set<string>> {
  return {
    user_story: extractCanonicalEntityIds(changeRequest, "user_story"),
    acceptance_criteria: extractCanonicalEntityIds(changeRequest, "acceptance_criteria"),
    business_rule: extractCanonicalEntityIds(changeRequest, "business_rule"),
    test_case: extractCanonicalEntityIds(changeRequest, "test_case"),
    bug: (() => {
      const ids = new Set<string>();
      const bugId = extractCanonicalDefectId(changeRequest);
      if (bugId) ids.add(bugId);
      return ids;
    })(),
  };
}

function isAllowedEdge(edge: GraphEdge, nodeById: Map<string, GraphNode>): boolean {
  // Guardrail: weak inferred links are useful for visualization/exploration,
  // but should not drive agent impact propagation.
  const strength = (edge.strength ?? "").toLowerCase();
  const evidenceTokens = (edge.evidence ?? []).map((item) => String(item).toLowerCase());
  const hasImplicitEvidenceToken = evidenceTokens.some((token) =>
    token.includes("implicit") || token.includes("inferred") || token.includes("heuristic"),
  );
  if (edge.isInferred && (strength === "weak" || hasImplicitEvidenceToken)) {
    return false;
  }

  if (ALLOWED_EDGE_RELATIONSHIPS.has(edge.relationship)) {
    return true;
  }

  const sourceType = nodeById.get(edge.source)?.type;
  const targetType = nodeById.get(edge.target)?.type;
  return Boolean(
    sourceType &&
      targetType &&
      sourceType === targetType &&
      (sourceType === "business_capability" || sourceType === "business_rule"),
  );
}

function buildAdjacency(graph: KnowledgeGraph): {
  nodeById: Map<string, GraphNode>;
  adjacency: Map<string, Array<NonNullable<PathStep["via"]>>>;
} {
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const adjacency = new Map<string, Array<NonNullable<PathStep["via"]>>>();

  for (const edge of graph.edges) {
    const sourceNode = nodeById.get(edge.source);
    const targetNode = nodeById.get(edge.target);
    if (!sourceNode || !targetNode) continue;
    if (!ELIGIBLE_PATH_TYPES.has(sourceNode.type) || !ELIGIBLE_PATH_TYPES.has(targetNode.type)) continue;
    if (!isAllowedEdge(edge, nodeById)) continue;

    const edgeKey = `${edge.source}|${edge.target}|${edge.relationship}`;
    const forward = {
      edgeKey,
      relationship: edge.relationship,
      fromNodeId: edge.source,
      toNodeId: edge.target,
      traversedForward: true,
    };
    const reverse = {
      edgeKey,
      relationship: edge.relationship,
      fromNodeId: edge.target,
      toNodeId: edge.source,
      traversedForward: false,
    };

    if (!adjacency.has(edge.source)) adjacency.set(edge.source, []);
    if (!adjacency.has(edge.target)) adjacency.set(edge.target, []);
    adjacency.get(edge.source)?.push(forward);
    adjacency.get(edge.target)?.push(reverse);
  }

  return { nodeById, adjacency };
}

function collectExplicitSeedMatches(graph: KnowledgeGraph, changeRequest: string): NodeMatch[] {
  const idsByType = canonicalIdsFromRequest(changeRequest);
  const normalizedRequest = ` ${normalizeToken(changeRequest)} `;
  const businessCapabilityHints = extractBusinessCapabilityHints(changeRequest);
  const matches = new Map<string, NodeMatch>();

  for (const node of graph.nodes) {
    if (!ELIGIBLE_SEED_TYPES.has(node.type)) continue;

    let score = 0;
    let reason = "";
    const nodeCanonicalIds = canonicalIdsForNode(node);

    if (node.type === "user_story" || node.type === "acceptance_criteria" || node.type === "business_rule" || node.type === "test_case") {
      const requestIds = idsByType[node.type];
      if (Array.from(nodeCanonicalIds).some((id) => requestIds.has(id))) {
        score = 100;
        reason = "canonical-id";
      }
    } else if (node.type === "bug") {
      if (Array.from(nodeCanonicalIds).some((id) => idsByType.bug.has(id))) {
        score = 100;
        reason = "canonical-id";
      }
    }

    if (score === 0) {
      const normalizedLabel = normalizeToken(node.label);
      if (normalizedLabel.length >= 5 && normalizedRequest.includes(` ${normalizedLabel} `)) {
        score = Math.min(90, 40 + normalizedLabel.length);
        reason = "label-exact";
      }
    }

    if (score === 0 && node.type === "business_capability") {
      const normalizedLabel = normalizeToken(node.label);
      if (normalizedLabel.length >= 8 && normalizedRequest.includes(` ${normalizedLabel} `)) {
        score = Math.min(84, 40 + normalizedLabel.length);
        reason = "capability-label";
      }

      for (const hint of businessCapabilityHints) {
        if (areBusinessCapabilityLabelsEquivalent(hint, node.label)) {
          score = Math.max(score, 90);
          reason = "capability-equivalent";
          break;
        }

        const similarity = businessCapabilitySemanticSimilarity(hint, node.label);
        if (similarity >= 0.62) {
          const similarityScore = Math.min(82, Math.round(56 + similarity * 30));
          if (similarityScore > score) {
            score = similarityScore;
            reason = "capability-similarity";
          }
        }
      }
    }

    if (score === 0) continue;
    const existing = matches.get(node.id);
    if (!existing || score > existing.score) {
      matches.set(node.id, { nodeId: node.id, score, reason });
    }
  }

  return Array.from(matches.values()).sort((left, right) => right.score - left.score);
}

function bfsPathsToTests(
  graph: KnowledgeGraph,
  seedNodeId: string,
  maxHops = DEFAULT_MAX_HOPS,
): Array<{ testNodeId: string; steps: PathStep[]; hops: number }> {
  const { nodeById, adjacency } = buildAdjacency(graph);
  const queue: Array<{ nodeId: string; steps: PathStep[] }> = [{ nodeId: seedNodeId, steps: [{ nodeId: seedNodeId }] }];
  const visited = new Map<string, number>([[seedNodeId, 0]]);
  const found = new Map<string, { testNodeId: string; steps: PathStep[]; hops: number }>();
  let expansions = 0;

  while (queue.length > 0) {
    if (expansions >= MAX_BFS_NODE_EXPANSIONS) {
      break;
    }
    const current = queue.shift();
    if (!current) continue;
    const currentNode = nodeById.get(current.nodeId);
    if (!currentNode) continue;
    expansions += 1;

    const hops = current.steps.length - 1;
    if (currentNode.type === "test_case" && hops > 0) {
      const existing = found.get(current.nodeId);
      if (!existing || hops < existing.hops) {
        found.set(current.nodeId, { testNodeId: current.nodeId, steps: current.steps, hops });
      }
      continue;
    }

    if (hops >= maxHops) continue;

    for (const via of adjacency.get(current.nodeId) ?? []) {
      const nextNodeId = via.toNodeId;
      const nextNode = nodeById.get(nextNodeId);
      if (!nextNode || !ELIGIBLE_PATH_TYPES.has(nextNode.type)) continue;

      const nextHops = hops + 1;
      const previousBest = visited.get(nextNodeId);
      if (previousBest !== undefined && previousBest < nextHops) continue;
      visited.set(nextNodeId, nextHops);
      queue.push({
        nodeId: nextNodeId,
        steps: [...current.steps, { nodeId: nextNodeId, via }],
      });
    }
  }

  return Array.from(found.values()).sort((left, right) => left.hops - right.hops);
}

function labelForTrace(node: GraphNode): string {
  const canonicalIds = canonicalIdsForNode(node);
  const primaryCanonicalId = Array.from(canonicalIds)[0] ?? null;
  return primaryCanonicalId ?? node.label;
}

function asNonEmptyString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function asStringArray(value: unknown): string[] | undefined {
  if (Array.isArray(value)) {
    const cleaned = value
      .map((item) => (typeof item === "string" ? item.trim() : String(item ?? "").trim()))
      .filter(Boolean);
    return cleaned.length > 0 ? cleaned : undefined;
  }

  const text = asNonEmptyString(value);
  if (!text) return undefined;

  const split = text
    .split(/\r?\n|\s*[;|]\s*/)
    .map((item) => item.replace(/^[-*#\d\.\)\s]+/, "").trim())
    .filter(Boolean);

  return split.length > 1 ? split : [text];
}

function getTestCaseMetadata(node: GraphNode): HiddenTestCaseMetadata {
  const metadata = node.metadata;
  if (!metadata || typeof metadata !== "object") {
    return {};
  }

  const topLevelValues = metadata as Record<string, unknown>;
  const hidden = topLevelValues.hidden;
  const hiddenValues = hidden && typeof hidden === "object"
    ? (hidden as Record<string, unknown>)
    : {};

  const pickFirst = (keys: string[]): string | undefined => {
    for (const key of keys) {
      const hiddenValue = asNonEmptyString(hiddenValues[key]);
      if (hiddenValue) return hiddenValue;
      const topLevelValue = asNonEmptyString(topLevelValues[key]);
      if (topLevelValue) return topLevelValue;
    }
    return undefined;
  };

  const pickFirstList = (keys: string[]): string[] | undefined => {
    for (const key of keys) {
      const hiddenValue = asStringArray(hiddenValues[key]);
      if (hiddenValue?.length) return hiddenValue;
      const topLevelValue = asStringArray(topLevelValues[key]);
      if (topLevelValue?.length) return topLevelValue;
    }
    return undefined;
  };

  const title = pickFirst([
    "title",
    "test_case_title",
    "testCaseTitle",
    "test_name",
    "testName",
    "testTitle",
    "name",
    "label",
    "scenario_title",
    "scenarioTitle",
  ]);

  const scenario = pickFirst([
    "scenario",
    "test_scenario",
    "test_case_scenario",
    "testCaseScenario",
    "scenario_type",
    "scenarioTitle",
    "scenario_description",
  ]);

  const description = pickFirst([
    "description",
    "details",
    "test_case_description",
    "testCaseDescription",
    "scenarioDescription",
    "long_description",
    "narrative",
    "expected_result",
  ]);

  const summary = pickFirst([
    "summary",
    "test_case_summary",
    "testCaseSummary",
    "scenario_summary",
    "short_description",
    "shortDescription",
    "objective",
  ]) ?? title;

  const preconditions = pickFirstList([
    "preconditions",
    "pre_conditions",
    "preConditions",
    "prerequisites",
  ]);

  const testData = pickFirstList([
    "test_data",
    "testData",
    "data",
    "sample_data",
    "sampleData",
  ]);

  const expectedResult = pickFirst([
    "expected_result",
    "expectedResult",
    "expected",
    "result",
    "outcome",
  ]);

  const testSteps = pickFirstList([
    "test_steps",
    "testSteps",
    "steps",
    "procedure",
    "actions",
  ]);

  return {
    title,
    summary,
    scenario,
    description,
    preconditions,
    testData,
    expectedResult,
    testSteps,
  };
}

function buildTraceData(graph: KnowledgeGraph, steps: PathStep[]): { pathNodes: TraceNodeRef[]; tracePath: GraphTraceSegment[] } {
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const edgeByKey = new Map(
    graph.edges.map((edge) => [`${edge.source}|${edge.target}|${edge.relationship}`, edge]),
  );
  const pathNodes: TraceNodeRef[] = [];
  const tracePath: GraphTraceSegment[] = [];

  for (let index = 0; index < steps.length; index += 1) {
    const step = steps[index];
    const node = nodeById.get(step.nodeId);
    if (!node) continue;
    pathNodes.push({
      id: step.nodeId,
      label: labelForTrace(node),
      type: node.type,
    });

    if (!step.via || index === 0) continue;
    const fromNode = nodeById.get(step.via.fromNodeId);
    const toNode = nodeById.get(step.via.toNodeId);
    if (!fromNode || !toNode) continue;
    tracePath.push({
      fromId: step.via.fromNodeId,
      fromLabel: labelForTrace(fromNode),
      fromType: fromNode.type,
      relationship: step.via.relationship,
      toId: step.via.toNodeId,
      toLabel: labelForTrace(toNode),
      toType: toNode.type,
      traversedForward: step.via.traversedForward,
      score: edgeByKey.get(step.via.edgeKey)?.score,
      confidence: edgeByKey.get(step.via.edgeKey)?.confidence,
      hops: edgeByKey.get(step.via.edgeKey)?.hops,
      isInferred: edgeByKey.get(step.via.edgeKey)?.isInferred,
    });
  }

  return { pathNodes, tracePath };
}

function uniqueStrings(values: Array<string | null | undefined>): string[] {
  return Array.from(new Set(values.filter((value): value is string => Boolean(value && value.trim()))));
}

function collectPathArtifacts(pathNodes: TraceNodeRef[]): {
  linkedUserStoryIds: string[];
  linkedBusinessCapabilities: string[];
  linkedBusinessRules: string[];
  linkedAcceptanceCriteriaIds: string[];
  linkedDefectIds: string[];
  linkedSystemOperationIds: string[];
} {
  const idsByType: Record<string, Set<string>> = {
    user_story: new Set(),
    business_capability: new Set(),
    business_rule: new Set(),
    acceptance_criteria: new Set(),
    bug: new Set(),
    system_operation: new Set(),
  };

  for (const node of pathNodes) {
    if (node.type in idsByType) {
      idsByType[node.type].add(node.label);
    }
  }

  return {
    linkedUserStoryIds: Array.from(idsByType.user_story),
    linkedBusinessCapabilities: Array.from(idsByType.business_capability),
    linkedBusinessRules: Array.from(idsByType.business_rule),
    linkedAcceptanceCriteriaIds: Array.from(idsByType.acceptance_criteria),
    linkedDefectIds: Array.from(idsByType.bug),
    linkedSystemOperationIds: Array.from(idsByType.system_operation),
  };
}

function collectDirectlyLinkedDefectIds(
  nodeById: Map<string, GraphNode>,
  adjacency: Map<string, Array<NonNullable<PathStep["via"]>>>,
  testNodeId: string,
): string[] {
  const defectIds = new Set<string>();
  for (const via of adjacency.get(testNodeId) ?? []) {
    const neighborNode = nodeById.get(via.toNodeId);
    if (neighborNode?.type === "bug") {
      defectIds.add(labelForTrace(neighborNode));
    }
  }
  return Array.from(defectIds);
}

function inferCoverageType(pathNodes: TraceNodeRef[], tracePath: GraphTraceSegment[]): string {
  const relationships = new Set(tracePath.map((segment) => segment.relationship));
  if (relationships.has("REVEALED_BY") || pathNodes.some((node) => node.type === "bug")) return "Bug Regression";
  if (relationships.has("PROVES_PROTECTION_OF")) return "Business Rule";
  if (relationships.has("VALIDATES")) return "Acceptance Criteria";
  if (relationships.has("TESTS_OPERATION")) return "System Operation";
  if (relationships.has("TESTS")) return "User Story";
  return "Regression";
}

function inferImpactLevelFromScore(impactScore: number): ImpactedTestCase["impact_level"] {
  if (impactScore >= 0.70) return "High";
  if (impactScore >= 0.45) return "Medium";
  return "Low";
}

function inferImpactLevel(hops: number, pathNodes: TraceNodeRef[]): ImpactedTestCase["impact_level"] {
  const includesBug = pathNodes.some((node) => node.type === "bug");
  const includesRule = pathNodes.some((node) => node.type === "business_rule");
  if (hops <= 1) return "High";
  if (includesBug && hops <= 2) return "High";
  if (hops <= 3 || includesRule || (includesBug && hops <= 4)) return "Medium";
  return "Low";
}

function normalizeImpactLevel(value: string | null | undefined): ImpactedTestCase["impact_level"] {
  const normalized = normalizeToken(value ?? "");
  if (normalized === "high") return "High";
  if (normalized === "medium" || normalized === "medum") return "Medium";
  return "Low";
}

function traceStrengthForPath(pathNodes: TraceNodeRef[], tracePath: GraphTraceSegment[]): number {
  if (tracePath.length === 0) return 0.6;

  const relationships = new Set(tracePath.map((segment) => segment.relationship));
  const strongEdges = tracePath.filter((segment) =>
    ["TESTS", "VALIDATES", "PROVES_PROTECTION_OF", "REVEALED_BY", "FOUND_IN", "VIOLATES"].includes(segment.relationship),
  ).length;

  let strength = 0.55 + strongEdges * 0.1;
  const includesBusinessRule = pathNodes.some((node) => node.type === "business_rule");
  const includesBusinessCapability = pathNodes.some((node) => node.type === "business_capability");

  if (relationships.has("PROVES_PROTECTION_OF")) strength += 0.15;
  if (relationships.has("BINDS_TO")) strength += 0.1;
  if (relationships.has("CONSTRAINED_BY")) strength += 0.06;

  if (includesBusinessRule) strength += 0.08;
  if (includesBusinessCapability) strength += 0.04;
  if (includesBusinessRule && includesBusinessCapability) strength += 0.05;

  if (includesBusinessCapability && !includesBusinessRule && !relationships.has("VALIDATES")) {
    strength -= 0.06;
  }

  return Math.max(0.45, Math.min(1, strength));
}

function averageEdgeConfidence(tracePath: GraphTraceSegment[]): number {
  const confidences = tracePath
    .map((segment) => segment.confidence)
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value));

  if (confidences.length === 0) {
    return tracePath.length === 0 ? 0.72 : 0.68;
  }

  return confidences.reduce((sum, value) => sum + value, 0) / confidences.length;
}

function countInferredEdges(tracePath: GraphTraceSegment[]): number {
  return tracePath.filter((segment) => segment.isInferred).length;
}

function computeImpactScoreDeterministic(
  relationshipStrength: number,
  hops: number,
  averageConfidence: number,
): number {
  const hopPenalty = Math.min(0.4, Math.max(0, hops - 1) * 0.12);
  const confidencePenalty = (1 - averageConfidence) * 0.1;
  const baseScore = relationshipStrength - hopPenalty - confidencePenalty;
  return Math.max(0, Math.min(1, Number(baseScore.toFixed(3))));
}

function deriveTestCaseCriticality(
  impactLevel: ImpactedTestCase["impact_level"],
  pathNodes: TraceNodeRef[],
  tracePath: GraphTraceSegment[],
): number {
  const relationships = new Set(tracePath.map((segment) => segment.relationship));
  const includesRule = pathNodes.some((node) => node.type === "business_rule");
  const includesBug = pathNodes.some((node) => node.type === "bug");
  const includesCapability = pathNodes.some((node) => node.type === "business_capability");

  let score = 0.35;
  if (impactLevel === "High") score += 0.3;
  else if (impactLevel === "Medium") score += 0.18;
  if (includesRule) score += 0.16;
  if (includesBug) score += 0.1;
  if (includesCapability) score += 0.07;
  if (relationships.has("PROVES_PROTECTION_OF")) score += 0.12;
  if (relationships.has("VALIDATES")) score += 0.05;

  return Math.max(0, Math.min(1, score));
}

function deriveDefectSignal(linkedDefectIds: string[], pathNodes: TraceNodeRef[]): number {
  const explicitDefectCount = new Set(linkedDefectIds).size;
  const pathBugCount = new Set(pathNodes.filter((node) => node.type === "bug").map((node) => node.label)).size;
  const totalDefects = Math.max(explicitDefectCount, pathBugCount);

  if (totalDefects <= 0) return 0;
  if (totalDefects === 1) return 0.45;
  if (totalDefects <= 3) return 0.72;
  return 0.88;
}

function computePriorityWithGuardrails(params: {
  originalPriority: ImpactPriority;
  impactScore: number;
  defectCount: number;
  averageConfidence: number;
  hops: number;
}): { priority: ImpactPriority; score: number; factors: string[] } {
  const { originalPriority, impactScore, defectCount, averageConfidence, hops } = params;

  const basePriorityScore = {
    Mandatory: 0.95,
    High: 0.70,
    Medium: 0.45,
    Low: 0.15,
    Exclusions: 0,
  }[originalPriority] ?? 0.15;

  const defectBonus = defectCount >= 3 ? 0.15 : defectCount >= 1 ? 0.08 : 0;
  const closenessBonus = impactScore >= 0.85 ? 0.15 : impactScore >= 0.70 ? 0.08 : 0;
  const confidencePenalty = averageConfidence < 0.50 ? 0.12 : averageConfidence < 0.65 ? 0.05 : 0;
  const hopPenalty = hops >= 4 ? 0.10 : hops >= 3 ? 0.05 : 0;

  const executionScore = basePriorityScore + defectBonus + closenessBonus - confidencePenalty - hopPenalty;
  const score = Math.max(0, Math.min(1, Number(executionScore.toFixed(3))));

  let priority: ImpactPriority = "Low";
  const factors: string[] = [];

  if (originalPriority === "Mandatory" && score >= 0.65) {
    priority = "Mandatory";
    factors.push(`Mandatory priority preserved (base ${(basePriorityScore * 100).toFixed(0)}%)`);
  } else if (score >= 0.75 || (originalPriority === "High" && score >= 0.65 && defectCount > 0)) {
    priority = "High";
    factors.push(`High execution urgency (score ${(score * 100).toFixed(0)}%)`);
  } else if (score >= 0.50 || (originalPriority === "Medium" && score >= 0.40)) {
    priority = "Medium";
    factors.push(`Medium execution priority (score ${(score * 100).toFixed(0)}%)`);
  } else {
    priority = "Low";
    factors.push(`Low execution priority (score ${(score * 100).toFixed(0)}%)`);
  }

  if (defectCount > 0) factors.push(`${defectCount} linked defect(s) (+risk)`);
  if (impactScore >= 0.85) factors.push(`Very high change closeness (${(impactScore * 100).toFixed(0)}%)`);
  if (averageConfidence < 0.60) factors.push(`Low graph confidence (-${((1 - averageConfidence) * 100).toFixed(0)}%)`);
  if (hops >= 4) factors.push(`Indirect path (${hops} hops, distance penalty)`);

  return { priority, score, factors };
}

function computePriorityFromGraphSignals(params: {
  matchConfidence: number;
  relationshipStrength: number;
  pathNodes: TraceNodeRef[];
  tracePath: GraphTraceSegment[];
  impactLevel: ImpactedTestCase["impact_level"];
  linkedDefectIds: string[];
  hops: number;
}): PriorityComputation {
  const {
    matchConfidence,
    relationshipStrength,
    pathNodes,
    tracePath,
    impactLevel,
    linkedDefectIds,
    hops,
  } = params;

  const averageConfidence = averageEdgeConfidence(tracePath);
  const inferredEdges = countInferredEdges(tracePath);
  const includesRule = pathNodes.some((node) => node.type === "business_rule");
  const includesCapability = pathNodes.some((node) => node.type === "business_capability");
  const includesUserStory = pathNodes.some((node) => node.type === "user_story");
  const defectCount = new Set(linkedDefectIds).size;

  const coverageAlignment =
    includesRule && includesCapability ? 1
    : includesRule ? 0.84
    : includesCapability ? 0.62
    : includesUserStory ? 0.55
    : 0.25;
  const defectSignal = deriveDefectSignal(linkedDefectIds, pathNodes);
  const testCriticality = deriveTestCaseCriticality(impactLevel, pathNodes, tracePath);

  const directnessSignal = Math.max(0, 1 - Math.max(0, hops - 1) * 0.18);
  const hopPenalty = Math.min(0.34, Math.max(0, hops - 1) * 0.06);
  const inferredPenalty = Math.min(0.22, inferredEdges * 0.06 + (averageConfidence < 0.6 ? 0.05 : 0));
  const indirectPathPenalty = hops >= 3 ? Math.min(0.2, 0.08 + (hops - 3) * 0.05) : 0;
  const directTracingBonus = hops <= 1 ? 0.18 : hops === 2 ? 0.08 : 0;

  const rawScore =
    matchConfidence * 0.24 +
    relationshipStrength * 0.21 +
    averageConfidence * 0.16 +
    coverageAlignment * 0.14 +
    defectSignal * 0.1 +
    testCriticality * 0.08 +
    directnessSignal * 0.07 +
    directTracingBonus -
    hopPenalty -
    inferredPenalty -
    indirectPathPenalty;

  const score = Math.max(0, Math.min(1, Number(rawScore.toFixed(3))));
  const factors = [
    `+ Direct trace match (${Math.round(matchConfidence * 100)}%) between the change request and this test path.`,
    `+ Relationship strength (${Math.round(relationshipStrength * 100)}%) across linked graph entities.`,
    `+ Graph confidence (${Math.round(averageConfidence * 100)}%) for the traversed links.`,
    `+ Coverage alignment from ${includesRule ? "business rules" : includesCapability ? "business capabilities" : includesUserStory ? "user stories" : "nearby graph context"}.`,
    `+ Regression criticality signal from ${defectCount > 0 ? `${defectCount} linked defect(s)` : "the impacted flow classification"}.`,
    `${directTracingBonus > 0 ? "+" : "-"} Path directness ${directTracingBonus > 0 ? "bonus" : "pressure"} based on ${hops} hop${hops === 1 ? "" : "s"}.`,
    `- Longer or inferred paths reduce priority when certainty drops.`,
  ];
  const excludedFromPrimaryRegression =
    score < 0.42 ||
    averageConfidence < 0.46 ||
    (hops >= 3 && averageConfidence < 0.62) ||
    (hops >= 2 && averageConfidence < 0.5) ||
    (inferredEdges >= 2 && averageConfidence < 0.58);
  const exclusionReason = excludedFromPrimaryRegression
    ? hops >= 4
      ? "Very indirect trace path; treat as an exclusion candidate unless new evidence appears."
      : averageConfidence < 0.45
        ? "Low-confidence graph trace; keep separate from the main regression run."
        : "Weak linkage to the requested change; keep outside the primary regression set."
    : undefined;

  if (excludedFromPrimaryRegression) {
    return {
      priority: "Exclusions",
      score,
      factors,
      excludedFromPrimaryRegression: true,
      exclusionReason,
    };
  }

  if (score >= 0.80) return { priority: "Mandatory", score, factors, excludedFromPrimaryRegression: false };
  if (score >= 0.64) return { priority: "High", score, factors, excludedFromPrimaryRegression: false };
  if (score >= 0.50) {
    return {
      priority: "Medium",
      score,
      factors,
      excludedFromPrimaryRegression,
      exclusionReason,
    };
  }
  return { priority: "Low", score, factors, excludedFromPrimaryRegression, exclusionReason };
}

function buildImpactedPriorityReason(testCase: ImpactedTestCase): string {
  if (testCase.excluded_from_primary_regression) {
    return testCase.exclusion_reason || "Indirect or lower-confidence linkage; keep outside the first execution batch.";
  }

  if ((testCase.linked_defect_ids?.length ?? 0) > 0) {
    return `Linked defect coverage plus ${testCase.impact_level.toLowerCase()} change impact make this an early run candidate.`;
  }

  if ((testCase.linked_acceptance_criteria_ids?.length ?? 0) > 0) {
    return "Validates acceptance criteria tied to the change, so it should run early.";
  }

  if ((testCase.linked_business_rules?.length ?? 0) > 0) {
    return "Protects business rules touched by the change and should be included in focused regression.";
  }

  if ((testCase.coverage_type || "").toLowerCase().includes("negative")) {
    return "Covers negative-path behavior in the changed area and is useful after core happy-path checks.";
  }

  if ((testCase.coverage_type || "").toLowerCase().includes("edge")) {
    return "Covers edge conditions around the change and should follow the main functional checks.";
  }

  if (testCase.impact_level === "High") {
    return "Directly connected to the changed flow, so it belongs in the first regression batch.";
  }

  if (testCase.impact_level === "Medium") {
    return "Related to the changed area and should run after the most urgent scenarios.";
  }

  return "Lower-impact supporting coverage for the changed area; run after urgent regression checks.";
}

function assignImpactedExecutionPriority(testCases: ImpactedTestCase[]): ImpactedTestCase[] {
  const sorted = sortImpactedTests(testCases);
  let nextRank = 1;

  return sorted.map((testCase) => {
    if (testCase.excluded_from_primary_regression || testCase.priority === "Exclusions") {
      return {
        ...testCase,
        priority_rank: undefined,
        priority_reason: buildImpactedPriorityReason(testCase),
      };
    }

    return {
      ...testCase,
      priority_rank: nextRank++,
      priority_reason: buildImpactedPriorityReason(testCase),
    };
  });
}

function tokenizePriorityText(text: string): Set<string> {
  return new Set(
    (text || "")
      .toLowerCase()
      .match(/[a-z0-9]+/g)?.filter((token) => token.length > 2) ?? [],
  );
}

function computeGeneratedPrioritySignals(changeRequest: string, testCase: GeneratedTestCase): {
  score: number;
  factors: string[];
} {
  const prioritySignal = {
    Mandatory: 1,
    High: 0.8,
    Medium: 0.58,
    Low: 0.36,
    Exclusions: 0.2,
  }[testCase.priority] ?? 0.58;

  const sourceSignal = testCase.source === "bdd_generated" ? 0.18 : 0.1;

  const scenarioSignal = (() => {
    const scenario = (testCase.scenario_type || "").toLowerCase();
    if (scenario === "positive" || scenario === "functional") return 0.16;
    if (scenario === "negative") return 0.08;
    if (scenario === "edge case") return 0.06;
    if (scenario === "exception handling") return 0.05;
    return 0.04;
  })();

  const layerSignal = (() => {
    const layer = (testCase.layer || "").toLowerCase();
    if (layer === "ui" || layer === "api") return 0.08;
    if (layer === "database") return 0.05;
    return 0.03;
  })();

  const crTokens = tokenizePriorityText(changeRequest);
  const tcTokens = tokenizePriorityText([
    testCase.test_case_title,
    testCase.description,
    testCase.expected_result,
    ...(testCase.acceptance_criteria || []),
  ].join(" "));
  const overlap = Array.from(tcTokens).filter((token) => crTokens.has(token)).length;
  const relevanceSignal = Math.min(0.22, overlap * 0.04);

  const factors: string[] = [];
  if (testCase.source === "bdd_generated") {
    factors.push("CR-specific scenario generated from BDD coverage");
  } else {
    factors.push("Generated to close a coverage gap in the changed area");
  }

  if ((testCase.scenario_type || "").toLowerCase() === "positive") {
    factors.push("Happy-path execution gives fast signal for the change");
  } else if ((testCase.scenario_type || "").toLowerCase() === "negative") {
    factors.push("Negative-path validation should follow the core execution flow");
  } else if ((testCase.scenario_type || "").toLowerCase() === "edge case") {
    factors.push("Edge-condition coverage is valuable after main regression checks");
  }

  if (overlap > 0) {
    factors.push(`Strong keyword match with the change request (${overlap} shared term${overlap === 1 ? "" : "s"})`);
  }

  if (["ui", "api"].includes((testCase.layer || "").toLowerCase())) {
    factors.push(`${testCase.layer || "UI"} layer usually gives quick execution feedback`);
  }

  const score = prioritySignal + sourceSignal + scenarioSignal + layerSignal + relevanceSignal;
  return { score: Number(score.toFixed(3)), factors };
}

function preserveGeneratedTestPriorities(
  testCases: GeneratedTestCase[] | undefined,
  changeRequest?: string,
): GeneratedTestCase[] | undefined {
  if (!testCases || testCases.length === 0) return testCases;

  const ranked = testCases
    .map((testCase, index) => {
      const { score, factors } = computeGeneratedPrioritySignals(changeRequest || "", testCase);
      return {
        testCase,
        index,
        score,
        factors,
      };
    })
    .sort((left, right) => {
      const priorityDiff = (PRIORITY_ORDER[left.testCase.priority] ?? 999) - (PRIORITY_ORDER[right.testCase.priority] ?? 999);
      if (priorityDiff !== 0) return priorityDiff;
      const scoreDiff = right.score - left.score;
      if (scoreDiff !== 0) return scoreDiff;
      return left.index - right.index;
    });

  return ranked.map(({ testCase, factors }, index) => ({
    ...testCase,
    priority_rank: index + 1,
    priority_reason: factors[0] || "Execution priority derived from change relevance and quick-signal value.",
  }));
}

function applyExecutionPriorityMetadata(result: AnalysisResult, changeRequest: string): AnalysisResult {
  return {
    ...result,
    impacted_test_cases: assignImpactedExecutionPriority(result.impacted_test_cases || []),
    generated_test_cases: preserveGeneratedTestPriorities(result.generated_test_cases, changeRequest),
  };
}

function buildImpactReason(
  pathNodes: TraceNodeRef[],
  tracePath: GraphTraceSegment[],
  sourceProjectId: string,
  impactLevel: ImpactedTestCase["impact_level"],
): string {
  const relationships = new Set(tracePath.map((segment) => segment.relationship));
  const includesBug = pathNodes.some((node) => node.type === "bug");
  const includesRule = pathNodes.some((node) => node.type === "business_rule");
  const includesAc = pathNodes.some((node) => node.type === "acceptance_criteria");
  const includesCapability = pathNodes.some((node) => node.type === "business_capability");

  if (impactLevel === "High") {
    if (includesBug) {
      return `High impact: your change touches an area where defects were already observed, so this regression test is critical.`;
    }
    if (relationships.has("PROVES_PROTECTION_OF") || includesRule) {
      return `High impact: this test directly protects business rules affected by your change.`;
    }
    return `High impact: this test is directly connected to the changed flow and should run in the first regression batch.`;
  }

  if (impactLevel === "Medium") {
    if (includesAc) {
      return `Medium impact: this test validates acceptance criteria linked to the changed story and may be indirectly affected.`;
    }
    if (includesCapability) {
      return `Medium impact: this test covers related business capabilities connected to your change.`;
    }
    return `Medium impact: this test is connected through nearby functional links and is recommended for regression.`;
  }

  return `Low impact: this test is linked through longer trace paths in ${sourceProjectId}, so run it after high and medium priorities.`;
}

function toImpactedTestCase(candidate: GraphImpactCandidate): ImpactedTestCase {
  const averageConfidence = candidate.tracePath && candidate.tracePath.length > 0
    ? candidate.tracePath
        .map((s) => s.confidence)
        .filter((c): c is number => typeof c === "number" && Number.isFinite(c))
        .reduce((sum, c) => sum + c, 0) / candidate.tracePath.length
    : candidate.tracePath && candidate.tracePath.length === 0 ? 0.72 : 0.68;

  const determinedImpactScore = computeImpactScoreDeterministic(
    candidate.relationshipStrength,
    candidate.hops,
    averageConfidence,
  );
  const impactLevelFromScore = inferImpactLevelFromScore(determinedImpactScore);
  const normalizedImpactLevel = normalizeImpactLevel(impactLevelFromScore);

  return {
    test_case_id: candidate.testCaseId,
    test_case_title: candidate.testCaseTitle,
    test_case_summary: candidate.testCaseSummary,
    test_case_scenario: candidate.testCaseScenario,
    test_case_description: candidate.testCaseDescription,
    preconditions: candidate.preconditions,
    test_data: candidate.testData,
    expected_result: candidate.expectedResult,
    test_steps: candidate.testSteps,
    priority: candidate.priority,
    impact_level: normalizedImpactLevel,
    impact_reason: candidate.impactReason,
    impact_primary_reason: candidate.impactReason,
    impact_evidence: candidate.priorityFactors?.length
      ? candidate.priorityFactors
      : [
          `Graph relationship strength: ${(candidate.relationshipStrength ?? 0).toFixed(2)}.`,
          `Trace hops from change context: ${candidate.hops}.`,
          `Source project: ${candidate.sourceProjectId}.`,
        ],
    why_not_lower:
      normalizedImpactLevel === "Low"
        ? "Already classified as Low due to weaker/indirect graph linkage."
        : "Not lower because graph trace indicates meaningful impact path from change context.",
    why_not_higher:
      normalizedImpactLevel === "High"
        ? "Already classified as High due to strong direct graph linkage."
        : "Not higher because graph linkage confidence is not strong enough for High.",
    impact_decision_source: "graph",
    linked_user_story_ids: candidate.linkedUserStoryIds,
    linked_business_capabilities: candidate.linkedBusinessCapabilities,
    linked_business_rules: candidate.linkedBusinessRules,
    linked_acceptance_criteria_ids: candidate.linkedAcceptanceCriteriaIds,
    linked_defect_ids: candidate.linkedDefectIds,
    linked_system_operation_ids: candidate.linkedSystemOperationIds,
    coverage_type: candidate.coverageType,
    trace_path: candidate.tracePath,
    trace_nodes: candidate.pathNodes,
    trace_summary: candidate.pathNodes.map((node) => node.label).join(" → "),
    source_project_id: candidate.sourceProjectId,
    impact_score: determinedImpactScore,
    priority_score: candidate.priorityScore,
    priority_factors: candidate.priorityFactors,
    excluded_from_primary_regression: candidate.excludedFromPrimaryRegression,
    exclusion_reason: candidate.exclusionReason,
  };
}

function betterCandidate(left: GraphImpactCandidate, right: GraphImpactCandidate): GraphImpactCandidate {
  const leftScore = left.priorityScore;
  const rightScore = right.priorityScore;
  if (rightScore > leftScore) return right;
  if (rightScore < leftScore) return left;
  if (right.hops < left.hops) return right;
  return left;
}

function sortImpactedTests(testCases: ImpactedTestCase[]): ImpactedTestCase[] {
  return [...testCases].sort((left, right) => {
    const priorityDiff = (PRIORITY_ORDER[left.priority] ?? 999) - (PRIORITY_ORDER[right.priority] ?? 999);
    if (priorityDiff !== 0) return priorityDiff;
    const impactDiff = (IMPACT_ORDER[left.impact_level] ?? 999) - (IMPACT_ORDER[right.impact_level] ?? 999);
    if (impactDiff !== 0) return impactDiff;
    const priorityScoreDiff = (right.priority_score ?? 0) - (left.priority_score ?? 0);
    if (priorityScoreDiff !== 0) return priorityScoreDiff;
    return (right.impact_score ?? 0) - (left.impact_score ?? 0);
  });
}

function percentile(values: number[], ratio: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.max(0, Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * ratio)));
  return sorted[index];
}

function rebalanceBaseResultPriorities(baseResult: AnalysisResult): AnalysisResult {
  const impacted = baseResult.impacted_test_cases ?? [];
  if (impacted.length < 3) return baseResult;

  const scoredCases = impacted.filter((tc) => typeof tc.priority_score === "number");
  if (scoredCases.length < 3) return baseResult;

  const hasHigh = impacted.some((tc) => tc.priority === "High" || tc.priority === "Mandatory");
  const hasExclusions = impacted.some((tc) => tc.excluded_from_primary_regression);
  if (hasHigh && hasExclusions) return baseResult;

  const scores = scoredCases.map((tc) => tc.priority_score as number);
  const dynamicHighFloor = percentile(scores, 0.7);
  const dynamicExclusionFloor = percentile(scores, 0.25);

  const highThreshold = Math.max(0.58, Math.min(0.66, dynamicHighFloor));
  const exclusionThreshold = Math.max(0.5, Math.min(0.57, dynamicExclusionFloor));

  const rebalancedCases = sortImpactedTests(
    impacted.map((tc) => {
      const score = tc.priority_score;
      if (typeof score !== "number") return tc;

      const excludedFromPrimaryRegression = score <= exclusionThreshold;
      if (excludedFromPrimaryRegression) {
        return {
          ...tc,
          priority: "Exclusions",
          excluded_from_primary_regression: true,
          exclusion_reason:
            tc.exclusion_reason ?? "Lower confidence score within this run; keep outside the primary regression set.",
        };
      }

      const priority =
        score >= 0.8 ? "Mandatory"
        : score >= highThreshold ? "High"
        : score >= 0.5 ? "Medium"
        : "Low";

      return {
        ...tc,
        priority,
        excluded_from_primary_regression: false,
        exclusion_reason: undefined,
      };
    }),
  );

  return {
    ...baseResult,
    impacted_test_cases: rebalancedCases,
  };
}

function dedupeCoverageGaps(gaps: CoverageGap[]): CoverageGap[] {
  const byKey = new Map<string, CoverageGap>();
  for (const gap of gaps) {
    const key = `${normalizeToken(gap.affected_area)}|${normalizeToken(gap.description)}`;
    if (!byKey.has(key)) {
      byKey.set(key, gap);
    }
  }
  return Array.from(byKey.values());
}

function extractChangeRequestAcScenarioGaps(changeRequest: string): CoverageGap[] {
  const text = changeRequest?.trim();
  if (!text) return [];

  const criteria: string[] = [];
  const regex = /(?:^|\n)\s*(?:[-*]\s*)?(?:AC\s*\d+|Acceptance\s*Criteria(?:\s*\d+)?)\s*[:\-]\s*(.+)/gim;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const criterion = match[1]?.trim();
    if (criterion) criteria.push(criterion);
  }

  const uniqueCriteria = Array.from(new Set(criteria.map((value) => value.replace(/\s+/g, " ").trim())));

  return uniqueCriteria.slice(0, 6).map((criterion, index) => ({
    gap_id: `GAP-NEW-AC-${index + 1}`,
    description: `New scenario from change request: ${criterion}`,
    affected_area: "Acceptance Criteria",
    severity: "High",
    suggested_test_count: 1,
  }));
}

function extractHeuristicScenarioGaps(changeRequest: string): CoverageGap[] {
  const text = changeRequest?.trim();
  if (!text) return [];

  const candidates = new Set<string>();
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  for (const line of lines) {
    const bullet = line.match(/^\s*(?:[-*]|\d+[.)])\s+(.{20,220})$/);
    if (bullet?.[1]) {
      candidates.add(bullet[1].trim());
      continue;
    }

    const prefixed = line.match(/^(?:Given|When|Then|And|But|As\s+a|The\s+system\s+should|Should|Must)\b\s*(.{12,220})$/i);
    if (prefixed?.[1]) {
      candidates.add(`${line.replace(/\s+/g, " ").trim()}`);
    }
  }

  if (candidates.size === 0) {
    const sentenceCandidates = text
      .split(/[.!?]\s+/)
      .map((segment) => segment.trim())
      .filter((segment) => segment.length >= 30 && segment.length <= 220)
      .filter((segment) => /\b(should|must|when|if|allow|prevent|validate|verify|reject|accept|display|update)\b/i.test(segment));
    sentenceCandidates.slice(0, 7).forEach((segment) => candidates.add(segment));
  }

  return Array.from(candidates)
    .slice(0, 7)
    .map((description, index) => ({
      gap_id: `GAP-NEW-HEUR-${index + 1}`,
      description: `New scenario from change request: ${description}`,
      affected_area: "Change Request Scenarios",
      severity: "High",
      suggested_test_count: 1,
    }));
}

type ParsedScenario = {
  scenario_title: string;
  given: string;
  when: string;
  then: string[];
};

function normalizeParsedScenario(raw: unknown, index: number): ParsedScenario | null {
  if (!raw || typeof raw !== "object") return null;
  const scenario = raw as Record<string, unknown>;

  const title = asNonEmptyString(scenario.scenario_title)
    ?? asNonEmptyString(scenario.title)
    ?? asNonEmptyString(scenario.name)
    ?? `CR Scenario ${index + 1}`;
  const given = asNonEmptyString(scenario.given) ?? "Relevant preconditions are satisfied";
  const when = asNonEmptyString(scenario.when) ?? "The change-specific action is executed";

  const thenRaw = scenario.then;
  const then = Array.isArray(thenRaw)
    ? thenRaw.map((item) => asNonEmptyString(item)).filter((item): item is string => Boolean(item))
    : asNonEmptyString(thenRaw)
      ? [asNonEmptyString(thenRaw) as string]
      : ["Expected behavior aligns with the new change request"];

  return {
    scenario_title: title,
    given,
    when,
    then,
  };
}

function parseLLMScenarioPayload(content: string): ParsedScenario[] {
  const trimmed = content.trim();
  if (!trimmed) return [];

  const parseCandidate = (candidate: string): ParsedScenario[] => {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      const items = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === "object"
          ? ((parsed as Record<string, unknown>).scenarios
            ?? (parsed as Record<string, unknown>).test_scenarios
            ?? (parsed as Record<string, unknown>).items)
          : null;

      if (!Array.isArray(items)) return [];
      return items
        .map((item, index) => normalizeParsedScenario(item, index))
        .filter((item): item is ParsedScenario => Boolean(item));
    } catch {
      return [];
    }
  };

  const direct = parseCandidate(trimmed);
  if (direct.length > 0) return direct;

  const fencedBlock = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1]?.trim();
  if (fencedBlock) {
    const fencedParsed = parseCandidate(fencedBlock);
    if (fencedParsed.length > 0) return fencedParsed;
  }

  const arrayMatch = trimmed.match(/\[[\s\S]*\]/);
  if (arrayMatch?.[0]) {
    const arrayParsed = parseCandidate(arrayMatch[0]);
    if (arrayParsed.length > 0) return arrayParsed;
  }

  return [];
}

function normalizeParsedFinding(raw: unknown): string | null {
  if (typeof raw === "string") {
    const value = raw.trim();
    return value.length > 0 ? value : null;
  }
  if (!raw || typeof raw !== "object") return null;

  const finding = raw as Record<string, unknown>;
  return asNonEmptyString(finding.finding)
    ?? asNonEmptyString(finding.point)
    ?? asNonEmptyString(finding.summary)
    ?? asNonEmptyString(finding.text)
    ?? null;
}

function parseLLMKeyFindingsPayload(content: string): string[] {
  const trimmed = content.trim();
  if (!trimmed) return [];

  const parseCandidate = (candidate: string): string[] => {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      const items = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === "object"
          ? ((parsed as Record<string, unknown>).key_findings
            ?? (parsed as Record<string, unknown>).findings
            ?? (parsed as Record<string, unknown>).items)
          : null;

      if (!Array.isArray(items)) return [];

      return items
        .map((item) => normalizeParsedFinding(item))
        .filter((item): item is string => Boolean(item));
    } catch {
      return [];
    }
  };

  const direct = parseCandidate(trimmed);
  if (direct.length > 0) return direct;

  const fencedBlock = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1]?.trim();
  if (fencedBlock) {
    const fencedParsed = parseCandidate(fencedBlock);
    if (fencedParsed.length > 0) return fencedParsed;
  }

  const arrayMatch = trimmed.match(/\[[\s\S]*\]/);
  if (arrayMatch?.[0]) {
    const arrayParsed = parseCandidate(arrayMatch[0]);
    if (arrayParsed.length > 0) return arrayParsed;
  }

  return [];
}

async function generateKeyFindings(
  changeRequest: string,
  impactedTestCases: ImpactedTestCase[],
  mandatoryCount: number,
  highPriorityCount: number,
  mediumPriorityCount: number,
  lowPriorityCount: number,
): Promise<string[]> {
  const fallback = [
    `The change currently impacts ${impactedTestCases.length} existing test case(s).`,
    `${mandatoryCount + highPriorityCount} Mandatory/High test(s) should be prioritized in immediate regression.`,
    `${mediumPriorityCount} Medium-priority test(s) should be run after critical validation passes.`,
    `${lowPriorityCount} Low-priority test(s) can be scheduled for deferred or targeted validation.`,
  ];

  if (!changeRequest?.trim()) {
    return fallback;
  }

  const systemPrompt = "You are a senior QA impact analyst. Produce concise, actionable test-impact findings for engineering stakeholders.";
  const userPrompt = `Summarize this impact analysis into 4-6 key findings as concise bullet-ready statements.

CHANGE REQUEST:
${changeRequest}

ANALYSIS SNAPSHOT:
- Total impacted tests: ${impactedTestCases.length}
- Mandatory tests: ${mandatoryCount}
- High tests: ${highPriorityCount}
- Medium tests: ${mediumPriorityCount}
- Low tests: ${lowPriorityCount}

Return JSON in this exact format:
{
  "key_findings": [
    "Finding 1",
    "Finding 2"
  ]
}

Rules:
- Keep each finding under 24 words
- Focus on impact scope, risk concentration, and test execution priorities
- Avoid mentioning confidence percentages or coverage-gap counts
- Return valid JSON only, no markdown`;

  try {
    const data = (await Promise.race([
      apiPost<{
        content?: string;
        message?: string;
      }>("/llm/complete", {
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        temperature: 0.4,
      }),
      new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error("KEY_FINDINGS_TIMEOUT")), KEY_FINDINGS_TIMEOUT_MS);
      }),
    ])) as {
      content?: string;
      message?: string;
    };

    const content = data?.content || data?.message || "";
    const findings = parseLLMKeyFindingsPayload(content)
      .map((finding) => finding.replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .slice(0, 6);

    if (findings.length > 0) {
      return findings;
    }

    console.warn("[Impact Analyzer] LLM response did not contain parseable key findings.");
  } catch (err) {
    if (err instanceof Error && err.message === "KEY_FINDINGS_TIMEOUT") {
      console.warn("[Impact Analyzer] Key findings generation timed out; using fallback findings.");
    } else {
      console.warn("[Impact Analyzer] Failed to generate key findings:", err);
    }
  }

  return fallback;
}

async function generateCRSpecificScenarios(changeRequest: string): Promise<CoverageGap[]> {
  if (!changeRequest?.trim()) return [];

  const systemPrompt = `You are an expert test scenario architect specializing in BDD (Behavior Driven Development) for software quality assurance. Your role is to analyze change requests and identify NEW, CR-specific test scenarios that would not exist without this change.`;

  const userPrompt = `Analyze this change request and identify 5-7 essential new test scenarios that would need to be added specifically for this change. For each scenario, provide it in BDD format.

CHANGE REQUEST:
${changeRequest}

For each scenario, provide JSON in this exact format (return a JSON array):
[
  {
    "scenario_title": "Brief, action-oriented scenario name",
    "given": "Initial condition or prerequisite (short, single line)",
    "when": "The action or event being tested (single line)",
    "then": ["Expected outcome 1", "Expected outcome 2"]
  }
]

Rules:
- Focus ONLY on scenarios directly related to THIS change
- Each scenario should be testable and specific
- Do not include generic smoke tests or baseline scenarios
- Keep descriptions concise (under 20 words per sentence)
- Return a valid JSON array only, no markdown or extra text
- If you cannot infer scenarios, return []`;

  try {
    const data = (await Promise.race([
      apiPost<{
        content?: string;
        message?: string;
      }>("/llm/complete", {
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        temperature: 0.7,
      }),
      new Promise<never>((_, reject) => {
        setTimeout(() => reject(new Error("CR_SCENARIO_TIMEOUT")), CR_SCENARIO_TIMEOUT_MS);
      }),
    ])) as {
      content?: string;
      message?: string;
    };

    const content = data?.content || data?.message || "";
      
    const scenarios = parseLLMScenarioPayload(content).slice(0, 7);
    if (scenarios.length > 0) {
      return scenarios.map((scenario, index) => ({
        gap_id: `GAP-CR-SCENARIO-${index + 1}`,
        description: scenario.scenario_title,
        affected_area: "Change Request Scenarios",
        severity: "High",
        suggested_test_count: 1,
        is_cr_specific: true,
        bdd_scenarios: [
          {
            title: scenario.scenario_title,
            given: scenario.given,
            when: scenario.when,
            then: scenario.then,
          },
        ],
      }));
    }

    console.warn("[Impact Analyzer] LLM response did not contain parseable CR scenarios.");
  } catch (err) {
    if (err instanceof Error && err.message === "CR_SCENARIO_TIMEOUT") {
      console.warn("[Impact Analyzer] CR scenario generation timed out; continuing without CR-specific scenarios.");
    } else {
      console.warn("[Impact Analyzer] Failed to generate CR-specific scenarios:", err);
    }
  }

  return [];
}

async function generateSummaryStats(
  impactedTestCases: ImpactedTestCase[],
  changeRequest: string,
  baseSummaryStats?: SummaryStats,
): Promise<SummaryStats> {
  const mandatoryCount = impactedTestCases.filter((testCase) => testCase.priority === "Mandatory").length;
  const highPriorityCount = impactedTestCases.filter((testCase) => testCase.priority === "High").length;
  const mediumPriorityCount = impactedTestCases.filter((testCase) => testCase.priority === "Medium").length;
  const lowPriorityCount = impactedTestCases.filter((testCase) => testCase.priority === "Low").length;
  const urgentCount = mandatoryCount + highPriorityCount;
  const coverageTypes = new Set(impactedTestCases.map((testCase) => testCase.coverage_type.toLowerCase()));
  const derivedCoverageGaps: CoverageGap[] = [];

  if (!coverageTypes.has("acceptance criteria")) {
    derivedCoverageGaps.push({
      gap_id: "GAP-AC",
      description: "No explicitly impacted acceptance-criteria coverage was found in the graph.",
      affected_area: "Acceptance Criteria",
      severity: "Medium",
      suggested_test_count: 2,
    });
  }
  if (!coverageTypes.has("business rule")) {
    derivedCoverageGaps.push({
      gap_id: "GAP-BR",
      description: "No business-rule-linked regression tests were found for this change scope.",
      affected_area: "Business Rules",
      severity: "Medium",
      suggested_test_count: 2,
    });
  }
  if (!coverageTypes.has("bug regression")) {
    derivedCoverageGaps.push({
      gap_id: "GAP-BUG",
      description: "No defect-linked regression evidence was found in the explicit graph paths.",
      affected_area: "Bug Regression",
      severity: "Low",
      suggested_test_count: 1,
    });
  }

  const requestScenarioGaps = extractChangeRequestAcScenarioGaps(changeRequest);
  const heuristicScenarioGaps = requestScenarioGaps.length > 0 ? [] : extractHeuristicScenarioGaps(changeRequest);
  const generatedCRSpecificScenarios = await generateCRSpecificScenarios(changeRequest);
  const fallbackSourceScenarios = requestScenarioGaps.length > 0 ? requestScenarioGaps : heuristicScenarioGaps;
  const fallbackCRSpecificScenarios: CoverageGap[] = fallbackSourceScenarios.map((gap, index) => ({
    ...gap,
    gap_id: `GAP-CR-FALLBACK-${index + 1}`,
    affected_area: "Change Request Scenarios",
    is_cr_specific: true,
  })).slice(0, 7);
  const crSpecificScenarios = generatedCRSpecificScenarios.length > 0
    ? generatedCRSpecificScenarios
    : fallbackCRSpecificScenarios;
  const keyFindings = (baseSummaryStats?.key_findings?.length ?? 0) > 0
    ? (baseSummaryStats?.key_findings ?? [])
    : await generateKeyFindings(
        changeRequest,
        impactedTestCases,
        mandatoryCount,
        highPriorityCount,
        mediumPriorityCount,
        lowPriorityCount,
      );
  const coverageGaps = dedupeCoverageGaps([
    ...(baseSummaryStats?.coverage_gaps ?? []),
    ...derivedCoverageGaps,
    ...requestScenarioGaps,
    ...heuristicScenarioGaps,
    ...crSpecificScenarios,
  ]);

  return {
    total_impacted_test_cases: impactedTestCases.length,
    high_impact_count: urgentCount,
    medium_impact_count: mediumPriorityCount,
    low_impact_count: lowPriorityCount,
    coverage_percentage: impactedTestCases.length > 0 ? Math.min(100, 55 + impactedTestCases.length * 3) : 0,
    coverage_gaps: coverageGaps,
    cr_specific_scenarios: crSpecificScenarios,
    optimization_opportunities: (baseSummaryStats?.optimization_opportunities?.length ?? 0) > 0
      ? (baseSummaryStats?.optimization_opportunities ?? [])
      : impactedTestCases.length > 0
      ? [
          "Prioritize direct graph-linked tests in the core regression suite.",
          "Review traced business-rule and defect coverage before adding generated tests.",
        ]
      : ["No explicit graph path was found from the change request to existing tests."],
    key_findings: keyFindings,
  };
}

async function computeGraphCandidatesForProject(
  projectId: string,
  changeRequest: string,
): Promise<GraphImpactCandidate[]> {
  const graph = await fetchPersistedKnowledgeGraph(projectId);
  if (!graph || graph.nodes.length === 0 || graph.edges.length === 0) return [];
  if (graph.nodes.length > MAX_GRAPH_NODES_FOR_IMPACT || graph.edges.length > MAX_GRAPH_EDGES_FOR_IMPACT) {
    console.warn("[Impact Analyzer] Skipping graph enrichment due to large graph size", {
      projectId,
      nodeCount: graph.nodes.length,
      edgeCount: graph.edges.length,
      maxNodes: MAX_GRAPH_NODES_FOR_IMPACT,
      maxEdges: MAX_GRAPH_EDGES_FOR_IMPACT,
    });
    return [];
  }

  const seedMatches = collectExplicitSeedMatches(graph, changeRequest);
  if (seedMatches.length === 0) return [];

  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const candidates = new Map<string, GraphImpactCandidate>();
  const { adjacency } = buildAdjacency(graph);

  for (const seed of seedMatches.slice(0, MAX_SEED_MATCHES)) {
    const seedNode = nodeById.get(seed.nodeId);
    if (!seedNode) continue;

    const paths = bfsPathsToTests(graph, seed.nodeId);
    for (const path of paths) {
      const testNode = nodeById.get(path.testNodeId);
      if (!testNode) continue;

      const { pathNodes, tracePath } = buildTraceData(graph, path.steps);
      const testCaseMetadata = getTestCaseMetadata(testNode);
      const artifacts = collectPathArtifacts(pathNodes);
      const directDefectIds = collectDirectlyLinkedDefectIds(nodeById, adjacency, testNode.id);
      if (directDefectIds.length > 0) {
        artifacts.linkedDefectIds = Array.from(new Set([...artifacts.linkedDefectIds, ...directDefectIds]));
      }
      const coverageType = inferCoverageType(pathNodes, tracePath);
      const testCaseId = Array.from(canonicalIdsForNode(testNode))[0] ?? testNode.label;
      const testCaseTitle = testCaseMetadata.title ?? testNode.label;
      const relationshipStrength = traceStrengthForPath(pathNodes, tracePath);
      const averageConfidence = averageEdgeConfidence(tracePath);
      const determinedImpactScore = computeImpactScoreDeterministic(
        relationshipStrength,
        path.hops,
        averageConfidence,
      );
      const impactLevel = inferImpactLevelFromScore(determinedImpactScore);
      const normalizedImpactLevel = normalizeImpactLevel(impactLevel);
      const matchConfidence = Math.max(0.35, Math.min(1, seed.score / 100));
      const priorityComputation = computePriorityFromGraphSignals({
        matchConfidence,
        relationshipStrength,
        pathNodes,
        tracePath,
        impactLevel: normalizedImpactLevel,
        linkedDefectIds: artifacts.linkedDefectIds,
        hops: path.hops,
      });

      const candidate: GraphImpactCandidate = {
        testCaseId,
        testCaseNodeId: testNode.id,
        testCaseTitle,
        testCaseSummary: testCaseMetadata.summary,
        testCaseScenario: testCaseMetadata.scenario,
        testCaseDescription: testCaseMetadata.description,
        preconditions: testCaseMetadata.preconditions,
        testData: testCaseMetadata.testData,
        expectedResult: testCaseMetadata.expectedResult,
        testSteps: testCaseMetadata.testSteps,
        sourceProjectId: projectId,
        hops: path.hops,
        matchConfidence,
        relationshipStrength,
        pathNodes,
        tracePath,
        linkedUserStoryIds: artifacts.linkedUserStoryIds,
        linkedBusinessCapabilities: artifacts.linkedBusinessCapabilities,
        linkedBusinessRules: artifacts.linkedBusinessRules,
        linkedAcceptanceCriteriaIds: artifacts.linkedAcceptanceCriteriaIds,
        linkedDefectIds: artifacts.linkedDefectIds,
        linkedSystemOperationIds: artifacts.linkedSystemOperationIds,
        impactReason: buildImpactReason(pathNodes, tracePath, projectId, normalizedImpactLevel),
        impactLevel: normalizedImpactLevel,
        priority: priorityComputation.priority,
        priorityScore: priorityComputation.score,
        priorityFactors: priorityComputation.factors,
        excludedFromPrimaryRegression: priorityComputation.excludedFromPrimaryRegression,
        exclusionReason: priorityComputation.exclusionReason,
        coverageType,
        determinedImpactScore: determinedImpactScore,
      };

      const existing = candidates.get(testCaseId);
      if (existing) {
        // Merge artifacts from all competing paths via Set union; pick best by priority then hops
        const merged = betterCandidate(existing, candidate);
        merged.linkedDefectIds = Array.from(
          new Set([...existing.linkedDefectIds, ...candidate.linkedDefectIds])
        );
        merged.linkedUserStoryIds = Array.from(
          new Set([...existing.linkedUserStoryIds, ...candidate.linkedUserStoryIds])
        );
        merged.linkedBusinessRules = Array.from(
          new Set([...existing.linkedBusinessRules, ...candidate.linkedBusinessRules])
        );
        merged.linkedBusinessCapabilities = Array.from(
          new Set([...existing.linkedBusinessCapabilities, ...candidate.linkedBusinessCapabilities])
        );
        merged.linkedAcceptanceCriteriaIds = Array.from(
          new Set([...existing.linkedAcceptanceCriteriaIds, ...candidate.linkedAcceptanceCriteriaIds])
        );
        merged.linkedSystemOperationIds = Array.from(
          new Set([...existing.linkedSystemOperationIds, ...candidate.linkedSystemOperationIds])
        );
        candidates.set(testCaseId, merged);
      } else {
        candidates.set(testCaseId, candidate);
      }
    }
  }

  return Array.from(candidates.values());
}

function resolveProjectIds(kbProjectIds?: string[]): string[] {
  const explicitProjectIds = (kbProjectIds ?? []).filter(
    (projectId) => projectId && projectId !== "global" && !projectId.startsWith(NON_PROJECT_PREFIX),
  );
  if (explicitProjectIds.length > 0) {
    return Array.from(new Set(explicitProjectIds));
  }

  const currentProjectId = getCurrentProjectId();
  return currentProjectId ? [currentProjectId] : [];
}

function isIdOnlyTitle(title: string | null | undefined, testCaseId: string): boolean {
  if (!title?.trim()) return true;
  const t = title.trim();
  // Direct match: "TC-001" vs "TC-001"
  if (t.toLowerCase() === testCaseId.toLowerCase()) return true;
  
  // Tolerance match: "tc-001" vs "TC-001" or "TC001" vs "TC-001" (strip punctuation but be strict about length)
  // Only treat as ID-only if BOTH are short (~2-20 chars) and alphanumeric match
  // This prevents "Scenario 001" from matching testCaseId "Scenario001"
  const stripped = t.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
  const idStripped = testCaseId.replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
  
  // Only consider it "ID-only" if both are short (testCaseId format) and match
  // If title is significantly longer, it's likely human-readable content
  if (stripped === idStripped && t.length <= 30 && t.replace(/\s+/g, "").length >= 2) {
    return true;
  }
  
  return false;
}

function normalizeTestCaseLookupKey(value: string | null | undefined): string {
  return (value ?? "").replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
}

/**
 * Extract numeric part from test case ID for tolerance matching.
 * e.g. "TC-001" and "TC-1" both extract "1" (with padding info).
 * This allows matching even when leading zeros differ.
 */
function extractTestCaseNumericParts(testCaseId: string): { prefix: string; numericPart: number } | null {
  // Match both uppercase and lowercase prefixes with optional dash/underscore separator
  // Examples: "TC-001", "tc-1", "TC_001", "test-1"
  const match = testCaseId.match(/^([A-Za-z]+[-_]?)(\d+)$/);
  if (!match) return null;
  return {
    prefix: match[1].toUpperCase(),
    numericPart: parseInt(match[2], 10),
  };
}

function findBaseTestCase(
  baseById: Map<string, ImpactedTestCase>,
  baseByNormalizedId: Map<string, ImpactedTestCase>,
  testCaseId: string,
): ImpactedTestCase | undefined {
  // Exact match first
  const exact = baseById.get(testCaseId);
  if (exact) return exact;

  // Normalized alphanumeric match
  const normalized = normalizeTestCaseLookupKey(testCaseId);
  if (!normalized) return undefined;
  const byNormalized = baseByNormalizedId.get(normalized);
  if (byNormalized) return byNormalized;

  // Tolerance match for leading-zero discrepancies (TC-001 ≈ TC-1)
  const queryParts = extractTestCaseNumericParts(testCaseId);
  if (!queryParts) return undefined;

  const baseEntries = Array.from(baseById.entries());
  for (const [, baseCase] of baseEntries) {
    const baseParts = extractTestCaseNumericParts(baseCase.test_case_id);
    if (baseParts && baseParts.prefix === queryParts.prefix && baseParts.numericPart === queryParts.numericPart) {
      return baseCase;
    }
  }

  return undefined;
}

export async function enrichAnalysisWithGraphImpact(
  changeRequest: string,
  kbProjectIds: string[] | undefined,
  baseResult: AnalysisResult,
): Promise<AnalysisResult> {
  const projectIds = resolveProjectIds(kbProjectIds);

  // Build a lookup from the KB-sourced result so we can rescue titles/metadata later.
  const baseById = new Map<string, ImpactedTestCase>(
    (baseResult.impacted_test_cases ?? []).map((tc) => [tc.test_case_id, tc]),
  );
  const baseByNormalizedId = new Map<string, ImpactedTestCase>();
  for (const tc of baseResult.impacted_test_cases ?? []) {
    const normalized = normalizeTestCaseLookupKey(tc.test_case_id);
    if (normalized && !baseByNormalizedId.has(normalized)) {
      baseByNormalizedId.set(normalized, tc);
    }
  }

  if (projectIds.length === 0) {
    // No graph project to traverse — keep the KB-sourced result unchanged rather than
    // wiping it. This was previously returning impacted_test_cases: [] which caused
    // all test case titles to vanish whenever no explicit project was selected.
    return applyExecutionPriorityMetadata(rebalanceBaseResultPriorities(baseResult), changeRequest);
  }

  const projectCandidates = await Promise.all(
    projectIds.map(async (projectId) => computeGraphCandidatesForProject(projectId, changeRequest)),
  );

  const byTestCaseId = new Map<string, GraphImpactCandidate>();
  for (const candidate of projectCandidates.flat()) {
    const existing = byTestCaseId.get(candidate.testCaseId);
    byTestCaseId.set(candidate.testCaseId, existing ? betterCandidate(existing, candidate) : candidate);
  }

  if (byTestCaseId.size === 0) {
    return applyExecutionPriorityMetadata(rebalanceBaseResultPriorities(baseResult), changeRequest);
  }

  const impactedTestCases = sortImpactedTests(
    Array.from(byTestCaseId.values()).map((candidate) => {
      const tc = toImpactedTestCase(candidate);
      const base = findBaseTestCase(baseById, baseByNormalizedId, tc.test_case_id);

      if (!base) return tc;

      // The graph candidate may have derived its title from the node label which is
      // often just the canonical ID (e.g. "TC-001"). When that happens, the panel's
      // stripTestCaseId() strips the ID and shows "Scenario title unavailable".
      // Rescue the KB-sourced title in that case.
      const titleIsIdOnly = isIdOnlyTitle(tc.test_case_title, tc.test_case_id);
      return {
        ...tc,
        test_case_title:       titleIsIdOnly && base.test_case_title ? base.test_case_title : tc.test_case_title,
        test_case_summary:     tc.test_case_summary     ?? base.test_case_summary,
        test_case_scenario:    tc.test_case_scenario    ?? base.test_case_scenario,
        test_case_description: tc.test_case_description ?? base.test_case_description,
        preconditions:         tc.preconditions         ?? base.preconditions,
        test_data:             tc.test_data             ?? base.test_data,
        expected_result:       tc.expected_result       ?? base.expected_result,
        test_steps:            tc.test_steps            ?? base.test_steps,
        // Preserve KB requirement linkage when the graph didn't supply it
        linked_requirement_id:    tc.linked_requirement_id    ?? base.linked_requirement_id,
        linked_requirement_title: tc.linked_requirement_title ?? base.linked_requirement_title,
      };
    }),
  );

  return applyExecutionPriorityMetadata({
    ...baseResult,
    change_request: changeRequest,
    impacted_test_cases: impactedTestCases,
    summary_stats: await generateSummaryStats(impactedTestCases, changeRequest, baseResult.summary_stats),
    generated_test_cases: impactedTestCases.length > 0
      ? preserveGeneratedTestPriorities(baseResult.generated_test_cases, changeRequest)
      : undefined,
    timestamp: baseResult.timestamp ?? new Date().toISOString(),
  }, changeRequest);
}
