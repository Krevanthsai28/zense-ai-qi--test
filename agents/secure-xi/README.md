# Security Agent Mesh (`security_os_env`)

Production-style foundation for a decoupled security testing multi-agent platform with:

- Main orchestrator agent (routing + correlation)
- Masking/normalization intake for Jira/custom/local-doc sources
- Eight independent security agents
- Pluggable LLM provider support (Copilot CLI/Ollama CLI/Claude/OpenAI/Grok)
- Streamlit dashboard (replaceable UI)
- FastAPI backend endpoints for future enterprise UI

## Implemented Agents

1. Application asset discovery and attack surface mapping
2. Threat modeling and risk profiling
3. SAST/DAST scan orchestration
4. API and endpoint vulnerability testing
5. Fuzzing and pentest automation planning
6. Dependency and CVE risk analysis
7. Security strategy and estimation generation (JSON/Markdown/HTML/CSV/XLSX/PDF)
8. Remediation and security dashboarding

## Core Design Goals

- Decoupled: agents are independent classes with shared schemas
- Scalable: orchestration, API layer, and worker logic are separated
- Enterprise-safe: metadata masking before analysis
- Replaceable UI: Streamlit is presentation-only, backend stays stable
- Plug-and-play: new agents/connectors can be added without rewiring core

## Project Structure

- `security_framework/schemas.py`: canonical contracts (`security_metadata.v1`, findings, reports)
- `security_framework/connectors.py`: upstream normalization
- `security_framework/masking.py`: deterministic tokenization and mask report
- `security_framework/llm.py`: provider-agnostic LLM client/config
- `security_framework/jira.py`: Jira ingestion and issue-to-payload mapping
- `security_framework/local_docs.py`: local document parsing (JSON/PDF/text-like docs) to payload
- `security_framework/prompts.py`: global + per-agent prompt registry
- `security_framework/routing.py`: main-agent route policy
- `security_framework/risk_engine.py`: correlated risk score and severity
- `security_framework/orchestrator.py`: pipeline runtime
- `security_framework/agents/`: eight decoupled agents
- `security_framework/strategy_reporting.py`: strategy exports (multi-format reports)
- `api_server.py`: API endpoints for payload/jira/local-file execution
- `app.py`: Streamlit dashboard

## Input Modes

- Manual JSON payload
- Jira issue integration (live fetch)
- Local document path or URL (`.json`, `.pdf`, `.txt`, `.md`, `.rst`, `.log`, `.csv`, `.yaml`, `.yml`, `.html`, `.htm`, `.xml`, `.drawio`, `.puml`, `.mmd` + `http(s)` URLs)
  - GitHub repository URLs are supported (example: `https://github.com/org/repo`) and trigger repository security intake scanning.

## LLM Provider Configuration

You can set LLM config in Streamlit/API request/CLI flags, or by environment variables.
In Streamlit, model selection is provider-aware: selecting a provider shows top model picks for this security-testing scenario, plus a custom override option.
The default selected model is optimized for lower-latency/lower-rate-limit-pressure security analysis runs.
Execution mode behavior:
- Runs are LLM-only.
- If a provider is selected but not fully configured, execution fails fast instead of silently falling back to defaults.

### Generic env vars

- `LLM_PROVIDER` (`copilot_cli`, `ollama_cli`, `claude`, `openai`, `grok`)
- `LLM_API_KEY`
- `LLM_MODEL`
- `LLM_BASE_URL`
- `LLM_TIMEOUT_SECONDS`
- `LLM_MAX_RETRIES` (default `4`)
- `LLM_RETRY_BACKOFF_SECONDS` (default `1.0`)
- `LLM_RETRY_MAX_BACKOFF_SECONDS` (default `20.0`)
- `LLM_AGENT_THROTTLE_SECONDS` (optional override; auto-optimized by provider/model when unset)
- `LLM_THROTTLE_JITTER_SECONDS` (default `0.25`)

### Provider-specific fallback env vars

- OpenAI: `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_BASE_URL`
- Grok: `GROK_API_KEY`, `GROK_MODEL`, `GROK_BASE_URL`
- Claude: `CLAUDE_API_KEY`, `CLAUDE_MODEL`, `CLAUDE_BASE_URL`
- Copilot CLI: `COPILOT_CLI_CMD` (optional command override, default auto-detects `copilot` or `gh copilot`), `COPILOT_CLI_MODEL`
- Ollama CLI: `OLLAMA_CLI_CMD` (optional command override), `OLLAMA_MODEL` (default `qwen2.5-coder:7b`)
- Optional for GitHub private repos or higher API limits: `GITHUB_TOKEN`

### Internal Trace Logging

- Detailed internal traces are written to `internal_logs/security_trace_YYYYMMDD.jsonl`
- Captures prompt generation events, LLM request metadata, elapsed time, raw model response, and parsed JSON
- Control via env vars:
  - `SECURITY_TRACE_ENABLED` (`1` by default, set `0` to disable)
  - `SECURITY_TRACE_DIR` (optional custom output directory)

### Application Logging

- Structured app logs are written to `internal_logs/securexi_app.log` with rotation.
- Logging controls:
  - `SECURITY_APP_LOG_ENABLED` (`1` by default)
  - `SECURITY_LOG_LEVEL` (`INFO` default; use `DEBUG`, `WARNING`, etc.)
  - `SECURITY_LOG_MAX_BYTES` (default `5242880`)
  - `SECURITY_LOG_BACKUP_COUNT` (default `7`)

