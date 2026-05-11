import { Prompt } from "./types";

export const VISUAL_REGRESSION_PROMPTS: Prompt[] = [
  {
    id: "vr-setup-workflow",
    title: "Visual Regression Testing Setup",
    description: "Set up a visual regression testing workflow with baseline management and CI integration.",
    category: "visual-regression",
    tags: ["visual", "regression", "screenshot", "comparison"],
    difficulty: "intermediate",
    variables: [
      { key: "TOOL", label: "Visual Testing Tool", type: "select", options: ["Playwright built-in snapshots", "Applitools Eyes", "Percy (BrowserStack)", "BackstopJS", "Chromatic (Storybook)"], default: "Playwright built-in snapshots" },
      { key: "FRAMEWORK", label: "Test Framework", type: "select", options: ["Playwright (TypeScript)", "Playwright (JavaScript)", "Cypress", "Storybook"], default: "Playwright (TypeScript)" },
      { key: "SCOPE", label: "Testing Scope", type: "select", options: ["Full page screenshots", "Component-level", "Critical user flows", "Responsive breakpoints"], default: "Critical user flows" },
    ],
    template: `Set up a visual regression testing workflow using {{TOOL}} with {{FRAMEWORK}}.

Scope: {{SCOPE}}

## 1. Project Configuration
- Installation and setup
- Configuration file with:
  - Threshold/tolerance settings
  - Viewport configurations (desktop, tablet, mobile)
  - Animation/font handling (disable animations, wait for fonts)
  - Masking dynamic content (dates, ads, user data)

## 2. Test Structure
Complete examples for {{SCOPE}}:
- Baseline capture approach
- Comparison assertions
- Handling dynamic content
- Cross-browser visual tests

## 3. Baseline Management
- How to update baselines safely
- Approval workflow (review before accepting changes)
- Branch-specific baselines
- Environment considerations (fonts, rendering differences)

## 4. CI/CD Integration
- Pipeline configuration
- Artifact storage (screenshots, diffs)
- PR comments with visual diff links
- Blocking PRs on visual regressions

## 5. Best Practices
- What to test visually vs functionally
- Reducing false positives
- Performance optimization (parallel, selective runs)
- Handling flaky visual tests (anti-aliasing, sub-pixel rendering)

## 6. Maintenance
- When to update baselines
- Reviewing diff reports
- Handling intentional design changes
- Cleanup stale baselines

Provide complete, runnable configuration and test examples.`,
  },
  {
    id: "vr-component-visual",
    title: "Component Visual Testing (Storybook)",
    description: "Set up visual regression for UI components using Storybook + Chromatic or Playwright.",
    category: "visual-regression",
    tags: ["storybook", "components", "chromatic", "visual"],
    difficulty: "intermediate",
    variables: [
      { key: "UI_LIB", label: "UI Library", type: "select", options: ["React", "Vue", "Angular", "Web Components"], default: "React" },
      { key: "TOOL", label: "Visual Tool", type: "select", options: ["Chromatic", "Playwright + Storybook", "Percy + Storybook"], default: "Chromatic" },
    ],
    template: `Set up component-level visual regression testing for a {{UI_LIB}} project using {{TOOL}}.

## 1. Storybook Setup for Visual Testing
- Stories structure for visual coverage
- Decorators for consistent rendering
- Args/controls for state variations
- Dark mode / theme testing

## 2. Visual Test Configuration
- {{TOOL}} setup and configuration
- Snapshot settings (viewport, delay, threshold)
- Ignoring dynamic regions
- Testing all component states:
  - Default, hover, focus, active, disabled
  - Loading, error, empty states
  - With/without data variations

## 3. Interaction Testing + Visuals
- Test component after interactions (dropdown open, modal visible)
- Combine functional + visual assertions

## 4. CI Pipeline
- Automated runs on PR
- Review/approval workflow
- Build comparison (branch vs main)

## 5. Responsive Visual Testing
- Multiple viewports per component
- Container query testing
- RTL layout verification

Provide complete Storybook stories + visual test configuration.`,
  },
];
