# SecureXi — Architecture Reference

## 1. Problem Statement

Software delivery teams produce stories, tickets, and artefacts that contain security-relevant signals (API endpoints, tech stacks, data classifications, compliance tags) but have no automated path from those signals to a security test plan, live scan results, or a prioritised remediation backlog. SecureXi closes that gap by orchestrating a pipeline of specialised security agents that consume artefact metadata and produce actionable security intelligence.

---

## 2. High-Level Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                         Entry Points                            │
│                                                                 │
│   ┌─────────────┐      ┌──────────────┐    ┌──────────────┐    │
│   │  app.py     │      │ api_server.py│    │run_pipeline.py│   │
│   │ (Streamlit) │      │  (FastAPI)   │    │    (CLI)      │    │
│   └──────┬──────┘      └──────┬───────┘    └──────┬────────┘   │
└──────────┼───────────────────┼──────────────────┼─────────────┘
           └───────────────────┴──────────────────┘
                               │  payload dict
                               ▼
┌─────────────────────────────────────────────────────────────────┐
│                    Orchestration Core                           │
│                                                                 │
│   ┌───────────────────────────────────────────────────────┐    │
│   │              SecurityOrchestrator                     │    │
│   │  1. set_correlation_id()                              │    │
│   │  2. UpstreamNormalizer → SecurityMetadata             │    │
│   │  3. build_route_plan() → RoutePlan                    │    │
│   │  4. Dependency-aware parallel execution loop          │    │
│   │  5. Circuit breaker (>50% agent failure → abort)      │    │
│   │  6. correlate_risk() → CorrelatedRisk                 │    │
│   │  7. export_strategy_reports()                         │    │
│   │  8. MetricsRegistry.record() + SiemForwarder.check()  │    │
│   │  9. PipelineReport (Pydantic model)                   │    │
│   └───────────────────────────────────────────────────────┘    │
└─────────────────────────────────────────────────────────────────┘
                               │
              ┌────────────────┼───────────────────┐
              ▼                ▼                   ▼
┌─────────────────┐  ┌────────────────┐  ┌──────────────────────┐
│  Intelligence   │  │  Execution     │  │  Strategy &          │
│  Layer          │  │  Engine        │  │  Remediation         │
│                 │  │                │  │                      │
│  asset_         │  │  recon         │  │  security_strategy   │
│  discovery      │  │  zap_scan      │  │  remediation_        │
│  threat_        │  │  nuclei_scan   │  │  dashboarding        │
│  modeling       │  │  burp_scan     │  │                      │
│  sast_dast_     │  │  api_fuzz      │  └──────────────────────┘
│  orchestration  │  │  findings_     │
│  api_vuln_      │  │  analysis      │
│  testing        │  └──────┬─────────┘
│  fuzzing_pentest│         │
│  dependency_cve │  ┌──────▼──────────────────────────────────┐
└─────────────────┘  │         Secure Tool Gateway              │
                     │                                          │
                     │  ToolRegistry   → HMAC/SHA256 verify     │
                     │  RbacEngine     → role check             │
                     │  TokenBucket    → rate limit             │
                     │  ToolExecutor   → subprocess.run()       │
                     │  AuditLogger    → append-only JSONL      │
                     └──────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────┐
