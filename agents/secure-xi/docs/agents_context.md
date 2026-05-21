# SecureXi — AI Agent Context File

> **Purpose**: This file is optimised for LLM consumption. It provides a dense, accurate mental model of the SecureXi platform that an AI agent can use as working context when reasoning about, extending, or debugging this codebase.

---

## SYSTEM IDENTITY

**SecureXi** is a Python-based multi-agent security intelligence platform. It:
1. Ingests software artefacts (Jira stories, local docs, GitHub repos)
2. Normalises and masks PII from those artefacts
3. Runs a pipeline of 14 security agents in dependency-aware parallel
4. Produces: structured findings, risk scores, strategy documents, remediation backlogs
5. Optionally executes real scanners (ZAP, Nuclei, Burp) via a zero-trust tool gateway
6. Exposes results through a Streamlit UI, FastAPI REST API, and CLI

---

## ENTRY POINTS

| Surface | File | How to invoke |
|---|---|---|
| Streamlit UI | `app.py` | `streamlit run app.py` → http://localhost:8501 |
| FastAPI REST | `api_server.py` | `uvicorn api_server:app --port 8000` |
| CLI | `run_pipeline.py` | `python run_pipeline.py --source payload_json --input file.json` |
| Python API | `orchestrator.py` | `get_orchestrator().run(payload, tenant_id="X")` |

---

## CORE DATA FLOW

```
raw_dict_payload
  → UpstreamNormalizer.normalize()   # PII masking, type detection
  → SecurityMetadata                 # all strings tokenised
  → build_route_plan(metadata)       # signal-based agent selection
  → RoutePlan                        # selected_agents list + deps graph
  → [parallel agent execution loop]
  → List[AgentExecutionResult]       # each has findings + outputs dict
  → correlate_risk()                 # weighted severity → score 0-100
  → PipelineReport                   # Pydantic model, .model_dump(mode="json")
```

---

## KEY TYPES (Pydantic v2, in `security_framework/schemas.py`)

```python
# All fields extra-allow (survives unknown keys)

SecurityMetadata:
  tenant_id: str
  source: SourceInfo       # type (jira/github/...), project_token, issue_token
  artifact: ArtifactInfo   # type (api/web_app/...), name_token, endpoint_tokens[]
  story: StoryInfo         # masked summary, description, acceptance_criteria
  tech_context: TechContext  # languages[], frameworks[], infra[], auth[]
  security_context: SecurityContext  # data_classification, internet_exposed, business_criticality
  raw_trace: Dict          # contains display.id_resolution for token→human mapping

Finding:
  finding_id: str          # sha256(run_id+agent_id+title+endpoint)[:16]
  agent_id: str
  title: str
  severity: Severity       # CRITICAL|HIGH|MEDIUM|LOW|INFO
  confidence: float        # 0.0-1.0
  cwe_ids: List[str]
  cve_ids: List[str]
  needs_human_review: bool
  remediation: str

AgentExecutionResult:
  agent_id: str
  status: str              # "completed" | "failed"
  findings: List[Finding]
  outputs: Dict[str, Any]  # agent-specific structured data

PipelineReport:
  run_id: str
  agent_results: List[AgentExecutionResult]
  findings_by_severity: Dict[str, int]
  correlated_risk: CorrelatedRisk   # severity, score (0-100), rationale[]
  remediation_backlog: List[Dict]
  run_status: str          # "success" | "partial_success" | "aborted"
  failed_agents: List[str]
```

---

## AGENT PIPELINE (Execution Order, `security_framework/constants.py`)

```
AGENT_ORDER = [
  "asset_discovery",           # 1 - attack surface, trust boundaries
  "threat_modeling",           # 2 - STRIDE/PASTA (deps: asset_discovery)
  "sast_dast_orchestration",   # 3 - scan planning
  "api_vulnerability_testing", # 4 - API advisory
  "fuzzing_pentest_automation",# 5 - fuzz plan
  "dependency_cve_analysis",   # 6 - supply chain
  "recon",                     # 7 - HTTP probe, DNS, OpenAPI discovery
  "zap_scan",                  # 8 - OWASP ZAP (deps: recon)
  "nuclei_scan",               # 9 - Nuclei CLI (deps: recon)
  "burp_scan",                 # 10 - Burp Enterprise (deps: recon)
  "api_fuzz",                  # 11 - OpenAPI fuzzer (deps: recon)
  "findings_analysis",         # 12 - dedup aggregation (deps: all scan agents)
  "security_strategy",         # 13 - strategy doc (deps: all advisory + findings_analysis)
  "remediation_dashboarding",  # 14 - backlog (deps: all)
]
```

