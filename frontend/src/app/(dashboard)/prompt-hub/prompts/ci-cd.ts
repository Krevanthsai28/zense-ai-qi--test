import { Prompt } from "./types";

export const CI_CD_PROMPTS: Prompt[] = [
  {
    id: "cicd-pipeline-config",
    title: "Test Automation CI/CD Pipeline",
    description: "Generate a CI/CD pipeline configuration for running test automation with quality gates.",
    category: "ci-cd",
    tags: ["ci-cd", "pipeline", "github-actions", "quality-gates"],
    difficulty: "intermediate",
    variables: [
      { key: "CI_PLATFORM", label: "CI Platform", type: "select", options: ["GitHub Actions", "Azure DevOps", "Jenkins (Declarative)", "GitLab CI"], default: "GitHub Actions" },
      { key: "TEST_FRAMEWORK", label: "Test Framework", type: "select", options: ["Playwright (TypeScript)", "Playwright (Java)", "Selenium + TestNG", "Cypress", "Pytest"], default: "Playwright (TypeScript)" },
      { key: "INCLUDES", label: "Include Features", type: "select", options: ["Basic (run tests + report)", "With Parallelization", "Full (parallel + sharding + Slack notify + quality gate)", "With Docker + matrix"], default: "Full (parallel + sharding + Slack notify + quality gate)" },
    ],
    template: `Generate a {{CI_PLATFORM}} pipeline configuration for {{TEST_FRAMEWORK}} automation.

Features: {{INCLUDES}}

Include:

## 1. Pipeline Configuration File
Complete, production-ready YAML/Groovy config with:
- Trigger conditions (PR, push, schedule)
- Environment setup (Node/Java/Python, browsers)
- Caching strategy (dependencies, Playwright browsers)
- Test execution with proper flags
- Artifact collection (reports, traces, screenshots)

## 2. Quality Gates
- Minimum pass rate threshold (e.g., 95%)
- Block merge if tests fail
- Flaky test detection and quarantine

## 3. Reporting
- HTML report generation and artifact upload
- Test result summary in PR comment
- Slack/Teams notification on failure

## 4. Optimization
- Sharding/parallelization configuration
- Only run affected tests on PR (if possible)
- Retry logic for flaky tests

## 5. Environment Management
- Secrets/variables for test environments
- Multi-environment support (dev, staging, prod)

Provide the COMPLETE config file ready to commit.`,
  },
];
