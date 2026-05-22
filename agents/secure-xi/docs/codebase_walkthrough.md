# SecureXi — Codebase Walkthrough

A file-by-file guide to every significant module in the SecureXi platform.

---

## Root Files

### `app.py` — Streamlit UI (≈ 2 100 lines)

The primary user interface. Divided into two logical sections:

**Control Centre** (shown when `st.session_state.ui_page == "Control Center"`):
- Left column: Tenant ID, LLM Setup tab (provider/model/key/base-URL), Input Setup tab (Manual JSON / Jira / Local Doc), Scan Config tab (appears when scan agents are selected — ZAP URL/key, Nuclei templates dir, Burp URL/key, OpenAPI spec URL, fuzz concurrency)
- Right column: Agent Selection panel with two layers:
  - Advisory agent checkboxes (always visible)
  - Scan agent sub-checkboxes (visible only when `api_vulnerability_testing` is checked)
- Run button → progress callback → `SecurityOrchestrator.run()` → redirect to Analysis Dashboard

**Analysis Dashboard** (shown when report exists) — 8 tabs:

| Tab | Content |
|---|---|
| Executive View | KPI metrics, routed agent table, severity bar chart, run summary |
| Findings Explorer | Global findings table with severity filter + detail drill-down |
| **Vulnerability Findings** | Per-agent sub-tabs showing scan findings with overview metrics, severity strip, filter, table, detail |
| Remediation Board | Remediation backlog table + item detail |
| Strategy Studio | 9 sub-tabs: Overview, Scope, Strategy Findings, Threat Mapping, Tool Matrix, Coverage, Criteria, Estimation, Generated Files |
| Download Center | JSON, CSV, Excel, PDF, Word export buttons |
| Source Trace | Raw payload + run metadata |
| Agent Sections | Per-agent raw output with findings table + output key expanders |

**Key helper functions:**
- `_flatten_findings()`: flattens all agent findings into a uniform list, resolving tokens via `id_resolution` map
- `_report_display()`: extracts the human-readable display trace from `metadata.raw_trace`
- `_score_chip()`: renders coloured risk score badge HTML
- `_badge()`: renders severity badge HTML
- `_agent_touch_rows()`: expands agent results into a summary table
- `_strategy_risk_and_estimation()`: merges strategy doc + test plan doc into a single risk + effort view
- `_build_remediation_fallback_from_findings()`: synthesises remediation items if backlog is empty

**Scan config wiring:**
Before `orchestrator.run()`, UI values are injected into `os.environ`:
```python
os.environ["SCAN_EXECUTION_ENABLED"] = "true" if scan_execution_enabled else "false"
os.environ["ZAP_API_URL"] = st.session_state.get("cc_zap_api_url", "")
# ... etc.
```

---

### `api_server.py` — FastAPI REST API

FastAPI application at version `2.0.0`.

**Authentication** (`_verify_auth` dependency):
- `/health` and `/metrics` are always public
- If neither `GATEWAY_API_KEY` nor `JWT_SECRET` is set → all requests pass (backward compat)
- `X-API-Key` header checked against `GATEWAY_API_KEY`
- `Authorization: Bearer <token>` decoded via `python-jose` with `JWT_SECRET`
- Returns 401 on invalid credentials

**Path validation** (`_validate_file_path`):
```python
resolved = Path(file_path).resolve()
# must be relative_to one of ALLOWED_FILE_DIRS
# raises 403 if not
```