**Agents 1-6**: LLM advisory — call `llm_client.generate_json()`, return structured JSON
**Agents 7-12**: Active execution — read `SCAN_EXECUTION_ENABLED`/`SCAN_DRY_RUN`, call real tools or return synthetic findings
**Agents 13-14**: Always LLM advisory, run after all others

---

## ROUTING LOGIC (`security_framework/routing.py`)

`build_route_plan(metadata, run_id)` auto-selects agents:

```python
# Always selected
selected = {"asset_discovery", "threat_modeling", "security_strategy", "remediation_dashboarding"}

# Conditional
if is_api_like:           → add "api_vulnerability_testing"
if has_code_signal:       → add "sast_dast_orchestration"
if has_tech_context:      → add "dependency_cve_analysis"
if high_risk_exposed:     → add "fuzzing_pentest_automation"
if is_api_like or scan:   → add "recon"
if endpoints + scan/dryn: → add "zap_scan", "nuclei_scan", "burp_scan", "api_fuzz"
if any scan agents:       → add "findings_analysis"
```

Manually override: CLI `--scan-agents recon,zap_scan`, or UI agent checkboxes.

---

## AGENT BASE CLASS (`security_framework/agents/base.py`)

```python
class SecurityAgent(ABC):
    agent_id: str                              # override in subclass
    
    def run(request, shared_context):          # called by orchestrator
        ctx = _sanitize_shared_context(shared_context)  # 30-key allowlist, 4KB cap
        if _detect_prompt_injection(metadata_text):      # regex detection
            findings → needs_human_review = True
        findings, outputs = _execute(request, ctx)
        return AgentExecutionResult(...)
    
    def _execute_llm_only(request, context):   # standard LLM advisory path
        prompt = build_prompt(agent_id, ...)
        raw = llm_client.generate_json(system_prompt, user_prompt)
        output = merge(raw, output_contract())  # fills missing keys with defaults
        return findings, output
    
    def create_finding(run_id, title, severity, confidence, ...) -> Finding:
        finding_id = sha256(run_id + agent_id + title + endpoint)[:16].upper()
        return Finding(...)

    def output_contract() -> Dict:             # expected output shape + defaults
        ...  # each agent defines this
```

Prompt injection patterns detected (case-insensitive):
- `ignore previous/above/all instructions`
- `you are now a/an`
- `system:\n`
- `<|system|>`, `<|im_start|>`, `<|endoftext|>`
- `OVERRIDE SYSTEM` / `OVERRIDE INSTRUCTIONS`

---

## LLM CLIENT (`security_framework/llm.py`)

```python
LlmConfig(provider, model, api_key, base_url, timeout_seconds)

# Supported providers:
"openai"           → POST https://api.openai.com/v1/chat/completions
"groq"             → POST https://api.groq.com/openai/v1/chat/completions
"anthropic"        → POST https://api.anthropic.com/v1/messages
"gemini"           → POST https://generativelanguage.googleapis.com/v1beta/...
"openai_compatible"→ POST {base_url}/chat/completions
"copilot_cli"      → subprocess: gh copilot suggest
"ollama_cli"       → subprocess: ollama run {model}
"none"             → returns {} (deterministic mode)
"env_auto"         → auto-detect from env vars

LlmClient.generate_json(system_prompt, user_prompt) -> dict
  # Retries up to max_retries on 429/5xx
  # Sanitises prompts for CLI providers (_SHELL_META_RE strips ;`|&$(){}[]<>!\)
  # Traces: api_key_present bool, prompt lengths (NOT the key or content)
```

---

## SECURE TOOL GATEWAY (`security_framework/gateway/`)

Used by `nuclei_scan` and any future binary tool integrations.

```python
# Invocation chain:
ToolExecutor.invoke(context, tool_id, args, timeout=300)
  ├── ToolRegistry.get_tool(tool_id)          # HMAC-SHA256 manifest check
  ├── RbacEngine.can_invoke(context, tool)     # role ≥ tool.min_role
  ├── TokenBucketRateLimiter.acquire(...)      # per (tool_id, tenant_id)
  ├── ToolRegistry.validate_binary(tool_id)   # SHA256 binary integrity
  ├── subprocess.run([binary] + args, shell=False, capture_output=True, timeout=timeout)
  ├── stdout capped at 1 MB
  └── AuditLogger.log(...)                    # append-only JSONL, 0o600

# RBAC roles (descending power):
admin > scanner > analyst > readonly

