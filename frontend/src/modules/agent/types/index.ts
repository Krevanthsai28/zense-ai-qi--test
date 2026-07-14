export type Persona =
  | "product-owner"
  | "business-analyst"
  | "test-analyst"
  | "automation-engineer"
  | "security-engineer"
  | "performance-engineer";

export interface PersonaOption {
  id: Persona | "all";
  label: string;
}

export const PERSONA_OPTIONS: PersonaOption[] = [
  { id: "all", label: "All" },
  { id: "product-owner", label: "Product Owner" },
  { id: "business-analyst", label: "Business Analyst" },
  { id: "test-analyst", label: "Test Analyst" },
  { id: "automation-engineer", label: "Automation Engineer" },
  { id: "security-engineer", label: "Security Engineer" },
  { id: "performance-engineer", label: "Performance Engineer" },
];

export interface Agent {
  id: string;
  name: string;
  description: string;
  personas: Persona[];
}

export const agents: Agent[] = [
  {
    id: "deepspeci",
    name: "DeepSpeci",
    description:
      "Enhances and clarifies requirements with advanced AI-driven gap, ambiguity, and inconsistency detection",
    personas: ["product-owner", "business-analyst"],
  },
  {
    id: "casegeni",
    name: "CaseGeni",
    description:
      "Transforms refined requirements into clean, structured, and execution-ready test cases instantly",
    personas: ["business-analyst", "test-analyst"],
  },
  {
    id: "test-reviewer",
    name: "Test Reviewer",
    description:
      "Policy-aware QA gate that validates a generated test suite against built-in policy packs (REST API, BFSI, HIPAA) and surfaces coverage gaps before automation.",
    personas: ["test-analyst", "automation-engineer"],
  },
  {
    id: "auto-playpilot",
    name: "Auto-PlayPilot",
    description:
      "Accelerates test automation across multiple frameworks with guided script creation and intelligent stabilization",
    personas: ["automation-engineer", "test-analyst"],
  },
  {
    id: "datageni",
    name: "DataGeni",
    description:
      "Creates smart, context-aware test data tailored to every scenario and validation need",
    personas: ["test-analyst", "automation-engineer"],
  },
  {
    id: "payments-rail",
    name: "Payments Rail QE",
    description:
      "Rail-aware test scenario generation for ACH, FedNow, SWIFT, EFT/RTC, and ISO 20022 with built-in compliance packs (SARB, FinSurv, OFAC, Reg E)",
    personas: ["business-analyst", "test-analyst"],
  },
  {
    id: "defect-intelligence",
    name: "Defect Intelligence",
    description:
      "Analyses test execution reports to identify root causes, cluster failures, and provide actionable remediation strategies",
    personas: ["test-analyst", "automation-engineer"],
  },
  {
    id: "predictive-intelligence",
    name: "Predictive Intelligence",
    description:
      "Predicts test case pass/fail outcomes before execution using requirement–test–code semantic alignment",
    personas: ["test-analyst", "automation-engineer"],
  },
  {
    id: "test-optimization",
    name: "Test Optimization",
    description:
      "Detects redundancy, merges duplicates, and optimises coverage across existing test suites",
    personas: ["test-analyst", "automation-engineer"],
  },
  {
    id: "knowledge-graph",
    name: "Knowledge Graph",
    description:
      "Transforms Confluence and design docs into structured concept maps, flow diagrams, and knowledge gap analysis",
    personas: ["product-owner", "business-analyst"],
  },
  {
    id: "perf-xi",
    name: "Perf-Xi",
    description:
      "Uncovers performance bottlenecks through smart workload design, intelligent test orchestration, and deep execution analysis",
    personas: ["performance-engineer"],
  },
  {
    id: "secure-xi",
    name: "Secure-Xi",
    description:
      "Uncovers security vulnerabilities through smart attack modeling, intelligent test execution, and deep threat analysis",
    personas: ["security-engineer"],
  },
  {
    id: "accessibility-intelligence",
    name: "Accessibility Intelligence",
    description:
      "Automated WCAG compliance auditing with axe-core, multi-page crawling, and actionable remediation insights",
    personas: ["business-analyst", "test-analyst"],
  },
  {
    id: "game-xi",
    name: "Game-Xi",
    description:
      "Validates game accessibility against Xbox Accessibility Guidelines (XAG), Game Accessibility Guidelines (GAG), and IARC/ESA metadata standards",
    personas: ["test-analyst", "business-analyst"],
  },
  {
    id: "visual-detector",
    name: "Visual Xi",
    description:
      "Compares Figma designs against live websites with AI-powered visual analysis, design compliance scoring, and CSS fix suggestions",
    personas: ["test-analyst", "automation-engineer", "business-analyst"],
  },
  {
    id: "pdf-validator",
    name: "DocuProof",
    description:
      "Validates and compares PDF documents with AI-powered content diff, smart exclusion rules for dynamic data, table structure analysis, and side-by-side visual reports",
    personas: ["test-analyst", "business-analyst", "automation-engineer"],
  },
  {
    id: "impact-analyzer",
    name: "Impact Analyzer",
    description:
      "Analyzes change request impact on existing test cases using Knowledge Graph relations — identifies impacted tests by priority, surfaces coverage gaps, and generates new tests automatically",
    personas: ["test-analyst", "business-analyst", "product-owner"],
  },
];
