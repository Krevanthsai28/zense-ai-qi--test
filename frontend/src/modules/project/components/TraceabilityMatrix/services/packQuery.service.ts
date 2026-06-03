/**
 * Pack Query Service
 *
 * Retrieval-only natural language → test case filter.
 * The chat assistant uses this to PACKAGE existing test cases for the customer,
 * NOT to generate new ones.
 *
 * Two stages:
 *  1. parseQuery() — extract a structured FilterSpec from free text using keyword heuristics
 *     (LLM-optional; falls back to deterministic parsing).
 *  2. applyFilter() — apply the spec against TraceabilityNodes and return matched TC IDs
 *     plus a summary explanation.
 */

import type { TraceabilityNode, DefectSeverity, TestSuiteType } from "../types";

export interface FilterSpec {
  keywords: string[];          // free-text keywords matched against label / id / steps / module
  modules?: string[];          // module name filters
  priorities?: string[];       // P1, P2, P3, etc.
  layers?: string[];           // unit / integration / e2e / api / ui
  suiteHint?: TestSuiteType;   // smoke / regression / etc.
  withDefects?: boolean;       // only TCs that have defect overlays
  defectSeverity?: DefectSeverity;
  withSecurityFindings?: boolean;
  withA11yFindings?: boolean;
  withPerfRegressions?: boolean;
  automatedOnly?: boolean;
  unautomatedOnly?: boolean;
  storyIds?: string[];         // restrict to TCs under these stories
  acIds?: string[];
  limit?: number;              // optional cap
}

export interface PackQueryResult {
  spec: FilterSpec;
  matchedTcIds: string[];
  totalMatches: number;
  explanation: string;
}

// ─── Parsing ────────────────────────────────────────────────────────────────

const PRIORITY_TOKENS = ["p1", "p2", "p3", "p4", "critical", "high", "medium", "low"];
const LAYER_TOKENS = ["unit", "integration", "e2e", "end-to-end", "api", "ui", "smoke", "system"];
const SUITE_MAP: Record<string, TestSuiteType> = {
  smoke: "smoke",
  sanity: "sanity",
  regression: "regression",
  integration: "integration",
  e2e: "e2e",
  "end-to-end": "e2e",
};

const PRIORITY_NORMALIZE: Record<string, string> = {
  critical: "P1",
  high: "P2",
  medium: "P3",
  low: "P4",
  p1: "P1", p2: "P2", p3: "P3", p4: "P4",
};

const STOPWORDS = new Set([
  "a", "an", "the", "for", "in", "on", "of", "to", "with", "and", "or", "by",
  "all", "any", "give", "show", "me", "us", "build", "pack", "tests", "test", "case", "cases",
  "tc", "tcs", "i", "want", "need", "include", "only", "just", "please", "kindly",
]);

export function parseQuery(raw: string, knownModules: string[] = []): FilterSpec {
  const q = raw.toLowerCase().trim();
  if (!q) return { keywords: [] };

  const spec: FilterSpec = { keywords: [] };

  // suite hint
  for (const [token, suite] of Object.entries(SUITE_MAP)) {
    if (q.includes(token)) {
      spec.suiteHint = suite;
      break;
    }
  }

  // priority
  const priorities: string[] = [];
  for (const tok of PRIORITY_TOKENS) {
    const re = new RegExp(`\\b${tok}\\b`, "i");
    if (re.test(q)) priorities.push(PRIORITY_NORMALIZE[tok] || tok.toUpperCase());
  }
  if (priorities.length) spec.priorities = Array.from(new Set(priorities));

  // layer
  const layers = LAYER_TOKENS.filter((t) => new RegExp(`\\b${t}\\b`, "i").test(q));
  if (layers.length) spec.layers = layers;

  // overlay flags
  if (/\b(defects?|bugs?|failures?|failing)\b/.test(q)) spec.withDefects = true;
  if (/\b(p1|critical)\s+(defects?|bugs?)\b/.test(q)) {
    spec.withDefects = true;
    spec.defectSeverity = "p1";
  }
  if (/\b(security|cve|vuln)/.test(q)) spec.withSecurityFindings = true;
  if (/\b(a11y|accessibility|wcag)/.test(q)) spec.withA11yFindings = true;
  if (/\b(perf|performance|slow|latency)/.test(q)) spec.withPerfRegressions = true;
  if (/\bautomated\b/.test(q) && !/\bnot\s+automated\b/.test(q)) spec.automatedOnly = true;
  if (/\b(manual|not\s+automated|unautomated)\b/.test(q)) spec.unautomatedOnly = true;

  // module match (substring against known modules)
  const lowerModules = knownModules.map((m) => m.toLowerCase());
  const matchedModules: string[] = [];
  lowerModules.forEach((m, i) => {
    if (m && q.includes(m)) matchedModules.push(knownModules[i]);
  });
  if (matchedModules.length) spec.modules = matchedModules;

  // residual keywords
  const tokens = q
    .replace(/[^a-z0-9\s-]/gi, " ")
    .split(/\s+/)
    .filter((t) => t.length > 2 && !STOPWORDS.has(t) && !LAYER_TOKENS.includes(t) && !PRIORITY_TOKENS.includes(t));
  spec.keywords = Array.from(new Set(tokens));

  // limit
  const limMatch = q.match(/\b(?:limit|top)\s+(\d+)\b/);
  if (limMatch) spec.limit = parseInt(limMatch[1], 10);

  return spec;
}