### Orchestrator Runtime Controls

- `ORCH_CONTINUE_ON_AGENT_ERROR` (default `1`): continue other agents and mark run as `partial_success` when one agent fails.
- `ORCH_MAX_AGENT_RETRIES` (default `1`): retry attempts per agent.
- `ORCH_AGENT_RETRY_BACKOFF_SECONDS` (default `1.0`): exponential backoff base for agent retries.
- `ORCH_MAX_AGENTS_PER_RUN` (default number of registered agents): safety cap for large runs.

## Run

### 0) One-command trigger (recommended)

Run setup + tests + full orchestration + strategy report generation in one command:

```bash
./trigger.sh
```

By default, `./trigger.sh` now starts Streamlit at `http://127.0.0.1:8501` after the run completes.

Useful variants:

```bash
# Faster local run if dependencies are already installed
./trigger.sh --skip-install

# Fastest demo run (skip install + tests)
./trigger.sh --skip-install --skip-tests

# Run pipeline and exit without opening Streamlit
./trigger.sh --no-ui

# Run from local document source
./trigger.sh --source local_doc --input examples/local_story.md

# Run from GitHub repository URL (repository scan intake)
./trigger.sh --source local_doc --input https://github.com/your-org/your-repo

# Run from Jira source
./trigger.sh --source jira --jira-url https://your-org.atlassian.net --jira-issue SEC-123 --jira-email you@company.com --jira-token <token>

# Run and then launch API server
./trigger.sh --start-api
```

### 1) Streamlit dashboard

```bash
streamlit run app.py
```

### 2) API server

```bash
uvicorn api_server:app --reload
```

### 3) CLI examples

Run from JSON payload:

```bash
python run_pipeline.py --source payload_json --input examples/jira_story_payload.json --tenant TENANT_ACME
```

Run from local document:

```bash
python run_pipeline.py --source local_doc --input ./docs/security_story.md --tenant TENANT_ACME
```

Run from GitHub repository URL:

```bash
python run_pipeline.py --source local_doc --input https://github.com/your-org/your-repo --tenant TENANT_ACME
```

Run from Jira issue:

```bash
python run_pipeline.py --source jira --jira-url https://yourcompany.atlassian.net --jira-issue SEC-123 --jira-email you@company.com --jira-token <token> --tenant TENANT_ACME
```

Run with explicit LLM provider:

```bash
python run_pipeline.py --source payload_json --input sample_input.json --llm-provider openai --llm-model gpt-4o-mini --llm-api-key <key>
```

Run with Grok:

```bash
python run_pipeline.py --source payload_json --input sample_input.json --llm-provider grok --llm-model grok-3-mini --llm-api-key <grok_key>
```

Run with GitHub Copilot CLI as LLM (no API key required):

```bash
python run_pipeline.py --source payload_json --input sample_input.json --llm-provider copilot_cli
```

Run with Copilot CLI command override:

```bash
COPILOT_CLI_CMD="gh copilot" python run_pipeline.py --source payload_json --input sample_input.json --llm-provider copilot_cli
```

Run with local Ollama CLI (no API key required):

```bash
python run_pipeline.py --source payload_json --input sample_input.json --llm-provider ollama_cli --llm-model qwen2.5-coder:7b
```

Run with Ollama CLI command override:

```bash
OLLAMA_CLI_CMD="ollama run {model}" python run_pipeline.py --source payload_json --input sample_input.json --llm-provider ollama_cli
```

## API Endpoints

- `POST /run` (manual payload)
- `POST /run/source/jira`
- `POST /run/source/local-file`
- `GET /agents`
- `GET /prompts`
- `GET /llm/config`

## Strategy Report Outputs

The `security_strategy` agent exports multi-format artifacts per run under:

- `reports/<TENANT_ID>/<RUN_ID>/`

Generated outputs include:

- Security Test Strategy:
  - `security_test_strategy.json`
  - `security_test_strategy.md`
  - `security_test_strategy.html`
  - `security_test_strategy.xlsx` (if `openpyxl` installed)
  - `security_test_strategy.pdf` (if `reportlab` installed)
- Security Test Plan:
  - `security_test_plan.json`
  - `security_test_plan.md`
  - `security_test_plan.html`
  - `security_test_plan.xlsx` (if `openpyxl` installed)
  - `security_test_plan.pdf` (if `reportlab` installed)

The strategy document excludes `Risk Assessment & Scoring`, `Vulnerability Findings (Strategy-Driven)`, and `Threat Mapping to Features`; those sections are emitted in the dedicated test plan document.

Readable ID behavior:
- Dashboard and strategy documents prefer readable source/app identifiers (for example, `WalletPlatform`, `SECOPS-4451`) while retaining masked tokens in the payload for traceability.
- Strategy documents include a tool recommendation matrix with columns for `related task`, `tool`, `license model (open source/paid/freemium/internal)`, and `primary use`.

## Testing

```bash
python -m unittest discover -s tests
```

## Extension Model

1. Add a new class in `security_framework/agents/` inheriting `SecurityAgent`
2. Register it in `security_framework/agent_registry.py`
3. Add prompt entry in `security_framework/prompts.py`
4. Add routing condition in `security_framework/routing.py`
