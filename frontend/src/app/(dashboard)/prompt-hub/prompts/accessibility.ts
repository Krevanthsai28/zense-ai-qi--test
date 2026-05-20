import { Prompt } from "./types";

export const ACCESSIBILITY_PROMPTS: Prompt[] = [
  {
    id: "a11y-test-scenarios",
    title: "Accessibility Test Scenarios (WCAG)",
    description: "Generate WCAG 2.1 AA compliance test scenarios for a web application.",
    category: "accessibility",
    tags: ["accessibility", "wcag", "a11y", "compliance"],
    difficulty: "intermediate",
    variables: [
      { key: "PAGE_TYPE", label: "Page Type", type: "select", options: ["Login/Registration Form", "Dashboard with Charts", "Data Table/Grid", "E-Commerce Product Page", "Multi-Step Wizard/Form", "Content/Article Page"], default: "Login/Registration Form" },
      { key: "LEVEL", label: "Compliance Level", type: "select", options: ["WCAG 2.1 AA", "WCAG 2.1 AAA", "WCAG 2.2 AA", "Section 508"], default: "WCAG 2.1 AA" },
    ],
    template: `Generate comprehensive accessibility test scenarios for a "{{PAGE_TYPE}}" targeting {{LEVEL}} compliance.

## 1. Automated Tests (axe-core / Playwright)
Provide code to test:
- Color contrast ratios
- Missing alt text
- Form label associations
- ARIA attribute validity
- Heading hierarchy
- Focus order

## 2. Manual Test Scenarios

### Keyboard Navigation
- Tab order verification
- Focus indicators visibility
- Skip navigation links
- Keyboard traps check
- Shortcut keys

### Screen Reader Testing
- Heading structure announced correctly
- Form fields + error messages announced
- Dynamic content (ARIA live regions)
- Table reading order
- Image descriptions

### Visual/Cognitive
- Zoom to 200% — no content loss
- Text spacing override — no overlap
- Motion/animation — respect prefers-reduced-motion
- Error identification — not by color alone

## 3. Test Matrix
| WCAG Criterion | Test Method | Pass/Fail Criteria |
|---|---|---|

## 4. Remediation Guidance
For each common failure, provide the fix.

Include axe-core rule IDs where applicable.`,
  },
];