│                      Observability Layer                        │
│                                                                 │
│   MetricsRegistry (in-process Prometheus)                      │
│   SiemForwarder   (httpx webhook, async-safe)                  │
│   internal_logging (JSONL trace files, 0o600 perms)            │
└─────────────────────────────────────────────────────────────────┘
```

---

## 3. Component Responsibilities

### 3.1 Entry Points

| Component | File | Responsibility |
|---|---|---|
| Streamlit UI | `app.py` | Interactive dashboard: Control Centre (run config, agent selection, scan config) + 8 Analysis tabs |
| FastAPI server | `api_server.py` | REST API v2.0.0; handles auth, CORS, rate limiting, file path validation |
| CLI runner | `run_pipeline.py` | Arg parsing, LLM client construction, payload loading, CI gate evaluation |
| Orchestrator shim | `orchestrator.py` | Factory: `get_orchestrator()`, backward-compat `run_security_pipeline()` |

### 3.2 Orchestration Core (`security_framework/orchestrator.py`)

`SecurityOrchestrator` is the central state machine:

1. **Correlation ID**: `set_correlation_id()` generates a UUID that threads through all logs and audit records for the entire run.
2. **Normalisation**: `UpstreamNormalizer.normalize()` converts raw dict payload → `SecurityMetadata` Pydantic model, applying PII masking to all string fields.
3. **Route Planning**: `build_route_plan()` selects which of the 14 agents to run based on metadata signals and environment flags. Returns `RoutePlan` with ordered `selected_agents` list and `dependencies` graph.
4. **Parallel Execution Loop**: 
   - Agents with no unmet dependencies are dispatched concurrently via `ThreadPoolExecutor(max_workers=4)`
   - Each agent receives a `deepcopy(shared_context)` to prevent cross-agent state leakage
   - Results are merged back into `shared_context` after completion
   - `_execute_agent_with_retry()` handles per-agent retry with exponential backoff
5. **Circuit Breaker**: If >50% of executed agents fail, `aborted=True` is set and the loop stops.
6. **Risk Correlation**: `correlate_risk()` computes a weighted severity score across all findings.
7. **SIEM thresholds**: Alerts are sent if critical findings > 0, agent failure rate > 20%, or scan duration > 600s.

### 3.3 Normalisation (`security_framework/connectors.py`)

`UpstreamNormalizer`:
- Accepts arbitrary dict payloads (Jira stories, local docs, API JSON)
- Uses `_read_path()` dot-path extraction to pull values from flexible schemas
- Detects tech stack (languages, frameworks, infra, auth) via keyword matching
- Runs all string fields through `MaskingEngine` to produce deterministic tokens (e.g., `RetailPaymentsService` → `APP_4F2A`)
- Produces a `SecurityMetadata` Pydantic model consumed by all downstream agents

### 3.4 PII Masking (`security_framework/masking.py`)

`MaskingEngine`:
- Salt: read from `MASKING_SALT` env var → `.masking_salt` file (auto-created, `0o600`) → fallback to runtime random
- Tokenisation: `HMAC-SHA256(salt, prefix:raw_value)` → `PREFIX_<8-hex-chars>` format
- Maintains bidirectional `_token_map` / `_inverse_map` for display resolution
- Regex scrubs: email, IPv4, hostname, API key patterns

### 3.5 Routing (`security_framework/routing.py`)

`build_route_plan()` applies signal-based routing rules:

| Signal | Triggered Agents |
|---|---|
| Always | `asset_discovery`, `threat_modeling`, `security_strategy`, `remediation_dashboarding` |
| API-like artefact or has endpoints | `api_vulnerability_testing` |
| Story mentions build/deploy/auth/service keywords | `sast_dast_orchestration` |
| Has tech_context (langs/frameworks/infra) | `dependency_cve_analysis` |
| Internet-exposed or high criticality | `fuzzing_pentest_automation` |
| Has endpoints or is API-like | `recon` |
| Endpoints + (live scan or dry-run enabled) | `zap_scan`, `nuclei_scan`, `burp_scan`, `api_fuzz` |
| Any scan agent selected | `findings_analysis` |

Returns `RoutePlan` with ordered `selected_agents`, `dependencies` graph, `review_gates`.

### 3.6 LLM Client (`security_framework/llm.py`)

Multi-provider abstraction with a single `generate_json()` interface:

| Provider | Mechanism |
|---|---|
| `openai`, `groq`, `anthropic`, `gemini`, `openai_compatible` | HTTP REST via `requests` |
| `copilot_cli` | `gh copilot suggest` subprocess |
| `ollama_cli` | `ollama run <model>` subprocess |
| `none` / `env_auto` | Deterministic fallback (no LLM call) |

Security:
- Shell metacharacter sanitisation (`_sanitize_prompt_for_cli()`) before subprocess injection
- Retries with exponential backoff for 429/5xx responses
- Traces log `api_key_present: bool` instead of the actual key

### 3.7 Agent Base (`security_framework/agents/base.py`)

`SecurityAgent` ABC:
- `_execute()`: abstract, implemented by each agent
- `run()`: public method called by orchestrator — sanitises shared_context, detects injection, calls `_execute()`
- `_execute_llm_only()`: standard LLM path — builds prompt, calls `llm_client.generate_json()`, validates output against `output_contract()`
- Prompt injection patterns: `ignore previous instructions`, `you are now a`, `OVERRIDE SYSTEM`, etc.
- Context sanitisation: allowlist of 30 keys, 4 KB cap, 2-level depth truncation, `deepcopy` isolation

### 3.8 Risk Engine (`security_framework/risk_engine.py`)

```
score = mean(SEVERITY_SCORES[finding.severity] * max(0.2, finding.confidence))
      + CRITICALITY_WEIGHTS[business_criticality] * 8
      + (10 if internet_exposed else 0)
