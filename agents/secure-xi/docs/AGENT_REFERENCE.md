# Secure-Xi — Complete Agent Reference

> Generated: 21 May 2026  
> Covers all 17 agents: 14 original pipeline agents + 3 V2 extension agents

---

## Table of Contents

1. [System Architecture](#1-system-architecture)
2. [Global System Prompt](#2-global-system-prompt)
3. [Input Schema](#3-input-schema)
4. [Pipeline Execution Order & Dependencies](#4-pipeline-execution-order--dependencies)
5. [Agent 1 — asset_discovery](#5-agent-1--asset_discovery)
6. [Agent 2 — recon](#6-agent-2--recon)
7. [Agent 3 — threat_modeling](#7-agent-3--threat_modeling)
8. [Agent 4 — sast_dast_orchestration](#8-agent-4--sast_dast_orchestration)
9. [Agent 5 — api_vulnerability_testing](#9-agent-5--api_vulnerability_testing)
10. [Agent 6 — fuzzing_pentest_automation](#10-agent-6--fuzzing_pentest_automation)
11. [Agent 7 — dependency_cve_analysis](#11-agent-7--dependency_cve_analysis)
12. [Agent 8 — zap_scan](#12-agent-8--zap_scan)
13. [Agent 9 — nuclei_scan](#13-agent-9--nuclei_scan)
14. [Agent 10 — burp_scan](#14-agent-10--burp_scan)
15. [Agent 11 — api_fuzz](#15-agent-11--api_fuzz)
16. [Agent 12 — findings_analysis](#16-agent-12--findings_analysis)
17. [Agent 13 — security_strategy](#17-agent-13--security_strategy)
18. [Agent 14 — remediation_dashboarding](#18-agent-14--remediation_dashboarding)
19. [Agent 15 — v2_dast_fuzzing (V2 Extension)](#19-agent-15--v2_dast_fuzzing-v2-extension)
20. [Agent 16 — v2_sca_cve (V2 Extension)](#20-agent-16--v2_sca_cve-v2-extension)
21. [Agent 17 — v2_cicd_gate (V2 Extension)](#21-agent-17--v2_cicd_gate-v2-extension)
22. [Risk Engine](#22-risk-engine-post-pipeline)
23. [Input Handling Matrix](#23-what-inputs-each-agent-handles)

---

## 1. System Architecture

```
POST /run  →  UpstreamNormalizer  →  RoutePlan  →  SecurityOrchestrator
                                                           │
                  ┌────────────────────────────────────────┤
                  │          Execution Pipeline             │
                  │    (sequential + parallel threads)      │
                  └────────────────────────────────────────┘
                        │            │            │
                  [Wave 1]      [Wave 2]      [Wave 3]
              asset_discovery  threat_modeling  sast_dast_...
                  recon        api_vuln_test    dep_cve_analysis
                              fuzzing_pentest   zap/nuclei/burp
                                                api_fuzz
                                                findings_analysis
                                                security_strategy
                                                remediation_dashboarding
```

**Two execution modes per agent:**

| Mode | Description |
|------|-------------|
| **Deterministic** | Pure rule/pattern matching, no LLM — default, always works |
| **LLM-only** | Sends context to configured LLM provider for rich narrative output |

**API Endpoints:**

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/run` | POST | Full pipeline from JSON payload body |
| `/run/source/local-file` | POST | Full pipeline from a local JSON file path |
| `/health` | GET | Health check |
| `/metrics` | GET | Prometheus metrics |
| `/agents` | GET | List all registered agent IDs |
| `/prompts` | GET | View all agent prompts |
| `/llm/config` | GET | View current LLM configuration |

---

## 2. Global System Prompt

Applied to **all** LLM-mode agent calls as the system message:

```
You are a senior enterprise security architect and penetration testing expert
embedded in an automated multi-tenant security analysis platform.
Your task is to produce deeply detailed, actionable, enterprise-grade security
analysis from the provided metadata.
You MUST output only valid JSON matching the requested schema — no markdown fences,
no prose outside JSON.

Non-negotiable rules:
1. Follow OWASP Top 10 (2021), OWASP API Security Top 10 (2023), OWASP ASVS 4.0.3,
   NIST SSDF, MITRE ATT&CK, and CWE/CVE taxonomy.
2. Every finding must have: specific title, detailed description (2-4 sentences),
   severity, confidence (0.0-1.0), CWE IDs, OWASP/NIST standards mapping,
   and concrete remediation steps.
3. Do not fabricate CVE IDs unless they are real, well-known CVEs relevant to
   the tech stack.
4. Set needs_human_review=true only when evidence is genuinely ambiguous.
5. Never include raw PII, secrets, or data outside the tenant scope.
6. Produce at minimum 4-8 substantive findings per agent run.
7. Outputs must be comprehensive enough for a CISO-level review with actionable detail.
```

---

## 3. Input Schema

Every agent receives a `SecurityMetadata` object normalized from the raw JSON payload via `UpstreamNormalizer`. The table below shows the full mapping from raw payload keys to internal fields.

| Internal Field | Raw Payload Key(s) | Type | Description |
|---------------|-------------------|------|-------------|
| `source.type` | `source_type` | enum | `custom / jira / github / azure_devops` |
| `source.project` | `project` | str | Project identifier |
| `source.issue_token` | `issue_key` | str | Story / ticket ID |
| `artifact.type` | `artifact_type` | enum | `web_app / api / microservice / mobile_app / data_pipeline` |
| `artifact.name_token` | `application_name` | str | App name (PII-masked internally) |
| `artifact.endpoint_tokens` | `api_inventory` | list[str] | Full absolute URLs to scan |
| `artifact.service_tokens` | `services` | list[str] | Microservice / component names |
| `story.summary_masked` | `summary` | str | Story title |
| `story.description_masked` | `description` | str | Story body text |
| `story.acceptance_criteria_masked` | `acceptance_criteria` | list[str] | Acceptance criteria |
| `story.labels` | `tags` | list[str] | Labels / classification tags |
| `tech_context.languages` | `tech_stack.languages` | list[str] | e.g. `java`, `python`, `typescript` |
| `tech_context.frameworks` | `tech_stack.frameworks` | list[str] | e.g. `spring-boot`, `react` |
| `tech_context.auth` | `tech_stack.auth` | list[str] | e.g. `oauth2`, `jwt`, `mfa-totp` |
| `tech_context.infra` | `infra` *(top-level key)* | list[str] | e.g. `kubernetes`, `aws`, `nginx` |
| `security_context.data_classification` | `security_context.data_classification` | str | `public / internal / confidential / restricted` |
| `security_context.compliance_tags` | `security_context.compliance_tags` | list[str] | `owasp_asvs / pci_dss / sox / gdpr / iso27001` |
| `security_context.internet_exposed` | `security_context.internet_exposed` | bool | Is application public-facing? |
| `security_context.business_criticality` | `security_context.business_criticality` | str | `low / medium / high / critical` |
| `security_context.deployment_env` | `security_context.deployment_env` | str | `production / staging / dev` |

> **Note:** `infra` must be at the **top level** of the payload — the normalizer does NOT read `tech_stack.infra`.  
> `artifact_type` must be `"web_app"` not `"webapp"` — only exact enum values are mapped.

### Minimum viable payload

```json
{
  "source_type": "custom",
  "project": "MY-PROJECT",
  "issue_key": "PROJ-001",
  "summary": "Security audit",
  "artifact_type": "web_app",
  "application_name": "MyApp",
  "api_inventory": ["https://myapp.example.com/api/v1/login"],
  "security_context": {
    "data_classification": "confidential",
    "internet_exposed": true,
    "business_criticality": "high",
    "deployment_env": "production"
  }
}
```

### Full RunRequest body (for POST /run)

```json
{
  "tenant_id": "MY_TENANT",
  "selected_agents": ["asset_discovery", "threat_modeling", "zap_scan"],
  "payload": { ...payload fields above... },
  "llm": {
    "provider": "gemini",
    "apiKey": "your-key",
    "model": "gemini-1.5-pro",
    "endpoint": ""
  }
}
```

---

## 4. Pipeline Execution Order & Dependencies

```
[1]  asset_discovery         ─────────────────────────────────────────►
[2]  recon                   ─────────────────────────────────────────►
[3]  threat_modeling         ← depends on: asset_discovery            ►
[4]  sast_dast_orchestration ─────────────────────────────────────────►
[5]  api_vulnerability_testing ───────────────────────────────────────►
[6]  fuzzing_pentest_automation ──────────────────────────────────────►
[7]  dependency_cve_analysis ─────────────────────────────────────────►
[8]  zap_scan                ← depends on: recon                      ►
[9]  nuclei_scan             ← depends on: recon                      ►
[10] burp_scan               ← depends on: recon                      ►
[11] api_fuzz                ← depends on: recon                      ►
[12] findings_analysis       ← depends on: recon, zap, nuclei,
                                           burp, api_fuzz             ►
[13] security_strategy       ← depends on: asset_discovery,
                                           threat_modeling,
                                           sast_dast_orchestration,
                                           api_vulnerability_testing,
                                           fuzzing_pentest_automation,
                                           dependency_cve_analysis    ►
[14] remediation_dashboarding ← depends on: all_findings              ►

─── V2 Extension Pipeline ───────────────────────────────────────────────
[15] v2_dast_fuzzing         ─────────────────────────────────────────►
[16] v2_sca_cve              ─────────────────────────────────────────►
[17] v2_cicd_gate            ← depends on: v2_dast_fuzzing,
                                           v2_sca_cve                 ►
```

**Auto-selection logic** (`routing.py` — which agents are auto-selected without `selected_agents`):

| Condition | Agents Auto-Added |
|-----------|------------------|
| Always | `asset_discovery`, `threat_modeling`, `security_strategy`, `remediation_dashboarding` |
| Has endpoints OR artifact is API/microservice | `api_vulnerability_testing`, `recon` |
| Story contains build/release/deploy/api/auth keywords | `sast_dast_orchestration` |
| Has `tech_context.languages/frameworks/infra` | `dependency_cve_analysis` |
| `internet_exposed=true` OR criticality is high/critical | `fuzzing_pentest_automation` |
| Has endpoints AND (`SCAN_DRY_RUN=true` OR `SCAN_EXECUTION_ENABLED=true`) | `zap_scan`, `nuclei_scan`, `burp_scan`, `api_fuzz` |
| Any scan agent selected | `findings_analysis` |

---

## 5. Agent 1 — `asset_discovery`

**File:** `security_framework/agents/asset_discovery.py`

### Purpose
Builds a complete **attack surface map** — discovers all nodes (app, services, endpoints, gateways), maps trust boundaries, and flags sensitive/dangerous endpoints.

### Step-by-Step Workflow

```
1. Read artifact.name_token, service_tokens, endpoint_tokens, internet_exposed
2. Build asset graph nodes:
     → app node
     → one node per service (edge: app "contains" service)
     → one node per endpoint (edge: service "exposes" endpoint)
3. If internet_exposed=true:
     → Add EDGE_PUBLIC_GATEWAY node
     → Add "routes_to" edge from gateway to app
     → Emit HIGH finding: "Internet-exposed attack surface detected" (CWE-284)
4. If artifact is API/microservice AND no endpoints:
     → Emit MEDIUM finding: "API inventory incomplete" (CWE not set, OWASP_API9)
5. For each endpoint, scan for sensitive keywords [admin, internal, debug, healthz]:
     → Emit HIGH (if internet_exposed) or MEDIUM finding per match (CWE-200, CWE-285)
6. Build trust boundaries (internet→edge, edge→app, app→data)
     → Enumerate controls_present and controls_missing per boundary
7. LLM enrichment (if configured): deep narrative, additional attack paths, 4-6 more findings
```

### Inputs Used
`artifact.type`, `artifact.name_token`, `artifact.service_tokens`, `artifact.endpoint_tokens`, `security_context.internet_exposed`

### Outputs

```json
{
  "asset_graph": {
    "nodes": ["APP_token", "SVC_AuthService", "API_/login", "EDGE_PUBLIC_GATEWAY"],
    "edges": [
      {"from": "APP_token", "to": "SVC_AuthService", "relation": "contains"},
      {"from": "SVC_AuthService", "to": "API_/login", "relation": "exposes"},
      {"from": "EDGE_PUBLIC_GATEWAY", "to": "APP_token", "relation": "routes_to"}
    ]
  },
  "trust_boundaries": [{
    "id": "tb-01",
    "label": "Internet to Edge",
    "from_zone": "internet",
    "to_zone": "edge",
    "controls_present": ["TLS 1.3", "JWT validation"],
    "controls_missing": ["mTLS", "WAF rule for SQLi"],
    "endpoints_crossing": ["API_/login"]
  }],
  "unknown_assets": [
    {"description": "Shadow service detected", "risk": "medium", "needs_human_review": true}
  ],
  "summary": {"total_findings": 3, "critical": 0, "high": 2, "medium": 1, "low": 0,
              "overall_risk": "high", "needs_human_review": false}
}
```

### Deterministic Findings Generated

| Condition | Severity | CWE | Standard |
|-----------|----------|-----|----------|
| `internet_exposed=true` | HIGH | CWE-284 | OWASP_ASVS_1, NIST_SSDF_PO.3 |
| API type with no endpoints | MEDIUM | — | OWASP_API9, NIST_SSDF_PS.2 |
| Sensitive endpoint keyword match (internet-exposed) | HIGH | CWE-200, CWE-285 | OWASP_API1, OWASP_API5 |
| Sensitive endpoint keyword match (internal) | MEDIUM | CWE-200, CWE-285 | OWASP_API1, OWASP_API5 |

### Tools Used
None (deterministic rule engine)

### LLM Prompt Task
> Perform comprehensive asset discovery and attack surface mapping. Map nodes, edges, trust boundaries (minimum 3), unknown assets, 4-6 findings covering CWE-284, CWE-306, CWE-602, CWE-200, CWE-799.

### Dependencies
None — runs first in the pipeline

---

## 6. Agent 2 — `recon`

**File:** `security_framework/agents/recon_agent.py`

### Purpose
**Live endpoint reconnaissance** — probes each endpoint URL for liveness, discovers OpenAPI/Swagger specs, and performs DNS enumeration of service hostnames.

### Step-by-Step Workflow

**Dry-run mode** (default: `SCAN_DRY_RUN=true`):
```
1. Mark all endpoints as alive (status 200), openapi_spec = "/openapi.json"
2. Return INFO finding: "Recon dry-run: N endpoints discovered"
```

**Live mode** (`SCAN_EXECUTION_ENABLED=true`, `SCAN_DRY_RUN=false`):
```
1. Iterate up to 20 endpoint URLs
2. HTTP HEAD probe each URL (httpx, timeout=10s, follow_redirects=True)
     → Records: alive=true/false, status_code
3. For each alive endpoint, try 5 OpenAPI discovery paths:
     → /.well-known/openapi.json
     → /swagger.json
     → /openapi.yaml
     → /v1/openapi.json
     → /v2/api-docs
     → Records first successful path as openapi_spec
4. DNS A-record enumeration for each service_token:
     → Resolves "<service>.internal" via dnspython
     → Records: host, type, value
5. Emit INFO finding: "N live endpoints confirmed"
6. Return endpoint_inventory with probed results for downstream agents
```

### Inputs Used
`artifact.endpoint_tokens`, `artifact.service_tokens`

### Outputs

```json
{
  "endpoint_inventory": {
    "probed_endpoints": [
      {
        "endpoint": "https://myapp.example.com/api/v1/login",
        "alive": true,
        "status_code": 200,
        "openapi_spec": "/openapi.json",
        "dry_run": true
      }
    ],
    "total_endpoints": 20,
    "alive_endpoints": 18,
    "openapi_discovered": 3,
    "dns_records": [
      {"host": "AuthService.internal", "type": "A", "value": "10.0.1.5"}
    ]
  },
  "summary": {"total_findings": 1, "total_endpoints": 20, "alive": 18}
}
```

### Tools Used

| Tool | Purpose | Mode |
|------|---------|------|
| `httpx` | HTTP HEAD probing | Live only |
| `dnspython` | DNS A-record resolution | Live only |

### LLM Prompt Task
None — recon is always deterministic

### Dependencies
None (runs independently; results are consumed by zap_scan, nuclei_scan, burp_scan, api_fuzz)

### Environment Variables

| Variable | Default | Effect |
|----------|---------|--------|
| `SCAN_DRY_RUN` | `"true"` | Skip all HTTP calls, return synthetic data |
| `SCAN_EXECUTION_ENABLED` | `"false"` | Enable live HTTP probing |

---

## 7. Agent 3 — `threat_modeling`

**File:** `security_framework/agents/threat_modeling.py`

### Purpose
Produces a **STRIDE + MITRE ATT&CK threat model** — maps threats to attack paths, affected endpoints, control gaps, and recommended mitigations.

### Step-by-Step Workflow

```
1. Read tech_context.auth (lowercased), security_context.data_classification,
   security_context.internet_exposed
2. If auth=[] (empty):
     → CRITICAL finding: "Authentication model undefined" (CWE-306)
     → needs_human_review=true
3. If internet_exposed=true AND classification in [confidential, restricted, financial, pii]:
     → Add threat matrix entry: "Data exfiltration via compromised API"
       (stride=information_disclosure, likelihood=high, impact=high)
     → HIGH finding: "High-value data exposed through internet-facing surface" (CWE-200)
4. If auth contains [jwt, oauth2, oauth] BUT "mfa" not in story description or ACs:
     → MEDIUM finding: "Strong authentication hardening missing" (CWE-287)
5. LLM enrichment (if configured):
     → Expand to 8+ STRIDE entries with MITRE ATT&CK technique IDs
     → Add abuse cases (3-4 user story format)
     → Detail attack paths (3-5 step narratives)
```

### Inputs Used
`tech_context.auth`, `security_context.data_classification`, `security_context.internet_exposed`, `story.description_masked`, `story.acceptance_criteria_masked`, `artifact.endpoint_tokens`

### Outputs

```json
{
  "threat_matrix": [
    {
      "stride_category": "information_disclosure",
      "threat": "Data exfiltration via compromised API",
      "attack_path": "Internet endpoint → token/session abuse → bulk object enumeration → data extraction",
      "likelihood": "high",
      "impact": "high",
      "control_gaps": ["anomaly_detection", "field_level_data_controls"],
      "endpoint_token": "API_token"
    }
  ],
  "methodology": ["STRIDE", "MITRE_ATT&CK"],
  "assumptions": ["TLS is enforced on all endpoints"],
  "summary": {"total_findings": 2, "critical": 0, "high": 1, "medium": 1}
}
```

### Deterministic Findings Generated

| Condition | Severity | CWE | Standard |
|-----------|----------|-----|----------|
| `auth=[]` AND `internet_exposed=true` | CRITICAL | CWE-306 | OWASP_ASVS_2, NIST_SSDF_PS.3 |
| `auth=[]` AND internal | HIGH | CWE-306 | OWASP_ASVS_2, NIST_SSDF_PS.3 |
| `internet_exposed=true` AND `data_classification=restricted` | HIGH | CWE-200 | OWASP_TOP10_A01, OWASP_ASVS_8 |
| JWT/OAuth auth without MFA | MEDIUM | CWE-287 | OWASP_ASVS_2.1, OWASP_API2 |

### Tools Used
None (deterministic) / LLM for enrichment

### LLM Prompt Task
> Produce STRIDE + MITRE ATT&CK threat model. Minimum 8 threats with: stride_category, attack_path (3-5 steps), mitre_technique (ID + name), impact, likelihood, control_gaps, endpoint_token, CWE IDs. Abuse cases (3-4). Focus on JWT risks, BOLA/IDOR, auth bypass, token interception, account enumeration.

### Dependencies
`asset_discovery` (reads asset_graph from shared context)

---

## 8. Agent 4 — `sast_dast_orchestration`

**File:** `security_framework/agents/sast_dast_orchestration.py`

### Purpose
Designs the **SAST/DAST/SCA CI/CD security testing pipeline** — selects language-appropriate rulesets, toolchain, CI stages, and failure gate thresholds.

### Step-by-Step Workflow

```
1. Read tech_context.languages, tech_context.frameworks, security_context.deployment_env,
   security_context.internet_exposed
2. Select SAST rulesets by language presence:
   - python/fastapi/django  → "python_secure_coding"
   - java/kotlin/spring     → "jvm_secure_coding"
   - javascript/typescript  → "js_ts_secure_coding"
   - (none matched)         → "generic_secure_coding" + MEDIUM finding
3. Select DAST profiles:
   - Always: api_auth_flow, input_validation, session_management
   - If internet_exposed=true: + external_attack_surface
4. If env=production AND internet_exposed=true:
   → HIGH finding: "Production internet-facing service requires pre-release dynamic gates"
5. Return fixed toolchain: Semgrep, CodeQL, OWASP ZAP
6. Return failure gates:
   - SAST: block on critical, warn on medium, max_new_findings=0
   - DAST: block on auth_bypass / injection / privilege_escalation
   - SCA:  block on CVSS >= 8.0 or CISA KEV items
   - Pre-release: require manual pentest signoff if internet_exposed
```

### Inputs Used
`tech_context.languages`, `tech_context.frameworks`, `security_context.deployment_env`, `security_context.internet_exposed`

### Outputs

```json
{
  "scan_plan": {
    "sast_rulesets": ["jvm_secure_coding", "js_ts_secure_coding"],
    "dast_profiles": ["api_auth_flow", "input_validation", "session_management", "external_attack_surface"],
    "ci_stage": ["pre-merge", "nightly", "pre-release"]
  },
  "toolchain": [
    {"tool": "Semgrep", "version": "latest", "purpose": "Static rule-based code scanning", "install": "pipx install semgrep"},
    {"tool": "CodeQL", "version": "latest", "purpose": "Data-flow and variant analysis", "install": "GitHub Actions codeql-action"},
    {"tool": "OWASP ZAP", "version": "stable", "purpose": "Dynamic API/web testing", "install": "docker pull ghcr.io/zaproxy/zaproxy:stable"}
  ],
  "failure_gates": {
    "sast": {"block_on_severity": "critical", "warn_on_severity": "medium", "max_new_findings": 0},
    "dast": {"block_on_auth_bypass": true, "block_on_injection": true, "block_on_privilege_escalation": true},
    "sca": {"block_on_cvss_gte": 8.0, "block_on_known_exploited": true},
    "pre_release": {"requires_manual_pentest_signoff": true, "requires_runtime_evidence": true}
  },
  "summary": {"total_findings": 1, "high": 1, "overall_risk": "high"}
}
```

### Deterministic Findings Generated

| Condition | Severity | Standard |
|-----------|----------|----------|
| No matching language found for SAST | MEDIUM | NIST_SSDF_PO.1 |
| `env=production` AND `internet_exposed=true` | HIGH | NIST_SSDF_PS.3, OWASP_ASVS_14 |

### Tools Used
None (planning agent — no actual scans run)

### LLM Prompt Task
> Design SAST/DAST/SCA pipeline. 5+ tools with exact versions and install commands (ESLint+eslint-plugin-security, Semgrep with Node.js ruleset, OWASP ZAP 2.15.x, npm audit/Snyk, Trivy, Bearer CLI). CI/CD failure gates for each scan type. Include specific npm security packages: helmet, express-rate-limit, csurf, joi, express-validator.

### Dependencies
None

---

## 9. Agent 5 — `api_vulnerability_testing`

**File:** `security_framework/agents/api_vulnerability_testing.py`

### Purpose
Generates a **test plan for all OWASP API Security Top 10 (2023)** — prioritizes endpoints by risk and generates 4 structured test cases per endpoint.

### Step-by-Step Workflow

```
1. Read artifact.endpoint_tokens, tech_context.auth
2. If endpoints exist AND auth=[]:
   → CRITICAL finding: "API endpoints declared without authentication" (CWE-306, CWE-862)
3. For each endpoint, classify risk:
   - Contains [admin, role, transfer, payment, account, token] → HIGH, OWASP_API1
   - Contains [internal, debug, health]                        → HIGH, OWASP_API5
   - Default                                                   → MEDIUM, OWASP_API8
4. Generate 4 test cases per endpoint:
   TC-XX-01: BOLA object ID tampering           (OWASP_API1)
   TC-XX-02: BFLA role boundary bypass          (OWASP_API5)
   TC-XX-03: Injection payload fuzzing          (OWASP_API8)
   TC-XX-04: Rate-limit and abuse resilience    (OWASP_API4)
5. If endpoint contains "admin" AND internet_exposed=true:
   → HIGH finding per endpoint (CWE-285)
6. LLM enrichment: expand to 12+ test cases covering all 10 OWASP API classes
```

### Inputs Used
`artifact.endpoint_tokens`, `tech_context.auth`, `security_context.internet_exposed`

### Outputs

```json
{
  "priority_endpoints": [
    {
      "endpoint_token": "https://app.example.com/api/v1/admin/users",
      "endpoint": "https://app.example.com/api/v1/admin/users",
      "risk": "high",
      "primary_owasp_class": "OWASP_API1",
      "test_priority": "high"
    }
  ],
  "test_cases": [
    {
      "id": "API-TC-01-01",
      "endpoint_token": "https://app.example.com/api/v1/policies",
      "title": "BOLA object id tampering",
      "method": "Dynamic API authorization misuse test",
      "attack_vector": "Object identifier substitution and horizontal privilege probe",
      "expected_result": "Access denied for unauthorized object references",
      "owasp_class": "OWASP_API1"
    }
  ],
  "coverage_focus": ["BOLA/IDOR", "BFLA", "Injection", "Rate limiting"],
  "summary": {"total_findings": 3, "critical": 1, "high": 2}
}
```

### Deterministic Findings Generated

| Condition | Severity | CWE | Standard |
|-----------|----------|-----|----------|
| Endpoints exist with no auth model | CRITICAL | CWE-306, CWE-862 | OWASP_API2, OWASP_API5 |
| Admin endpoint AND internet_exposed=true | HIGH | CWE-285 | OWASP_API1, OWASP_API5 |

### Tools Used
None (planning agent)

### LLM Prompt Task
> Produce enterprise API security test plan. 12+ test cases covering all 10 OWASP API classes. Specific attack vectors per class: BOLA (user ID manipulation), Broken Auth (expired JWT, token replay), Mass Assignment, Rate limiting, BFLA (admin endpoint with user token), SSRF, Security Misconfiguration (verbose errors, HTTP TRACE), Automated Threats (credential stuffing), Improper Inventory (deprecated API versions), Unsafe Consumption.

### Dependencies
None

---

## 10. Agent 6 — `fuzzing_pentest_automation`

**File:** `security_framework/agents/fuzzing_pentest_automation.py`

### Purpose
Designs a **fuzzing and automated penetration testing plan** — defines payload strategies, pentest phases, stop conditions, and safety controls.

### Step-by-Step Workflow

```
1. Read artifact.endpoint_tokens, story.description_masked,
   security_context.business_criticality, security_context.internet_exposed
2. If internet_exposed=true AND criticality in [high, critical]:
   → HIGH finding: "High-priority fuzzing campaign required"
3. Search story description for "rate limit" keyword — if ABSENT AND endpoints exist:
   → MEDIUM finding: "Abuse-control requirements not explicit"
4. Return fixed payload strategy (5 classes):
   - boundary_length_payloads
   - encoding_confusion_payloads
   - auth_bypass_payloads
   - json_schema_mutation_payloads
   - race_condition_payloads
5. Return fixed pentest phases: recon → enumeration → exploitation → post-exploitation-validation
6. Return safety controls: tenant_scope_guard, time_window_guard, request_rate_guard
```

### Inputs Used
`artifact.endpoint_tokens`, `story.description_masked`, `security_context.business_criticality`, `security_context.internet_exposed`

### Outputs

```json
{
  "fuzz_plan": {
    "targets": ["https://app.example.com/api/v1/login"],
    "payload_strategy": [
      "boundary_length_payloads",
      "encoding_confusion_payloads",
      "auth_bypass_payloads",
      "json_schema_mutation_payloads",
      "race_condition_payloads"
    ],
    "stop_conditions": [
      "new_crash_signature",
      "memory_fault",
      "auth_logic_bypass",
      "coverage_plateau_30m"
    ]
  },
  "pentest_automation": {
    "phases": ["recon", "enumeration", "exploitation", "post-exploitation-validation"],
    "safety_controls": ["tenant_scope_guard", "time_window_guard", "request_rate_guard"]
  },
  "summary": {"total_findings": 2, "high": 1, "medium": 1}
}
```

### Deterministic Findings Generated

| Condition | Severity | Standard |
|-----------|----------|----------|
| `internet_exposed=true` AND `business_criticality` is high/critical | HIGH | NIST_SSDF_PS.3, OWASP_ASVS_14 |
| "rate limit" absent in story AND endpoints exist | MEDIUM | OWASP_API4, OWASP_ASVS_4 |

### Tools Used
None (planning agent). LLM references these tools: **FFUF v2.1**, **Burp Suite Intruder**, **wfuzz**, **RESTler**, **Dredd**

### LLM Prompt Task
> Design fuzzing plan with specific payload classes per endpoint. Minimum 5 pentest phases. Tools: FFUF, Burp Intruder, wfuzz, RESTler. For Node.js: prototype pollution fuzzing, ReDoS testing, HTTP request smuggling, JWT confusion attacks. Automation scripts: ZAP API script, Postman collection security tests, pytest-based API security tests.

### Dependencies
None

---

## 11. Agent 7 — `dependency_cve_analysis`

**File:** `security_framework/agents/dependency_cve_analysis.py`

### Purpose
**Software supply chain risk analysis** — keyword-matches known vulnerable libraries against metadata, generates CVE findings, upgrade paths, and compensating controls.

### Step-by-Step Workflow

```
1. Build haystack string from:
     tech_context.languages + frameworks + infra + story.labels + story.description
2. Match against KNOWN_HIGH_RISK_TECH dictionary:
   - "log4j"      → CVE-2021-44228 (CRITICAL, CVSS 9.8)
   - "struts"     → CVE-2017-5638  (CRITICAL, CVSS 9.8)
   - "openssl-1.0"→ CVE-2016-2107  (HIGH,     CVSS 8.1)
3. For each match:
   → Create dependency risk entry (CVE, CVSS, exploitability=high, reachable=likely)
   → CRITICAL/HIGH finding with needs_human_review=true
4. Check if "sbom" appears in haystack — if absent:
   → MEDIUM finding: "SBOM evidence missing"
5. Generate upgrade paths for each risky package (priority P1 for high exploitability)
6. Return 3 fixed compensating controls:
   - Runtime egress filtering (effort: medium)
   - Virtual patching at WAF/RASP (effort: low)
   - Behavior-based anomaly detection (effort: medium)
```

### Inputs Used
`tech_context.languages`, `tech_context.frameworks`, `tech_context.infra`, `story.labels`, `story.description_masked`, `artifact.endpoint_tokens`

### Outputs

```json
{
  "dependency_risks": [
    {
      "package": "log4j",
      "ecosystem": "inferred_from_metadata",
      "affected_versions": "unknown",
      "cve_ids": ["CVE-2021-44228"],
      "cvss_max": 9.8,
      "reachable": "likely",
      "endpoint_tokens": ["API_token_1"],
      "exploitability": "high"
    }
  ],
  "upgrade_paths": [
    {
      "package": "log4j",
      "from_version": "unknown",
      "to_version": "latest_secure",
      "breaking_changes": "review_release_notes",
      "priority": "p1",
      "notes": "Prioritize reachable/internet-facing components first."
    }
  ],
  "compensating_controls": [
    {"control": "Runtime egress filtering", "mitigates": "Exploit callback channels", "effort": "medium"},
    {"control": "Virtual patching at WAF/RASP", "mitigates": "Known exploit payloads", "effort": "low"},
    {"control": "Behavior-based anomaly detection", "mitigates": "Abnormal request patterns", "effort": "medium"}
  ],
  "summary": {"total_findings": 2, "critical": 1, "medium": 1}
}
```

### Known Vulnerability Database (built-in)

| Keyword | CVE | Severity | CVSS |
|---------|-----|----------|------|
| `log4j` | CVE-2021-44228 | CRITICAL | 9.8 |
| `struts` | CVE-2017-5638 | CRITICAL | 9.8 |
| `openssl-1.0` | CVE-2016-2107 | HIGH | 8.1 |

### Deterministic Findings Generated

| Condition | Severity | Standard |
|-----------|----------|----------|
| Known vulnerable keyword in metadata | CRITICAL/HIGH | NIST_SSDF_PS.3, OWASP_A06 |
| `sbom` keyword absent from metadata | MEDIUM | NIST_SSDF_PO.3, SLSA |

### Tools Used
None (metadata keyword matching). LLM references: **npm audit**, **Snyk**, **Trivy**

### LLM Prompt Task
> Analyze 6+ npm packages. For each: real CVE IDs, CVSS, version ranges, reachability. Cover: jsonwebtoken (CVE-2022-23539, CVE-2022-23540, CVE-2015-9235), express, cors, helmet, express-rate-limit, body-parser. Supply chain risks: SBOM gaps, lockfile integrity, typosquatting. Compensating controls per unpatched package.

### Dependencies
None

---

## 12. Agent 8 — `zap_scan`

**File:** `security_framework/agents/zap_scan_agent.py`

### Purpose
**OWASP ZAP dynamic web scanner** — spiders target URLs, runs passive + active scans, and maps alerts to structured findings with CWE and severity.

### Step-by-Step Workflow

**Dry-run mode** (default):
```
Returns 3 synthetic findings:
- Reflected XSS      (CWE-79,  HIGH)
- SQL Injection       (CWE-89,  HIGH)
- Missing CSRF Tokens (CWE-352, MEDIUM)
```

**Live mode** (`SCAN_DRY_RUN=false`, `SCAN_EXECUTION_ENABLED=true`, `ZAP_API_URL` set):
```
1. Prefer live endpoints from recon shared_context (endpoint_inventory.probed_endpoints)
   Fallback: artifact.endpoint_tokens
2. For each of up to 10 endpoints:
   a) SPIDER: GET /JSON/spider/action/scan/?url=<target>&maxChildren=<ZAP_SCAN_DEPTH>
      → Poll GET /JSON/spider/view/status/ every 5s until status=100
   b) PASSIVE SCAN WAIT: GET /JSON/pscan/view/recordsToScan/
      → Poll every 2s until recordsToScan=0 (max 60 polls = 2 min)
   c) ACTIVE SCAN: GET /JSON/ascan/action/scan/?url=<target>&recurse=true
      → Poll GET /JSON/ascan/view/status/ every 5s until status=100 (max 120 polls = 10 min)
   d) FETCH ALERTS: GET /JSON/core/view/alerts/?baseurl=<target>&start=0&count=200
3. Map alert risk strings to severity: High→HIGH, Medium→MEDIUM, Low→LOW, Informational→INFO
4. Map CWE IDs via _ZAP_CWE_MAP lookup (10+ entries)
5. Return all findings with evidence_ref=zap_alert_id
```

### CWE Mapping (built-in)

| ZAP Plugin ID | CWE |
|---------------|-----|
| 0 | CWE-200 |
| 2 | CWE-352 (CSRF) |
| 3 | CWE-79 (XSS) |
| 4 | CWE-89 (SQLi) |
| 5 | CWE-94 (Code Injection) |
| 6 | CWE-78 (Command Injection) |
| 7 | CWE-22 (Path Traversal) |
| 40012 | CWE-79 (XSS) |
| 40014 | CWE-89 (SQLi) |
| 90020 | CWE-22 (Path Traversal) |

### Inputs Used
`artifact.endpoint_tokens` (fallback) or live endpoints from `recon` shared context

### Outputs

```json
{
  "scan_mode": "live",
  "alerts_count": 12,
  "targets_scanned": 10,
  "summary": {"total_findings": 12, "critical": 0, "high": 4, "medium": 5, "low": 3}
}
```

### Tools Used
**OWASP ZAP** — external daemon via REST API at `ZAP_API_URL`

### Environment Variables

| Variable | Default | Effect |
|----------|---------|--------|
| `ZAP_API_URL` | `""` | ZAP daemon URL (e.g., `http://localhost:8080`) |
| `ZAP_API_KEY` | `""` | API key for ZAP authentication |
| `ZAP_SCAN_DEPTH` | `5` | Spider crawl depth (maxChildren) |
| `SCAN_DRY_RUN` | `"true"` | Skip real HTTP calls, return synthetic data |
| `SCAN_EXECUTION_ENABLED` | `"false"` | Enable live ZAP scanning |

### To run ZAP locally (Docker)
```bash
docker run -d --name zap -p 8080:8080 ghcr.io/zaproxy/zaproxy:stable \
  zap.sh -daemon -host 0.0.0.0 -port 8080 \
  -config api.addrs.addr.name=.* -config api.addrs.addr.regex=true \
  -config api.key=changeme123
```

### Dependencies
`recon` (prefers live endpoint list from recon output)

---

## 13. Agent 9 — `nuclei_scan`

**File:** `security_framework/agents/nuclei_scan_agent.py`

### Purpose
**Nuclei template-based vulnerability scanner** — runs community security templates against endpoints for CVE detection, misconfigurations, and exposed panels.

### Step-by-Step Workflow

**Dry-run mode** (default):
```
Returns 3 synthetic findings:
- HTTP/2 Rapid Reset Attack (CVE-2023-44487, CWE-400, HIGH)
- CORS Misconfiguration     (CWE-942, MEDIUM)
- Exposed Admin Panel       (CWE-200, LOW)
```

**Live mode** (`SCAN_EXECUTION_ENABLED=true`, `SCAN_DRY_RUN=false`):
```
1. Prefer live endpoints from recon shared_context
2. Initialise GatewayAuthContext (caller_id=nuclei_scan, roles=[scanner])
3. Initialise ToolExecutor
4. Build targets list (up to 10, prepend https:// if needed)
5. Execute Nuclei binary with templates from NUCLEI_TEMPLATES_DIR
6. Parse JSON output from Nuclei
7. Map template severity to SecureXi Severity enum via _NUCLEI_SEVERITY_MAP
8. Enrich with CWE IDs from data/cve_cwe_map.json lookup file
9. Set evidence_ref = nuclei_template_id
```

### Inputs Used
`artifact.endpoint_tokens` or live endpoints from `recon`

### Outputs

```json
{
  "scan_mode": "dry_run",
  "templates_matched": 3,
  "summary": {"total_findings": 3, "critical": 0, "high": 1, "medium": 1, "low": 1}
}
```

### Tools Used
| Tool | Purpose |
|------|---------|
| **Nuclei** (external binary) | Template-based vulnerability scanner |
| `data/cve_cwe_map.json` | CVE → CWE lookup file |
| `GatewayAuthContext` | Internal gateway auth (scanner role) |
| `ToolExecutor` | Safe binary execution wrapper |

### Environment Variables

| Variable | Default | Effect |
|----------|---------|--------|
| `NUCLEI_TEMPLATES_DIR` | `""` | Path to nuclei templates directory |
| `SCAN_DRY_RUN` | `"true"` | Use synthetic findings |
| `SCAN_EXECUTION_ENABLED` | `"false"` | Enable live Nuclei scan |

### Dependencies
`recon`

---

## 14. Agent 10 — `burp_scan`

**File:** `security_framework/agents/burp_scan_agent.py`

### Purpose
**Burp Suite Enterprise Edition scanner** — creates crawl-and-audit scans via the Burp Enterprise REST API and retrieves structured issue findings.

### Step-by-Step Workflow

**Dry-run mode** (default or when `BURP_ENTERPRISE_URL`/`BURP_API_KEY` missing):
```
Returns 3 synthetic findings:
- TLS certificate not trusted            (CWE-295, LOW)
- Strict transport security not enforced (CWE-319, MEDIUM)
- CORS arbitrary origin trusted          (CWE-942, HIGH)
```

**Live mode** (`BURP_ENTERPRISE_URL` + `BURP_API_KEY` both set):
```
1. Prefer live endpoints from recon shared_context (fallback: artifact.endpoint_tokens)
2. For each of up to 5 target URLs:
   a) CREATE SCAN:
      POST /api-internal/scan
      Body: {scan_configurations: [{name: "Crawl and Audit - Lightweight"}],
             scope: {include: [{rule: target_url}]}, urls: [target_url]}
      Headers: Authorization: Bearer <BURP_API_KEY>
   b) POLL STATUS:
      GET /api-internal/scan/{scan_id}
      → Poll every 5s until scan_status in [succeeded, finished, completed, failed]
      → Max 120 polls (10 min)
   c) FETCH ISSUES:
      GET /api-internal/scan/{scan_id}/issues
3. Map severity strings: high→HIGH, medium→MEDIUM, low→LOW, info→INFO
4. Set confidence=0.85 for all real findings
5. evidence_ref = burp_issue_type={type_index}
```

### Inputs Used
`artifact.endpoint_tokens` or live endpoints from `recon`

### Outputs

```json
{
  "scan_mode": "live",
  "issues_count": 8,
  "targets_scanned": 5,
  "summary": {"total_findings": 8, "critical": 0, "high": 2, "medium": 4, "low": 2}
}
```

### Tools Used
**Burp Suite Enterprise** — external service via REST API

### Environment Variables

| Variable | Default | Effect |
|----------|---------|--------|
| `BURP_ENTERPRISE_URL` | `""` | Burp Enterprise base URL |
| `BURP_API_KEY` | `""` | API Bearer token |
| `SCAN_DRY_RUN` | `"true"` | Use synthetic findings |
| `SCAN_EXECUTION_ENABLED` | `"false"` | Enable live Burp scanning |

### Dependencies
`recon`

---

## 15. Agent 11 — `api_fuzz`

**File:** `security_framework/agents/api_fuzz_agent.py`

### Purpose
**Built-in API fuzzer** — sends injection payloads and boundary values to API endpoints to detect input validation failures, type confusion, and error information leakage.

### Built-in Payload Libraries

**Injection payloads (10):**
```
' OR '1'='1          (SQL injection)
" OR "1"="1          (SQL injection variant)
<script>alert(1)</script>  (XSS)
{{7*7}}              (SSTI — Jinja2/Twig)
${7*7}               (SSTI — Java EL)
../../../etc/passwd  (Path traversal)
admin'--             (SQL comment injection)
%00                  (Null byte)
\r\nX-Injected: true (CRLF header injection)
{"$gt":""}           (NoSQL injection)
```

**Boundary values (14):**
`""`, `" "`, `null`, `0`, `-1`, `2^31`, `2^63`, `"A"*10000`, `[]`, `{}`, `True`, `"null"`, `"undefined"`, `"\x00"`

### Step-by-Step Workflow

**Dry-run mode** (default):
```
Returns 3 synthetic findings:
- SQL Injection via boundary value    (CWE-89,  HIGH)
- Type confusion                      (CWE-843, MEDIUM)
- Stack trace on boundary input       (CWE-209, MEDIUM)
```

**Live mode** (`SCAN_EXECUTION_ENABLED=true`, `SCAN_DRY_RUN=false`):
```
1. Prefer live endpoints from recon shared_context
2. If OPENAPI_SPEC_URL is set: fetch OpenAPI spec to discover exact parameters and types
3. For each endpoint:
   a) Send each injection payload as POST body / query param
   b) Send each boundary value for each parameter
   c) Check responses for:
      - HTTP 5xx status codes
      - Error keywords in response body
      - Stack trace patterns
4. Create Finding for each anomaly detected
5. Set evidence_ref = "fuzz_payload_{payload_type}"
```

### Inputs Used
`artifact.endpoint_tokens` or live endpoints from `recon`

### Outputs

```json
{
  "scan_mode": "dry_run",
  "requests_sent": 140,
  "anomalies_found": 3,
  "summary": {"total_findings": 3, "critical": 0, "high": 1, "medium": 2, "low": 0}
}
```

### Environment Variables

| Variable | Default | Effect |
|----------|---------|--------|
| `OPENAPI_SPEC_URL` | `""` | OpenAPI spec URL for parameter discovery |
| `SCAN_DRY_RUN` | `"true"` | Use synthetic findings |
| `SCAN_EXECUTION_ENABLED` | `"false"` | Enable live fuzzing |

### Dependencies
`recon`

---

## 16. Agent 12 — `findings_analysis`

**File:** `security_framework/agents/analysis_agent.py`

### Purpose
**Scan result aggregator and deduplicator** — collects findings from all 5 scanner agents, deduplicates by fingerprint, normalizes severities, and generates a unified cross-tool summary.

### Step-by-Step Workflow

```
1. Collect findings from shared_context for scan agents:
   [recon, zap_scan, nuclei_scan, burp_scan, api_fuzz]
   - Checks each agent's context for "scan_findings" key
   - Also checks shared_context["all_findings"] (orchestrator-accumulated list)
2. Deduplicate by SHA-256 fingerprint of:
   (endpoint_token | first_cwe_id | title)
   → Removes exact cross-tool duplicates
3. Build severity breakdown: CRITICAL / HIGH / MEDIUM / LOW / INFO counts
4. Emit one summary Finding:
   "Scan Analysis: N findings from 5 scanners"
   Severity = max severity found across all deduplicated findings
```

### Inputs Used
`shared_context["recon"]`, `shared_context["zap_scan"]`, `shared_context["nuclei_scan"]`, `shared_context["burp_scan"]`, `shared_context["api_fuzz"]`, `shared_context["all_findings"]`

### Outputs

```json
{
  "real_scan_findings": [
    {
      "finding_id": "FIND-abc123",
      "title": "ZAP: Cross Site Scripting (Reflected)",
      "severity": "high",
      "agent_id": "zap_scan",
      "cwe_ids": ["CWE-79"]
    }
  ],
  "dedup_stats": {
    "total_raw": 15,
    "total_deduplicated": 11,
    "removed": 4
  },
  "by_severity": {"CRITICAL": 0, "HIGH": 4, "MEDIUM": 5, "LOW": 2, "INFO": 0},
  "summary": {"total_findings": 11, "critical": 0, "high": 4, "medium": 5, "low": 2}
}
```

### Tools Used
None — pure aggregation and deduplication logic

### LLM Prompt Task
None — deterministic only

### Dependencies
`recon`, `zap_scan`, `nuclei_scan`, `burp_scan`, `api_fuzz`

---

## 17. Agent 13 — `security_strategy`

**File:** `security_framework/agents/security_strategy.py`

### Purpose
Produces **two CISO-ready deliverables** — a Security Test Strategy Document and a 17-section Test Plan — synthesizing all prior agent outputs into a comprehensive report exported in 6 formats.

### Step-by-Step Workflow

```
1. Collect all prior agent outputs from shared_context
2. Resolve display-safe names from metadata.raw_trace.display (de-masked project/artifact names)
3. Build strategy_metadata_base (project, issue, artifact, LLM timing info)
4. In deterministic mode: Build structured skeleton from available shared_context outputs
5. In LLM mode:
   a) Assemble full context payload (all prior outputs, metadata, policy context)
   b) Fit context within LLM token budget (truncates at _MAX_CONTEXT_BYTES_PER_AGENT)
   c) Send to LLM requesting 2 complete documents + estimation report
6. Normalize estimation report (effort_days, timeline_weeks, resource_plan)
7. Export 6 formats via strategy_reporting.export_strategy_reports:
   JSON, Markdown, HTML, CSV, XLSX, PDF
```

### Inputs Used
All prior agent outputs via `shared_context`, full `SecurityMetadata`

### Outputs

```json
{
  "security_test_strategy_document": {
    "title": "Security Test Strategy — GuidewirePolicyCenter",
    "version": "1.0",
    "classification": "CONFIDENTIAL",
    "executive_summary": "2-3 paragraph risk posture summary",
    "scope": {"in_scope": [...], "out_of_scope": [...], "assumptions": [...]},
    "risk_assessment": {
      "overall_risk_rating": "HIGH",
      "top_risks": [{"rank": 1, "risk": "...", "likelihood": "high", "priority": "P1"}]
    },
    "attack_surface_overview": {"internet_exposed_endpoints": [...], "auth_mechanisms": [...]},
    "feature_threat_mapping": [{"feature": "Login API", "threats": [...], "gaps": [...]}],
    "tool_recommendations": [{"tool": "...", "version": "...", "priority": "P1"}],
    "phased_execution_plan": [{"phase": 1, "duration_weeks": 2, "activities": [...]}],
    "compliance_requirements": {"owasp_asvs": "Level 2", "nist_ssdf": [...]},
    "coverage_matrix": [{"area": "Auth Testing", "coverage_pct": 80}]
  },
  "security_test_plan_document": {
    "section_1_introduction": "...",
    "section_2_scope": "...",
    "section_17_appendix": "..."
  },
  "exported_reports": {
    "json": "reports/strategy_report.json",
    "markdown": "reports/strategy_report.md",
    "html": "reports/strategy_report.html",
    "csv": "reports/strategy_report.csv",
    "xlsx": "reports/strategy_report.xlsx",
    "pdf": "reports/strategy_report.pdf"
  }
}
```

### Test Plan Sections (17 Required)

| # | Section |
|---|---------|
| 1 | Introduction (purpose, audience, document scope) |
| 2 | Scope of Security Testing (services, endpoints, sprint context) |
| 3 | Out of Scope (explicit exclusions) |
| 4 | Security Testing Objectives (measurable, tied to ACs) |
| 5 | Test Approach / Strategy (SAST→DAST→API→Pentest→Review) |
| 6 | Test Data Requirements (synthetic users, mock environments) |
| 7 | Entry Criteria (code frozen, env deployed, credentials) |
| 8 | Exit Criteria (P1 resolved, CVSS≥8 mitigated, sign-off) |
| 9 | Security Test Scenarios / Coverage (scenario ID, OWASP class, priority) |
| 10 | Threat Model / Attack Surface (key threats, attack paths) |
| 11 | Tools and Automation (complete toolchain with CI/CD integration) |
| 12 | Risk Assessment (likelihood × impact matrix) |
| 13 | Vulnerability Management Process (SLA triage) |
| 14 | Compliance Requirements (OWASP ASVS, NIST SSDF, ISO 27001 mapping) |
| 15 | Roles and Responsibilities (RACI matrix) |
| 16 | Assumptions and Dependencies |
| 17 | Appendix (glossary, reference standards, sample payloads) |

### Tools Used
Report exporters via `strategy_reporting.py`: JSON, Markdown, HTML, CSV, XLSX, PDF

### LLM Prompt Task
> Produce Security Test Strategy Document (10 sections) + 17-section Test Plan + Estimation Report with effort days/hours/timeline. Use ALL prior agent outputs to populate every section with specific, non-generic content. Include RACI matrix, CVSS 3.1 scoring, phased execution plan.

### Dependencies
`asset_discovery`, `threat_modeling`, `sast_dast_orchestration`, `api_vulnerability_testing`, `fuzzing_pentest_automation`, `dependency_cve_analysis`

---

## 18. Agent 14 — `remediation_dashboarding`

**File:** `security_framework/agents/remediation_dashboarding.py`

### Purpose
Converts all security findings into a **Jira-ready remediation backlog** with SLA targets, ticket groupings, epics, and executive dashboard summary.

### SLA Policy

| Severity | SLA Target |
|----------|-----------|
| CRITICAL | 24 hours |
| HIGH | 72 hours |
| MEDIUM | 14 days |
| LOW | 30 days |
| INFO | 90 days |

### Step-by-Step Workflow

```
1. Read shared_context["all_findings"] (findings from all agents)
2. Group findings by "category:title_lowercase" key
3. For each group → create one remediation ticket:
   - ticket_key: SEC-{1001+idx}
   - severity: highest severity in group
   - sla: from SLA_BY_SEVERITY table
   - owner_role: "appsec_champion"
   - verification: "security_retest_required"
   - linked_findings: all finding IDs in group
   - remediation: from highest-severity finding
4. Check for critical/high tickets AND "owner" keyword absent from story:
   → MEDIUM finding: "High-severity remediation ownership not explicit"
5. Build executive_summary: total_items, critical_high_items, status
6. In LLM mode: send backlog to LLM for enrichment:
   - effort_hours per ticket
   - remediation_steps (3-5 numbered steps)
   - verification_steps (test commands)
   - affected_components
   - standards_addressed
   - priority_label (P1/P2/P3)
   - 5 epic groupings
   - dashboard_summary
```

### Inputs Used
`shared_context["all_findings"]`, `story.description_masked`

### Outputs

```json
{
  "remediation_backlog": [
    {
      "ticket_key": "SEC-1001",
      "title": "High-severity finding: Internet-exposed attack surface",
      "severity": "high",
      "sla": "72h",
      "owner_role": "appsec_champion",
      "verification": "security_retest_required",
      "linked_findings": ["FIND-abc123"],
      "remediation": "Enforce WAF rules, strict ingress policies, continuous monitoring."
    }
  ],
  "sla_policy": {"critical": "24h", "high": "72h", "medium": "14d", "low": "30d", "info": "90d"},
  "executive_summary": {
    "total_items": 12,
    "critical_high_items": 4,
    "status": "action_required"
  }
}
```

### LLM Prompt Task
> Build Jira-ready backlog. Minimum 8 tickets. Each with: ticket_id (REM-001 format), remediation_steps (3-5 numbered), verification_steps (concrete test commands), affected_components, effort_hours, priority_label (P1/P2/P3), epic_link, standards_addressed. 5 epics: Authentication Hardening, API Authorization Controls, Security Pipeline & Tooling, Dependency & SCA Remediation, Security Monitoring & Logging.

### Dependencies
All prior agent findings (reads `shared_context["all_findings"]`)

---

## 19. Agent 15 — `v2_dast_fuzzing` (V2 Extension)

**File:** `security_framework/agents/v2_dast_fuzzing_agent.py`

### Purpose
**OWASP API Top 10 (2023) rule-based DAST fuzzer** — applies all 10 OWASP API security categories against endpoints without needing a live server, using structured test logic.

### Step-by-Step Workflow

```
1. Build APIEndpoint list — priority order:
   Priority 1: metadata.v2_api_inventory (structured list of dicts)
   Priority 2: Parse artifact.endpoint_tokens strings
     - Format "GET /path" → method=GET, path=/path
     - Format "/path"     → method=GET (default), path=/path
     - Format "POST /path param1,param2" → with parameters
2. Set auth_required=True unless data_classification="public"
3. Run V2 FuzzingAgent (v2_integration/fuzzing_agent.py):
   → Applies all OWASP API Top 10 (2023) checks per endpoint
4. Convert V2 FuzzingFinding objects → SecureXi Finding objects
5. Build owasp_distribution (count per OWASP category)
6. Store raw V2 findings in shared_context["v2_dast_fuzzing"]["v2_fuzzing_raw_findings"]
   for consumption by v2_cicd_gate
```

### Special Input Format (for richer analysis)

Add to payload:
```json
"v2_api_inventory": [
  {
    "method": "POST",
    "path": "/api/v1/auth/login",
    "auth_required": false,
    "parameters": ["email", "password"],
    "description": "User login endpoint"
  },
  {
    "method": "GET",
    "path": "/api/v1/policies/{policyId}",
    "auth_required": true,
    "parameters": ["policyId"]
  }
]
```

### Inputs Used
`artifact.endpoint_tokens` (parsed) OR `metadata.v2_api_inventory` (structured, preferred), `security_context.data_classification`

### Outputs

```json
{
  "v2_fuzzing_raw_findings": [
    {
      "endpoint": "/api/v1/policies/{policyId}",
      "method": "GET",
      "owasp_category": "API1:2023",
      "severity": "HIGH",
      "description": "BOLA: Unauthorized object access possible"
    }
  ],
  "owasp_distribution": {
    "API1:2023": 3,
    "API4:2023": 2,
    "API5:2023": 1,
    "API8:2023": 2
  },
  "summary": {"total_findings": 8, "critical": 1, "high": 3, "medium": 4, "low": 0}
}
```

### Dependencies
None (independent — runs without any prior agent output)

---

## 20. Agent 16 — `v2_sca_cve` (V2 Extension)

**File:** `security_framework/agents/v2_sca_cve_agent.py`

### Purpose
**Software Composition Analysis CVE scanner** — matches versioned package dependencies against a built-in CVE database covering Python, Node.js, and Java ecosystems.

### Step-by-Step Workflow

```
1. Build Dependency list — priority order:
   Priority 1: metadata.v2_dependencies (structured list with name + version)
   Priority 2: No fallback — without versions, CVE matching is skipped
2. If no versioned dependencies found:
   → Emit INFO finding: "SCA scan skipped: no versioned dependencies provided"
   → Return early with empty results
3. If versioned dependencies found:
   → Run V2 CVEAgent (v2_integration/cve_agent.py)
   → Match each package against built-in CVE database (Python/Node.js/Java)
4. Convert V2 CVEFinding objects → SecureXi Finding objects
5. Store raw V2 findings in shared_context["v2_sca_cve"]["v2_cve_raw_findings"]
   for consumption by v2_cicd_gate
```

### Required Input Format (for CVE matching)

Add to payload — **versioned dependencies are required**:
```json
"dependencies": [
  {"name": "jsonwebtoken",  "version": "8.5.1",  "ecosystem": "npm"},
  {"name": "express",       "version": "4.18.1",  "ecosystem": "npm"},
  {"name": "spring-core",   "version": "5.3.20",  "ecosystem": "maven"},
  {"name": "django",        "version": "3.2.0",   "ecosystem": "pip"},
  {"name": "log4j-core",    "version": "2.14.1",  "ecosystem": "maven"}
]
```

### Inputs Used
`metadata.v2_dependencies` (structured versioned list)

### Outputs

```json
{
  "v2_cve_raw_findings": [
    {
      "package": "jsonwebtoken",
      "version": "8.5.1",
      "cve_id": "CVE-2022-23539",
      "cvss": 8.8,
      "severity": "HIGH",
      "description": "Secret key disclosure allows arbitrary JWT forgery"
    }
  ],
  "vulnerable_packages": [
    {"name": "jsonwebtoken", "version": "8.5.1", "cve": "CVE-2022-23539", "cvss": 8.8}
  ],
  "summary": {"total_findings": 2, "critical": 1, "high": 1, "medium": 0, "low": 0}
}
```

### Dependencies
None (independent)

---

## 21. Agent 17 — `v2_cicd_gate` (V2 Extension)

**File:** `security_framework/agents/v2_cicd_gate_agent.py`

### Purpose
**CI/CD security gate enforcer** — reads V2 DAST and SCA findings, enriches them with OWASP mapping, and evaluates a binary pass/fail gate for pipeline blocking.

### Step-by-Step Workflow

```
1. Read from shared_context:
   - shared_context["v2_dast_fuzzing"]["v2_fuzzing_raw_findings"]
   - shared_context["v2_sca_cve"]["v2_cve_raw_findings"]
2. If both are empty (agents not run):
   → Emit INFO finding: "V2 CI/CD gate: no upstream V2 findings to evaluate"
   → Return PASS gate
3. Reconstruct FuzzingFinding and CVEFinding objects from raw dicts
4. Run V2 RemediationAgent (v2_integration/remediation_agent.py):
   → Enriches findings with remediation guidance
   → Uses LLM reasoning if configured
5. Build OWASP category mapping via owasp_mapper.build_owasp_mapping
6. Evaluate gate rules:
   FAIL (exit_code=1) if: any CRITICAL finding exists
   FAIL (exit_code=1) if: more than 2 HIGH findings exist
   PASS (exit_code=0) otherwise
7. If gate FAILS → emit CRITICAL finding: "CI/CD pipeline must be blocked"
```

### Gate Rules

| Condition | Gate Status | Exit Code |
|-----------|------------|-----------|
| Any CRITICAL finding | FAIL | 1 |
| More than 2 HIGH findings | FAIL | 1 |
| Otherwise | PASS | 0 |

### Inputs Used
`shared_context["v2_dast_fuzzing"]["v2_fuzzing_raw_findings"]`, `shared_context["v2_sca_cve"]["v2_cve_raw_findings"]`

### Outputs

```json
{
  "cicd_gate": {
    "status": "FAIL",
    "exit_code": 1,
    "reason": "1 CRITICAL finding(s) detected — pipeline blocked.",
    "critical_count": 1,
    "high_count": 3,
    "medium_count": 4,
    "low_count": 1,
    "info_count": 0
  },
  "enriched_findings": [
    {
      "finding_id": "V2-001",
      "title": "BOLA: Unauthorized object access",
      "severity": "CRITICAL",
      "owasp_category": "API1:2023",
      "remediation": "Implement object-level authorization checks"
    }
  ],
  "owasp_mapping": {
    "API1:2023": ["V2-001", "V2-002"],
    "API4:2023": ["V2-003"]
  },
  "summary": {
    "total_findings": 8,
    "by_severity": {"CRITICAL": 1, "HIGH": 3, "MEDIUM": 4, "LOW": 0},
    "top_risks": ["BOLA", "Rate limiting absent", "Injection"]
  }
}
```

### Dependencies
`v2_dast_fuzzing` AND `v2_sca_cve` — **must run after both**

---

## 22. Risk Engine (Post-Pipeline)

**File:** `security_framework/risk_engine.py`

After all agents complete, `correlate_risk()` computes the final **correlated risk score** and overall severity for the pipeline report.

### Formula

```
Risk Score = (Σ(severity_weight × confidence) / N)  +  (criticality_weight × 8)  +  internet_exposure_uplift

Where:
  severity_weight: CRITICAL=80, HIGH=60, MEDIUM=40, LOW=20, INFO=10  (from SEVERITY_SCORES)
  confidence:      0.0–1.0 per finding (minimum clamped to 0.2)
  N:               total number of findings
  criticality_weight: low=1, medium=2, high=3, critical=4
  internet_exposure_uplift: +10 if internet_exposed=true
```

### Score to Severity Mapping (configurable via `config/settings`)

| Score Range | Severity |
|-------------|----------|
| ≥ 80 | CRITICAL |
| ≥ 60 | HIGH |
| ≥ 40 | MEDIUM |
| ≥ 20 | LOW |
| < 20 | INFO |

### Example (Guidewire PC scenario)
- 20 findings (mix of HIGH/MEDIUM) → baseline ≈ 45
- criticality=critical (weight=4) → +32
- internet_exposed=true → +10
- **Final score ≈ 87 → CRITICAL**

---

## 23. What Inputs Each Agent Handles

| Agent | Required Input | Enriched By | Optional for Richer Output |
|-------|---------------|-------------|---------------------------|
| `asset_discovery` | `artifact.*` | — | LLM |
| `recon` | `endpoint_tokens` | — | `SCAN_EXECUTION_ENABLED=true` |
| `threat_modeling` | `tech_context.auth`, `data_classification` | `asset_discovery` context | LLM |
| `sast_dast_orchestration` | `tech_context.languages` | — | LLM |
| `api_vulnerability_testing` | `endpoint_tokens` | — | LLM |
| `fuzzing_pentest_automation` | `endpoint_tokens`, `business_criticality` | — | LLM |
| `dependency_cve_analysis` | `tech_context.*`, `infra` | — | LLM |
| `zap_scan` | `endpoint_tokens` | `recon` live endpoints | `ZAP_API_URL`, `ZAP_API_KEY` |
| `nuclei_scan` | `endpoint_tokens` | `recon` live endpoints | `NUCLEI_TEMPLATES_DIR` |
| `burp_scan` | `endpoint_tokens` | `recon` live endpoints | `BURP_ENTERPRISE_URL`, `BURP_API_KEY` |
| `api_fuzz` | `endpoint_tokens` | `recon` live endpoints | `OPENAPI_SPEC_URL` |
| `findings_analysis` | All scan agent `shared_context` | — | — |
| `security_strategy` | All prior agent outputs | — | LLM *(critical for full documents)* |
| `remediation_dashboarding` | `all_findings` | — | LLM (enriched tickets) |
| `v2_dast_fuzzing` | `endpoint_tokens` | `v2_api_inventory` (structured) | — |
| `v2_sca_cve` | `dependencies` *(versioned list required)* | — | — |
| `v2_cicd_gate` | `v2_dast_fuzzing` + `v2_sca_cve` outputs | — | LLM (finding enrichment) |

---

## Quick Reference — Environment Variables

| Variable | Used By | Default | Description |
|----------|---------|---------|-------------|
| `SCAN_DRY_RUN` | zap, nuclei, burp, api_fuzz, recon | `"true"` | Skip real HTTP calls |
| `SCAN_EXECUTION_ENABLED` | zap, nuclei, burp, api_fuzz, recon | `"false"` | Enable live scanning |
| `ZAP_API_URL` | zap_scan | `""` | ZAP daemon URL |
| `ZAP_API_KEY` | zap_scan | `""` | ZAP API key |
| `ZAP_SCAN_DEPTH` | zap_scan | `5` | Spider crawl depth |
| `BURP_ENTERPRISE_URL` | burp_scan | `""` | Burp Enterprise URL |
| `BURP_API_KEY` | burp_scan | `""` | Burp API token |
| `NUCLEI_TEMPLATES_DIR` | nuclei_scan | `""` | Nuclei templates path |
| `OPENAPI_SPEC_URL` | api_fuzz | `""` | OpenAPI spec for parameter discovery |
| `LLM_PROVIDER` | all agents | `"none"` | LLM provider (gemini/openai/anthropic/groq) |
| `LLM_API_KEY` | all agents | `""` | LLM API key |
| `LLM_MODEL` | all agents | `""` | LLM model name |
| `ORCH_CONTINUE_ON_AGENT_ERROR` | orchestrator | `"true"` | Continue pipeline on agent failure |
| `ORCH_MAX_AGENT_RETRIES` | orchestrator | `1` | Max retries per failed agent |
| `ORCH_MAX_AGENTS_PER_RUN` | orchestrator | `14` | Max agents per pipeline run |

---

*End of Secure-Xi Agent Reference*
