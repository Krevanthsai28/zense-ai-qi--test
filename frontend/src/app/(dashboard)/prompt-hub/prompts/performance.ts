import { Prompt } from "./types";

export const PERFORMANCE_PROMPTS: Prompt[] = [
  {
    id: "perf-k6-script",
    title: "Performance Test Script (k6)",
    description: "Generate a k6 performance test script with load profiles, thresholds, and custom metrics.",
    category: "performance",
    tags: ["k6", "performance", "load-testing"],
    difficulty: "intermediate",
    variables: [
      { key: "BASE_URL", label: "Base URL", type: "text", default: "https://api.example.com" },
      { key: "SCENARIO", label: "Load Scenario", type: "select", options: ["Smoke Test (5 VUs)", "Load Test (50 VUs, 5 min)", "Stress Test (ramp to 200 VUs)", "Spike Test (0 → 100 → 0)", "Soak Test (30 VUs, 1 hour)"], default: "Load Test (50 VUs, 5 min)" },
      { key: "AUTH", label: "Authentication", type: "select", options: ["Bearer Token", "Cookie-based", "API Key Header", "None"], default: "Bearer Token" },
    ],
    template: `Generate a complete k6 performance test script for:
- **Target:** {{BASE_URL}}
- **Scenario:** {{SCENARIO}}
- **Auth:** {{AUTH}}

Include:

1. **Import and configuration**
2. **Options block** with:
   - Stages matching the "{{SCENARIO}}" profile
   - Thresholds (p95 < 500ms, error rate < 1%, etc.)
3. **Setup function** — authentication, test data preparation
4. **Default function** — realistic user flow with:
   - Multiple API calls in sequence
   - Think time between requests
   - Response validation (checks)
   - Custom metrics (Trend, Counter, Rate)
5. **Teardown function** — cleanup
6. **Helper functions** — reusable request builders

Also provide:
- **Run command** with useful flags
- **Dashboard/reporting** integration tips
- **Interpretation guide** for the results`,
  },
];
