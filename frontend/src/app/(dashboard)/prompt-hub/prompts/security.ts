import { Prompt } from "./types";

export const SECURITY_PROMPTS: Prompt[] = [
  {
    id: "sec-owasp-test-plan",
    title: "OWASP Security Test Plan",
    description: "Generate a security test plan based on OWASP Top 10 vulnerabilities for your application type.",
    category: "security",
    tags: ["security", "owasp", "penetration", "vulnerability"],
    difficulty: "advanced",
    modelHint: "GPT-4, Claude 3.5+, Gemini Pro",
    variables: [
      { key: "APP_TYPE", label: "Application Type", type: "select", options: ["REST API", "Web Application (SPA)", "Web Application (SSR)", "Mobile API Backend", "GraphQL API"], default: "REST API" },
      { key: "DOMAIN", label: "Domain", type: "select", options: ["BFSI", "Healthcare (HIPAA)", "E-Commerce (PCI-DSS)", "Government", "General"], default: "BFSI" },
      { key: "AUTH_MECHANISM", label: "Auth Mechanism", type: "select", options: ["JWT + OAuth 2.0", "Session-based", "API Keys", "SAML/SSO", "Multi-factor"], default: "JWT + OAuth 2.0" },
    ],
    template: `Create a comprehensive security test plan for a {{APP_TYPE}} in the {{DOMAIN}} domain using {{AUTH_MECHANISM}} authentication.

Base this on OWASP Top 10 (2021) and include:

## For each OWASP category (A01–A10):

1. **Vulnerability Description** — what it means for {{APP_TYPE}}
2. **Test Cases** (3-5 per category) with:
   - Test ID
   - Attack vector description
   - Steps to test
   - Expected secure behavior
   - Tools to use (ZAP, Burp, custom scripts)
3. **Automated Check** — how to integrate into CI/CD
4. **{{DOMAIN}}-specific considerations** (compliance requirements)

## Additional sections:
- **Authentication & Session Management Tests**
- **Authorization Matrix Testing** (RBAC/ABAC)
- **Data Encryption Validation** (at rest and in transit)
- **Rate Limiting & DDoS Protection Tests**
- **Compliance Checklist** specific to {{DOMAIN}}

Format as a test plan document with traceability to compliance frameworks.`,
  },
];
