import { Prompt } from "./types";

export const CONTRACT_TESTING_PROMPTS: Prompt[] = [
  {
    id: "ct-pact-consumer",
    title: "Pact Consumer Contract Tests",
    description: "Generate Pact consumer-driven contract tests from an API specification.",
    category: "contract-testing",
    tags: ["pact", "contract", "consumer-driven", "api"],
    difficulty: "advanced",
    modelHint: "GPT-4, Claude 3.5+",
    variables: [
      { key: "LANGUAGE", label: "Language", type: "select", options: ["TypeScript/JavaScript", "Java", "Python", "C# (.NET)", "Go"], default: "TypeScript/JavaScript" },
      { key: "API_STYLE", label: "API Style", type: "select", options: ["REST (JSON)", "GraphQL", "gRPC", "Event-Driven (Messaging)"], default: "REST (JSON)" },
      { key: "CONSUMER_NAME", label: "Consumer Service", type: "text", default: "frontend-app" },
      { key: "PROVIDER_NAME", label: "Provider Service", type: "text", default: "user-service" },
    ],
    template: `Generate Pact consumer-driven contract tests in {{LANGUAGE}} for:
- **Consumer:** {{CONSUMER_NAME}}
- **Provider:** {{PROVIDER_NAME}}
- **API Style:** {{API_STYLE}}

## 1. Project Setup
- Dependencies to install
- Pact configuration
- Directory structure

## 2. Consumer Test ({{CONSUMER_NAME}})
Complete test file covering:
- Interaction definitions (given/upon_receiving/with_request/will_respond_with)
- Multiple interactions:
  - Success case (200)
  - Not found (404)
  - Validation error (400/422)
  - Unauthorized (401)
- Pact matchers usage (like, eachLike, term, integer)
- Request/response body schemas

## 3. Provider Verification ({{PROVIDER_NAME}})
- Provider states setup
- Verification configuration
- State handlers for each "given" clause
- Running against real provider

## 4. CI/CD Integration
- Pact Broker setup
- Can-I-Deploy workflow
- Webhook configuration
- Tagging strategy (branch, environment)

## 5. Contract Evolution
- How to add new fields (backward compatible)
- How to deprecate fields
- Breaking change detection

Provide COMPLETE, RUNNABLE code for both consumer and provider sides.`,
  },
];
