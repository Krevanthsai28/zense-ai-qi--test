# SecureXi — REST API Reference

**Base URL**: `http://localhost:8000`  
**API Version**: 2.0.0  
**OpenAPI docs**: `http://localhost:8000/docs`

---

## Authentication

All endpoints except `/health` and `/metrics` require authentication when auth is configured.

### API Key

```http
X-API-Key: <your-GATEWAY_API_KEY>
```

### JWT Bearer Token

```http
Authorization: Bearer <jwt-token>
```

JWT tokens must be signed with `JWT_SECRET` using algorithm `HS256`. The `sub` claim is used as the caller identity.

**Auth is disabled** (all requests pass) if both `GATEWAY_API_KEY` and `JWT_SECRET` are unset — backward compatibility mode.

### Error Responses

```json
// 401 Unauthorized
{ "detail": "Authentication required. Provide X-API-Key header or Authorization: Bearer <token>." }

// 401 Invalid key
{ "detail": "Invalid API key" }

// 401 Invalid JWT
{ "detail": "Invalid or expired JWT token" }

// 403 Path not allowed
{ "detail": "File path not within allowed directories." }

// 429 Rate limited
{ "detail": "Rate limit exceeded: 60 per 1 minute" }
```

---

## Rate Limiting

Default: **60 requests per minute** per IP address (via `slowapi`). Applies to all endpoints that require auth. Returns HTTP 429 on breach.

---

## Endpoints

---

### `GET /health`

Liveness check. No authentication required.

**Response** `200 OK`
```json
{ "status": "ok" }
```

---

### `GET /metrics`

Prometheus text format metrics exposition. No authentication required.

**Response** `200 OK` (Content-Type: `text/plain`)
```
# HELP securex_scan_duration_seconds_sum
securex_scan_duration_seconds_sum{agent="zap_scan"} 45.3
securex_scan_duration_seconds_count{agent="zap_scan"} 2
# HELP securex_findings_total
securex_findings_total{severity="HIGH",agent="zap_scan"} 3.0
securex_agent_error_total{agent="nuclei_scan"} 1.0
securex_tool_invocations_total{tool_id="nuclei",tenant_id="ACME"} 1.0
securex_llm_latency_ms_sum{provider="groq"} 1240.5
securex_active_scans{tenant_id="ACME"} 0.0
```

---

### `GET /agents`

Lists all registered agents and the prompt registry.

**Auth**: Required

**Response** `200 OK`
```json
{
  "agents": [
    "asset_discovery",
    "threat_modeling",
    "sast_dast_orchestration",
    "api_vulnerability_testing",
    "fuzzing_pentest_automation",
    "dependency_cve_analysis",
    "recon",
    "zap_scan",
    "nuclei_scan",
    "burp_scan",
    "api_fuzz",
    "findings_analysis",
    "security_strategy",
    "remediation_dashboarding"
  ],
  "prompt_registry": ["asset_discovery", "threat_modeling", "..."]
}
```

---

### `GET /prompts`

Returns all agent prompts and the global system prompt.

**Auth**: Required

**Response** `200 OK`
```json
{
  "global_system_prompt": "You are SecureXi...",
  "agent_prompts": {
    "asset_discovery": "Analyse the application...",
    "threat_modeling": "Identify threats...",
    "...": "..."
  }
}
```

---

### `GET /llm/config`

Returns the active LLM configuration (with API key censored).

**Auth**: Required

**Response** `200 OK`
```json
{
  "provider": "groq",
  "model": "llama-3.1-8b-instant",
  "api_key": "***",
  "base_url": "https://api.groq.com/openai/v1",
  "timeout_seconds": 45,
  "is_enabled": true
}
```

---

### `POST /run`

Runs the security pipeline with a raw JSON payload.

**Auth**: Required

