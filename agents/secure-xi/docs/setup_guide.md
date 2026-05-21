# SecureXi — Setup & Operations Guide

---

## Table of Contents

1. [Prerequisites](#1-prerequisites)
2. [Installation](#2-installation)
3. [Environment Configuration](#3-environment-configuration)
4. [LLM Provider Setup](#4-llm-provider-setup)
5. [Scanner Tool Setup](#5-scanner-tool-setup)
6. [Tool Gateway Configuration](#6-tool-gateway-configuration)
7. [Running SecureXi](#7-running-securex)
8. [CI/CD Integration](#8-cicd-integration)
9. [Jira Integration](#9-jira-integration)
10. [Test Suite](#10-test-suite)
11. [Troubleshooting](#11-troubleshooting)

---

## 1. Prerequisites

| Requirement | Version | Notes |
|---|---|---|
| Python | 3.11+ | 3.14 is bundled in `bin/` but 3.11 from system Homebrew works |
| pip | 23+ | Comes with Python |
| OWASP ZAP | 2.14+ | Optional — required only for ZAP scan agent |
| Nuclei | 3.x | Optional — required only for Nuclei scan agent |
| Burp Suite Enterprise | 2024.x | Optional — required only for Burp scan agent |

No Docker is required for the core platform. The UI and API server run as plain Python processes.

---

## 2. Installation

### 2.1 Clone the repository

```bash
git clone https://github.com/your-org/securex-agent.git
cd "SecureXi Agent"
```

### 2.2 Create a virtual environment

> **Important**: The workspace `bin/` directory contains a pre-built venv. If you activate it, Python paths may be broken if you moved the directory. Create a fresh venv instead.

```bash
# Create fresh venv with system Python
python3.11 -m venv .venv

# Activate (macOS/Linux)
source .venv/bin/activate

# Activate (Windows PowerShell)
.venv\Scripts\Activate.ps1

# Verify
python --version          # Should print Python 3.11.x
which python              # Should point to .venv/bin/python
```

### 2.3 Install dependencies

```bash
pip install --upgrade pip
pip install -r requirements.txt
```

Core packages installed:

| Package | Purpose |
|---|---|
| `fastapi` | REST API server |
| `uvicorn` | ASGI server |
| `streamlit` | Web UI |
| `pydantic>=2.0` | Schema validation |
| `httpx` | HTTP client for LLM calls |
| `groq` | Groq SDK |
| `openai` | OpenAI / OpenAI-compatible SDK |
| `anthropic` | Anthropic SDK |
| `google-generativeai` | Gemini SDK |
| `slowapi` | Rate limiting |
| `PyJWT` | JWT authentication |
| `PyMuPDF` | PDF text extraction |

---

## 3. Environment Configuration

Copy `.env.example` to `.env` and populate required fields:

```bash
cp .env.example .env
```

### 3.1 Core settings

```dotenv
# Tenant identifier (used as folder name in reports/)
TENANT_ID=MY_TENANT

# Comma-separated list of agent IDs to run
# Leave blank to run all agents in the pipeline order
SECUREX_AGENTS=asset_discovery,threat_modeling,dependency_cve_analysis,findings_analysis,security_strategy,remediation_dashboarding

# Run directory under reports/<TENANT_ID>/
RUN_ID=                     # auto-generated if blank
```

### 3.2 Authentication (optional but recommended)

```dotenv
# API server auth
GATEWAY_API_KEY=your-strong-random-api-key
JWT_SECRET=your-jwt-signing-secret

# Allowed file directories for local-file source (colon-separated)
ALLOWED_FILE_DIRS=/data/stories:/opt/securex/inputs
```

If both `GATEWAY_API_KEY` and `JWT_SECRET` are unset, the API server operates in **anonymous mode** (all requests allowed).

### 3.3 Logging

```dotenv
LOG_LEVEL=INFO              # DEBUG | INFO | WARNING | ERROR
SECUREX_TRACE_DIR=internal_logs   # Directory for JSONL trace files
```

Trace files are written to `SECUREX_TRACE_DIR/security_trace_<YYYYMMDD>.jsonl` with mode `0600`.

### 3.4 Orchestrator tuning

```dotenv
SECUREX_PARALLEL_AGENTS=true      # Enable parallel agent execution
SECUREX_MAX_WORKERS=4             # ThreadPoolExecutor workers for parallel mode
SECUREX_RETRY_ENABLED=true        # Retry failed agents
SECUREX_RETRY_LIMIT=2             # Max retries per agent
SECUREX_TIMEOUT_SECONDS=120       # Per-agent execution timeout
SECUREX_CIRCUIT_BREAKER_ENABLED=true  # Abort pipeline if >50% agents fail
```

### 3.5 Masking

```dotenv
# HMAC salt for data tokenisation (auto-generated and persisted if unset)
SECUREX_MASK_SALT=your-hex-salt   # Optional — set for reproducible tokens across restarts
```

If unset, a new random salt is generated at startup and persisted to `.securex_mask_salt`. Delete this file to rotate tokens.

---

## 4. LLM Provider Setup

SecureXi supports seven provider backends. Configure ONE active provider.

### 4.1 Groq (recommended for speed)

```dotenv
LLM_PROVIDER=groq
GROQ_API_KEY=gsk_xxx
LLM_MODEL=llama-3.1-8b-instant     # or llama-3.3-70b-versatile
```

Models: `llama-3.1-8b-instant`, `llama-3.3-70b-versatile`, `mixtral-8x7b-32768`

Free tier available at [console.groq.com](https://console.groq.com).

### 4.2 OpenAI

```dotenv
LLM_PROVIDER=openai
OPENAI_API_KEY=sk-xxx
LLM_MODEL=gpt-4o-mini
LLM_BASE_URL=                      # Optional — leave blank for api.openai.com
```

### 4.3 Anthropic

```dotenv
LLM_PROVIDER=anthropic
ANTHROPIC_API_KEY=sk-ant-xxx
LLM_MODEL=claude-3-5-haiku-latest
```

### 4.4 Google Gemini

```dotenv
LLM_PROVIDER=gemini
GEMINI_API_KEY=AIzaXXX
LLM_MODEL=gemini-2.0-flash
```

### 4.5 OpenAI-compatible endpoint (Ollama hosted, LM Studio, LocalAI)

```dotenv
LLM_PROVIDER=openai_compatible
OPENAI_API_KEY=dummy              # Required by SDK but ignored by local servers
LLM_BASE_URL=http://localhost:11434/v1
LLM_MODEL=llama3.2
```

### 4.6 Ollama CLI mode

```dotenv
LLM_PROVIDER=ollama_cli
LLM_MODEL=llama3.2
```

Ollama must be running (`ollama serve`). No API key required.

### 4.7 GitHub Copilot CLI

```dotenv
LLM_PROVIDER=copilot_cli
LLM_MODEL=                        # Ignored; uses Copilot's model selection
```

Requires `gh` CLI with Copilot extension installed and authenticated.

### 4.8 No LLM (dry-run mode)

```dotenv
LLM_PROVIDER=none
```

Agents will skip LLM calls and return placeholder structured output. Useful for testing pipeline routing without incurring API costs.

### 4.9 LLM timeout

```dotenv
LLM_TIMEOUT_SECONDS=60            # Per-request timeout (default: 45)
```

Retries are attempted on HTTP 429 and 5xx responses with exponential backoff.

---

## 5. Scanner Tool Setup

Scanner agents are optional. They are selected automatically when the pipeline detects relevant tech context (REST APIs, web apps).

### 5.1 OWASP ZAP

**Required for**: `zap_scan` agent

1. Download ZAP: https://www.zaproxy.org/download/
2. Start ZAP in daemon mode:

```bash
zap.sh -daemon \
  -host 127.0.0.1 \
  -port 8090 \
  -config api.key=my-zap-key \
  -config api.addrs.addr.name=.* \
  -config api.addrs.addr.enabled=true
```

3. Configure SecureXi:

```dotenv
ZAP_BASE_URL=http://localhost:8090
ZAP_API_KEY=my-zap-key
ZAP_TARGET_URLS=http://localhost:5000,http://testapp.internal
ZAP_SCAN_STRENGTH=MEDIUM    # LOW | MEDIUM | HIGH | INSANE
```

### 5.2 Nuclei

**Required for**: `nuclei_scan` agent

1. Install Nuclei:

```bash
# macOS
brew install nuclei

# Linux
go install -v github.com/projectdiscovery/nuclei/v3/cmd/nuclei@latest

# Verify
nuclei -version
```

2. Register in Tool Gateway (see section 6).

3. Configure:

```dotenv
NUCLEI_BINARY=/usr/local/bin/nuclei      # Path to binary
NUCLEI_TARGET_URLS=http://localhost:5000
NUCLEI_TEMPLATES=cves,misconfiguration,exposed-panels
NUCLEI_SEVERITY=medium,high,critical
```

### 5.3 Burp Suite Enterprise

**Required for**: `burp_scan` agent

```dotenv
BURP_ENTERPRISE_URL=https://burp.internal
BURP_API_KEY=your-burp-api-key
BURP_SITE_ID=1234
BURP_SCAN_CONFIG_IDS=   # Optional comma-separated Burp scan configs
```

Access the Burp Enterprise API documentation at `https://burp.internal/api`.

---

## 6. Tool Gateway Configuration

The Tool Gateway validates external binary integrity before execution to prevent supply-chain attacks.

### 6.1 How it works

- Each tool registration has a `manifest` — a dict of file paths → expected SHA-256 hashes.
- The manifest itself is HMAC-SHA256 signed with `TOOL_GATEWAY_HMAC_KEY`.
- On execution, the gateway re-hashes the binary and verifies the manifest signature before allowing the subprocess call.

### 6.2 Setup

```dotenv
TOOL_GATEWAY_HMAC_KEY=64-char-hex-string  # Minimum 32 bytes of entropy
```

Generate a key:
```bash
python3 -c "import secrets; print(secrets.token_hex(32))"
```

### 6.3 Register a tool (Python)

```python
from security_framework.gateway.registry import ToolRegistry

registry = ToolRegistry()
registry.register_tool(
    tool_id="nuclei",
    binary_path="/usr/local/bin/nuclei",
    allowed_args=["--target", "-t", "-severity", "-o", "-json", "-version"],
    manifest={
        "/usr/local/bin/nuclei": "e3b0c44298fc1c149afb..."  # SHA-256 of binary
    }
)
```

Calculate the SHA-256 of your binary:
```bash
sha256sum /usr/local/bin/nuclei       # Linux
shasum -a 256 /usr/local/bin/nuclei  # macOS
```

---

## 7. Running SecureXi

### 7.1 Streamlit UI (recommended for interactive use)

```bash
streamlit run app.py
```

Opens at: http://localhost:8501

The UI provides:
- **Control Centre**: Input configuration, LLM selection, agent sub-selection, scan configuration
- **Analysis Dashboard**: Pipeline results, vulnerability findings, strategy, remediation backlog, metrics, raw JSON

### 7.2 FastAPI REST server

```bash
uvicorn api_server:app --host 0.0.0.0 --port 8000 --reload
```

- API docs: http://localhost:8000/docs
- Metrics: http://localhost:8000/metrics
- Health: http://localhost:8000/health

For production:
```bash
uvicorn api_server:app \
  --host 0.0.0.0 \
  --port 8000 \
  --workers 4 \
  --timeout-keep-alive 75 \
  --log-level info
```

### 7.3 CLI pipeline runner

```bash
# Run with Jira input
python run_pipeline.py \
  --source jira \
  --jira-base-url https://company.atlassian.net \
  --jira-email you@company.com \
  --jira-api-token ATATT3x... \
  --jira-issue-key SEC-456 \
  --tenant PROD \
  --llm-provider groq \
  --llm-model llama-3.1-8b-instant

# Run with local JSON file
python run_pipeline.py \
  --source local-file \
  --input examples/local_story.md \
  --tenant STAGING \
  --output reports/run_$(date +%Y%m%d).json

# Dry run (no LLM, tests routing only)
python run_pipeline.py \
  --source local-file \
  --input sample_input.json \
  --dry-run

# Run only specific agents
python run_pipeline.py \
  --source local-file \
  --input sample_input.json \
  --scan-agents zap_scan,nuclei_scan \
  --tenant VULN_SCAN

# CI/CD gate mode (exits 1 if gate fails)
python run_pipeline.py \
  --source local-file \
  --input sample_input.json \
  --gate \
  --tenant CI
```

CLI argument reference:

| Argument | Default | Description |
|---|---|---|
| `--source` | `local-file` | `local-file` \| `jira` |
| `--input` | `sample_input.json` | Path to input file (local-file mode) |
| `--tenant` | `TENANT_DEFAULT` | Tenant ID |
| `--output` | None | Write JSON report to file |
| `--llm-provider` | env `LLM_PROVIDER` | Override LLM provider |
| `--llm-model` | env `LLM_MODEL` | Override LLM model |
| `--llm-api-key` | env key | Override API key |
| `--llm-base-url` | env | Override base URL |
| `--llm-timeout` | env | Override timeout |
| `--gate` | off | Enable CI/CD gate evaluation |
| `--scan-agents` | all | Comma-separated scan agent IDs |
| `--dry-run` | off | Skip LLM calls, test routing |

---

## 8. CI/CD Integration

SecureXi can operate as a quality gate in CI/CD pipelines.

### 8.1 Gate policy defaults

| Threshold | Default |
|---|---|
| Max CRITICAL findings | 0 |
| Max HIGH findings | 2 |
| Max MEDIUM findings | 10 |
| Fail on scan error | true |

Override via environment:

```dotenv
GATE_MAX_CRITICAL=0
GATE_MAX_HIGH=2
GATE_MAX_MEDIUM=10
GATE_FAIL_ON_SCAN_ERROR=true
```

### 8.2 GitHub Actions example

```yaml
name: Security Gate

on:
  pull_request:
    branches: [main, release/*]

jobs:
  securex-gate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Set up Python
        uses: actions/setup-python@v5
        with:
          python-version: "3.11"

      - name: Install dependencies
        run: pip install -r requirements.txt

      - name: Run SecureXi security gate
        env:
          LLM_PROVIDER: groq
          GROQ_API_KEY: ${{ secrets.GROQ_API_KEY }}
          GATEWAY_API_KEY: ${{ secrets.SECUREX_API_KEY }}
        run: |
          python run_pipeline.py \
            --source local-file \
            --input docs/user-story.json \
            --tenant CI_${{ github.run_id }} \
            --gate \
            --llm-provider groq \
            --llm-model llama-3.1-8b-instant
```

Exit code `1` = gate failed (pipeline blocked). Exit code `0` = gate passed.

### 8.3 GitLab CI example

```yaml
securex-security-scan:
  stage: security
  image: python:3.11-slim
  script:
    - pip install -r requirements.txt
    - python run_pipeline.py --source local-file --input $STORY_FILE --gate --tenant CI_$CI_PIPELINE_ID
  variables:
    LLM_PROVIDER: groq
    GROQ_API_KEY: $GROQ_API_KEY
  allow_failure: false
  rules:
    - if: $CI_MERGE_REQUEST_TARGET_BRANCH_NAME == "main"
```

---

## 9. Jira Integration

### 9.1 Authentication

SecureXi supports two Jira auth modes:

**API Token (Jira Cloud)**:
```dotenv
JIRA_BASE_URL=https://yourcompany.atlassian.net
JIRA_EMAIL=your-email@yourcompany.com
JIRA_API_TOKEN=ATATT3xFfGF0...   # From https://id.atlassian.com/manage-profile/security/api-tokens
```

**Bearer Token (Jira Server / Data Center)**:
```dotenv
JIRA_BASE_URL=https://jira.internal.yourcompany.com
JIRA_BEARER_TOKEN=your-personal-access-token
```

### 9.2 Custom acceptance criteria fields

Jira sometimes stores acceptance criteria in custom fields. Configure field IDs:

```dotenv
JIRA_ACCEPTANCE_FIELDS=customfield_10100,customfield_11200
```

Find your field IDs via:
```
https://yourcompany.atlassian.net/rest/api/3/field
```

### 9.3 Zephyr Scale test case export

See `examples/zephyr_test_payload.json` for the expected test case payload format when pushing generated test cases back to Zephyr.

---

## 10. Test Suite

```bash
# Run all tests
pytest tests/ -v

# Run with coverage
pytest tests/ --cov=security_framework --cov-report=term-missing

# Run specific test module
pytest tests/test_pipeline.py -v

# Run LLM configuration tests only
pytest tests/test_llm_config.py tests/test_run_pipeline_llm_build.py -v
```

Test modules:

| File | Coverage |
|---|---|
| `test_pipeline.py` | Full end-to-end pipeline, all 14 agents, parallel mode, circuit breaker |
| `test_llm_config.py` | LLM provider configuration, env var detection, merging |
| `test_llm_copilot.py` | GitHub Copilot CLI provider behaviour |
| `test_llm_execution_mode.py` | Execution mode (sync/async/CLI) detection |
| `test_llm_groq.py` | Groq SDK integration |
| `test_llm_ollama.py` | Ollama CLI and API mode |
| `test_orchestrator_throttle.py` | Parallel throttling, timeout, circuit breaker |
| `test_run_pipeline_llm_build.py` | CLI → LLM client build logic |
| `test_sources.py` | Local file and Jira source connectors |

All tests use `pytest.ini` fixtures. No live LLM or scanner calls are made — all external dependencies are mocked via `conftest.py`.

---

## 11. Troubleshooting

### "ModuleNotFoundError: No module named 'pydantic'"

The `bin/` venv in the repository may have broken paths after the directory was moved. Create a fresh venv:

```bash
python3.11 -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt
```

### "Error: Python path ... does not exist"

Same cause. The committed `bin/` venv has hardcoded absolute paths. Always use a fresh venv created in-place.

### Streamlit UI starts but Analysis Dashboard is blank

The pipeline has not been run yet from the Control Centre. Click **Run Security Pipeline** in the Control Centre tab. Results populate in the Analysis Dashboard.

### "LLM call failed: 401 Unauthorized"

- Verify your API key is correct and the provider matches.
- For Groq: check at https://console.groq.com/keys
- For OpenAI: check at https://platform.openai.com/api-keys
- Confirm `LLM_PROVIDER` matches the key you set.

### "LLM call failed: 429 Too Many Requests"

Rate limit from provider. Options:
- Use `--llm-model` to select a model with higher rate limits (e.g., Groq `llama-3.1-8b-instant`)
- Reduce `SECUREX_MAX_WORKERS` to reduce concurrent LLM calls
- The orchestrator auto-retries with backoff — wait a few seconds and retry

### ZAP scan agent returns no findings

1. Verify ZAP daemon is running: `curl http://localhost:8090/JSON/core/view/version/?apikey=<key>`
2. Check `ZAP_TARGET_URLS` includes the app URL
3. Check ZAP logs: `~/.ZAP/zap.log`
4. The agent skips scan if ZAP is unreachable (does not fail the pipeline)

### Nuclei binary not found

```bash
# Check binary path
which nuclei
# Update .env
NUCLEI_BINARY=$(which nuclei)
```

### Circuit breaker trips — pipeline aborts early

More than 50% of agents failed. Check:
1. LLM is reachable (test with `curl` against the LLM endpoint)
2. `LOG_LEVEL=DEBUG` to see per-agent error detail
3. Check `internal_logs/security_trace_<today>.jsonl` for structured error traces

### Reports not saving

Ensure the `reports/` directory is writable:
```bash
mkdir -p reports && chmod 755 reports
```

### Masking tokens differ between runs

If `SECUREX_MASK_SALT` is not set and `.securex_mask_salt` was deleted, new tokens are generated. Set the env var for stable tokens:
```bash
# Generate a stable salt
python3 -c "import secrets; print(secrets.token_hex(32))"
# Add to .env:
SECUREX_MASK_SALT=<output>
```

---

## Quick-Start Checklist

```
[ ] Python 3.11+ installed
[ ] Fresh venv created and activated
[ ] pip install -r requirements.txt succeeded
[ ] .env created from .env.example
[ ] LLM_PROVIDER and API key configured
[ ] GATEWAY_API_KEY set (for production API use)
[ ] streamlit run app.py opens at localhost:8501
[ ] sample_input.json runs successfully end-to-end
```
