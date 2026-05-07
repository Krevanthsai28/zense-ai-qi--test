import { Prompt } from "./types";

export const DEFECT_ANALYSIS_PROMPTS: Prompt[] = [
  {
    id: "da-root-cause",
    title: "Defect Root Cause Analysis",
    description: "Analyze test failures to identify root causes, patterns, and systemic issues.",
    category: "defect-analysis",
    tags: ["defect", "root-cause", "analysis", "clustering"],
    difficulty: "intermediate",
    modelHint: "GPT-4, Gemini Pro, Claude 3.5+",
    variables: [
      { key: "DOMAIN", label: "Domain", type: "select", options: ["BFSI", "Healthcare", "E-Commerce", "ERP", "Telecom", "General"], default: "General" },
      { key: "FAILURE_TYPE", label: "Failure Type", type: "select", options: ["Functional Regression", "API Failures", "UI/Frontend Issues", "Performance Degradation", "Data Issues", "Mixed"], default: "Mixed" },
    ],
    template: `You are a Defect Intelligence Analyst specializing in {{DOMAIN}} applications.

Analyze the following test failure data ({{FAILURE_TYPE}}) and provide:

## 1. Failure Clustering
Group related failures by:
- Common root cause
- Affected module/component
- Error pattern similarity
- Impact severity

## 2. Root Cause Analysis (5 Whys)
For each cluster:
- **What failed:** Observable symptom
- **Why 1:** Immediate cause
- **Why 2:** Contributing factor
- **Why 3:** Systemic issue
- **Why 4:** Process gap
- **Why 5:** Organizational root cause

## 3. Pattern Recognition
- Recurring failure patterns across releases
- Time-based patterns (regression timing, sprint correlation)
- Module hotspots (which components fail most)
- Dependency chain failures

## 4. Impact Assessment
| Cluster | Business Impact | User Impact | Frequency | Priority |
|---------|----------------|-------------|-----------|----------|

## 5. Recommendations
- **Immediate fixes** (this sprint)
- **Preventive measures** (next 2 sprints)
- **Process improvements** (quarter-level)
- **Automation gaps** to fill

## 6. Defect Prevention Checklist
Specific code review checks and test additions to prevent recurrence.

[Paste your failure data / test results below]`,
  },
  {
    id: "da-defect-clustering",
    title: "Defect Clustering & Prioritization",
    description: "Cluster defects from a test run into actionable groups with severity and fix priority.",
    category: "defect-analysis",
    tags: ["clustering", "prioritization", "triage"],
    difficulty: "advanced",
    variables: [
      { key: "FORMAT", label: "Input Format", type: "select", options: ["Test execution report (HTML/Excel)", "JIRA defect list", "Plain text failure list", "CI/CD log output"], default: "Test execution report (HTML/Excel)" },
      { key: "OUTPUT", label: "Output Style", type: "select", options: ["Executive Summary", "Technical Detail", "JIRA-Ready (descriptions + labels)", "Sprint Planning Ready"], default: "Technical Detail" },
    ],
    template: `You are a QA Intelligence engine. Analyze the test failure data I provide (format: {{FORMAT}}).

Output style: {{OUTPUT}}

Perform:

## 1. Intelligent Clustering
Automatically group failures by:
- Shared root cause hypothesis
- Same module/feature area
- Similar error messages/stack traces
- Same regression source (likely same code change)

## 2. Per-Cluster Output
For each cluster:
- **Label:** Descriptive cluster name
- **Defect Count:** Number of failures
- **% of Total Failures:** Proportion
- **Category:** App Bug / API Issue / Data Issue / Environment / UI Defect
- **Severity:** Critical / High / Medium / Low
- **Root Cause (hypothesis):** Best guess
- **Suggested Fix:** Actionable recommendation
- **Affected Test Cases:** List

## 3. Priority Matrix
| Priority | Cluster | Rationale | Effort Estimate |
|----------|---------|-----------|-----------------|
| P1 | ... | ... | ... |

## 4. Sprint Recommendations
- What to fix this sprint (quick wins + critical)
- What to investigate further
- What to defer (with justification)

[Paste your test failure data below]`,
  },
];