**Request Body**:
```json
{
  "tenant_id": "ACME",
  "payload": {
    "source_type": "jira",
    "project": "SEC",
    "issue_key": "SEC-123",
    "summary": "Implement OAuth login and payments API",
    "description": "...",
    "acceptance_criteria": ["Token expiry 15 min", "MFA for admin"],
    "artifact_type": "api",
    "application_name": "RetailPaymentsService",
    "services": ["AuthGateway", "PaymentsCore"],
    "api_inventory": ["/v1/auth/login", "/v1/payments/transfer"],
    "tags": ["pci", "internet-exposed"],
    "tech_stack": {
      "languages": ["python"],
      "frameworks": ["fastapi"],
      "infra": ["kubernetes", "aws"],
      "auth": ["oauth2", "jwt"]
    },
    "security_context": {
      "data_classification": "confidential",
      "internet_exposed": true,
      "business_criticality": "high",
      "deployment_env": "production"
    }
  },
  "llm": {
    "provider": "groq",
    "model": "llama-3.1-8b-instant",
    "api_key": "gsk_...",
    "base_url": "",
    "timeout_seconds": 45
  }
}
```

**Fields**:

| Field | Type | Required | Description |
|---|---|---|---|
| `tenant_id` | string | No (default: `TENANT_DEFAULT`) | Tenant namespace for report storage |
| `payload` | object | Yes | Artefact data (flexible schema) |
| `payload.source_type` | string | No | `jira` \| `github` \| `custom` |
| `payload.application_name` | string | No | App name (will be tokenised) |
| `payload.api_inventory` | array[string] | No | List of API endpoint paths |
| `payload.tech_stack` | object | No | `{languages, frameworks, infra, auth}` |
| `payload.security_context` | object | No | `{data_classification, internet_exposed, business_criticality}` |
| `llm` | object \| null | No | LLM override; if null, uses env-configured LLM |
| `llm.provider` | string | No | `openai` \| `groq` \| `anthropic` \| `gemini` \| `openai_compatible` \| `copilot_cli` \| `ollama_cli` \| `none` |

**Response** `200 OK` — `PipelineReport` object:

```json
{
  "run_id": "RUN_4F3A2B1C9D",
  "run_status": "success",
  "failed_agents": [],
  "started_at": "2026-04-22T08:00:00.000Z",
  "finished_at": "2026-04-22T08:01:23.456Z",
  "duration_seconds": 83.456,
  "content_source_mode": "llm",
  "llm_provider": "groq",
  "llm_model": "llama-3.1-8b-instant",
  "total_findings": 12,
  "findings_by_severity": {
    "CRITICAL": 1,
    "HIGH": 3,
    "MEDIUM": 5,
    "LOW": 2,
    "INFO": 1
  },
  "correlated_risk": {
    "severity": "HIGH",
    "score": 72.5,
    "rationale": ["12 findings contributed...", "Business criticality weight: 3", "Internet exposure uplift (+10)"]
  },
  "metadata": {
    "tenant_id": "ACME",
    "source": { "type": "jira", "project": "PRJ_3F2A", "issue_token": "ISSUE_9B1C" },
    "artifact": {
      "type": "api",
      "name_token": "APP_4F2A",
      "endpoint_tokens": ["API_3F9A", "API_8B2C"]
    },
    "tech_context": { "languages": ["python"], "frameworks": ["fastapi"], "auth": ["oauth2", "jwt"] },
    "security_context": { "data_classification": "confidential", "internet_exposed": true, "business_criticality": "high" }
  },
  "route_plan": {
    "run_id": "RUN_4F3A2B1C9D",
    "selected_agents": ["asset_discovery", "threat_modeling", "..."],
    "dependencies": { "threat_modeling": ["asset_discovery"], "...": ["..."] },
    "review_gates": ["block_release_on_unresolved_high_critical"]
  },
  "agent_results": [
    {
      "agent_id": "asset_discovery",
      "run_id": "RUN_4F3A2B1C9D",
      "started_at": "2026-04-22T08:00:01.000Z",
      "finished_at": "2026-04-22T08:00:03.500Z",
      "status": "completed",
      "attempts": 1,
      "error": "",
      "findings": [
        {
          "finding_id": "FIND_4F2A3B1C",
          "agent_id": "asset_discovery",
          "title": "Unauthenticated endpoint detected",
          "description": "The /v1/payments/transfer endpoint...",
          "severity": "HIGH",
          "confidence": 0.85,
          "category": "authentication",
          "asset_token": "APP_4F2A",
          "endpoint_token": "API_3F9A",
          "cwe_ids": ["CWE-306"],
          "cve_ids": [],
          "standards_mapping": ["OWASP-API2", "NIST-AC-3"],
          "evidence_refs": ["endpoint_analysis"],
          "remediation": "Implement Bearer token authentication...",
          "needs_human_review": false
        }
      ],
      "outputs": {
        "asset_graph": { "nodes": [...], "edges": [...] },
        "trust_boundaries": [...],
        "summary": { "total_findings": 3, "overall_risk": "high" }
      }
    }
  ],
  "remediation_backlog": [
    {
      "ticket_key": "AUTO-SEC-1001",
      "title": "Unauthenticated endpoint detected",
      "severity": "high",
      "sla": "72h",
      "owner_role": "appsec_champion",
      "verification": "security_retest_required",
      "linked_findings": ["FIND_4F2A3B1C"],
      "remediation": "Implement Bearer token authentication...",
      "category": "authentication"
    }
  ]
}
```

