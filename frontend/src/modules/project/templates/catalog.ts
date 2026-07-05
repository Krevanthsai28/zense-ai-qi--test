/**
 * Pipeline Templates Catalog (Phase 1 — static, frontend-only)
 *
 * Each template is a pre-packaged blueprint that materialises into a
 * Project + Pipeline + (optional) seeded DeepSpeci input on instantiation.
 */

import type { SectorId } from "@/modules/sector/types";

export type TemplateComplexity = "basic" | "intermediate" | "advanced";

export interface TemplateAgent {
  /** Agent code from agent registry (deepspeci, casegeni, …) */
  agentId: string;
  /** Free-form per-agent default config persisted on PipelineAgent.config */
  config?: Record<string, unknown>;
}

export interface PipelineTemplate {
  id: string;
  slug: string;
  name: string;
  description: string;
  /** Sectors this template targets. Empty = cross-sector. */
  sectorIds: SectorId[];
  /** Short label, e.g. "Loan Origination", "Checkout" */
  useCase: string;
  complexity: TemplateComplexity;
  /** Estimated runtime hint, e.g. "~5 min" */
  estimatedRuntime: string;
  /** Ordered list of agents in the pipeline */
  agents: TemplateAgent[];
  /** Optional sample requirements text seeded into DeepSpeci on create */
  sampleRequirements?: string;
  /** Marketing tagline shown on card */
  tagline: string;
  /** Bullet list of what the user gets at the end */
  outcomes: string[];
  /** Optional: name of a KB connector that should be active for this template.
   *  If set, the template picker shows a warning when the connector is not found. */
  requiredKBConnector?: string;
}