# Tool manifest (tools_manifest.json):
{tool_id, version, binary_path, capabilities[], allowed_roles[], rate_limit_rpm, sha256_checksum, hmac_signature}
```

---

## OBSERVABILITY

```python
# Metrics (in-process, Prometheus text at GET /metrics):
MetricsRegistry.get()
  .scan_duration_seconds.observe(seconds, {"agent": agent_id})
  .findings_total.inc({"severity": sev, "agent": agent_id})
  .agent_error_total.inc({"agent": agent_id})
  .tool_invocations_total.inc({"tool_id": tid, "tenant_id": tenant_id})
  .llm_latency_ms.observe(ms, {"provider": provider})
  .active_scans.set(count, {"tenant_id": tenant_id})

# SIEM (httpx webhook):
SiemForwarder(webhook_url=SECURITY_SIEM_WEBHOOK_URL)
  .forward(event_type, payload, severity="INFO")
  .forward_alert(alert_type, details)   # severity=CRITICAL
  .check_thresholds(total_agents, failed_agents, scan_duration_seconds, critical_findings)
  # Alerts trigger when:
  #   critical_findings > 0
  #   failed_agents/total_agents > 0.2
  #   scan_duration_seconds > 600

# Internal logging:
set_correlation_id(cid)     # call once per run
log_event(LOGGER, "event_name", key=value, ...)  # structured JSON log
trace_event(run_id, ...)    # JSONL to internal_logs/security_trace_<date>.jsonl
```

---

## SECURITY PROPERTIES

| Property | Implementation |
|---|---|
| PII never reaches LLM | `UpstreamNormalizer` tokenises all fields before building any prompt |
| API keys never in logs | Traces store `api_key_present: bool` only |
| No shell injection | `_SHELL_META_RE` strips metacharacters; `shell=False` in subprocess |
| No path traversal | `Path.resolve().relative_to(allowed_dir)` check in API server |
| Tool tampering prevented | HMAC-SHA256 + binary SHA256 in tool gateway |
| Prompt injection detected | Regex patterns on all LLM input; affected findings flagged |
| Context isolation | `deepcopy(shared_context)` per agent; 30-key allowlist; 4 KB cap |
| Log file security | `os.chmod(path, 0o600)` on all trace files |
| Auth layered | API key OR JWT; both optional (backward compat if neither set) |

---

## ENVIRONMENT VARIABLE REFERENCE

```bash
# Auth
GATEWAY_API_KEY=             # X-API-Key header check
JWT_SECRET=                  # Bearer JWT validation
CORS_ORIGINS=*               # comma-separated

# Scanning
SCAN_EXECUTION_ENABLED=false # master live scan switch
SCAN_DRY_RUN=true            # synthetic findings

# Scanners
ZAP_API_URL=http://localhost:8080
ZAP_API_KEY=
ZAP_SCAN_DEPTH=5
NUCLEI_BINARY=nuclei
NUCLEI_TEMPLATES_DIR=
BURP_ENTERPRISE_URL=
BURP_API_KEY=
OPENAPI_SPEC_URL=
FUZZ_CONCURRENCY=5

# Gateway
TOOL_MANIFEST_HMAC_KEY=      # HMAC signing key
ALLOWED_FILE_DIRS=.          # path allowlist

# Masking
MASKING_SALT=                # auto-generated if unset

# Observability
SECURITY_SIEM_WEBHOOK_URL=   # SIEM endpoint
SECURITY_SIEM_TOKEN=         # SIEM bearer token
SECURITY_TRACE_ENABLED=1
SECURITY_TRACE_DIR=internal_logs
SECURITY_LOG_LEVEL=INFO

# LLM (via env_auto or explicit)
LLM_PROVIDER=openai          # or groq/anthropic/gemini/copilot_cli/ollama_cli/none
LLM_MODEL=gpt-4o-mini
LLM_API_KEY=sk-...
LLM_BASE_URL=
LLM_TIMEOUT_SECONDS=45

# Orchestrator
ORCH_CONTINUE_ON_AGENT_ERROR=true
ORCH_MAX_AGENT_RETRIES=1
ORCH_AGENT_RETRY_BACKOFF_SECONDS=1.0
ORCH_MAX_AGENTS_PER_RUN=20
```

---

## HOW TO ADD A NEW AGENT

1. Create `security_framework/agents/my_agent.py`:
```python
from security_framework.agents.base import SecurityAgent
from security_framework.schemas import AgentExecutionRequest, Finding