---

### `POST /run/source/local-file`

Runs the pipeline loading input from a local file path (JSON, PDF, Markdown, YAML, etc.).

**Auth**: Required  
**Path restriction**: The `file_path` must be within `ALLOWED_FILE_DIRS` (defaults to current working directory).

**Request Body**:
```json
{
  "tenant_id": "ACME",
  "file_path": "/data/story.json",
  "llm": null
}
```

| Field | Type | Required | Description |
|---|---|---|---|
| `tenant_id` | string | No | Tenant namespace |
| `file_path` | string | Yes | Absolute or relative file path |
| `llm` | object \| null | No | LLM override |

**Supported file types**: `.json`, `.pdf`, `.txt`, `.md`, `.rst`, `.csv`, `.yaml`, `.yml`, `.html`, `.xml`, `.log`, GitHub URL

**Response**: Same `PipelineReport` structure as `POST /run`, plus:
```json
{
  "input_source": {
    "type": "local_file",
    "file_path": "/data/story.json"
  }
}
```

**Error Responses**:
```json
// 403 path outside allowed directories
{ "detail": "File path not within allowed directories." }
```

---

### `POST /run/source/jira`

Runs the pipeline by fetching a Jira issue.

**Auth**: Required

**Request Body**:
```json
{
  "tenant_id": "ACME",
  "issue_key": "SEC-123",
  "jira_base_url": "https://company.atlassian.net",
  "jira_email": "user@company.com",
  "jira_api_token": "ATATT3x...",
  "jira_bearer_token": "",
  "jira_verify_ssl": true,
  "jira_acceptance_fields": ["customfield_10100"],
  "llm": null
}
```

| Field | Type | Required | Description |
|---|---|---|---|
| `issue_key` | string | Yes | Jira issue key, e.g. `SEC-123` |
| `jira_base_url` | string | Yes | Jira base URL |
| `jira_email` | string | No | Email for API token auth |
| `jira_api_token` | string | No | Jira API token |
| `jira_bearer_token` | string | No | Bearer token (alternative to email+token) |
| `jira_verify_ssl` | boolean | No (default: true) | SSL certificate verification |
| `jira_acceptance_fields` | array[string] | No | Custom field IDs for acceptance criteria |

**Response**: Same `PipelineReport` structure plus:
```json
{
  "input_source": {
    "type": "jira",
    "issue_key": "SEC-123",
    "jira_base_url": "https://company.atlassian.net"
  }
}
```

---

