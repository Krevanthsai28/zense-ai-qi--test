/**
 * Built-in policy packs.
 *
 * Each pack mixes deterministic rules (synchronous, no network) with optional
 * LLM-backed rules (evaluated server-side via the knowledge service, with
 * optional KB grounding). Covered domains:
 *  - rest-api: REST API best practices
 *  - bfsi: PII / regulated finance basics
 *  - hls: PHI / healthcare basics
 *  - ui-quality: UI/accessibility checks
 *
 * Custom org policies can be added later via YAML upload (Phase 2).
 */

import type { PolicyPack, PolicyRule, PolicyEvaluation } from "../types";
import type { TestCase } from "@/modules/agent/casegeni/types";

// ─── Helpers ─────────────────────────────────────────────────────────────────

const lower = (s: string | undefined) => (s ?? "").toLowerCase();

const matchesAny = (text: string, needles: string[]) =>
  needles.some((n) => text.includes(n));

const isApiTest = (tc: TestCase) => tc.test_case_layer === "API";
const isUiTest = (tc: TestCase) => tc.test_case_layer === "UI";

const groupBy = <T>(arr: T[], key: (item: T) => string): Record<string, T[]> => {
  const acc: Record<string, T[]> = {};
  for (const item of arr) {
    const k = key(item) || "—";
    (acc[k] ??= []).push(item);
  }
  return acc;
};

const haystack = (tc: TestCase): string =>
  `${tc.title ?? ""} ${tc.expected_result ?? ""} ${(tc.steps ?? []).join(" ")} ${(tc.tags ?? []).join(" ")} ${tc.scenario_type ?? ""}`.toLowerCase();

// ─── Generic REST-API rules ──────────────────────────────────────────────────

const negativeCoverageRule: PolicyRule = {
  id: "api_negative_coverage",
  title: "Every API needs a negative test",
  description:
    "Each unique API endpoint should have at least one negative scenario (4xx / 5xx response, validation error, or unauthorised access).",
  severity: "blocker",
  category: "API Coverage",
  evaluate: (suite): PolicyEvaluation => {
    const apiTests = suite.filter(isApiTest);
    if (apiTests.length === 0) {
      return { passed: true, message: "No API tests in suite — rule not applicable." };
    }
    // Group by story_id (proxy for endpoint) + ac_id
    const grouped = groupBy(apiTests, (t) => `${t.story_id}::${t.ac_id}`);
    const offending: string[] = [];
    let satisfied = 0;
    for (const [key, tests] of Object.entries(grouped)) {
      const hasNegative = tests.some(
        (t) =>
          t.scenario_type === "Negative" ||
          t.scenario_type === "Exception Handling" ||
          /\b(4\d{2}|5\d{2}|invalid|unauthor|forbidden|reject|fail)\b/.test(haystack(t)),
      );
      if (hasNegative) satisfied += 1;
      else offending.push(key);
    }
    const total = Object.keys(grouped).length;
    return {
      passed: offending.length === 0,
      message: `${satisfied}/${total} API scopes have negative coverage`,
      offendingIds: offending,
      suggestion:
        "Add a Negative or Exception-Handling scenario for each flagged scope (e.g. invalid payload, missing auth header, 4xx assertion).",
    };
  },
};

const boundaryCoverageRule: PolicyRule = {
  id: "boundary_value_coverage",
  title: "Boundary values for inputs with limits",
  description:
    "Tests covering inputs with numeric, length, or date ranges should include boundary cases (min, max, just-outside).",
  severity: "warning",
  category: "Coverage Depth",
  evaluate: (suite): PolicyEvaluation => {
    const candidates = suite.filter((t) => {
      const text = haystack(t);
      return /\b(min|max|amount|length|range|limit|tenure|age|quantity|count)\b/.test(text);
    });
    if (candidates.length === 0) {
      return {
        passed: true,
        message: "No inputs with detectable numeric/length/date limits found.",
      };
    }
    const offending = candidates
      .filter((t) => {
        const text = haystack(t);
        const hasBoundary =
          t.scenario_type === "Edge Case" ||
          /\b(boundary|edge|min|max|just below|just above|overflow|too long|too short|exceed)\b/.test(
            text,
          );
        return !hasBoundary;
      })
      .map((t) => t.test_case_id);
    return {
      passed: offending.length === 0,
      message: `${candidates.length - offending.length}/${candidates.length} bounded inputs have boundary tests`,
      offendingIds: offending,
      suggestion: "Add Edge Case tests (min, max, just-outside) for each flagged input.",
    };
  },
};