**Endpoints:**

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/health` | None | Liveness check |
| GET | `/metrics` | None | Prometheus text format |
| GET | `/agents` | Required | List registered agents |
| GET | `/prompts` | Required | List agent prompts |
| GET | `/llm/config` | Required | Current LLM config |
| POST | `/run` | Required | Run with JSON payload |
| POST | `/run/source/local-file` | Required | Run from local file |
| POST | `/run/source/jira` | Required | Run from Jira issue |

**Rate limiting**: `slowapi` at 60 req/min per IP (conditional import — degrades gracefully if not installed).

---

### `orchestrator.py` — Factory Shim

A thin wrapper around `security_framework.orchestrator.SecurityOrchestrator`:
- `get_orchestrator(llm_client=None)` → `SecurityOrchestrator`
- `run_security_pipeline(...)` → backward-compatible function for older callers

---

### `run_pipeline.py` — CLI Entry Point

`argparse`-based CLI with these argument groups:
- `--source`: `payload_json` | `jira` | `local_doc`
- `--input`: file path or URL
- `--tenant`: tenant ID
- `--output`: optional output JSON file
- `--jira-*`: Jira connection settings
- `--llm-*`: LLM provider, model, key, URL, timeout
- `--gate`: evaluate CI/CD gate; exit 1 on violation
- `--scan-agents`: comma-separated scan agent IDs
- `--dry-run`: sets `SCAN_DRY_RUN=true`

`_build_llm_client()` merges CLI flags → env vars → defaults to assemble `LlmConfig`. `_load_payload()` dispatches to the appropriate loader.

`_cli_progress()` logs agent lifecycle events to `LOGGER`.

Gate evaluation after run:
```python
if args.gate:
    result = SecurityGate().evaluate(report)
    if not result.passed:
        for v in result.violations:
            print(f"GATE VIOLATION: {v}", file=sys.stderr)
        sys.exit(1)
```

---

## `security_framework/` — Core Library

### `schemas.py` — Data Contracts

All pipeline types as Pydantic v2 models with `model_config = ConfigDict(extra="allow")` (survives unexpected fields).

**Key types:**
- `SecurityMetadata`: root context object passed to every agent
- `Finding`: individual security finding with `finding_id`, `severity`, `confidence`, `cwe_ids`, `standards_mapping`, `needs_human_review`
- `AgentExecutionResult`: result of one agent run including `started_at`, `finished_at`, `findings`, `outputs`
- `PipelineReport`: full pipeline output; `model_dump(mode="json")` is the API/UI response
- `RoutePlan`: which agents to run and their dependency graph
- `CorrelatedRisk`: aggregated risk score and severity

`SEVERITY_SCORES`: `{CRITICAL: 100, HIGH: 75, MEDIUM: 45, LOW: 20, INFO: 5}` — used by risk engine.

---

### `constants.py` — Global Constants

```python
AGENT_ORDER = [
    "asset_discovery", "threat_modeling", "sast_dast_orchestration",
    "api_vulnerability_testing", "fuzzing_pentest_automation", "dependency_cve_analysis",
    "recon", "zap_scan", "nuclei_scan", "burp_scan", "api_fuzz", "findings_analysis",
    "security_strategy", "remediation_dashboarding",
]

DEFAULT_COMPLIANCE_BY_CLASSIFICATION = {
    "confidential": ["owasp_asvs", "nist_ssdf", "iso27001"],
    "restricted": ["owasp_asvs", "nist_ssdf", "iso27001", "pci_dss"],
    ...
}

CRITICALITY_WEIGHTS = {"low": 1, "medium": 2, "high": 3, "critical": 4}
```

---

### `connectors.py` — UpstreamNormalizer

Converts raw dict payloads into `SecurityMetadata`. Design decisions:
- `_read_path(payload, "tech_stack.languages")` supports nested dot-path access, making the connector schema-agnostic
- `_first_non_empty()` tries multiple field paths in order — critical for supporting both Jira and custom payload formats
- Tech stack detection via `LANGUAGE_KEYWORDS`, `FRAMEWORK_KEYWORDS`, `INFRA_KEYWORDS`, `AUTH_KEYWORDS` keyword mapping
- Endpoint extraction: reads `api_inventory` list and normalises each item
- Compliance tags driven by `DEFAULT_COMPLIANCE_BY_CLASSIFICATION[data_classification]` + explicit tags from payload
- `raw_trace`: stores display-friendly (un-masked) values alongside the masked metadata for UI rendering

**Hidden assumption**: Endpoint tokens are derived from raw endpoint strings (e.g., `"/v1/payments/transfer"`) masked to tokens like `"API_3F9AC"`. Display resolution in UI uses `_inverse_map` stored in `metadata.raw_trace.display.id_resolution`.

---

### `masking.py` — PII Tokenisation

```python
def _tokenize(self, raw: str, prefix: str) -> str:
    key = f"{prefix}:{raw}"
    if key not in self._token_map:
        digest = hashlib.sha256(f"{self.salt}:{key}".encode()).hexdigest()[:8].upper()
        token = f"{prefix}_{digest}"
        self._token_map[key] = token
        self._inverse_map[token] = raw
    return self._token_map[key]