export const PIPELINE_TEMPLATES: PipelineTemplate[] = [
  // ───────── BFSI ─────────
  {
    id: "tpl-bfsi-loan-origination",
    slug: "loan-origination-qa",
    name: "Loan Origination QA",
    description:
      "End-to-end QA pack for digital loan origination journeys covering KYC, eligibility, credit scoring, and disbursement workflows.",
    sectorIds: ["bfsi"],
    useCase: "Loan Origination",
    complexity: "advanced",
    estimatedRuntime: "~12 min",
    tagline: "Regulatory-aware test coverage for digital lending journeys",
    outcomes: [
      "Refined user stories with KYC/AML compliance gates",
      "Test cases across UI, API, and DB layers",
      "Playwright/TypeScript automation scripts",
      "Synthetic test data aligned to PCI/SOX/PII packs",
    ],
    agents: [
      {
        agentId: "deepspeci",
        config: {
          gateComplianceThreshold: 80,
          maxRefinementAttempts: 2,
          regulatoryProfile: "RBI",
        },
      },
      {
        agentId: "casegeni",
        config: {
          layers: ["UI", "API", "Database"],
          testTypes: ["Functional", "Smoke", "Regression", "Security"],
          maxTestCount: 60,
          executionMode: "online",
        },
      },
      {
        agentId: "datageni",
        config: {
          rowsPerEntity: 50,
          outputFormats: ["json", "csv"],
          compliancePacks: ["pii", "pci", "sox"],
        },
      },
      {
        agentId: "auto-playpilot",
        config: {
          framework: "playwright",
          language: "typescript",
          mode: "test-script",
        },
      },
    ],
    sampleRequirements: `# Digital Loan Origination — Personal Loan

## Business Goal
Enable customers to apply for an unsecured personal loan (₹50,000 – ₹15,00,000) end-to-end on the mobile and web app within 15 minutes, with instant in-principle approval for pre-approved customers.

## In-Scope User Journeys
1. Customer authenticates with mobile + OTP, then completes Aadhaar-based eKYC.
2. Customer enters loan amount, tenure (12–60 months), and purpose.
3. System pulls bureau report (CIBIL/Experian) and calculates eligibility using internal credit policy v4.2.
4. Eligible customers receive an in-principle offer with rate of interest, processing fee, EMI schedule.
5. Customer accepts offer, e-signs the loan agreement (Aadhaar e-Sign), and disbursement is initiated to the registered bank account via NEFT.

## Functional Requirements
- FR-1: System must validate PAN against NSDL in real time before bureau pull.
- FR-2: Bureau pull must be cached for 24 hours to avoid duplicate hits.
- FR-3: Maximum 3 active personal loans per customer.
- FR-4: Customers below 21 or above 60 years must be auto-rejected.
- FR-5: Loan agreement must be archived in WORM storage for 7 years.

## Non-Functional Requirements
- NFR-1: 95th percentile end-to-end journey latency < 8 seconds.
- NFR-2: System must support 500 concurrent loan applications.
- NFR-3: All PII data at rest must be AES-256 encrypted.

## Compliance
- RBI Master Direction on Digital Lending (2022)
- IT Act 2000 — Section 43A (Reasonable Security Practices)
- DPDP Act 2023 — Consent management for data collection
`,
  },
  {
    id: "tpl-bfsi-payment-gateway",
    slug: "payment-gateway-smoke",
    name: "Payment Gateway Smoke Suite",
    description:
      "Smoke + regression suite for card-present, card-not-present, and 3DS-secured payment flows. PCI-DSS aware test generation.",
    sectorIds: ["bfsi"],
    useCase: "Payments",
    complexity: "intermediate",
    estimatedRuntime: "~7 min",
    tagline: "Catch payment regressions before they reach production",
    outcomes: [
      "PCI-DSS aligned test cases",
      "3DS challenge & frictionless flow scripts",
      "Auto-generated negative-path scenarios",
    ],
    agents: [
      {
        agentId: "deepspeci",
        config: { gateComplianceThreshold: 75 },
      },
      {
        agentId: "casegeni",
        config: {
          layers: ["API", "UI"],
          testTypes: ["Smoke", "Regression", "Security"],
          maxTestCount: 40,
        },
      },
      {
        agentId: "auto-playpilot",
        config: { framework: "playwright", language: "typescript", mode: "framework" },
      },
    ],
  },
  {
    id: "tpl-bfsi-loan-security",
    slug: "loan-security-assessment",
    name: "Loan Journey Security Assessment",
    description:
      "Security-focused QA for digital lending journeys. Refines stories with KYC/AML gates, generates security-oriented test cases, then runs Secure-Xi against the deployed app for OWASP & PCI-DSS findings.",
    sectorIds: ["bfsi"],
    useCase: "Loan Origination Security",
    complexity: "intermediate",
    estimatedRuntime: "~7 min",
    tagline: "Security-Hardened Test Coverage for digital lending",
    outcomes: [
      "Stories refined against RBI / DPDP / PCI gates",
      "Security & negative-path test cases",
      "Secure-Xi findings against OWASP & PCI-DSS controls",
    ],
    agents: [
      {
        agentId: "deepspeci",
        config: { gateComplianceThreshold: 80, regulatoryProfile: "RBI" },
      },
      {
        agentId: "casegeni",
        config: {
          layers: ["UI", "API"],
          testTypes: ["Security", "Negative"],
          maxTestCount: 40,
        },
      },
      {
        agentId: "secure-xi",
        config: { profile: "pci-dss", depth: "standard" },
      },
    ],
  },
  {
    id: "tpl-bfsi-payments-rail-qe-coverage",
    slug: "payments-rail-qe-coverage",
    name: "Payments Rail QE — Coverage Pack",
    description:
      "Rail-aware test scenario coverage for ACH, FedNow, SWIFT, EFT/RTC with built-in SARB/FinSurv/OFAC/Reg E compliance packs. Generates Given/When/Then scenarios from a refined user story.",
    sectorIds: ["bfsi"],
    useCase: "Payments",
    complexity: "intermediate",
    estimatedRuntime: "~6 min",
    tagline: "Compliance-aware scenario coverage for payment rails",
    outcomes: [
      "Refined user story with rail + region context",
      "Given/When/Then scenarios across happy-path, boundary, negative, regulatory, operational",
      "Rule-to-scenario coverage matrix referencing scheme + regulatory clauses",
    ],
    agents: [
      {
        agentId: "deepspeci",
        config: { gateComplianceThreshold: 75 },
      },
      {
        agentId: "payments-rail",
        config: {
          rails: ["EFT", "RTC"],
          regions: ["ZA"],
          compliancePacks: ["SARB", "FinSurv"],
          maxScenarios: 20,
        },
      },
    ],
  },
  {
    id: "tpl-bfsi-payments-rail-qe-full",
    slug: "payments-rail-qe-full",
    name: "Payments Rail QE — Full Pipeline",
    description:
      "End-to-end payment-rail QA: refines the story, generates rail-aware scenarios, then expands them into execution-ready test cases for downstream automation.",
    sectorIds: ["bfsi"],
    useCase: "Payments",
    complexity: "advanced",
    estimatedRuntime: "~9 min",
    tagline: "Story → Scenarios → Test Cases for payment rails",
    outcomes: [
      "DeepSpeci-refined payment user story",
      "Rail-aware Given/When/Then scenarios with compliance citations",
      "CaseGeni test cases derived from the scenarios",
    ],
    agents: [
      {
        agentId: "deepspeci",
        config: { gateComplianceThreshold: 80 },
      },
      {
        agentId: "payments-rail",
        config: {
          rails: ["ACH", "FedNow"],
          regions: ["US"],
          compliancePacks: ["OFAC", "RegE"],
          maxScenarios: 24,
        },
      },
      {
        agentId: "casegeni",
        config: {
          layers: ["UI", "API"],
          testTypes: ["Functional", "Negative", "Regulatory"],
          maxTestCount: 48,
        },
      },
    ],
  },
  {
    id: "tpl-hls-ehr-hipaa",
    slug: "ehr-hipaa-compliance",
    name: "EHR HIPAA Compliance Pack",
    description:
      "Validate Electronic Health Record (EHR) workflows against HIPAA Privacy & Security Rules with PHI leak detection and accessibility audit for patient portals.",
    sectorIds: ["hls"],
    useCase: "EHR / Patient Portal",
    complexity: "advanced",
    estimatedRuntime: "~10 min",
    tagline: "HIPAA-aware QA for clinical and patient-facing systems",
    outcomes: [
      "User stories validated against HIPAA Privacy Rule",
      "PHI exposure findings from Secure-Xi",
      "WCAG 2.1 AA audit for patient portal screens",
    ],
    agents: [
      {
        agentId: "deepspeci",
        config: {
          gateComplianceThreshold: 85,
          regulatoryProfile: "HIPAA",
        },
      },
      {
        agentId: "casegeni",
        config: {
          layers: ["UI", "API", "Database"],
          testTypes: ["Functional", "Security", "Accessibility"],
          maxTestCount: 50,
        },
      },
      {
        agentId: "secure-xi",
        config: { profile: "hipaa", depth: "deep" },
      },
      {
        agentId: "accessibility-intelligence",
        config: { wcagLevel: "AA" },
      },
    ],
  },

  // ───────── MCS ─────────
  {
    id: "tpl-mcs-ecom-checkout",
    slug: "ecommerce-checkout-coverage",
    name: "E-commerce Checkout Coverage",
    description:
      "Coverage pack for cart, checkout, payment, and post-order flows. Includes load-test plan for peak events like Black Friday.",
    sectorIds: ["mcs"],
    useCase: "Checkout",
    complexity: "intermediate",
    estimatedRuntime: "~8 min",
    tagline: "From cart abandonment to load-test plan in one click",
    outcomes: [
      "Functional test cases for cart, payment, post-order",
      "Playwright scripts ready to plug into CI",
      "Traceability from requirement to executable script",
    ],
    agents: [
      {
        agentId: "deepspeci",
        config: { gateComplianceThreshold: 75 },
      },
      {
        agentId: "casegeni",
        config: {
          layers: ["UI", "API"],
          testTypes: ["Functional", "Smoke", "Regression"],
          maxTestCount: 45,
        },
      },
      {
        agentId: "auto-playpilot",
        config: { framework: "playwright", language: "typescript", mode: "framework" },
      },
    ],
  },
  {
    id: "tpl-mcs-ecom-performance",
    slug: "ecommerce-performance-benchmark",
    name: "E-commerce Performance Benchmark",
    description:
      "Performance-focused QA for cart and checkout. Refines requirements, generates load-relevant test cases, then runs Perf-Xi to model workload and benchmark against peak-event SLAs.",
    sectorIds: ["mcs"],
    useCase: "Checkout Performance",
    complexity: "intermediate",
    estimatedRuntime: "~7 min",
    tagline: "Performance-Aware Test Coverage for peak events",
    outcomes: [
      "Refined performance NFRs from your stories",
      "Load-relevant test cases for checkout flows",
      "Perf-Xi workload model + benchmark report",
    ],
    agents: [
      {
        agentId: "deepspeci",
        config: { gateComplianceThreshold: 75 },
      },
      {
        agentId: "casegeni",
        config: {
          layers: ["UI", "API"],
          testTypes: ["Performance", "Load"],
          maxTestCount: 30,
        },
      },
      {
        agentId: "perf-xi",
        config: { mode: "greenfield" },
      },
    ],
  },

  // ───────── TMT ─────────
  {
    id: "tpl-tmt-billing-cycle",
    slug: "telco-billing-cycle",
    name: "Telco Billing Cycle Tests",
    description:
      "Validate prepaid/postpaid billing, usage rating, invoice generation, and dispute workflows across multiple plan combinations.",
    sectorIds: ["tmt"],
    useCase: "Billing",
    complexity: "advanced",
    estimatedRuntime: "~9 min",
    tagline: "Accurate billing logic, validated across plan combinations",
    outcomes: [
      "Test cases for usage rating + invoice generation",
      "Negative scenarios for billing edge cases",
      "Predictive flag on tests likely to fail",
    ],
    agents: [
      {
        agentId: "deepspeci",
        config: { gateComplianceThreshold: 75 },
      },
      {
        agentId: "casegeni",
        config: {
          layers: ["API", "Database", "ETL Integration"],
          testTypes: ["Functional", "Regression"],
          maxTestCount: 70,
        },
      },
      {
        agentId: "predictive-intelligence",
        config: { mode: "flake-detection", confidenceThreshold: 0.7 },
      },
      {
        agentId: "test-optimization",
        config: { strategy: "risk-based", maxSuiteRuntimeMinutes: 30 },
      },
    ],
  },

  // ───────── Cross-sector ─────────
  {
    id: "tpl-xs-accessibility-sprint",
    slug: "accessibility-audit-sprint",
    name: "Accessibility Audit Sprint",
    description:
      "Run a focused WCAG 2.1 AA audit across a list of URLs with automated remediation guidance. Ideal for ADA compliance sprints.",
    sectorIds: [],
    useCase: "Accessibility",
    complexity: "basic",
    estimatedRuntime: "~4 min",
    tagline: "Ship accessible UIs in your next sprint",
    outcomes: [
      "WCAG 2.1 AA findings per page",
      "AI-generated remediation snippets",
      "Audit-ready HTML report",
    ],
    agents: [
      {
        agentId: "accessibility-intelligence",
        config: { wcagLevel: "AA", crawlDepth: 2 },
      },
    ],
  },

  // ── Generation-focused ──────────────────────────────────────────────
  {
    id: "tpl-xs-testcases-from-requirements",
    slug: "testcases-from-requirements",
    name: "Test Case Generation from Requirements",
    description:
      "Drop a BRD, technical spec, or user story doc and get a structured, traceable test suite ready for review.",
    sectorIds: [],
    useCase: "Test Case Generation",
    complexity: "basic",
    estimatedRuntime: "~5 min",
    tagline: "Requirements in, execution-ready test suite out",
    outcomes: [
      "Refined user stories with quality gates applied",
      "Structured test cases across UI / API / DB layers",
      "Traceability matrix from requirement to test",
    ],
    agents: [
      {
        agentId: "deepspeci",
        config: { gateComplianceThreshold: 75 },
      },
      {
        agentId: "casegeni",
        config: {
          layers: ["UI", "API"],
          testTypes: ["Functional", "Smoke", "Regression"],
          maxTestCount: 50,
        },
      },
    ],
  },
  {
    id: "tpl-xs-automation-script-pack",
    slug: "automation-script-pack",
    name: "Test Automation Script Pack",
    description:
      "End-to-end flow: requirements → structured test cases → automated scripts in your framework of choice.",
    sectorIds: [],
    useCase: "Automation Generation",
    complexity: "intermediate",
    estimatedRuntime: "~9 min",
    tagline: "From spec to runnable Playwright suite",
    outcomes: [
      "Refined stories with acceptance criteria",
      "Test cases prioritised by risk",
      "Playwright/TypeScript test scripts ready for CI",
    ],
    agents: [
      {
        agentId: "deepspeci",
        config: { gateComplianceThreshold: 75 },
      },
      {
        agentId: "casegeni",
        config: {
          layers: ["UI", "API"],
          testTypes: ["Functional", "Smoke", "Regression"],
          maxTestCount: 60,
        },
      },
      {
        agentId: "auto-playpilot",
        config: { framework: "playwright", language: "typescript", mode: "test-script" },
      },
    ],
  },
  {
    id: "tpl-xs-manual-to-automation",
    slug: "convert-manual-to-automation",
    name: "Convert Manual Tests to Automation",
    description:
      "Paste your existing manual test steps and get a generated automation project in your chosen framework.",
    sectorIds: [],
    useCase: "Code Conversion",
    complexity: "basic",
    estimatedRuntime: "~3 min",
    tagline: "Lift your manual suite into automation",
    outcomes: [
      "Manual steps converted to automation scripts",
      "Page object model scaffolded",
      "Locator extraction with stability hints",
    ],
    agents: [
      {
        agentId: "auto-playpilot",
        config: { framework: "playwright", language: "typescript", mode: "code-conversion" },
      },
    ],
  },
  {
    id: "tpl-xs-framework-bootstrap",
    slug: "framework-bootstrap",
    name: "Framework Bootstrap",
    description:
      "Spin up a fresh test automation framework scaffold for your chosen language and tool. Zero to running in minutes.",
    sectorIds: [],
    useCase: "Framework Setup",
    complexity: "basic",
    estimatedRuntime: "~2 min",
    tagline: "New project? Skip the boilerplate",
    outcomes: [
      "Opinionated framework scaffold (folders, config, CI)",
      "Page object pattern preconfigured",
      "Sample tests + README to onboard the team",
    ],
    agents: [
      {
        agentId: "auto-playpilot",
        config: { framework: "playwright", language: "typescript", mode: "framework" },
      },
    ],
  },
  {
    id: "tpl-xs-data-driven-automation",
    slug: "data-driven-automation",
    name: "Data-Driven Test Automation",
    description:
      "Full pipeline: refine requirements, generate test cases, synthesise realistic test data, then produce automation scripts — all in one flow.",
    sectorIds: [],
    useCase: "Data-Driven Automation",
    complexity: "intermediate",
    estimatedRuntime: "~10 min",
    tagline: "Requirements to data-driven scripts in a single pipeline",
    outcomes: [
      "Refined user stories with acceptance criteria",
      "Structured test cases across UI & API layers",
      "Synthetic test data (JSON/CSV) with compliance packs",
      "Playwright/TypeScript automation scripts ready for CI",
    ],
    agents: [
      {
        agentId: "deepspeci",
        config: { gateComplianceThreshold: 75, maxRefinementAttempts: 2 },
      },
      {
        agentId: "casegeni",
        config: {
          layers: ["UI", "API"],
          testTypes: ["Functional", "Smoke", "Regression"],
          maxTestCount: 50,
        },
      },
      {
        agentId: "datageni",
        config: {
          rowsPerEntity: 30,
          outputFormats: ["json", "csv"],
          compliancePacks: [],
        },
      },
      {
        agentId: "auto-playpilot",
        config: { framework: "playwright", language: "typescript", mode: "test-script" },
      },
    ],
  },

  // ── Quality gate / hardening ───────────────────────────────────────
  {
    id: "tpl-xs-requirement-quality-gate",
    slug: "requirement-quality-gate",
    name: "Requirement Quality Gate",
    description:
      "Run ambiguity, conflict, testability, 6Cs, MoSCoW, and risk gates across your stories before sprint planning.",
    sectorIds: [],
    useCase: "Requirement Hardening",
    complexity: "basic",
    estimatedRuntime: "~4 min",
    tagline: "Catch bad requirements before they ship",
    outcomes: [
      "Ambiguity, conflict, and testability scores per story",
      "Quality gate compliance summary (6Cs, MoSCoW, risk)",
      "Refined stories ready for grooming",
    ],
    agents: [
      {
        agentId: "deepspeci",
        config: { gateComplianceThreshold: 80, maxRefinementAttempts: 2 },
      },
    ],
  },
  {
    id: "tpl-xs-smoke-sanity-suite",
    slug: "smoke-sanity-suite",
    name: "Smoke + Sanity Suite",
    description:
      "Generate a focused smoke + sanity test suite for release-readiness checks. Lean coverage, fast execution.",
    sectorIds: [],
    useCase: "Release Readiness",
    complexity: "basic",
    estimatedRuntime: "~4 min",
    tagline: "The minimum viable suite for every release",
    outcomes: [
      "Smoke tests for critical paths",
      "Sanity tests for build verification",
      "Suite optimised for sub-15-minute runs",
    ],
    agents: [
      {
        agentId: "deepspeci",
        config: { gateComplianceThreshold: 70 },
      },
      {
        agentId: "casegeni",
        config: {
          layers: ["UI", "API"],
          testTypes: ["Smoke", "Sanity"],
          maxTestCount: 25,
        },
      },
    ],
  },
  {
    id: "tpl-xs-regression-refresh",
    slug: "regression-suite-refresh",
    name: "Regression Suite Refresh",
    description:
      "Regenerate, dedupe, and re-prioritise an aging regression suite. Keep coverage, drop bloat.",
    sectorIds: [],
    useCase: "Suite Maintenance",
    complexity: "intermediate",
    estimatedRuntime: "~6 min",
    tagline: "Refresh stale regression suites",
    outcomes: [
      "Regenerated regression test cases",
      "Redundant tests flagged and removed",
      "Re-prioritised by business impact",
    ],
    agents: [
      {
        agentId: "casegeni",
        config: {
          layers: ["UI", "API", "Database"],
          testTypes: ["Regression"],
          maxTestCount: 80,
        },
      },
      {
        agentId: "test-optimization",
        config: { strategy: "risk-based", maxSuiteRuntimeMinutes: 30 },
      },
    ],
  },

  // ── Diagnostics / post-execution ───────────────────────────────────
  {
    id: "tpl-xs-failure-triage-pack",
    slug: "failure-triage-pack",
    name: "Failure Triage Pack",
    description:
      "Already have execution logs? Get root-cause analysis on failed tests plus flake prediction in parallel.",
    sectorIds: [],
    useCase: "Post-Execution Triage",
    complexity: "intermediate",
    estimatedRuntime: "~5 min",
    tagline: "Triage failures, predict flakes",
    outcomes: [
      "Root-cause analysis for failed tests",
      "Flake-likelihood scores for unstable tests",
      "Suggested fixes per defect cluster",
    ],
    agents: [
      {
        agentId: "defect-intelligence",
        config: { rootCauseDepth: "standard", clusterFailures: true },
      },
      {
        agentId: "predictive-intelligence",
        config: { mode: "flake-detection", confidenceThreshold: 0.7 },
      },
    ],
  },
  {
    id: "tpl-xs-suite-health-check",
    slug: "test-suite-health-check",
    name: "Test Suite Health Check",
    description:
      "Audit an existing test suite for redundancy, flakiness, and coverage gaps. Get an action plan.",
    sectorIds: [],
    useCase: "Suite Audit",
    complexity: "basic",
    estimatedRuntime: "~5 min",
    tagline: "Diagnose your test suite in minutes",
    outcomes: [
      "Redundancy + duplicate-test report",
      "Flake-risk ranking",
      "Prioritised optimisation backlog",
    ],
    agents: [
      {
        agentId: "test-optimization",
        config: { strategy: "risk-based", maxSuiteRuntimeMinutes: 30 },
      },
      {
        agentId: "predictive-intelligence",
        config: { mode: "flake-detection", confidenceThreshold: 0.7 },
      },
    ],
  },
  {
    id: "tpl-xs-knowledge-graph-from-docs",
    slug: "knowledge-graph-from-docs",
    name: "Knowledge Graph from Docs",
    description:
      "Bootstrap a queryable knowledge graph from product, architecture, or API documentation.",
    sectorIds: [],
    useCase: "Knowledge Extraction",
    complexity: "basic",
    estimatedRuntime: "~3 min",
    tagline: "Turn docs into structured knowledge",
    outcomes: [
      "Entity + relationship graph from your docs",
      "Searchable structured knowledge",
      "Graph export for downstream RAG",
    ],
    agents: [
      {
        agentId: "knowledge-graph",
        config: { extractionDepth: "standard", includeEntities: true, includeRelations: true },
      },
    ],
  },

  // ── Specialised one-shots ──────────────────────────────────────────
  {
    id: "tpl-xs-security-pentest-lite",
    slug: "security-pentest-lite",
    name: "Security Pen-Test Lite",
    description:
      "Quick vulnerability scan against a feature spec or codebase pointer. OWASP-aligned findings.",
    sectorIds: [],
    useCase: "Security Scan",
    complexity: "basic",
    estimatedRuntime: "~4 min",
    tagline: "Catch the easy security wins early",
    outcomes: [
      "OWASP Top-10 aligned findings",
      "Risk-scored remediation backlog",
      "Strategy notes for harder fixes",
    ],
    agents: [
      {
        agentId: "secure-xi",
        config: { profile: "owasp", depth: "standard" },
      },
    ],
  },
  {
    id: "tpl-xs-perf-baseline-greenfield",
    slug: "perf-baseline-greenfield",
    name: "Performance Baseline (Greenfield)",
    description:
      "Design a workload model and load-test scripts from a spec or PRD. No existing tests required.",
    sectorIds: [],
    useCase: "Performance Design",
    complexity: "intermediate",
    estimatedRuntime: "~7 min",
    tagline: "From PRD to load-test plan",
    outcomes: [
      "Workload model with user-flow distribution",
      "Performance test scripts (JMeter / k6)",
      "Test strategy with explainability notes",
    ],
    agents: [
      {
        agentId: "perf-xi",
        config: { mode: "greenfield" },
      },
    ],
  },
  {
    id: "tpl-xs-perf-brownfield-audit",
    slug: "perf-brownfield-audit",
    name: "Performance Brownfield Audit",
    description:
      "Analyse existing JMeter / k6 scripts for coverage gaps, anti-patterns, and parameterisation issues.",
    sectorIds: [],
    useCase: "Performance Audit",
    complexity: "intermediate",
    estimatedRuntime: "~6 min",
    tagline: "Audit your existing perf scripts",
    outcomes: [
      "Workload coverage gap report",
      "Anti-pattern + parameterisation findings",
      "Prioritised script-improvement backlog",
    ],
    agents: [
      {
        agentId: "perf-xi",
        config: { mode: "brownfield" },
      },
    ],
  },
  {
    id: "tpl-xs-game-balance-progression",
    slug: "game-balance-progression",
    name: "Game Balance & Progression Test",
    description:
      "Validate gamified flows — player journeys, progression, rewards, and balance. Useful for loyalty, edu, and rewards features.",
    sectorIds: ["tmt"],
    useCase: "Gamification QA",
    complexity: "intermediate",
    estimatedRuntime: "~6 min",
    tagline: "Test the fun, not just the function",
    outcomes: [
      "Player-journey coverage map",
      "Progression and reward-balance findings",
      "Edge-case scenarios for gamified flows",
    ],
    agents: [
      {
        agentId: "game-xi",
        config: { coverageMode: "player-journey", includeRewardBalance: true },
      },
    ],
  },

  // ── Full lifecycle ─────────────────────────────────────────────────
  {
    id: "tpl-xs-end-to-end-qa",
    slug: "end-to-end-qa-pipeline",
    name: "End-to-End QA Pipeline",
    description:
      "Everything-on template for new projects: requirements → test cases → automation → defect & optimisation analysis.",
    sectorIds: [],
    useCase: "Full Lifecycle",
    complexity: "advanced",
    estimatedRuntime: "~15 min",
    tagline: "The complete QA pipeline, one click",
    outcomes: [
      "Refined requirements with quality gates",
      "Prioritised test cases + automation scripts",
      "Post-execution defect triage",
    ],
    agents: [
      {
        agentId: "deepspeci",
        config: { gateComplianceThreshold: 75 },
      },
      {
        agentId: "casegeni",
        config: {
          layers: ["UI", "API", "Database"],
          testTypes: ["Functional", "Smoke", "Regression"],
          maxTestCount: 70,
        },
      },
      {
        agentId: "datageni",
        config: {
          rowsPerEntity: 50,
          outputFormats: ["json", "csv"],
          compliancePacks: ["pii"],
        },
      },
      {
        agentId: "auto-playpilot",
        config: { framework: "playwright", language: "typescript", mode: "test-script" },
      },
      {
        agentId: "auto-playpilot:execution",
        config: { framework: "playwright", language: "typescript" },
      },
      {
        agentId: "defect-intelligence",
        config: { rootCauseDepth: "standard", clusterFailures: true },
      },
    ],
  },
  {
    id: "tpl-xs-spec-to-ship-bundle",
    slug: "spec-to-ship-bundle",
    name: "Spec → Ship Bundle",
    description:
      "Compliance-friendly default: requirements, test cases, automation, security, and accessibility gates in sequence.",
    sectorIds: [],
    useCase: "Compliance Lifecycle",
    complexity: "advanced",
    estimatedRuntime: "~14 min",
    tagline: "Ship with security & accessibility built in",
    outcomes: [
      "Refined requirements + test cases",
      "Automation scripts ready for CI",
      "Security findings + WCAG audit",
    ],
    agents: [
      {
        agentId: "deepspeci",
        config: { gateComplianceThreshold: 80 },
      },
      {
        agentId: "casegeni",
        config: {
          layers: ["UI", "API"],
          testTypes: ["Functional", "Smoke", "Regression", "Security", "Accessibility"],
          maxTestCount: 60,
        },
      },
      {
        agentId: "datageni",
        config: {
          rowsPerEntity: 50,
          outputFormats: ["json", "csv"],
          compliancePacks: ["pii", "gdpr"],
        },
      },
      {
        agentId: "auto-playpilot",
        config: { framework: "playwright", language: "typescript", mode: "test-script" },
      },
      {
        agentId: "secure-xi",
        config: { profile: "owasp", depth: "standard" },
      },
      {
        agentId: "accessibility-intelligence",
        config: { wcagLevel: "AA" },
      },
    ],
  },

  // ── Test data generation ───────────────────────────────────────────
  {
    id: "tpl-xs-compliance-safe-test-data",
    slug: "compliance-safe-test-data",
    name: "Compliance-Safe Test Data Bundle",
    description:
      "One-click synthetic test data generation tuned to your sector — PII masking baked in, with PCI for BFSI and HIPAA for HLS auto-applied. Produces JSON/CSV/Excel fixtures from refined requirements.",
    sectorIds: [],
    useCase: "Synthetic Test Data",
    complexity: "basic",
    estimatedRuntime: "~4 min",
    tagline: "Sector-aware fixtures without the data-leak risk",
    outcomes: [
      "Refined requirements + sector-typed test cases",
      "Synthetic dataset with leakage validation report",
      "Ready-to-load JSON/CSV/Excel fixtures",
    ],
    agents: [
      {
        agentId: "deepspeci",
        config: { gateComplianceThreshold: 75 },
      },
      {
        agentId: "casegeni",
        config: {
          layers: ["UI", "API", "Database"],
          testTypes: ["Functional", "Smoke", "Regression"],
          maxTestCount: 40,
        },
      },
      {
        agentId: "datageni",
        config: {
          rowsPerEntity: 100,
          outputFormats: ["json", "csv", "excel"],
          // PII pack always on. PCI/HIPAA auto-applied by backend
          // based on the active sector at run time.
          compliancePacks: ["pii"],
          useLLM: true,
        },
      },
    ],
  },

  // ───────── GUIDEWIRE (BFSI — Insurance) ─────────
  {
    id: "tpl-guidewire-user-stories",
    slug: "guidewire-user-stories",
    name: "Guidewire — User Story Refinement",
    description:
      "Refine insurance user stories with Guidewire knowledge base context. Generates INVEST-compliant stories enriched with Guidewire InsuranceSuite domain expertise.",
    sectorIds: ["bfsi"],
    useCase: "Guidewire Insurance",
    complexity: "basic",
    estimatedRuntime: "~4 min",
    tagline: "Guidewire-enriched user story refinement for insurance QA",
    requiredKBConnector: "Guidewire",
    outcomes: [
      "Refined user stories with Guidewire domain context",
      "INVEST compliance validation",
      "Quality gate scoring with insurance-specific criteria",
      "Acceptance criteria aligned with Guidewire UI/API patterns",
    ],
    agents: [
      {
        agentId: "deepspeci",
        config: {
          gateComplianceThreshold: 80,
          maxRefinementAttempts: 2,
          kb_enabled: true,
          kb_project_ids: ["global"],
          requiredKBConnector: "Guidewire",
        },
      },
    ],
    sampleRequirements: `# Guidewire ClaimCenter — FNOL (First Notice of Loss)

## Business Goal
Allow policyholders to file a First Notice of Loss (FNOL) claim through the Guidewire ClaimCenter web interface within 10 minutes, with automatic policy verification and coverage determination.

## In-Scope User Journeys
1. Customer or agent initiates a new claim selecting the loss type (Auto, Property, Workers' Comp).
2. System validates the policy number, effective dates, and coverage type against PolicyCenter.
3. Claimant provides loss details: date/time, location, description, and involved parties.
4. System auto-assigns adjuster based on loss type, severity, and jurisdiction rules.
5. System sends acknowledgment notification with claim number and next steps.

## Functional Requirements
- FR-1: FNOL must validate policy status is "In Force" before proceeding.
- FR-2: Duplicate claim detection based on policy + loss date + loss type within 72-hour window.
- FR-3: Auto-assign adjuster based on configurable assignment rules (round-robin, workload, expertise).
- FR-4: Support file attachments (photos, police reports) up to 25MB per file.
- FR-5: Generate ISO ClaimSearch report request upon FNOL completion.

## Non-Functional Requirements
- NFR-1: FNOL submission latency < 3 seconds end-to-end.
- NFR-2: Support 200 concurrent FNOL submissions.
- NFR-3: All claim data encrypted at rest (AES-256) and in transit (TLS 1.3).
`,
  },
  {
    id: "tpl-guidewire-test-case-generation",
    slug: "guidewire-test-case-generation",
    name: "Guidewire — Test Case Generation",
    description:
      "Generate structured, execution-ready test cases for Guidewire InsuranceSuite modules directly from user stories or acceptance criteria, enriched with Guidewire knowledge base context.",
    sectorIds: ["bfsi"],
    useCase: "Guidewire Insurance",
    complexity: "basic",
    estimatedRuntime: "~5 min",
    tagline: "Guidewire-aware test case generation from user stories",
    requiredKBConnector: "Guidewire",
    outcomes: [
      "Structured test cases for ClaimCenter, PolicyCenter, and BillingCenter",
      "Insurance-specific negative paths (policy lapse, coverage exclusion, fraud flags)",
      "UI, API, and integration layer coverage aligned with Guidewire patterns",
      "Full traceability from acceptance criteria to test steps",
    ],
    agents: [
      {
        agentId: "casegeni",
        config: {
          layers: ["UI", "API", "Integration"],
          testTypes: ["Functional", "Smoke", "Regression", "Negative"],
          maxTestCount: 50,
          executionMode: "online",
          kb_enabled: true,
          kb_project_ids: ["global"],
          requiredKBConnector: "Guidewire",
        },
      },
    ],
    sampleRequirements: `# Guidewire ClaimCenter — Claim Assignment & Adjuster Workflow

## Business Goal
Enable supervisors to assign claims to adjusters in Guidewire ClaimCenter based on loss type, workload, and jurisdiction rules, with full audit trail and SLA tracking.

## User Stories

### US-01: Auto-assign claim to adjuster
As a ClaimCenter supervisor,
I want the system to auto-assign a new FNOL claim to an adjuster based on loss type and workload,
So that claims are distributed fairly and within SLA targets.

AC1: System evaluates available adjusters with matching loss type expertise.
AC2: Assignment uses round-robin within the matching pool when workloads are equal.
AC3: Assignment is logged with timestamp, adjuster ID, and assignment rule applied.
AC4: Supervisor receives notification if no eligible adjuster is available.

### US-02: Manual reassignment by supervisor
As a ClaimCenter supervisor,
I want to manually reassign a claim from one adjuster to another,
So that I can balance workload or handle adjuster unavailability.

AC1: Supervisor can search for the target adjuster by name or ID.
AC2: Reassignment requires a mandatory reason code from a configurable list.
AC3: Previous adjuster receives notification of the reassignment.
AC4: Full reassignment history is visible on the claim activity log.

### US-03: Adjuster claim dashboard
As a ClaimCenter adjuster,
I want to view my assigned claims with SLA indicators,
So that I can prioritise work and avoid SLA breaches.

AC1: Dashboard shows claim number, loss type, date reported, and SLA due date.
AC2: Claims within 24 hours of SLA breach are highlighted in amber.
AC3: SLA-breached claims are highlighted in red with an escalation flag.
AC4: Adjuster can sort and filter by loss type, SLA status, and severity.
`,
  },
  {
    id: "tpl-guidewire-stories-to-testcases",
    slug: "guidewire-stories-to-testcases",
    name: "Guidewire — Stories to Test Cases",
    description:
      "End-to-end pipeline from user story refinement to test case generation, leveraging Guidewire knowledge base for insurance-specific coverage patterns.",
    sectorIds: ["bfsi"],
    useCase: "Guidewire Insurance",
    complexity: "intermediate",
    estimatedRuntime: "~8 min",
    tagline: "Guidewire-aware user stories with full test case coverage",
    requiredKBConnector: "Guidewire",
    outcomes: [
      "Refined stories with Guidewire ClaimCenter/PolicyCenter context",
      "Test cases covering UI, API, and integration layers",
      "Insurance-specific negative paths (policy lapse, coverage exclusion, etc.)",
      "Traceability from requirements to test cases",
    ],
    agents: [
      {
        agentId: "deepspeci",
        config: {
          gateComplianceThreshold: 80,
          maxRefinementAttempts: 2,
          kb_enabled: true,
          kb_project_ids: ["global"],
          requiredKBConnector: "Guidewire",
        },
      },
      {
        agentId: "casegeni",
        config: {
          layers: ["UI", "API", "Integration"],
          testTypes: ["Functional", "Smoke", "Regression", "Negative"],
          maxTestCount: 50,
          executionMode: "online",
          kb_enabled: true,
          kb_project_ids: ["global"],
          requiredKBConnector: "Guidewire",
        },
      },
    ],
    sampleRequirements: `# Guidewire PolicyCenter — Policy Renewal

## Business Goal
Automate the policy renewal workflow in Guidewire PolicyCenter, allowing underwriters to review, modify, and approve renewals with pre-populated premium calculations.

## In-Scope User Journeys
1. System triggers renewal job 60 days before policy expiration.
2. Underwriter reviews auto-generated renewal with updated premium based on claims history.
3. Underwriter applies mid-term endorsements or coverage changes.
4. System recalculates premium with rating engine and presents quote.
5. Policyholder receives renewal offer via email with accept/decline options.

## Functional Requirements
- FR-1: Renewal job must process 5000 policies per batch run.
- FR-2: Premium calculation must incorporate loss ratio from ClaimCenter.
- FR-3: Underwriter can override automated premium within ±15% authority limit.
- FR-4: Declined renewals must trigger non-renewal notice per state regulations.
- FR-5: Renewal history must be maintained for 7 years for audit compliance.
`,
  },
  {
    id: "tpl-guidewire-full-automation",
    slug: "guidewire-full-automation",
    name: "Guidewire — Stories to Automation",
    description:
      "Complete pipeline from Guidewire-enriched user stories through test cases to Playwright automation scripts, designed for InsuranceSuite UI testing.",
    sectorIds: ["bfsi"],
    useCase: "Guidewire Insurance",
    complexity: "advanced",
    estimatedRuntime: "~14 min",
    tagline: "Guidewire requirements to executable Playwright tests",
    requiredKBConnector: "Guidewire",
    outcomes: [
      "Refined stories with Guidewire domain context",
      "Comprehensive test cases for ClaimCenter/PolicyCenter/BillingCenter",
      "Playwright automation scripts targeting Guidewire UI components",
      "Ready-to-run test suite with page objects and fixtures",
    ],
    agents: [
      {
        agentId: "deepspeci",
        config: {
          gateComplianceThreshold: 80,
          maxRefinementAttempts: 2,
          kb_enabled: true,
          kb_project_ids: ["global"],
          requiredKBConnector: "Guidewire",
        },
      },
      {
        agentId: "casegeni",
        config: {
          layers: ["UI", "API", "Integration"],
          testTypes: ["Functional", "Smoke", "Regression"],
          maxTestCount: 50,
          executionMode: "online",
          kb_enabled: true,
          kb_project_ids: ["global"],
          requiredKBConnector: "Guidewire",
        },
      },
      {
        agentId: "auto-playpilot",
        config: {
          framework: "playwright",
          language: "typescript",
          mode: "test-script",
          kb_enabled: true,
          kb_project_ids: ["global"],
          requiredKBConnector: "Guidewire",
        },
      },
    ],
    sampleRequirements: `# Guidewire BillingCenter — Payment Processing

## Business Goal
Process premium payments through Guidewire BillingCenter supporting multiple payment methods (ACH, credit card, check) with automated reconciliation and delinquency management.

## In-Scope User Journeys
1. Policyholder makes a one-time payment via the self-service portal.
2. System processes payment through configured payment gateway.
3. BillingCenter updates account balance and payment history.
4. System generates receipt and sends confirmation notification.
5. Failed payments trigger retry logic and delinquency workflow.

## Functional Requirements
- FR-1: Support ACH, credit card (Visa/MC/Amex), and check payments.
- FR-2: Payment posting must occur within 2 business days for ACH.
- FR-3: Automatic retry for failed payments (max 3 attempts over 7 days).
- FR-4: Delinquency notice generation after grace period expiry (state-specific).
- FR-5: Commission disbursement to agents based on payment allocation rules.
`,
  },
  {
    id: "tpl-guidewire-security",
    slug: "guidewire-security-assessment",
    name: "Guidewire — Security Assessment",
    description:
      "Security-focused pipeline for Guidewire applications. Refines insurance stories, generates security test cases, then runs Secure-Xi against the deployed Guidewire environment.",
    sectorIds: ["bfsi"],
    useCase: "Guidewire Insurance Security",
    complexity: "intermediate",
    estimatedRuntime: "~9 min",
    tagline: "Security hardening for Guidewire InsuranceSuite deployments",
    requiredKBConnector: "Guidewire",
    outcomes: [
      "Security-focused user stories for insurance workflows",
      "OWASP-aligned security test cases for Guidewire APIs",
      "Secure-Xi vulnerability findings against InsuranceSuite endpoints",
      "PII/PCI compliance validation for policyholder data handling",
    ],
    agents: [
      {
        agentId: "deepspeci",
        config: {
          gateComplianceThreshold: 80,
          maxRefinementAttempts: 2,
          kb_enabled: true,
          kb_project_ids: ["global"],
          requiredKBConnector: "Guidewire",
        },
      },
      {
        agentId: "casegeni",
        config: {
          layers: ["API", "UI"],
          testTypes: ["Security", "Negative", "Boundary"],
          maxTestCount: 40,
          kb_enabled: true,
          kb_project_ids: ["global"],
          requiredKBConnector: "Guidewire",
        },
      },
      {
        agentId: "secure-xi",
        config: { profile: "owasp", depth: "deep", kb_enabled: true, kb_project_ids: ["global"], requiredKBConnector: "Guidewire" },
      },
    ],
  },
  {
    id: "tpl-guidewire-performance",
    slug: "guidewire-performance-benchmark",
    name: "Guidewire — Performance Benchmark",
    description:
      "Performance-focused pipeline for Guidewire Cloud deployments. Refines stories with performance criteria, generates performance test scenarios, and runs Perf-Xi benchmarking.",
    sectorIds: ["bfsi"],
    useCase: "Guidewire Insurance Performance",
    complexity: "intermediate",
    estimatedRuntime: "~10 min",
    tagline: "Performance validation for Guidewire Cloud workloads",
    requiredKBConnector: "Guidewire",
    outcomes: [
      "User stories with performance acceptance criteria",
      "Performance-oriented test cases for batch jobs and UI flows",
      "Perf-Xi load benchmarks for Guidewire Cloud endpoints",
      "Latency and throughput analysis for claim/policy operations",
    ],
    agents: [
      {
        agentId: "deepspeci",
        config: {
          gateComplianceThreshold: 75,
          maxRefinementAttempts: 2,
          kb_enabled: true,
          kb_project_ids: ["global"],
          requiredKBConnector: "Guidewire",
        },
      },
      {
        agentId: "casegeni",
        config: {
          layers: ["API", "Database"],
          testTypes: ["Performance", "Load", "Stress"],
          maxTestCount: 30,
          kb_enabled: true,
          kb_project_ids: ["global"],
          requiredKBConnector: "Guidewire",
        },
      },
      {
        agentId: "perf-xi",
        config: { mode: "greenfield", kb_enabled: true, kb_project_ids: ["global"], requiredKBConnector: "Guidewire" },
      },
    ],
  },
  {
    id: "tpl-guidewire-contactmanager",
    slug: "guidewire-contactmanager-qa",
    name: "Guidewire — ContactManager QA",
    description:
      "Stories-to-test-cases pipeline for Guidewire ContactManager. Covers contact creation, deduplication, role assignment, address validation, and cross-product linking to PC/CC/BC.",
    sectorIds: ["bfsi"],
    useCase: "Guidewire Insurance",
    complexity: "intermediate",
    estimatedRuntime: "~7 min",
    tagline: "Guidewire ContactManager coverage with dedup and role rules",
    requiredKBConnector: "Guidewire",
    outcomes: [
      "Refined stories for ContactManager workflows",
      "Test cases for dedup, role assignment, and address standardisation",
      "Cross-product linkage validation (CC/PC/BC)",
      "Negative paths for duplicate detection and invalid contact data",
    ],
    agents: [
      {
        agentId: "deepspeci",
        config: {
          gateComplianceThreshold: 80,
          maxRefinementAttempts: 2,
          kb_enabled: true,
          kb_project_ids: ["global"],
          requiredKBConnector: "Guidewire",
        },
      },
      {
        agentId: "casegeni",
        config: {
          layers: ["UI", "API", "Integration"],
          testTypes: ["Functional", "Negative", "Regression"],
          maxTestCount: 40,
          executionMode: "online",
          kb_enabled: true,
          kb_project_ids: ["global"],
          requiredKBConnector: "Guidewire",
        },
      },
    ],
    sampleRequirements: `# Guidewire ContactManager — Contact Lifecycle

## Business Goal
Maintain a single source of truth for all parties (insureds, claimants, vendors, providers) referenced across ClaimCenter, PolicyCenter, and BillingCenter, with strong deduplication and role governance.

## In-Scope User Journeys
1. CSR creates a new Person contact from a quote flow in PolicyCenter.
2. ContactManager runs dedup match against existing records (name + DOB + address).
3. User merges a duplicate Company contact pair and reassigns child roles.
4. System auto-syncs an address change from a Person contact to all linked PC policies and CC claims.
5. Vendor (e.g., body shop) is onboarded with W-9 and 1099 tax classification.

## Functional Requirements
- FR-1: Dedup match must score on name (Soundex), DOB, and primary address; threshold configurable.
- FR-2: Merge operation must preserve audit history of both source contacts for 7 years.
- FR-3: Address changes must propagate to linked PC accounts within 5 minutes via messaging.
- FR-4: Role-based access — only Underwriting Lead can edit a Producer contact's commission structure.
- FR-5: Vendor 1099 classification must be validated against IRS TIN matching service.

## Non-Functional Requirements
- NFR-1: Dedup search latency < 500ms for indexes up to 50M contacts.
- NFR-2: Merge throughput ≥ 100 contacts/minute on enterprise hardware.
- NFR-3: All PII fields encrypted at rest; access logged for SOX audit trail.
`,
  },
  {
    id: "tpl-guidewire-reinsurance",
    slug: "guidewire-reinsurance-qa",
    name: "Guidewire — Reinsurance Management QA",
    description:
      "Stories-to-test-cases pipeline for Guidewire Reinsurance Management. Covers treaty and facultative reinsurance, ceded premium calculation, and recoverables tracking against ClaimCenter losses.",
    sectorIds: ["bfsi"],
    useCase: "Guidewire Insurance",
    complexity: "advanced",
    estimatedRuntime: "~9 min",
    tagline: "Treaty + facultative reinsurance coverage with ceded premium validation",
    requiredKBConnector: "Guidewire",
    outcomes: [
      "Refined stories for treaty and facultative workflows",
      "Test cases for cession calculation, recoverables, and reporting",
      "Boundary tests for layered/quota-share treaty maths",
      "Integration coverage with PolicyCenter (cession) and ClaimCenter (recoverable)",
    ],
    agents: [
      {
        agentId: "deepspeci",
        config: {
          gateComplianceThreshold: 85,
          maxRefinementAttempts: 2,
          kb_enabled: true,
          kb_project_ids: ["global"],
          requiredKBConnector: "Guidewire",
        },
      },
      {
        agentId: "casegeni",
        config: {
          layers: ["API", "Database", "Integration"],
          testTypes: ["Functional", "Boundary", "Regression"],
          maxTestCount: 45,
          executionMode: "online",
          kb_enabled: true,
          kb_project_ids: ["global"],
          requiredKBConnector: "Guidewire",
        },
      },
    ],
    sampleRequirements: `# Guidewire Reinsurance Management — Treaty Cession & Recoverable

## Business Goal
Automate treaty and facultative reinsurance cession at policy bind, then auto-calculate and track recoverables against ClaimCenter losses for accurate ceded balance reporting.

## In-Scope User Journeys
1. Underwriter binds a commercial property policy in PolicyCenter; system auto-cedes to applicable quota-share and excess-of-loss treaties.
2. Reinsurance analyst manually places a facultative cession for a high-value risk above treaty capacity.
3. ClaimCenter posts a loss reserve change; system computes and updates recoverable per treaty layer.
4. Quarterly cession statement is generated for each reinsurer with premiums, losses, and commissions.
5. Analyst settles a recoverable with the reinsurer and posts cash receipt against the treaty.

## Functional Requirements
- FR-1: Treaty engine must support quota-share, surplus, excess-of-loss, and stop-loss structures with layered limits.
- FR-2: Ceded premium calculation must net of ceding commission, brokerage, and override commission.
- FR-3: Recoverable calculation must apply per-event retentions and aggregate limits across multiple claims.
- FR-4: Multi-currency cession with FX rate snapshot at cession date; revaluation per reporting period.
- FR-5: Cession statement generation must reconcile to GL ceded premium and ceded loss accounts to the cent.

## Non-Functional Requirements
- NFR-1: Treaty bind-time cession latency < 2 seconds at the 95th percentile.
- NFR-2: Quarterly batch must process 500K policies and 100K claims within a 4-hour window.
- NFR-3: All cession calculations must be deterministic and reproducible for SOX/Solvency II audit.
`,
  },
];

/** Filter templates by sector — cross-sector templates (empty sectorIds) are always included. */
export function getTemplatesForSector(sectorId: SectorId | null): PipelineTemplate[] {
  if (!sectorId) return PIPELINE_TEMPLATES;
  return PIPELINE_TEMPLATES.filter(
    (t) => t.sectorIds.length === 0 || t.sectorIds.includes(sectorId),
  );
}

export function getTemplateById(id: string): PipelineTemplate | undefined {
  return PIPELINE_TEMPLATES.find((t) => t.id === id);
}