const happySadPathRule: PolicyRule = {
  id: "happy_sad_balance",
  title: "Each story needs ≥1 happy and ≥1 sad path",
  description:
    "Every user story should have at least one positive scenario and one negative/exception scenario in the suite.",
  severity: "blocker",
  category: "Coverage Balance",
  evaluate: (suite): PolicyEvaluation => {
    const grouped = groupBy(suite, (t) => t.story_id || "—");
    const offending: string[] = [];
    for (const [story, tests] of Object.entries(grouped)) {
      const hasHappy = tests.some(
        (t) => t.scenario_type === "Positive" || /\bhappy|success|valid\b/.test(haystack(t)),
      );
      const hasSad = tests.some(
        (t) =>
          t.scenario_type === "Negative" ||
          t.scenario_type === "Exception Handling" ||
          /\bfail|error|invalid|reject\b/.test(haystack(t)),
      );
      if (!hasHappy || !hasSad) offending.push(story);
    }
    const total = Object.keys(grouped).length;
    return {
      passed: offending.length === 0,
      message: `${total - offending.length}/${total} stories have happy + sad coverage`,
      offendingIds: offending,
      suggestion:
        "Add the missing path (happy or sad) for each flagged story so QA covers both success and failure modes.",
    };
  },
};

const expectedResultRule: PolicyRule = {
  id: "expected_result_present",
  title: "Every test case must declare an expected result",
  description:
    "Auto-PlayPilot needs a concrete expected_result string to generate assertions. Empty values produce flaky scripts.",
  severity: "blocker",
  category: "Test Hygiene",
  evaluate: (suite): PolicyEvaluation => {
    const offending = suite
      .filter((t) => !t.expected_result || t.expected_result.trim().length < 5)
      .map((t) => t.test_case_id);
    return {
      passed: offending.length === 0,
      message: `${suite.length - offending.length}/${suite.length} test cases have a meaningful expected result`,
      offendingIds: offending,
      suggestion: "Provide a concrete, assertable expected_result for each flagged test.",
    };
  },
};

const stepsPresentRule: PolicyRule = {
  id: "steps_present",
  title: "Every test case must have ≥2 steps",
  description:
    "Single-step tests usually skip critical setup or verification, which leads to false positives in automation.",
  severity: "warning",
  category: "Test Hygiene",
  evaluate: (suite): PolicyEvaluation => {
    const offending = suite
      .filter((t) => (t.steps?.length ?? 0) < 2)
      .map((t) => t.test_case_id);
    return {
      passed: offending.length === 0,
      message: `${suite.length - offending.length}/${suite.length} test cases have ≥2 steps`,
      offendingIds: offending,
    };
  },
};

const automationHintRule: PolicyRule = {
  id: "automation_hint_present",
  title: "Each test should declare an automation hint",
  description:
    "Auto-PlayPilot uses the automation_hint field to decide which tests to script vs leave manual.",
  severity: "info",
  category: "Test Hygiene",
  evaluate: (suite): PolicyEvaluation => {
    const offending = suite
      .filter((t) => !t.automation_hint)
      .map((t) => t.test_case_id);
    return {
      passed: offending.length === 0,
      message: `${suite.length - offending.length}/${suite.length} test cases have an automation hint`,
      offendingIds: offending,
    };
  },
};

const priorityCoverageRule: PolicyRule = {
  id: "priority_coverage",
  title: "Suite must contain at least one P0 critical-path test",
  description:
    "Critical-path coverage prevents shipping a release with no smoke test for the most important flow.",
  severity: "warning",
  category: "Risk",
  evaluate: (suite): PolicyEvaluation => {
    const p0 = suite.filter((t) => t.priority === "P0");
    return {
      passed: p0.length > 0,
      message: `${p0.length} P0 test(s) in the suite`,
      suggestion: p0.length === 0 ? "Mark at least one critical-path test as P0." : undefined,
    };
  },
};

