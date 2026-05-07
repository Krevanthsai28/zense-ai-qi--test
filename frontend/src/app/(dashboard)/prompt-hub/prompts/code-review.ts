import { Prompt } from "./types";

export const CODE_REVIEW_PROMPTS: Prompt[] = [
  {
    id: "cr-automation-review",
    title: "Test Automation Code Review",
    description: "Review test automation code for best practices, maintainability, flakiness risks, and design pattern adherence.",
    category: "code-review",
    tags: ["code-review", "best-practices", "automation", "quality"],
    difficulty: "intermediate",
    variables: [
      { key: "FRAMEWORK", label: "Framework", type: "select", options: ["Playwright (TypeScript)", "Playwright (Java)", "Selenium (Java)", "Selenium (Python)", "Cypress", "Appium"], default: "Playwright (TypeScript)" },
      { key: "PATTERN", label: "Design Pattern", type: "select", options: ["Page Object Model", "Screenplay", "Keyword-Driven", "No specific pattern"], default: "Page Object Model" },
      { key: "FOCUS", label: "Review Focus", type: "select", options: ["General Best Practices", "Flakiness Prevention", "Performance Optimization", "Maintainability & Readability", "CI/CD Readiness"], default: "General Best Practices" },
    ],
    template: `You are a Senior QA Automation Architect reviewing {{FRAMEWORK}} test code that uses the {{PATTERN}} pattern.

Focus area: {{FOCUS}}

Review the code I provide and evaluate against these criteria:

## 1. Design & Architecture
- Does it follow {{PATTERN}} correctly?
- Separation of concerns (test logic vs page logic vs data)
- Reusability of components
- Single Responsibility Principle adherence

## 2. Reliability & Flakiness
- Hard-coded waits vs auto-wait/explicit waits
- Locator stability (fragile XPaths, dynamic IDs)
- Test isolation (shared state, order dependency)
- Race conditions and timing issues
- Proper cleanup/teardown

## 3. Maintainability
- Naming conventions (descriptive, consistent)
- DRY violations (copy-paste code)
- Magic numbers/strings (should be constants)
- Comment quality (too many vs too few)
- Test data management approach

## 4. Performance
- Unnecessary browser actions
- Inefficient selectors
- Missing parallel execution readiness
- Resource cleanup (browser contexts, pages)

## 5. CI/CD Readiness
- Environment-agnostic configuration
- Proper exit codes and reporting
- Retry/flaky test handling
- Artifact generation (screenshots, traces)

## Output Format
For each issue found:
- **Severity:** 🔴 Critical / 🟡 Warning / 🟢 Suggestion
- **Line/Section:** Where in the code
- **Issue:** What's wrong
- **Fix:** Recommended solution with code example

Also provide an overall score (1-10) and top 3 priorities to fix.

[Paste your test code below for review]`,
  },
];
