/**
 * Test Reviewer / Approver Agent — types
 *
 * Sits between CaseGeni and Auto-PlayPilot. Reads the generated test suite plus
 * a customer-defined "test policy" and produces a pass/fail verdict per rule
 * with gap callouts.
 */

import type { TestCase } from "@/modules/agent/casegeni/types";

export type PolicySeverity = "blocker" | "warning" | "info";
export type ReviewVerdict = "pass" | "warn" | "fail";
export type ReviewMode = "advisory" | "gate";

/**
 * A single deterministic policy rule.
 *
 * `evaluate` runs against the full test suite and returns whether the rule
 * is satisfied plus a human-readable explanation and the offending test IDs
 * (if any).
 */
export interface PolicyRule {
  id: string;
  title: string;
  description: string;
  severity: PolicySeverity;
  /** Optional category for grouping in UI */
  category?: string;
  /**
   * Deterministic evaluator. Required for non-LLM rules. May be omitted when
   * `llm` is provided — in that case the rule is evaluated server-side via
   * the knowledge service.
   */
  evaluate?: (suite: TestCase[]) => PolicyEvaluation;
  /**
   * Optional LLM evaluation spec. When present, this rule is evaluated by
   * the knowledge service's /api/test-reviewer/evaluate-llm-rules endpoint
   * with optional KB grounding (when `kbQuery` is set and the user has
   * selected KB project IDs).
   */
  llm?: {
    prompt: string;
    /** Optional retrieval query used for KB grounding. */
    kbQuery?: string;
  };
}

export interface PolicyEvaluation {
  /** True when the rule is satisfied. */
  passed: boolean;
  /** Short human summary, e.g. "12/18 endpoints have negative coverage". */
  message: string;
  /** Optional list of offending test case IDs / scope tokens. */
  offendingIds?: string[];
  /** Optional suggestion for how to fix the gap. */
  suggestion?: string;
}

/** A pre-built collection of rules that ships with the platform. */
export interface PolicyPack {
  id: string;
  name: string;
  description: string;
  /** Sectors this pack is most relevant for. Empty = generic. */
  sectorIds: string[];
  rules: PolicyRule[];
}

/** A single citation surfaced from the Knowledge Base for an LLM rule. */
export interface PolicyCitation {
  title: string;
  snippet: string;
  score: number;
  agentSource?: string;
  externalId?: string;
  externalUrl?: string;
}

/** Result for a single rule after evaluation. */
export interface PolicyRuleResult {
  ruleId: string;
  ruleTitle: string;
  category?: string;
  severity: PolicySeverity;
  passed: boolean;
  message: string;
  offendingIds: string[];
  suggestion?: string;
  /** True if this rule was evaluated by an LLM (vs deterministic). */
  evaluatedByLLM?: boolean;
  /** KB excerpts used to ground the LLM judgement. */
  citations?: PolicyCitation[];
  /** Populated when the LLM evaluator failed — surfaces gracefully in the UI. */
  llmError?: string;
}

/** Top-level review report persisted to pipeline data. */
export interface TestReviewerReport {
  /** Active policy packs used. */
  policyPackIds: string[];
  /** Mode used for this review run. */
  mode: ReviewMode;
  /** Aggregate verdict. */
  verdict: ReviewVerdict;
  /** Per-rule results. */
  ruleResults: PolicyRuleResult[];
  /** Summary counts. */
  summary: {
    totalRules: number;
    passed: number;
    failed: number;
    blockers: number;
    warnings: number;
    info: number;
    suiteSize: number;
  };
  /** ISO timestamp of when the review ran. */
  generatedAt: string;
}

/** Configuration captured when launching a review. */
export interface ReviewerConfig {
  policyPackIds: string[];
  mode: ReviewMode;
  /** Whether to evaluate LLM-backed rules. */
  useLLM?: boolean;
  /** KB project IDs to ground LLM rules against. */
  kbProjectIds?: string[];
}