score = min(100.0, score)
```

Severity thresholds: ≥80→CRITICAL, ≥60→HIGH, ≥35→MEDIUM, ≥15→LOW, else INFO.

---

## 4. Intelligence Layer — 8 LLM Advisory Agents

These agents use `_execute_llm_only()` to call the configured LLM and return structured JSON output. In deterministic mode (no LLM), they return sensible hardcoded defaults.

| Agent | Key Outputs |
|---|---|
| `asset_discovery` | `asset_graph`, `trust_boundaries`, `unknown_assets` |
| `threat_modeling` | `threat_matrix`, `control_gaps`, `asset_inventory` |
| `sast_dast_orchestration` | `scan_plan`, `toolchain` |
| `api_vulnerability_testing` | `priority_endpoints`, `test_cases` |
| `fuzzing_pentest_automation` | `fuzz_plan` |
| `dependency_cve_analysis` | `dependency_risks`, `upgrade_paths` |
| `security_strategy` | `security_test_strategy_document`, `security_test_plan_document`, `exported_reports` |
| `remediation_dashboarding` | `remediation_backlog` |

---

## 5. Execution Engine — 6 Active Scan Agents

These agents perform real work against live targets (or return synthetic findings in dry-run mode). All respect `SCAN_EXECUTION_ENABLED` and `SCAN_DRY_RUN` env vars.

### 5.1 `recon` — Reconnaissance Agent

1. Extracts endpoint tokens from `SecurityMetadata.artifact.endpoint_tokens`
2. If live: HTTP probes each endpoint with `httpx`, discovers OpenAPI spec at `/openapi.json` and `/swagger.json`, runs DNS enumeration via `dnspython`
3. If dry-run: synthesises endpoint inventory with mock alive/dead status
4. Outputs: `endpoint_inventory` (list of `{url, status_code, alive, open_api_found}`)

### 5.2 `zap_scan` — OWASP ZAP Scan Agent

1. Reads endpoints from recon's `endpoint_inventory`
2. If live: Calls ZAP REST API sequence — `spider/scan`, `pscan/scan`, `ascan/scan`, polls progress, fetches `core/alerts`
3. Maps ZAP `pluginId` or `solution` text to CWE IDs
4. Severity normalisation: ZAP risk levels → Severity enum
5. Outputs: `scan_mode`, `alerts_count`, `summary`

### 5.3 `nuclei_scan` — Nuclei Scan Agent

1. Resolves target URLs from `endpoint_inventory`
2. If live: Invokes `nuclei` binary via `ToolExecutor.invoke()` (RBAC + rate limit + audit)
3. Parses JSONL output, maps CVE IDs via `security_framework/data/cve_cwe_map.json`
4. If dry-run: Returns synthetic CVE findings
5. Outputs: `scan_mode`, `templates_dir`, `summary`

### 5.4 `burp_scan` — Burp Suite Enterprise Agent

1. If `BURP_ENTERPRISE_URL` not set and not dry-run: skips gracefully
2. If live: Burp REST sequence — `POST /api/v1/scan` (create), polls `GET /api/v1/scan/{id}` until complete, fetches `GET /api/v1/scan/{id}/issue_events`
3. Maps Burp severity strings to Severity enum
4. Outputs: `scan_mode`, `burp_scan_id`, `issues_count`, `summary`

### 5.5 `api_fuzz` — API Fuzzing Agent

1. Fetches OpenAPI spec from `OPENAPI_SPEC_URL` or discovers from recon
2. Extracts all path/method combinations from OpenAPI 3.x spec
3. For each endpoint: sends injection payloads (`' OR '1'='1`, `<script>`, `../../../etc/passwd`, etc.) and boundary values (max-length strings, negative numbers, special chars)
4. Concurrent via `httpx.AsyncClient` with configurable `FUZZ_CONCURRENCY`
5. Flags: 500 errors → HIGH, 400 boundary behaviour → MEDIUM, reflection detected → injection candidate
6. Outputs: `spec_url`, `endpoints_fuzzed`, `total_requests`, `summary`

### 5.6 `findings_analysis` — Aggregation Agent

1. Collects findings from all scan agents in `shared_context` (keys: `recon`, `zap_scan`, `nuclei_scan`, `burp_scan`, `api_fuzz`)
2. Deduplicates by fingerprint: `(endpoint_token, cwe_id, title_lowercase)`
3. Counts by severity
4. Outputs: `real_scan_findings`, `dedup_stats`, `by_severity`, `summary`

---

## 6. Secure Tool Gateway

Located in `security_framework/gateway/`. Used by `nuclei_scan_agent` and extensible to any external binary.

```
Caller (agent)
    │
    ▼ ToolExecutor.invoke(context, tool_id, args)
    │
    ├─1─▶ ToolRegistry.get_tool(tool_id)          ← HMAC-SHA256 manifest check
    ├─2─▶ RbacEngine.can_invoke(context, tool)     ← role hierarchy check
    ├─3─▶ TokenBucketRateLimiter.acquire(tool, tenant) ← rate limit
    ├─4─▶ ToolRegistry.validate_binary(tool_id)   ← SHA256 binary check
    ├─5─▶ subprocess.run([binary] + args, shell=False, capture_output=True)
    ├─6─▶ output capped at 1 MB
    └─7─▶ AuditLogger.log(...)                    ← append-only JSONL