```

**Risk**: The salt must be consistent across runs for tokens to remain stable. If the salt file is deleted or `MASKING_SALT` changes, old tokens become unresolvable. In production, pin `MASKING_SALT` in a secrets manager.

---

### `llm.py` — LLM Client

`LlmConfig` dataclass:
- `provider`, `model`, `api_key`, `base_url`, `timeout_seconds`, `max_retries`
- `normalized_provider`: normalises aliases (e.g., `"env_auto"` → detects from env vars)
- `is_enabled`: False if provider is `"none"` or required credentials are missing
- `safe_dict()`: returns config dict with `api_key` censored

`LlmClient.generate_json(system_prompt, user_prompt) -> dict`:
1. CLI providers: sanitise prompts, write to `tempfile`, invoke via `subprocess.run()`
2. REST providers: `requests.post()` with retry on 429/5xx
3. Parses JSON from response (strips markdown code fences if present)
4. Traces: `trace_event()` records `api_key_present: bool`, `system_prompt_length`, `user_prompt_length`

**Important**: The `env_auto` provider reads these env vars in priority order: `OPENAI_API_KEY` → `GROQ_API_KEY` → `ANTHROPIC_API_KEY` → `GEMINI_API_KEY` → `COPILOT_CLI_CMD` → `OLLAMA_CLI_CMD`.

---

### `routing.py` — Route Planning

`build_route_plan()` is purely functional — no side effects. All decisions from `SecurityMetadata` fields.

Dependency graph (relevant excerpt):
```python
dependencies = {
    "threat_modeling": ["asset_discovery"],
    "zap_scan": ["recon"],
    "nuclei_scan": ["recon"],
    "burp_scan": ["recon"],
    "api_fuzz": ["recon"],
    "findings_analysis": [<all scan agents that are selected>],
    "security_strategy": [<all advisory + findings_analysis>],
    "remediation_dashboarding": [<all advisory + findings_analysis + security_strategy>],
}
```

Only dependencies on agents that are *selected* are included — if `zap_scan` isn't in `selected_agents`, it won't appear in `findings_analysis`'s deps.

---

### `orchestrator.py` (security_framework) — Execution Engine

`OrchestratorRuntimePolicy` (from env vars):
- `ORCH_CONTINUE_ON_AGENT_ERROR` (default: True)
- `ORCH_MAX_AGENT_RETRIES` (default: 1)
- `ORCH_AGENT_RETRY_BACKOFF_SECONDS` (default: 1.0)
- `ORCH_MAX_AGENTS_PER_RUN` (default: 12, extended to 20 in .env.example)

`_deps_met(agent_id, completed_agents, selected_agents, deps_graph)`:
- An agent is `deps_met` when all its listed dependencies that are also *selected* have completed

`_execute_agent_with_retry(...)`:
- Calls `agent.run(request, shared_context)`
- On exception: logs, waits `backoff * attempt`, retries up to `max_retries`
- Returns `AgentExecutionResult` with status `"failed"` and error message if all retries exhausted

**Special handling for remediation_dashboarding**: it runs *after* the main loop completes (not in the parallel pool) because it always needs all other results. It receives `shared_context["all_findings"]` — the merged list of `Finding` objects.

---

### `agent_registry.py` — Agent Registry

Simple registry pattern: `AgentRegistry.__init__()` instantiates all 14 agents, passing the shared `LlmClient`. `get(agent_id)` raises `KeyError` for unknown IDs.

All agents are singletons within a run (same instance handles multiple calls if retried).

---

### `risk_engine.py` — Risk Correlation

Formula:
```
raw = mean(SEVERITY_SCORES[sev] * max(0.2, confidence) for each finding) or 10.0 (baseline)
raw += CRITICALITY_WEIGHTS[business_criticality] * 8
raw += 10 if internet_exposed
score = min(100.0, raw)
```

Hidden assumption: `confidence=0.0` is treated as `0.2` — a floor to avoid zero-weight findings being ignored.

---

### `internal_logging.py` — Structured Logging

Two parallel systems:
1. **Python `logging`**: `configure_app_logging()` sets up `RotatingFileHandler` + `StreamHandler` with JSON formatter. All agents use `get_logger(__name__)`.
2. **JSONL Trace files**: `trace_event()` writes one JSON line per event to `internal_logs/security_trace_<date>.jsonl`. Files created with `os.chmod(path, 0o600)`. Failed writes go to `sys.stderr` — never silently dropped.

Correlation ID is a module-level global (`_CORRELATION_ID`) set once per pipeline run via `set_correlation_id()`. Thread-safe: ID is set before parallel execution begins and not modified during the run.

---

### `jira.py` — Jira Connector

`JiraConnector.load_issue_payload(issue_key)`:
1. `GET /rest/api/3/issue/{key}` with basic auth (email + API token) or bearer token
2. `_flatten_adf()`: recursively extracts plain text from Atlassian Document Format JSON trees
3. Detects tech stack via keyword search on combined description + summary text
4. Returns a dict compatible with `UpstreamNormalizer` input schema

`JiraConfig` supports SSL verification toggle (`verify_ssl`) and custom acceptance criteria field IDs (`acceptance_fields`) for non-standard Jira instances.

---

### `local_docs.py` — Local Document Loader

Handles multiple input types:
- **JSON file**: direct parse, passed through to normaliser
- **PDF**: `pypdf.PdfReader` text extraction
- **Markdown/text/CSV/YAML/YAML**: line-by-line text extraction
- **GitHub URL** (`github.com` hostname): `GET /repos/{owner}/{name}` → README + language list → constructed payload
- **Other HTTP URL**: fetches content, detects type by `Content-Type`

`ENDPOINT_RE = re.compile(r"/(?:[A-Za-z0-9._{}:-]+/)*[A-Za-z0-9._{}:-]+")`: extracts API paths from freetext.

---

### `strategy_reporting.py` — Report Export

`export_strategy_reports(strategy_output, metadata, run_id, tenant_id)`:
- Creates `reports/<tenant_id>/<run_id>/` directory
- Exports: HTML narrative, CSV findings + coverage, JSON full strategy bundle
- Returns `exported_reports` dict with file paths consumed by the Strategy Studio tab

---

## `security_framework/agents/` — All 14 Agents

### `base.py` — SecurityAgent ABC

```python
class SecurityAgent(ABC):
    agent_id: str = "base_agent"

    def run(self, request, shared_context) -> AgentExecutionResult:
        # 1. sanitise_shared_context()  ← allowlist + size cap
        # 2. detect_prompt_injection() on metadata text fields
        # 3. _execute(request, cleaned_context) → (findings, outputs)
        # 4. if injection detected: mark all findings needs_human_review=True
        # 5. return AgentExecutionResult

    @abstractmethod
    def _execute(self, request, shared_context) -> Tuple[List[Finding], Dict]:
        ...

    def _execute_llm_only(self, request, shared_context) -> Tuple[List[Finding], Dict]:
        # Builds prompt, calls llm_client.generate_json()
        # Validates output against output_contract()
        # Returns deterministic defaults if LLM not enabled