// ─── BFSI rules ──────────────────────────────────────────────────────────────

const piiMaskingRule: PolicyRule = {
  id: "pii_masking_check",
  title: "PII fields must be masked in logs / responses",
  description:
    "When sensitive identifiers (PAN, Aadhaar, SSN, account number) are touched, the suite must include a test verifying they are masked or redacted.",
  severity: "blocker",
  category: "Compliance / PII",
  evaluate: (suite): PolicyEvaluation => {
    const piiTouching = suite.filter((t) =>
      matchesAny(haystack(t), ["pan", "aadhaar", "ssn", "account number", "card number", "cvv"]),
    );
    if (piiTouching.length === 0) {
      return { passed: true, message: "No PII-touching tests detected — rule not applicable." };
    }
    const hasMaskingTest = suite.some((t) =>
      matchesAny(haystack(t), ["mask", "redact", "obfuscate", "pii log", "pii in response"]),
    );
    return {
      passed: hasMaskingTest,
      message: hasMaskingTest
        ? `${piiTouching.length} PII test(s) and ≥1 masking-verification test present`
        : `${piiTouching.length} PII-touching test(s) found, but no masking-verification test`,
      suggestion: hasMaskingTest
        ? undefined
        : "Add an explicit test that asserts PII is masked in API responses and application logs.",
    };
  },
};

const authzPositiveNegativeRule: PolicyRule = {
  id: "authz_pos_neg",
  title: "Authorisation: positive AND negative test required",
  description:
    "Whenever a role-based action is tested, the suite must include both a permitted-role test and a denied-role test.",
  severity: "blocker",
  category: "Compliance / AuthZ",
  evaluate: (suite): PolicyEvaluation => {
    const authzTouching = suite.filter((t) =>
      matchesAny(haystack(t), ["role", "permission", "authoriz", "authoris", "rbac", "access control"]),
    );
    if (authzTouching.length === 0) {
      return { passed: true, message: "No role/permission tests detected — rule not applicable." };
    }
    const hasDenied = authzTouching.some((t) =>
      matchesAny(haystack(t), ["denied", "forbidden", "403", "unauthor", "not allowed"]),
    );
    return {
      passed: hasDenied,
      message: hasDenied
        ? `${authzTouching.length} authZ test(s) including denied-role coverage`
        : `${authzTouching.length} authZ test(s) but no denied-role scenario`,
      suggestion: hasDenied
        ? undefined
        : "Add at least one test where the role lacks permission and the action is denied (e.g. 403 response).",
    };
  },
};

// ─── HLS rules ───────────────────────────────────────────────────────────────

const phiAuditLogRule: PolicyRule = {
  id: "phi_audit_log",
  title: "PHI access must produce an audit log entry",
  description:
    "HIPAA Security Rule §164.312(b) — every PHI read/write requires an auditable record. Suite must validate the audit trail.",
  severity: "blocker",
  category: "Compliance / HIPAA",
  evaluate: (suite): PolicyEvaluation => {
    const phiTouching = suite.filter((t) =>
      matchesAny(haystack(t), ["phi", "patient", "ehr", "medical record", "diagnosis", "prescription"]),
    );
    if (phiTouching.length === 0) {
      return { passed: true, message: "No PHI-touching tests detected — rule not applicable." };
    }
    const hasAuditTest = suite.some((t) =>
      matchesAny(haystack(t), ["audit log", "audit trail", "audit entry", "access log"]),
    );
    return {
      passed: hasAuditTest,
      message: hasAuditTest
        ? `${phiTouching.length} PHI test(s) and ≥1 audit-trail verification`
        : `${phiTouching.length} PHI-touching test(s) but no audit-log verification`,
      suggestion: hasAuditTest
        ? undefined
        : "Add a test that verifies PHI access generates an audit-log entry with user, timestamp, and operation.",
    };
  },
};