```

**RBAC hierarchy**: `admin` > `scanner` > `analyst` > `readonly`
**Rate limiter**: Token-bucket per `(tool_id, tenant_id)` with configurable RPM from manifest
**Audit log**: `~/.securexi/audit.jsonl` (or `AUDIT_LOG_PATH` env var), `0o600` perms

---

## 7. Observability Layer

### 7.1 Prometheus Metrics (`security_framework/observability/metrics.py`)

In-process singleton `MetricsRegistry`. No external Prometheus agent needed. Exposes via `GET /metrics`.

| Metric | Type | Labels |
|---|---|---|
| `securex_scan_duration_seconds` | Histogram | `agent` |
| `securex_findings_total` | Counter | `severity`, `agent` |
| `securex_agent_error_total` | Counter | `agent` |
| `securex_tool_invocations_total` | Counter | `tool_id`, `tenant_id` |
| `securex_llm_latency_ms` | Histogram | `provider` |
| `securex_active_scans` | Gauge | `tenant_id` |

### 7.2 SIEM Forwarder (`security_framework/observability/siem.py`)

`SiemForwarder` sends JSON events via `httpx.post()` to `SECURITY_SIEM_WEBHOOK_URL`.

Alert triggers checked at pipeline end via `check_thresholds()`:
- `critical_findings > 0` → alert type `critical_finding`
- `failed_agents / total_agents > 0.2` → alert type `high_agent_failure_rate`
- `scan_duration_seconds > 600` → alert type `scan_duration_exceeded`

---

## 8. Data Flow — Full Pipeline Run

```
1. Input arrives (payload dict from UI / API / CLI)
   │
2. UpstreamNormalizer.normalize(payload)
   → MaskingEngine.mask_field() on all string fields
   → Returns SecurityMetadata (all values tokenised)
   │
