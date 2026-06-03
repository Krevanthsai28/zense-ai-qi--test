# SecureXi — Enterprise Security Intelligence Platform

SecureXi is a **production-grade, multi-agent security analysis and active scanning platform** that converts raw software delivery artefacts (Jira stories, local documents, GitHub repos) into structured security test strategies, live vulnerability scan results, and prioritised remediation backlogs — with full LLM augmentation, CI/CD gating, enterprise observability, and zero-trust tool execution.

---

## Contents

- [Features](#features)
- [Architecture Overview](#architecture-overview)
- [Folder Structure](#folder-structure)
- [Tech Stack](#tech-stack)
- [Quick Start](#quick-start)
- [Usage](#usage)
- [Agent Pipeline](#agent-pipeline)
- [Configuration](#configuration)
- [CI/CD Integration](#cicd-integration)
- [Security Hardening](#security-hardening)

---

## Features

| Capability | Description |
|---|---|
| **14-Agent Pipeline** | 8 LLM advisory agents + 6 active scan execution agents |
| **Active Scanning** | OWASP ZAP, Nuclei, Burp Suite Enterprise, custom API fuzzer |
| **Multi-Source Input** | Jira issues, local files (PDF/JSON/Markdown/YAML), GitHub repos |
| **Multi-LLM Support** | OpenAI, Groq, Anthropic, Gemini, Copilot CLI, Ollama, OpenAI-compatible |
| **Secure Tool Gateway** | HMAC-signed manifests, RBAC, token-bucket rate limiting, binary SHA256 |
| **Enterprise Auth** | Dual API key + JWT, CORS, slowapi rate limiting |
| **CI/CD Security Gate** | Policy-based gate: max critical/high/medium findings, exit code 1 on violation |
| **Prometheus Metrics** | `scan_duration_seconds`, `findings_total`, `agent_error_total`, `llm_latency_ms` |
| **SIEM Forwarding** | Generic webhook for critical findings, failure rate, scan duration alerts |
| **PII Masking** | Deterministic tokenisation of all sensitive artefact fields before LLM exposure |
| **Prompt Injection Defence** | Regex pattern detection, shared-context allowlisting, input sanitisation |
| **Streamlit UI** | Full interactive dashboard: Control Centre + 8 Analysis tabs |
| **FastAPI REST API** | v2.0.0, fully authenticated, rate-limited REST interface |

---

## Architecture Overview

```
┌──────────────────────────────────────────────────────────────┐
│                     Entry Points                             │
│  ┌─────────────┐   ┌──────────────┐   ┌──────────────────┐  │
│  │  app.py     │   │ api_server.py│   │ run_pipeline.py  │  │
│  │ (Streamlit) │   │  (FastAPI)   │   │   (CLI)          │  │
│  └──────┬──────┘   └──────┬───────┘   └────────┬─────────┘  │
└─────────┼────────────────┼────────────────────┼─────────────┘
          └────────────────┼────────────────────┘
                           ▼
              ┌─────────────────────────┐
              │   SecurityOrchestrator  │
              │  - Normalises payload   │
              │  - Builds route plan    │
              │  - Parallel execution   │
              │  - Circuit breaker      │
              │  - Metrics + SIEM       │
              └────────────┬────────────┘
          ┌────────────────┼────────────────┐
          ▼                ▼                ▼
  ┌──────────────┐ ┌──────────────┐ ┌─────────────────┐
  │ Intelligence │ │  Execution   │ │   Strategy &    │
  │  Layer       │ │   Engine     │ │  Remediation    │
  │  (8 agents)  │ │  (6 agents)  │ │   (2 agents)    │
  └──────────────┘ └──────┬───────┘ └─────────────────┘
                           │
                  ┌────────▼────────┐
                  │ Secure Tool     │
                  │    Gateway      │
                  │ RBAC/HMAC/Audit │
                  └────────┬────────┘
                           │
              ┌────────────▼────────────┐
              │  External Scanners      │
              │  ZAP · Nuclei · Burp    │
              └─────────────────────────┘

  ┌───────────────────────────────────────┐
  │          Observability Layer          │
  │  Prometheus Metrics  │  SIEM Webhook  │
  └───────────────────────────────────────┘
```

---

## Folder Structure

```
SecureXi Agent/
├── app.py                      # Streamlit UI
├── api_server.py               # FastAPI REST API (v2.0.0)
├── orchestrator.py             # Factory shim for SecurityOrchestrator
├── run_pipeline.py             # CLI entry point
├── requirements.txt            # Python dependencies
├── conftest.py                 # pytest sys.path bootstrap
├── .env.example                # All environment variables documented
├── sample_input.json           # Example payload
│
├── security_framework/         # Core platform library
│   ├── schemas.py              # Pydantic v2 data contracts
│   ├── constants.py            # AGENT_ORDER, compliance defaults
│   ├── connectors.py           # UpstreamNormalizer
│   ├── masking.py              # PII tokenisation
│   ├── llm.py                  # Multi-provider LLM client
│   ├── prompts.py              # Agent prompt registry
│   ├── routing.py              # build_route_plan()
│   ├── orchestrator.py         # SecurityOrchestrator
│   ├── agent_registry.py       # AgentRegistry (14 agents)
│   ├── risk_engine.py          # correlate_risk()
│   ├── strategy_reporting.py   # Report export (HTML/CSV/JSON)
│   ├── internal_logging.py     # Structured logging + traces
│   ├── jira.py                 # Jira REST connector
│   ├── local_docs.py           # Local file/URL/GitHub loader
│   │
│   ├── agents/                 # 14 agent implementations
│   ├── gateway/                # Secure Tool Gateway (6 files)
│   ├── observability/          # Prometheus metrics + SIEM
│   ├── cicd/                   # Security gate
│   └── data/cve_cwe_map.json   # CVE→CWE lookup
│
├── tests/                      # pytest test suite (45 tests)
├── docs/                       # Full documentation
├── internal_logs/              # JSONL security trace files
└── reports/                    # Generated strategy documents
```

---

## Tech Stack

| Layer | Technology |
|---|---|
| **UI** | Streamlit ≥ 1.32 |
| **API** | FastAPI ≥ 0.110, Uvicorn ≥ 0.29 |
| **Data Contracts** | Pydantic v2 ≥ 2.6 |
| **Active Scanning** | `httpx` (ZAP/Burp/fuzzer), `subprocess` (Nuclei) |
| **Auth** | `python-jose[cryptography]` (JWT), `slowapi` (rate limiting) |
| **Reports** | `reportlab`, `openpyxl`, `python-docx`, `pypdf` |
| **Testing** | pytest, unittest.mock |

---

## Quick Start

```bash
# 1. Clone and create venv
python3 -m venv .venv && source .venv/bin/activate

# 2. Install dependencies
pip install -r requirements.txt

# 3. Configure environment
cp .env.example .env   # then edit .env

# 4. Run UI
streamlit run app.py

# 5. Or run API
uvicorn api_server:app --host 0.0.0.0 --port 8000

# 6. Or run CLI
python run_pipeline.py --source payload_json --input sample_input.json
```

---

## Usage

### CLI Examples

```bash
# Dry-run with scan agents
python run_pipeline.py --source payload_json --input sample_input.json \
  --dry-run --scan-agents recon,zap_scan,nuclei_scan,api_fuzz

# With LLM
python run_pipeline.py --source payload_json --input sample_input.json \
  --llm-provider groq --llm-model llama-3.1-8b-instant

# With CI/CD gate
python run_pipeline.py --source payload_json --input sample_input.json \
  --dry-run --gate

# From Jira
python run_pipeline.py --source jira \
  --jira-url https://company.atlassian.net \
  --jira-issue SEC-123 \
  --jira-email user@company.com \
  --jira-token <api-token>
```

### REST API Examples

```bash
# Health check
curl http://localhost:8000/health

# Run pipeline
curl -X POST http://localhost:8000/run \
  -H "X-API-Key: $GATEWAY_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"tenant_id":"ACME","payload":{"source_type":"jira","project":"SEC","application_name":"PaymentsAPI","api_inventory":["/v1/payments/transfer"],"security_context":{"internet_exposed":true,"business_criticality":"high"}}}'
```

---

## Agent Pipeline

| # | Agent ID | Type | Purpose |
|---|---|---|---|
| 1 | `asset_discovery` | Intelligence | Attack surface, asset graph, trust boundaries |
| 2 | `threat_modeling` | Intelligence | STRIDE/PASTA threat analysis |
| 3 | `sast_dast_orchestration` | Intelligence | SAST/DAST scan planning |
| 4 | `api_vulnerability_testing` | Intelligence | API vulnerability advisory |
| 5 | `fuzzing_pentest_automation` | Intelligence | Fuzz plan generation |
| 6 | `dependency_cve_analysis` | Intelligence | Supply chain CVE analysis |
| 7 | `recon` | **Execution** | HTTP probing, DNS enum, OpenAPI discovery |
| 8 | `zap_scan` | **Execution** | OWASP ZAP: spider → active → alerts |
| 9 | `nuclei_scan` | **Execution** | Nuclei CLI via gateway |
| 10 | `burp_scan` | **Execution** | Burp Enterprise: create → poll → issues |
| 11 | `api_fuzz` | **Execution** | OpenAPI-driven fuzzing |
| 12 | `findings_analysis` | **Execution** | Aggregation + deduplication |
| 13 | `security_strategy` | Strategy | Test strategy + plan documents |
| 14 | `remediation_dashboarding` | Strategy | Prioritised remediation backlog |

---

## Configuration

See [`.env.example`](.env.example) for all variables. Key ones:

| Variable | Default | Purpose |
|---|---|---|
| `GATEWAY_API_KEY` | _(none)_ | API key for REST auth |
| `JWT_SECRET` | _(none)_ | JWT Bearer auth |
| `SCAN_EXECUTION_ENABLED` | `false` | Enable live scanning |
| `SCAN_DRY_RUN` | `true` | Use synthetic findings |
| `ZAP_API_URL` | `http://localhost:8080` | ZAP proxy URL |
| `BURP_ENTERPRISE_URL` | _(none)_ | Burp Enterprise URL |
| `SECURITY_SIEM_WEBHOOK_URL` | _(none)_ | SIEM webhook endpoint |
| `MASKING_SALT` | _(auto-generated)_ | PII tokenisation salt |

---

## CI/CD Integration

GitHub Actions workflow at `.github/workflows/security_scan.yml`:

- **pre-deployment**: Full dry-run scan + gate (blocks merge on violation)
- **post-deployment**: Nuclei-only live scan against staging
- **regression**: Detects finding count regressions on PRs

---

## Security Hardening

| Concern | Mitigation |
|---|---|
| API key leakage in logs | Traces store `api_key_present: bool` only |
| Prompt injection | Regex detection; flagged findings get `needs_human_review=True` |
| Shell injection | Shell metachar sanitisation; `shell=False` in all subprocesses |
| Path traversal | `ALLOWED_FILE_DIRS` allowlist with `Path.resolve()` |
| Tool integrity | HMAC-SHA256 manifest signing + binary SHA256 checksum |
| PII in LLM | All fields tokenised before reaching LLM prompts |
| Log permissions | Trace files created with `0o600` |
| Context pollution | Per-agent `deepcopy`, 30-key allowlist, 4 KB cap |

---

> See [`docs/`](docs/) for full architecture, codebase walkthrough, API reference, and setup guide.
