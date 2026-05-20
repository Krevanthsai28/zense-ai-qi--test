import { Prompt } from "./types";

export const API_TESTING_PROMPTS: Prompt[] = [
  {
    id: "api-from-spec",
    title: "API Test Cases from Specification",
    description: "Generate comprehensive API test cases from an endpoint specification including edge cases and negative tests.",
    category: "api-testing",
    tags: ["api", "rest", "test-cases", "specification"],
    difficulty: "intermediate",
    variables: [
      { key: "METHOD", label: "HTTP Method", type: "select", options: ["GET", "POST", "PUT", "PATCH", "DELETE"], default: "POST" },
      { key: "ENDPOINT", label: "Endpoint Path", type: "text", default: "/api/v1/users" },
      { key: "AUTH_TYPE", label: "Authentication", type: "select", options: ["Bearer Token", "API Key", "OAuth 2.0", "Basic Auth", "None"], default: "Bearer Token" },
      { key: "FRAMEWORK", label: "Test Framework", type: "select", options: ["Playwright API Testing", "REST Assured (Java)", "Pytest + Requests", "Supertest (Node.js)", "Postman/Newman"], default: "Playwright API Testing" },
    ],
    template: `Generate comprehensive API test cases for:
- **Method:** {{METHOD}}
- **Endpoint:** {{ENDPOINT}}
- **Auth:** {{AUTH_TYPE}}
- **Framework:** {{FRAMEWORK}}

Create test cases covering:

## 1. Positive Tests
- Valid request with all required fields
- Valid request with optional fields
- Valid request with minimum payload
- Pagination/filtering (if GET)

## 2. Negative Tests
- Missing required fields (one at a time)
- Invalid data types for each field
- Boundary values (min/max length, numeric ranges)
- Invalid authentication (expired, malformed, missing)
- Rate limiting behavior

## 3. Security Tests
- SQL injection payloads
- XSS in string fields
- Authorization bypass attempts (different user's resource)
- IDOR checks

## 4. Edge Cases
- Empty body
- Extremely large payload
- Special characters / Unicode
- Concurrent requests (race conditions)
- Idempotency verification

## 5. Response Validation
- Status code assertions
- Response schema validation
- Response time thresholds
- Header validation (Content-Type, CORS)

Provide COMPLETE runnable code in {{FRAMEWORK}}.`,
  },
];
