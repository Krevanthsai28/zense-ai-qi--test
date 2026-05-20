import { Prompt } from "./types";

export const BDD_PROMPTS: Prompt[] = [
  {
    id: "bdd-feature-file",
    title: "BDD Feature File Generator",
    description: "Convert user stories or requirements into Gherkin feature files with comprehensive scenarios.",
    category: "bdd-scenarios",
    tags: ["bdd", "gherkin", "cucumber", "user-story"],
    difficulty: "beginner",
    variables: [
      { key: "USER_STORY", label: "User Story / Requirement", type: "text", default: "As a user, I want to login with email and password so I can access my account" },
      { key: "STYLE", label: "Gherkin Style", type: "select", options: ["Declarative (business-focused)", "Imperative (step-by-step)", "Mixed"], default: "Declarative (business-focused)" },
    ],
    template: `Convert the following user story into a comprehensive BDD feature file using {{STYLE}} Gherkin style:

**User Story:** {{USER_STORY}}

Generate:

1. **Feature description** with clear business context
2. **Background** — common preconditions
3. **Scenarios covering:**
   - Happy path (primary flow)
   - Alternative paths (2-3 scenarios)
   - Negative scenarios (3-5 covering validation, authorization, edge cases)
   - Boundary value scenarios
4. **Scenario Outline** with Examples table for data-driven tests
5. **Tags** — @smoke, @regression, @negative, @P1, @P2, etc.

Rules:
- Each scenario should be independent and atomic
- Use given-when-then strictly (no and-and-and chains longer than 3)
- Scenarios should describe WHAT not HOW
- Include clear acceptance criteria as comments

Output as a complete .feature file.`,
  },
];