// ─── Filtering ──────────────────────────────────────────────────────────────

function nodeMatchesKeywords(n: TraceabilityNode, keywords: string[]): boolean {
  if (!keywords.length) return true;
  const haystack = [
    n.label,
    n.id,
    n.metadata.module || "",
    n.metadata.submodule || "",
    n.metadata.expectedResult || "",
    ...(n.metadata.steps || []),
    ...(n.metadata.tags || []),
  ].join(" ").toLowerCase();
  return keywords.every((k) => haystack.includes(k));
}

export function applyFilter(
  spec: FilterSpec,
  nodes: TraceabilityNode[],
  edges: Array<{ source: string; target: string }> = [],
): PackQueryResult {
  const tcs = nodes.filter((n) => n.type === "test_case");
  const automatedTcIds = new Set<string>();
  edges.forEach((e) => {
    const src = nodes.find((n) => n.id === e.source);
    const tgt = nodes.find((n) => n.id === e.target);
    if (src?.type === "test_case" && tgt?.type === "test_script") {
      automatedTcIds.add(src.id);
    }
  });

  let matches = tcs.filter((tc) => {
    if (!nodeMatchesKeywords(tc, spec.keywords)) return false;

    if (spec.modules?.length) {
      const mod = (tc.metadata.module || "").toLowerCase();
      if (!spec.modules.some((m) => mod.includes(m.toLowerCase()))) return false;
    }
    if (spec.priorities?.length) {
      const pri = (tc.metadata.priority || "").toUpperCase();
      if (!spec.priorities.map((p) => p.toUpperCase()).includes(pri)) return false;
    }
    if (spec.layers?.length) {
      const layer = (tc.metadata.layer || "").toLowerCase();
      if (!spec.layers.some((l) => layer.includes(l.toLowerCase()))) return false;
    }
    if (spec.storyIds?.length && tc.metadata.storyId && !spec.storyIds.includes(tc.metadata.storyId)) {
      return false;
    }
    if (spec.acIds?.length && tc.metadata.acId && !spec.acIds.includes(tc.metadata.acId)) {
      return false;
    }

    const ov = tc.metadata.overlays;
    if (spec.withDefects) {
      if (!ov?.defects || ov.defects.total === 0) return false;
      if (spec.defectSeverity && (ov.defects.bySeverity[spec.defectSeverity] || 0) === 0) return false;
    }
    if (spec.withSecurityFindings && (!ov?.security || ov.security.count === 0)) return false;
    if (spec.withA11yFindings && (!ov?.accessibility || ov.accessibility.count === 0)) return false;
    if (spec.withPerfRegressions && (!ov?.perf || ov.perf.regressions === 0)) return false;

    if (spec.automatedOnly && !automatedTcIds.has(tc.id)) return false;
    if (spec.unautomatedOnly && automatedTcIds.has(tc.id)) return false;

    return true;
  });

  const total = matches.length;
  if (spec.limit && matches.length > spec.limit) matches = matches.slice(0, spec.limit);

  const matchedTcIds = matches.map((m) => m.id);
  const explanation = buildExplanation(spec, total, matchedTcIds.length);

  return { spec, matchedTcIds, totalMatches: total, explanation };
}

function buildExplanation(spec: FilterSpec, total: number, returned: number): string {
  const bits: string[] = [];
  if (spec.suiteHint) bits.push(`suite=${spec.suiteHint}`);
  if (spec.priorities?.length) bits.push(`priority=${spec.priorities.join("/")}`);
  if (spec.layers?.length) bits.push(`layer=${spec.layers.join("/")}`);
  if (spec.modules?.length) bits.push(`module=${spec.modules.join("/")}`);
  if (spec.withDefects) bits.push(spec.defectSeverity ? `defects:${spec.defectSeverity}` : "with defects");
  if (spec.withSecurityFindings) bits.push("security findings");
  if (spec.withA11yFindings) bits.push("a11y findings");
  if (spec.withPerfRegressions) bits.push("perf regressions");
  if (spec.automatedOnly) bits.push("automated");
  if (spec.unautomatedOnly) bits.push("not automated");
  if (spec.keywords.length) bits.push(`keywords: ${spec.keywords.join(", ")}`);

  const filterStr = bits.length ? bits.join(" • ") : "no specific filters";
  const head = total === 0
    ? "No matching test cases found."
    : returned < total
      ? `Found ${total} matches, showing top ${returned}.`
      : `Found ${total} matching test case${total === 1 ? "" : "s"}.`;
  return `${head} Filter: ${filterStr}`;
}

export function runQuery(
  raw: string,
  nodes: TraceabilityNode[],
  edges: Array<{ source: string; target: string }> = [],
): PackQueryResult {
  const knownModules = Array.from(new Set(nodes.map((n) => n.metadata.module).filter(Boolean) as string[]));
  const spec = parseQuery(raw, knownModules);
  return applyFilter(spec, nodes, edges);
}