const phiEncryptionRule: PolicyRule = {
  id: "phi_encryption",
  title: "PHI fields must be encrypted in transit and at rest",
  description:
    "Suite should include a test verifying TLS for PHI endpoints and DB-level encryption for PHI columns.",
  severity: "warning",
  category: "Compliance / HIPAA",
  evaluate: (suite): PolicyEvaluation => {
    const phiTouching = suite.filter((t) =>
      matchesAny(haystack(t), ["phi", "patient", "ehr", "medical"]),
    );
    if (phiTouching.length === 0) {
      return { passed: true, message: "No PHI-touching tests detected — rule not applicable." };
    }
    const hasEncryptionTest = suite.some((t) =>
      matchesAny(haystack(t), ["encrypt", "tls", "ssl", "at rest", "in transit"]),
    );
    return {
      passed: hasEncryptionTest,
      message: hasEncryptionTest
        ? "Encryption verification test present"
        : "No encryption-verification test for PHI flows",
      suggestion: hasEncryptionTest
        ? undefined
        : "Add a test that asserts PHI endpoints reject non-TLS requests and that PHI columns are encrypted at rest.",
    };
  },
};

// ─── UI cross-cutting (lightweight) ──────────────────────────────────────────

const uiHasAccessibilityRule: PolicyRule = {
  id: "ui_has_accessibility",
  title: "UI flows should include at least one accessibility check",
  description:
    "Every UI-heavy story should include a test that validates basic accessibility (keyboard nav, ARIA labels, contrast).",
  severity: "info",
  category: "Coverage Depth",
  evaluate: (suite): PolicyEvaluation => {
    const uiStories = new Set(suite.filter(isUiTest).map((t) => t.story_id));
    if (uiStories.size === 0) {
      return { passed: true, message: "No UI tests in suite — rule not applicable." };
    }
    const a11yStories = new Set(
      suite
        .filter((t) =>
          matchesAny(haystack(t), ["accessib", "wcag", "aria", "screen reader", "keyboard nav", "contrast"]),
        )
        .map((t) => t.story_id),
    );
    const offending = [...uiStories].filter((s) => !a11yStories.has(s));
    return {
      passed: offending.length === 0,
      message: `${uiStories.size - offending.length}/${uiStories.size} UI stories have an accessibility test`,
      offendingIds: offending,
    };
  },
};

// ─── LLM-backed rules (evaluated server-side via knowledge service) ─────────
//
// These rules have no `evaluate` function; instead they ship an `llm` block
// containing the policy prompt and an optional KB query for grounding.
// `runReviewWithLLM` routes them through /api/test-reviewer/evaluate-llm-rules.

const llmAuthCoverageRule: PolicyRule = {
  id: "llm_auth_coverage",
  title: "Authentication & authorization scenarios are covered",
  description:
    "Verifies that the suite covers expired tokens, missing tokens, invalid tokens, role escalation, and cross-tenant access.",
  severity: "blocker",
  category: "Security (LLM)",
  llm: {
    prompt:
      "Inspect the test suite for authentication and authorization coverage. " +
      "A complete suite must include tests for: (a) missing token / unauthenticated request, " +
      "(b) expired or invalid token, (c) role-based access denial (e.g. user cannot access admin), " +
      "(d) cross-tenant or cross-user data leakage. " +
      "Mark passed=false if any of these categories has zero coverage. " +
      "Cite the test IDs that exist for each covered category and call out which categories are missing.",
    kbQuery: "API authentication authorization test patterns OWASP token validation",
  },
};

const llmDataValidationRule: PolicyRule = {
  id: "llm_data_validation",
  title: "Input validation and edge cases are exercised",
  description:
    "Reviews input-validation coverage: empty fields, whitespace-only, max-length, unicode, SQL/script injection-like inputs.",
  severity: "warning",
  category: "Validation (LLM)",
  llm: {
    prompt:
      "Inspect each form / API request test. Verify the suite has scenarios for: " +
      "empty input, whitespace-only, exceeding max length, unicode/emoji, " +
      "and obviously malicious payloads (e.g. <script>, ' OR 1=1). " +
      "Mark passed=false if input-validation coverage is shallow (fewer than 3 of these patterns).",
    kbQuery: "input validation test patterns boundary edge cases",
  },
};

