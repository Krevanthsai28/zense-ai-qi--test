/**
 * Test Reviewer LLM service.
 *
 * Calls the Common Backend KB proxy to evaluate LLM-backed
 * policy rules with optional KB grounding.
 *
 * Frontend cannot call LLM providers directly (no browser-side API keys),
 * so all LLM rule evaluation routes through this endpoint.
 */

import { getDefaultLLMConfig } from "@/modules/integrations/services/integration.service";
import { apiClient, getAuthToken } from "@/lib/apiClient";
import type { TestCase } from "@/modules/agent/casegeni/types";
import type {
  PolicyCitation,
  PolicyRule,
  PolicyRuleResult,
  PolicySeverity,
} from "../types";

interface LLMRulePayload {
  id: string;
  name: string;
  severity: PolicySeverity;
  description?: string;
  prompt: string;
  kb_query?: string;
  category?: string;
}

interface BackendCitation {
  title: string;
  snippet: string;
  score: number;
  agent_source?: string;
  external_id?: string;
  external_url?: string;
}

interface BackendLLMRuleResult {
  rule_id: string;
  rule_name: string;
  severity: PolicySeverity;
  passed: boolean;
  message: string;
  offending_ids: string[];
  suggestion?: string;
  citations: BackendCitation[];
  error?: string;
}

interface EvaluateLLMRulesResponse {
  success: boolean;
  results: BackendLLMRuleResult[];
  elapsed_ms: number;
  rules_evaluated: number;
  rules_failed: number;
}

/**
 * Map a frontend PolicyRule (with `llm` block) to the backend payload.
 *
 * `qualifiedId` carries the `<packId>::<ruleId>` identifier so we can map
 * results back to per-pack rules later.
 */
function toBackendRule(rule: PolicyRule, qualifiedId: string): LLMRulePayload {
  return {
    id: qualifiedId,
    name: rule.title,
    severity: rule.severity,
    description: rule.description,
    prompt: rule.llm!.prompt,
    kb_query: rule.llm?.kbQuery,
    category: rule.category,
  };
}

/**
 * Compact a CaseGeni TestCase down to the fields the backend prompt needs.
 * Heavy fields (steps, expected results, tags) are dropped to keep the
 * prompt within token budgets.
 */
function toBackendTestCase(tc: TestCase) {
  return {
    id: tc.test_case_id,
    title: tc.title,
    description: tc.ac_text?.slice(0, 280),
    layer: tc.test_case_layer,
    type: tc.test_type,
    scenario_type: tc.scenario_type,
    priority: tc.priority,
    requirementId: tc.story_id,
  };
}

function mapCitation(c: BackendCitation): PolicyCitation {
  return {
    title: c.title,
    snippet: c.snippet,
    score: c.score,
    agentSource: c.agent_source,
    externalId: c.external_id,
    externalUrl: c.external_url,
  };
}

export interface EvaluateLLMRulesArgs {
  rules: Array<{ qualifiedId: string; rule: PolicyRule }>;
  testCases: TestCase[];
  kbProjectIds?: string[];
  useKb?: boolean;
}

export interface EvaluateLLMRulesOutcome {
  results: PolicyRuleResult[];
  rulesEvaluated: number;
  rulesFailed: number;
  elapsedMs: number;
}

/**
 * Evaluate LLM-backed rules. Returns one PolicyRuleResult per rule.
 *
 * If the LLM is not configured or the backend call fails, every rule is
 * returned with `llmError` populated and `passed=false` so the workspace
 * can show a graceful fallback row.
 */
export async function evaluateLLMRules({
  rules,
  testCases,
  kbProjectIds = [],
  useKb = true,
}: EvaluateLLMRulesArgs): Promise<EvaluateLLMRulesOutcome> {
  if (rules.length === 0) {
    return { results: [], rulesEvaluated: 0, rulesFailed: 0, elapsedMs: 0 };
  }

  const llmConfig = getDefaultLLMConfig();

  // Build backend payload
  const backendRules: LLMRulePayload[] = rules.map(({ rule, qualifiedId }) =>
    toBackendRule(rule, qualifiedId),
  );

  const body = {
    rules: backendRules,
    test_cases: testCases.map(toBackendTestCase),
    kb_project_ids: kbProjectIds,
    use_kb: useKb,
    llm_endpoint: llmConfig?.endpoint,
    llm_api_key: llmConfig?.apiKey,
    llm_model: llmConfig?.model,
    llm_temperature: 0.0,
  };

  let resp: Response;
  try {
    const baseUrl = apiClient.baseUrl().replace(/\/$/, "");
    const token = getAuthToken();
    resp = await fetch(`${baseUrl}/kb/proxy/test-reviewer/evaluate-llm-rules`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      body: JSON.stringify(body),
    });
  } catch (e) {
    // Network failure — surface a fallback result for every rule
    return buildFailureFallback(rules, `Network error: ${(e as Error).message}`);
  }

  if (!resp.ok) {
    let detail = `HTTP ${resp.status}`;
    try {
      const errBody = await resp.json();
      detail = errBody?.detail ?? detail;
    } catch {
      /* ignore */
    }
    return buildFailureFallback(rules, detail);
  }

  const data = (await resp.json()) as EvaluateLLMRulesResponse;

  // Index original rules so we can preserve title/severity/category if the
  // backend response is partial.
  const ruleIndex = new Map(rules.map((r) => [r.qualifiedId, r.rule]));

  const results: PolicyRuleResult[] = data.results.map((r) => {
    const original = ruleIndex.get(r.rule_id);
    return {
      ruleId: r.rule_id,
      ruleTitle: r.rule_name,
      category: original?.category,
      severity: r.severity,
      passed: r.passed,
      message: r.message,
      offendingIds: r.offending_ids ?? [],
      suggestion: r.suggestion,
      evaluatedByLLM: true,
      citations: (r.citations ?? []).map(mapCitation),
      llmError: r.error,
    };
  });

  return {
    results,
    rulesEvaluated: data.rules_evaluated,
    rulesFailed: data.rules_failed,
    elapsedMs: data.elapsed_ms,
  };
}

function buildFailureFallback(
  rules: Array<{ qualifiedId: string; rule: PolicyRule }>,
  errorMessage: string,
): EvaluateLLMRulesOutcome {
  const results: PolicyRuleResult[] = rules.map(({ qualifiedId, rule }) => ({
    ruleId: qualifiedId,
    ruleTitle: rule.title,
    category: rule.category,
    severity: rule.severity,
    passed: false,
    message: "LLM evaluation unavailable — see error.",
    offendingIds: [],
    evaluatedByLLM: true,
    citations: [],
    llmError: errorMessage,
  }));
  return {
    results,
    rulesEvaluated: rules.length,
    rulesFailed: rules.length,
    elapsedMs: 0,
  };
}