## Request/Response Examples (curl)

### Full pipeline with Groq LLM

```bash
curl -X POST http://localhost:8000/run \
  -H "X-API-Key: my-secret-key" \
  -H "Content-Type: application/json" \
  -d '{
    "tenant_id": "PROD",
    "payload": {
      "source_type": "custom",
      "application_name": "UserAuthService",
      "api_inventory": ["/api/v1/login", "/api/v1/token/refresh", "/api/v1/users/me"],
      "tech_stack": {
        "languages": ["python"],
        "frameworks": ["fastapi"],
        "auth": ["jwt", "oauth2"]
      },
      "security_context": {
        "data_classification": "confidential",
        "internet_exposed": true,
        "business_criticality": "high"
      }
    },
    "llm": {
      "provider": "groq",
      "model": "llama-3.1-8b-instant",
      "api_key": "gsk_xxx",
      "timeout_seconds": 60
    }
  }'
```

### JWT-authenticated request

```bash
# Generate a token (example using Python)
python3 -c "
import jwt
token = jwt.encode({'sub': 'pipeline-automation', 'exp': 9999999999}, 'my-jwt-secret', algorithm='HS256')
print(token)
"

curl -X POST http://localhost:8000/run \
  -H "Authorization: Bearer eyJ..." \
  -H "Content-Type: application/json" \
  -d '{"tenant_id": "CI", "payload": {...}}'
```

### Run from Jira

```bash
curl -X POST http://localhost:8000/run/source/jira \
  -H "X-API-Key: my-secret-key" \
  -H "Content-Type: application/json" \
  -d '{
    "tenant_id": "SPRINT42",
    "issue_key": "SEC-456",
    "jira_base_url": "https://mycompany.atlassian.net",
    "jira_email": "secops@mycompany.com",
    "jira_api_token": "ATATT3xFfGF..."
  }'
```

### Check Prometheus metrics

```bash
curl http://localhost:8000/metrics
```

---

## Payload Schema — Flexible Input Fields

The `/run` payload accepts a flexible dict. Recognised fields:

| Field | Type | Effect |
|---|---|---|
| `source_type` | string | `jira` \| `github` \| `azure_devops` \| `zephyr` \| `custom` |
| `project` | string | Project key (tokenised) |
| `issue_key` | string | Issue identifier |
| `summary` | string | Story summary |
| `description` | string | Story description |
| `acceptance_criteria` | array[string] | Acceptance criteria list |
| `artifact_type` | string | `api` \| `web_app` \| `mobile_app` \| `microservice` \| `data_pipeline` |
| `application_name` | string | Application name (tokenised) |
| `services` | array[string] | Service names (tokenised) |
| `api_inventory` | array[string] | Endpoint paths |
| `tech_stack.languages` | array[string] | e.g. `["python", "typescript"]` |
| `tech_stack.frameworks` | array[string] | e.g. `["fastapi", "react"]` |
| `tech_stack.infra` | array[string] | e.g. `["kubernetes", "aws"]` |
| `tech_stack.auth` | array[string] | e.g. `["oauth2", "jwt"]` |
| `security_context.data_classification` | string | `public` \| `internal` \| `confidential` \| `restricted` |
| `security_context.internet_exposed` | boolean | Enables internet exposure risk uplift |
| `security_context.business_criticality` | string | `low` \| `medium` \| `high` \| `critical` |
| `security_context.deployment_env` | string | e.g. `production` |
| `tags` | array[string] | e.g. `["pci", "internet-exposed"]` |

Unknown fields are preserved (Pydantic `extra="allow"`) and may be used in future routing logic.

---

## Error Codes Summary

| Code | Condition |
|---|---|
| 200 | Success |
| 400 | Malformed request body |
| 401 | Missing or invalid authentication |
| 403 | File path outside allowed directories |
| 422 | Pydantic validation error in request body |
| 429 | Rate limit exceeded |
| 500 | Internal server error (agent or LLM failure) |