const llmPaymentFlowRule: PolicyRule = {
  id: "llm_payment_flow",
  title: "Payment / transaction flows include retry, idempotency & failure paths",
  description:
    "BFSI-specific. Checks that any payment, transfer, or transaction test exercises retry, idempotency keys, partial failure, and reversal.",
  severity: "blocker",
  category: "Payments (LLM)",
  llm: {
    prompt:
      "Find tests related to payments, transfers, transactions, settlements. " +
      "For each such flow, the suite must have: (a) successful happy path, " +
      "(b) timeout / network-failure retry behaviour, (c) idempotency-key replay, " +
      "(d) partial-success / reversal handling. " +
      "Mark passed=false if any payment-related story is missing one of these. " +
      "If there are no payment flows in the suite, mark passed=true with a note.",
    kbQuery: "payment idempotency retry reversal RBI PCI-DSS test scenarios",
  },
};

const llmPHIHandlingRule: PolicyRule = {
  id: "llm_phi_handling",
  title: "PHI is masked in logs, errors and analytics events",
  description:
    "HLS / HIPAA. Verifies tests assert PHI never appears in logs, error responses, or telemetry payloads.",
  severity: "blocker",
  category: "PHI (LLM)",
  llm: {
    prompt:
      "Identify tests that touch patient identifiers, medical record numbers, " +
      "diagnosis codes, or other PHI fields. For each, check whether the test " +
      "asserts that PHI is masked or absent in: (a) application logs, " +
      "(b) error response bodies, (c) analytics / telemetry events. " +
      "Mark passed=false if any PHI-touching test lacks at least one of these assertions.",
    kbQuery: "HIPAA PHI logging audit masking test assertions",
  },
};

const llmAccessibilityDepthRule: PolicyRule = {
  id: "llm_accessibility_depth",
  title: "Accessibility tests go beyond labels",
  description:
    "Verifies UI accessibility tests exercise keyboard navigation, focus order, ARIA live regions, and contrast — not just label presence.",
  severity: "warning",
  category: "Accessibility (LLM)",
  llm: {
    prompt:
      "Look at every UI test that mentions accessibility. A good a11y suite tests: " +
      "(a) full keyboard navigation through the page, (b) focus order on dynamic " +
      "content, (c) ARIA live region announcements, (d) colour-contrast on key " +
      "elements. Mark passed=false if the only a11y assertions are 'label exists' " +
      "or 'alt attribute exists' (i.e. shallow coverage).",
    kbQuery: "WCAG keyboard navigation focus order ARIA live regions accessibility tests",
  },
};

// ─── Packs ───────────────────────────────────────────────────────────────────

export const POLICY_PACKS: PolicyPack[] = [
  {
    id: "rest-api",
    name: "REST API Best Practices",
    description:
      "Negative coverage, boundary cases, happy/sad path balance, and basic test hygiene rules for any API-facing test suite.",
    sectorIds: [],
    rules: [
      negativeCoverageRule,
      boundaryCoverageRule,
      happySadPathRule,
      expectedResultRule,
      stepsPresentRule,
      automationHintRule,
      priorityCoverageRule,
      llmAuthCoverageRule,
      llmDataValidationRule,
    ],
  },
  {
    id: "bfsi",
    name: "BFSI / Regulated Finance",
    description:
      "PII masking, RBAC positive + negative coverage, and other gates derived from PCI-DSS and RBI digital lending guidelines.",
    sectorIds: ["bfsi"],
    rules: [piiMaskingRule, authzPositiveNegativeRule, llmPaymentFlowRule],
  },
  {
    id: "hls",
    name: "HLS / HIPAA",
    description:
      "PHI audit-log and encryption verification rules aligned with HIPAA Security Rule.",
    sectorIds: ["hls"],
    rules: [phiAuditLogRule, phiEncryptionRule, llmPHIHandlingRule],
  },
  {
    id: "ui-quality",
    name: "UI Quality Cross-Cutting",
    description:
      "Lightweight UI rules: accessibility coverage check across UI-heavy stories.",
    sectorIds: [],
    rules: [uiHasAccessibilityRule, llmAccessibilityDepthRule],
  },
];

export function getPolicyPack(id: string): PolicyPack | undefined {
  return POLICY_PACKS.find((p) => p.id === id);
}

export function getPacksForSector(sectorId: string | null): PolicyPack[] {
  if (!sectorId) return POLICY_PACKS;
  return POLICY_PACKS.filter((p) => p.sectorIds.length === 0 || p.sectorIds.includes(sectorId));
}