```

`create_finding()` is a convenience factory on the base class that generates deterministic `finding_id` via `sha256(run_id + agent_id + title + endpoint)`.

---

### Intelligence Agents (`asset_discovery.py`, `threat_modeling.py`, etc.)

All follow the same pattern:
1. Extend `SecurityAgent`
2. Define `output_contract()` returning the expected output shape (used for validation and deterministic fallback)
3. Implement `_execute()` which calls `self._execute_llm_only(request, shared_context)`
4. `_execute_llm_only()` in base class: builds system + user prompt, calls LLM, validates JSON output against contract, merges LLM output with any missing defaults

In deterministic mode (no LLM), `output_contract()` return values act as the output. Agents still produce 1-3 findings derived from metadata signals (e.g., internet_exposed=True → HIGH severity finding).

---

### Execution Engine Agents

These override `_execute()` directly and **do not use the LLM path** by default. They read `SCAN_DRY_RUN` / `SCAN_EXECUTION_ENABLED` env vars to decide execution mode.

See `docs/architecture.md` section 5 for per-agent behaviour.

---

## `security_framework/gateway/`

### `registry.py` — Tool Manifest Registry

`ToolManifest` dataclass fields: `tool_id`, `version`, `binary_path`, `capabilities`, `allowed_roles`, `rate_limit_rpm`, `sha256_checksum`, `hmac_signature`.

`ToolRegistry._load()`:
- Pops `hmac_signature` from each entry
- Recomputes HMAC over canonical JSON (`sort_keys=True`) of remaining fields
- Uses `hmac.compare_digest()` (constant-time comparison — prevents timing attacks)
- Raises `ValueError` on mismatch

`validate_binary()`: streams file in 64 KB chunks to compute SHA256 — handles large binaries.

**Note**: If `TOOL_MANIFEST_HMAC_KEY` is not set, HMAC validation is skipped (warn in production).

### `auth.py` — RBAC Engine

```python
ROLE_HIERARCHY = {"admin": 4, "scanner": 3, "analyst": 2, "readonly": 1}

