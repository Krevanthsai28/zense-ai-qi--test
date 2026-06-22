/**
 * Sample Change Requests and Analysis Results for Impact Analyzer
 * Used for demo, testing, and documentation purposes
 */

import type { AnalysisResult } from "./types";

export const SAMPLE_CHANGE_REQUESTS = [
  {
    title: "Add Two-Factor Authentication",
    description:
      "Implement two-factor authentication (2FA) for all user login flows using TOTP (Time-based One-Time Password) standard. Affects authentication module, user profile, and API endpoints.",
  },
  {
    title: "Database Connection Pooling",
    description:
      "Replace direct database connections with connection pooling using HikariCP. Impacts all data access layers, performance tests, and load testing scenarios.",
  },
  {
    title: "API Rate Limiting Enhancement",
    description:
      "Implement sliding window rate limiting for all public APIs. Add per-user and per-IP limits. Affects API layer and integration tests.",
  },
  {
    title: "Session Timeout Reduction",
    description:
      "Reduce session timeout from 30 minutes to 15 minutes for enhanced security. Impacts session management, logout flows, and timeout scenarios.",
  },
];

export const SAMPLE_ANALYSIS_RESULT: AnalysisResult = {
  analysis_id: "ia-sample-001",
  change_request: "Add Two-Factor Authentication to login flow",
  impacted_test_cases: [
    {
      test_case_id: "TC-AUTH-001",
      test_case_title: "Verify login with valid credentials",
      priority: "Mandatory",
      impact_level: "High",
      impact_reason: "Authentication flow is directly modified by 2FA addition",
      linked_requirement_id: "REQ-AUTH-001",
      linked_requirement_title: "User Authentication & Authorization",
      linked_user_story_ids: ["US-1001", "US-1002"],
      linked_defect_ids: ["BUG-2045"],
      linked_business_rules: ["BR-101", "BR-102"],
      coverage_type: "Positive",
    },
    {
      test_case_id: "TC-AUTH-002",
      test_case_title: "Verify login with invalid credentials fails",
      priority: "High",
      impact_level: "High",
      impact_reason: "Error handling and security validation affected",
      linked_requirement_id: "REQ-AUTH-001",
      linked_requirement_title: "User Authentication & Authorization",
      linked_user_story_ids: ["US-1001"],
      linked_defect_ids: ["BUG-2046"],
      linked_business_rules: ["BR-103"],
      coverage_type: "Negative",
    },
    {
      test_case_id: "TC-AUTH-003",
      test_case_title: "Verify 2FA code validation",
      priority: "Mandatory",
      impact_level: "High",
      impact_reason: "New 2FA component requires comprehensive testing",
      linked_requirement_id: "REQ-AUTH-002",
      linked_requirement_title: "Two-Factor Authentication",
      linked_user_story_ids: ["US-1003"],
      linked_business_rules: ["BR-104", "BR-105", "BR-106"],
      coverage_type: "Positive",
    },
    {
      test_case_id: "TC-AUTH-004",
      test_case_title: "Verify 2FA code expiration",
      priority: "High",
      impact_level: "Medium",
      impact_reason: "Time-based validation logic needs testing",
      linked_requirement_id: "REQ-AUTH-002",
      linked_requirement_title: "Two-Factor Authentication",
      linked_user_story_ids: ["US-1003"],
      linked_business_rules: ["BR-105"],
      coverage_type: "Edge Case",
    },
    {
      test_case_id: "TC-SESS-001",
      test_case_title: "Session management with 2FA",
      priority: "High",
      impact_level: "Medium",
      impact_reason: "Session handling may interact with 2FA flow",
      linked_requirement_id: "REQ-SESSION-001",
      linked_requirement_title: "Session Management",
      linked_user_story_ids: ["US-2001"],
      coverage_type: "Integration",
    },
  ],
  summary_stats: {
    total_impacted_test_cases: 5,
    high_impact_count: 3,
    medium_impact_count: 2,
    low_impact_count: 0,
    coverage_percentage: 82.5,
    coverage_gaps: [
      {
        gap_id: "GAP-001",
        description: "Missing test cases for 2FA backup codes scenario",
        affected_area: "Authentication Module",
        severity: "High",
        suggested_test_count: 2,
      },
      {
        gap_id: "GAP-002",
        description: "No test coverage for 2FA across multiple devices",
        affected_area: "Device Management",
        severity: "Medium",
        suggested_test_count: 3,
      },
      {
        gap_id: "GAP-003",
        description: "Missing performance tests for 2FA token generation",
        affected_area: "Performance Layer",
        severity: "Medium",
        suggested_test_count: 1,
      },
    ],
    optimization_opportunities: [
      "Consolidate 2 similar TOTP validation tests into 1 parameterized test",
      "Automate 3 interactive 2FA user flow scenarios with E2E tests",
      "Remove 1 redundant legacy authentication test no longer applicable",
      "Merge session management tests with 2FA to reduce test duplication",
    ],
  },
  generated_test_cases: [
    {
      test_case_id: "GEN-TC-001",
      test_case_title: "Verify 2FA backup codes generation and usage",
      description:
        "Validate that backup codes are generated during 2FA setup and can be used as fallback authentication",
      acceptance_criteria: [
        "Given a user enables 2FA",
        "When backup codes are generated",
        "Then the user should receive 10 unique backup codes",
        "And each code can be used exactly once as 2FA authentication",
      ],
      priority: "High",
      generated_by: "casegeni",
    },
    {
      test_case_id: "GEN-TC-002",
      test_case_title: "Verify 2FA cross-device synchronization",
      description: "Validate that 2FA settings sync correctly across multiple devices",
      acceptance_criteria: [
        "Given a user has 2FA enabled on device A",
        "When the user logs in on device B",
        "Then both devices should recognize the 2FA setting",
        "And authentication should require 2FA on device B",
      ],
      priority: "Medium",
      generated_by: "casegeni",
    },
    {
      test_case_id: "GEN-TC-003",
      test_case_title: "Verify 2FA token generation performance",
      description:
        "Validate that TOTP token generation completes within acceptable time limits under load",
      acceptance_criteria: [
        "Given 100 concurrent 2FA authentication requests",
        "When TOTP tokens are generated",
        "Then 99% of requests should complete within 500ms",
        "And no token generation should exceed 1000ms",
      ],
      priority: "Medium",
      generated_by: "casegeni",
    },
    {
      test_case_id: "GEN-TC-004",
      test_case_title: "Verify invalid 2FA code rejection",
      description: "Validate that invalid or expired TOTP codes are properly rejected",
      acceptance_criteria: [
        "Given a user enters an invalid 2FA code",
        "When authentication is attempted",
        "Then the request should be rejected with clear error message",
        "And the user should be allowed to retry",
      ],
      priority: "High",
      generated_by: "casegeni",
    },
  ],
  timestamp: new Date().toISOString(),
};

/**
 * Get sample result with modified change request
 */
export function getSampleResultForChangeRequest(changeRequest: string): AnalysisResult {
  return {
    ...SAMPLE_ANALYSIS_RESULT,
    change_request: changeRequest,
    analysis_id: `ia-sample-${Date.now()}`,
    timestamp: new Date().toISOString(),
  };
}