class MyAgent(SecurityAgent):
    agent_id = "my_agent"

    def output_contract(self):
        return {"my_output": [], "summary": {"total_findings": 0}}

    def _execute(self, request, shared_context):
        findings, outputs = self._execute_llm_only(request, shared_context)
        return findings, outputs
```

2. Add to `security_framework/agents/__init__.py`:
```python
from security_framework.agents.my_agent import MyAgent
__all__ = [..., "MyAgent"]
```

3. Add to `security_framework/agent_registry.py`:
```python
"my_agent": MyAgent(llm_client=llm_client),
```

4. Add to `security_framework/constants.py` `AGENT_ORDER` at the appropriate position.

5. Add routing logic in `security_framework/routing.py` if it should auto-select.

6. Add a label in `app.py` `AGENT_LABELS` dict.

---

## HOW TO ADD A NEW SCAN TOOL

1. Register the tool in `security_framework/gateway/tools_manifest.json`:
```json
{
  "tool_id": "my_scanner",
  "version": "1.0.0",
  "binary_path": "/usr/local/bin/my_scanner",
  "capabilities": ["web_scan"],
  "allowed_roles": ["scanner", "admin"],
  "rate_limit_rpm": 10,
  "sha256_checksum": "<sha256-of-binary>",
  "hmac_signature": ""
}
```

2. Create an agent that uses `ToolExecutor.invoke()`:
```python
from security_framework.gateway.executor import ToolExecutor
from security_framework.gateway.auth import GatewayAuthContext

executor = ToolExecutor()
ctx = GatewayAuthContext(caller_id="pipeline", role="scanner", tenant_id=run_id)
result = executor.invoke(ctx, "my_scanner", ["--target", url, "--json"])
# result.stdout → parse your tool's JSON output
```

---

## RISK SCORE FORMULA

```
score = mean(SEVERITY_SCORES[sev] * max(0.2, confidence))  # baseline from findings
      + CRITICALITY_WEIGHTS[business_criticality] * 8      # +8 to +32
      + (10 if internet_exposed else 0)                    # exposure uplift
score = min(100.0, score)

# SEVERITY_SCORES: CRITICAL=100, HIGH=75, MEDIUM=45, LOW=20, INFO=5
# CRITICALITY_WEIGHTS: critical=4, high=3, medium=2, low=1
# Thresholds: ≥80→CRITICAL, ≥60→HIGH, ≥35→MEDIUM, ≥15→LOW, else INFO
```

---

## CI/CD GATE

```python
from security_framework.cicd.gate import GatePolicy, SecurityGate
from security_framework.schemas import PipelineReport

gate = SecurityGate(GatePolicy(
    max_critical=0,    # any critical → fail
    max_high=2,
    max_medium=10,
    fail_on_scan_error=True  # any failed agent → fail
))
result = gate.evaluate(report)  # report: PipelineReport
# result.passed: bool
# result.violations: List[str]
# result.exit_code: 0 or 1
```

---

## IMPORTANT HIDDEN ASSUMPTIONS

1. **Masking salt must be stable**: If `MASKING_SALT` changes between runs, token→human-readable display resolution will break. Pin salt in a secrets manager for production.

2. **`env_auto` provider detection order**: `OPENAI_API_KEY` → `GROQ_API_KEY` → `ANTHROPIC_API_KEY` → `GEMINI_API_KEY` → `COPILOT_CLI_CMD` → `OLLAMA_CLI_CMD`. First found wins.

3. **`dry-run` is default**: `SCAN_DRY_RUN=true` by default — no real scans happen unless explicitly disabled. This is intentional safety behaviour.

4. **`remediation_dashboarding` runs last**: It is explicitly excluded from the parallel execution loop and executed after all agents complete. It receives `shared_context["all_findings"]` — the merged Finding list.

5. **`findings_analysis` dedup key**: `(endpoint_token, cwe_ids[0] or "", title.lower())` — same finding from ZAP and Nuclei will be deduplicated if they have matching endpoint + CWE + title.

6. **Thread safety of shared_context**: The orchestrator passes a `deepcopy(shared_context)` to each agent — writes by one agent never affect another agent's context. Results are merged back by the orchestrator after each agent completes.

7. **Agent instances are singletons per run**: The same agent object handles retries. Agents must not store run-specific state in instance variables — use the `request` and `shared_context` parameters.

8. **HMAC key for tools_manifest.json**: If `TOOL_MANIFEST_HMAC_KEY` is unset, HMAC validation is bypassed. The `hmac_signature` fields in the manifest are empty strings in the default file — this is safe only in development.