def can_invoke(context: GatewayAuthContext, tool: ToolManifest) -> bool:
    caller_level = ROLE_HIERARCHY.get(context.role, 0)
    required_level = min(ROLE_HIERARCHY.get(r, 0) for r in tool.allowed_roles)
    return caller_level >= required_level
```

### `executor.py` — Tool Executor

`ToolExecutor.invoke()` is the only code path that runs external binaries:
- `shell=False` always — no shell interpretation of arguments
- `timeout` parameter enforced by `subprocess.run(timeout=timeout)`
- `stdout` capped at `_MAX_OUTPUT_BYTES = 1_048_576` (1 MB)
- Raises `PermissionError` on RBAC failure
- Raises `RuntimeError` on rate limit exhaustion
- Returns `ToolResult(exit_code, stdout, stderr, duration_ms, correlation_id, error)`

### `rate_limiter.py` — Token Bucket

Thread-safe per `(tool_id, tenant_id)`:
- Bucket: `tokens = min(capacity, tokens + elapsed * refill_rate)`
- `acquire(tool_id, tenant_id, tokens=1) -> bool`
- Returns `False` immediately if insufficient tokens (no blocking — caller decides to retry or fail)

### `audit.py` — Audit Logger

```python
def log(self, event_type, tool_id, tenant_id, caller_role, exit_code, duration_ms, args, error):
    record = {
        "timestamp_utc": ...,
        "correlation_id": get_correlation_id(),
        "event_type": event_type,
        ...
    }
    with open(self._path, "a") as fh:
        fh.write(json.dumps(record) + "\n")
```

File path: `AUDIT_LOG_PATH` env var or `~/.securexi/audit.jsonl`. Created with `0o600` permissions.

---

## `security_framework/cicd/gate.py`

```python
@dataclass
class GatePolicy:
    max_critical: int = 0   # Any critical = fail
    max_high: int = 2
    max_medium: int = 10
    fail_on_scan_error: bool = True  # Any failed agent = fail
```

`SecurityGate.evaluate(PipelineReport) -> GateResult`:
- Reads `findings_by_severity` dict from report
- Compares each severity count against policy limits
- Checks `failed_agents` list
- Returns `GateResult(passed, violations, exit_code)`

---

## `tests/` — Test Suite

| File | Tests | Coverage |
|---|---|---|
| `test_llm_config.py` | 8 | LlmConfig auto-detection, provider defaults, placeholder key rejection |
| `test_llm_copilot.py` | 1 | Copilot CLI subprocess mock |
| `test_llm_execution_mode.py` | 5 | Deterministic mode, LLM mode, malformed output sanitisation |
| `test_llm_groq.py` | 3 | Groq REST, 429 retry, rate limit exhaustion |
| `test_llm_ollama.py` | 1 | Ollama CLI subprocess mock |
| `test_orchestrator_throttle.py` | 3 | Throttle defaults, Groq heavy model, deterministic disable |
| `test_pipeline.py` | 16 | Full pipeline: findings, reports, agent isolation, partial success |
| `test_run_pipeline_llm_build.py` | 3 | CLI argument → LlmConfig wiring |
| `test_sources.py` | 6 | Jira, local doc, GitHub URL, PDF, JSON passthrough |

All tests use `unittest.mock.patch` extensively. No external services needed.

`conftest.py` (root): inserts project root into `sys.path` so `from security_framework...` and `from run_pipeline...` work regardless of working directory.

---

## `docs/` — Documentation

| File | Purpose |
|---|---|
| `README.md` (root) | Project overview, quick start, usage, config |
| `docs/architecture.md` | Component architecture, data flow, extension points |
| `docs/codebase_walkthrough.md` | This file — file-by-file guide |
| `docs/agents_context.md` | AI-agent-friendly compact system context |
| `docs/api_reference.md` | REST API endpoints, request/response schemas |
| `docs/setup_guide.md` | Step-by-step installation, environment setup, troubleshooting |
