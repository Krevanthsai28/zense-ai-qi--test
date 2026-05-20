/**
 * Test Reviewer evaluator — runs selected policy packs against a CaseGeni
 * test suite and produces a TestReviewerReport.
 *
 * Two evaluation paths:
 *   1. Deterministic rules (synchronous, no network) — `runReview`
 *   2. LLM-backed rules with optional KB grounding (async, hits backend) —
 *      `runReviewWithLLM`
 *
 * `runReview` skips any rule that does not have a deterministic `evaluate`
 * function. `runReviewWithLLM` runs deterministic rules first, then evaluates
 * LLM rules in parallel via the knowledge service, and merges results.
 */

import type { TestCase } from "@/modules/agent/casegeni/types";
import type {
  PolicyRule,
  PolicyRuleResult,
  ReviewMode,
  ReviewVerdict,
  TestReviewerReport,
} from "../types";
import { getPolicyPack } from "../policy/packs";
import { evaluateLLMRules } from "./llm-reviewer.service";

export interface RunReviewArgs {
  testCases: TestCase[];
  policyPackIds: string[];
  mode: ReviewMode;
}

export interface RunReviewWithLLMArgs extends RunReviewArgs {
  useLLM: boolean;
  kbProjectIds?: string[];
}

function aggregateVerdict(
  results: PolicyRuleResult[],
  mode: ReviewMode,
): ReviewVerdict {
  const failedBlockers = results.filter((r) => !r.passed && r.severity === "blocker");
  const failedWarnings = results.filter((r) => !r.passed && r.severity === "warning");
  if (failedBlockers.length > 0) {
    // In gate mode a failed blocker is a hard fail; in advisory it surfaces as warn
    return mode === "gate" ? "fail" : "warn";
  }
  if (failedWarnings.length > 0) return "warn";
  return "pass";
}

interface ResolvedRule {
  packId: string;
  rule: PolicyRule;
  qualifiedId: string;
}

function resolveRules(policyPackIds: string[]): ResolvedRule[] {
  const out: ResolvedRule[] = [];
  for (const packId of policyPackIds) {
    const pack = getPolicyPack(packId);
    if (!pack) continue;
    for (const rule of pack.rules) {
      out.push({
        packId: pack.id,
        rule,
        qualifiedId: `${pack.id}::${rule.id}`,
      });
    }
  }
  return out;
}

function buildSummary(results: PolicyRuleResult[], suiteSize: number) {
  const passed = results.filter((r) => r.passed).length;
  const failed = results.length - passed;
  const blockers = results.filter((r) => !r.passed && r.severity === "blocker").length;
  const warnings = results.filter((r) => !r.passed && r.severity === "warning").length;
  const info = results.filter((r) => !r.passed && r.severity === "info").length;
  return {
    totalRules: results.length,
    passed,
    failed,
    blockers,
    warnings,
    info,
    suiteSize,
  };
}

function evaluateDeterministic(
  resolved: ResolvedRule[],
  testCases: TestCase[],
): PolicyRuleResult[] {
  const out: PolicyRuleResult[] = [];
  for (const { rule, qualifiedId } of resolved) {
    if (!rule.evaluate) continue; // LLM-only rule, handled elsewhere
    const evaluation = rule.evaluate(testCases);
    out.push({
      ruleId: qualifiedId,
      ruleTitle: rule.title,
      category: rule.category,
      severity: rule.severity,
      passed: evaluation.passed,
      message: evaluation.message,
      offendingIds: evaluation.offendingIds ?? [],
      suggestion: evaluation.suggestion,
      evaluatedByLLM: false,
    });
  }
  return out;
}

/**
 * Synchronous, deterministic-only review. LLM-backed rules are skipped.
 */
export function runReview({
  testCases,
  policyPackIds,
  mode,
}: RunReviewArgs): TestReviewerReport {
  const resolved = resolveRules(policyPackIds);
  const ruleResults = evaluateDeterministic(resolved, testCases);

  return {
    policyPackIds,
    mode,
    verdict: aggregateVerdict(ruleResults, mode),
    ruleResults,
    summary: buildSummary(ruleResults, testCases.length),
    generatedAt: new Date().toISOString(),
  };
}

/**
 * Async review that runs deterministic rules + LLM-backed rules with
 * optional KB grounding. Returns a single merged report.
 */
export async function runReviewWithLLM({
  testCases,
  policyPackIds,
  mode,
  useLLM,
  kbProjectIds,
}: RunReviewWithLLMArgs): Promise<TestReviewerReport> {
  const resolved = resolveRules(policyPackIds);

  // 1. Deterministic
  const deterministicResults = evaluateDeterministic(resolved, testCases);

  // 2. LLM rules (only when enabled)
  let llmResults: PolicyRuleResult[] = [];
  if (useLLM) {
    const llmRules = resolved.filter((r) => !!r.rule.llm);
    if (llmRules.length > 0) {
      const outcome = await evaluateLLMRules({
        rules: llmRules.map((r) => ({ qualifiedId: r.qualifiedId, rule: r.rule })),
        testCases,
        kbProjectIds,
        useKb: (kbProjectIds ?? []).length > 0,
      });
      llmResults = outcome.results;
    }
  }

  const ruleResults = [...deterministicResults, ...llmResults];

  return {
    policyPackIds,
    mode,
    verdict: aggregateVerdict(ruleResults, mode),
    ruleResults,
    summary: buildSummary(ruleResults, testCases.length),
    generatedAt: new Date().toISOString(),
  };
}