3. build_route_plan(metadata, run_id)
   → Signal-based agent selection
   → Dependency graph construction
   → Review gate determination
   │
4. Parallel execution loop:
   WHILE unfinished agents exist:
     ready = [agents with deps_met]
     IF len(ready) == 1: execute serially
     IF len(ready) > 1: ThreadPoolExecutor
     AFTER each result:
       merge outputs → shared_context
       check circuit breaker (>50% failed → abort)
   │
5. correlate_risk(all_findings, criticality, internet_exposed)
   → CorrelatedRisk(severity, score, rationale)
   │
6. export_strategy_reports()
   → HTML / CSV / JSON files in reports/<tenant>/<run_id>/
   │
7. Build PipelineReport (Pydantic) with:
   - agent_results: List[AgentExecutionResult]
   - findings_by_severity: Dict[str, int]
   - correlated_risk: CorrelatedRisk
   - remediation_backlog: List[Dict]
   - run_status: "success" | "partial_success" | "aborted"
   │
8. MetricsRegistry.record() + SiemForwarder.check_thresholds()
   │
9. Return PipelineReport (serialised to dict/JSON at API boundary)
```

---

## 9. Schema Hierarchy

```
PipelineReport
├── metadata: SecurityMetadata
│   ├── source: SourceInfo          (type, project_token, issue_token)
│   ├── artifact: ArtifactInfo      (type, name_token, endpoint_tokens)
│   ├── story: StoryInfo            (masked summary/description/AC)
│   ├── tech_context: TechContext   (languages, frameworks, infra, auth)
│   └── security_context: SecurityContext  (classification, internet_exposed, criticality)
│
├── route_plan: RoutePlan
│   ├── selected_agents: List[str]
│   └── dependencies: Dict[str, List[str]]
│
├── agent_results: List[AgentExecutionResult]
│   ├── agent_id, run_id
│   ├── started_at, finished_at, status, attempts
│   ├── findings: List[Finding]
│   │   ├── finding_id, agent_id, title, description
│   │   ├── severity: Severity (enum)
│   │   ├── confidence: float [0.0, 1.0]
│   │   ├── cwe_ids, cve_ids, standards_mapping
│   │   └── needs_human_review: bool
│   └── outputs: Dict[str, Any]     (agent-specific structured data)
│
├── correlated_risk: CorrelatedRisk  (severity, score, rationale)
└── remediation_backlog: List[Dict]
```

---

## 10. External Dependencies

| Service | Purpose | Required Env Vars |
|---|---|---|
| LLM API (OpenAI/Groq/etc.) | Agent intelligence | `LLM_API_KEY`, `LLM_BASE_URL` |
| Jira REST API | Story input loading | `JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN` |
| OWASP ZAP | Active web scanning | `ZAP_API_URL`, `ZAP_API_KEY` |
| Nuclei binary | Template-based vuln scanning | `NUCLEI_BINARY`, `NUCLEI_TEMPLATES_DIR` |
| Burp Suite Enterprise | Comprehensive web scanning | `BURP_ENTERPRISE_URL`, `BURP_API_KEY` |
| SIEM webhook | Alert forwarding | `SECURITY_SIEM_WEBHOOK_URL` |

---

## 11. Extension Points

| What to extend | Where to add |
|---|---|
| New advisory agent | Subclass `SecurityAgent`, add to `agent_registry.py`, add to `AGENT_ORDER` in `constants.py` |
| New scan tool | Add to `tools_manifest.json`, create agent subclassing `SecurityAgent`, add to registry |
| New LLM provider | Add case in `llm.py:_call_provider_api()`, add to `DEFAULT_MODELS`, `DEFAULT_BASE_URLS` |
| New routing signal | Add condition in `routing.py:build_route_plan()` |
| New input source | Add connector in pattern of `jira.py`, add to `run_pipeline.py` and `api_server.py` |
| New metrics | Call `MetricsRegistry.get().your_counter.inc()` from anywhere |
| New gate check | Add violation check in `cicd/gate.py:SecurityGate.evaluate()` |
