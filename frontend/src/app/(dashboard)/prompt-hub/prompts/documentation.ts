import { Prompt } from "./types";

export const DOCUMENTATION_PROMPTS: Prompt[] = [
  {
    id: "doc-test-plan",
    title: "Test Plan Document Generator",
    description: "Generate a formal test plan document following IEEE 829 / ISTQB standards.",
    category: "documentation",
    tags: ["test-plan", "documentation", "standards"],
    difficulty: "beginner",
    variables: [
      { key: "PROJECT_NAME", label: "Project Name", type: "text", default: "MyProject v2.0" },
      { key: "RELEASE_TYPE", label: "Release Type", type: "select", options: ["Major Release", "Minor Release", "Hotfix", "MVP / New Product"], default: "Major Release" },
      { key: "STANDARD", label: "Document Standard", type: "select", options: ["IEEE 829", "ISTQB Format", "Agile Lightweight", "Custom (concise)"], default: "ISTQB Format" },
    ],
    template: `Generate a {{STANDARD}} test plan document for "{{PROJECT_NAME}}" ({{RELEASE_TYPE}}).

Include all required sections:

1. **Test Plan Identifier**
2. **Introduction** — purpose, scope, objectives
3. **Test Items** — features to be tested
4. **Features NOT to be tested** — with justification
5. **Test Approach** — levels, types, techniques
6. **Entry & Exit Criteria** — for each test phase
7. **Suspension & Resumption Criteria**
8. **Test Deliverables** — artifacts produced
9. **Test Environment** — hardware, software, tools
10. **Responsibilities** — RACI matrix
11. **Schedule** — milestones and timeline
12. **Risk & Contingencies** — with mitigation
13. **Approvals**

Format as a professional document. Use tables where appropriate.
Mark sections that need project-specific input with [TODO: ...].`,
  },
  {
    id: "doc-automation-framework-design",
    title: "Automation Framework Design Document",
    description: "Generate a design document for a test automation framework with architecture, patterns, and standards.",
    category: "documentation",
    tags: ["framework", "architecture", "design-doc", "automation"],
    difficulty: "advanced",
    variables: [
      { key: "FRAMEWORK", label: "Framework", type: "select", options: ["Playwright (TypeScript)", "Playwright (Java)", "Selenium + TestNG", "Cypress", "Appium", "REST Assured"], default: "Playwright (TypeScript)" },
      { key: "PATTERN", label: "Design Pattern", type: "select", options: ["Page Object Model", "Screenplay Pattern", "Keyword-Driven", "Hybrid (POM + Data-Driven)"], default: "Page Object Model" },
      { key: "SCALE", label: "Expected Scale", type: "select", options: ["50-100 tests", "100-500 tests", "500-2000 tests", "2000+ tests"], default: "100-500 tests" },
    ],
    template: `Generate a test automation framework design document for:
- **Framework:** {{FRAMEWORK}}
- **Pattern:** {{PATTERN}}
- **Scale:** {{SCALE}}

Include:

## 1. Architecture Overview
- High-level architecture diagram (describe in text/mermaid)
- Layer descriptions (test, page/business, utility, config)
- Design principles followed

## 2. Folder Structure
Complete directory tree with explanations

## 3. Core Components
- Base classes / fixtures
- Configuration management
- Logging & reporting
- Test data handling
- Environment management

## 4. Coding Standards
- Naming conventions (files, classes, methods, selectors)
- Code review checklist
- Anti-patterns to avoid

## 5. Reusability Patterns
- Shared components library
- Custom utilities
- Common assertions

## 6. CI/CD Integration
- Pipeline hooks
- Parallel execution strategy
- Reporting integration

## 7. Scalability Considerations
- How to handle {{SCALE}} without degradation
- Maintenance strategy
- Onboarding guide for new team members

## 8. Sample Implementation
Provide a complete working example of 2-3 tests with full framework usage.`,
  },
];
