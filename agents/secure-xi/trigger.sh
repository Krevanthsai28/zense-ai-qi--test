#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

PYTHON_BIN="${PYTHON_BIN:-python3}"
TENANT="${TENANT:-TENANT_TRIGGER}"
SOURCE="${SOURCE:-payload_json}"
INPUT="${INPUT:-}"
OUTPUT_JSON="${OUTPUT_JSON:-}"
SKIP_INSTALL="${SKIP_INSTALL:-0}"
SKIP_TESTS="${SKIP_TESTS:-0}"
START_UI="${START_UI:-1}"
START_API="${START_API:-0}"

# Optional LLM overrides
LLM_PROVIDER="${LLM_PROVIDER:-}"
LLM_MODEL="${LLM_MODEL:-}"
LLM_API_KEY="${LLM_API_KEY:-}"
LLM_BASE_URL="${LLM_BASE_URL:-}"
LLM_TIMEOUT="${LLM_TIMEOUT:-}"

# Optional Jira params
JIRA_URL="${JIRA_URL:-}"
JIRA_ISSUE="${JIRA_ISSUE:-}"
JIRA_EMAIL="${JIRA_EMAIL:-}"
JIRA_TOKEN="${JIRA_TOKEN:-}"
JIRA_BEARER="${JIRA_BEARER:-}"
JIRA_ACCEPTANCE_FIELDS="${JIRA_ACCEPTANCE_FIELDS:-}"
JIRA_INSECURE="${JIRA_INSECURE:-0}"

print_help() {
  cat <<'EOF'
One-command trigger for Security Agent Mesh.

Usage:
  ./trigger.sh [options]

Options:
  --tenant <id>                    Tenant ID (default: TENANT_TRIGGER)
  --source <payload_json|local_doc|jira>
  --input <path>                   Input file for payload_json/local_doc source
  --output-json <path>             Save full run JSON to this path
  --skip-install                   Skip pip install -r requirements.txt
  --skip-tests                     Skip unit tests
  --start-ui                       Start Streamlit UI after successful run (default behavior)
  --no-ui                          Do not start Streamlit UI after run
  --start-api                      Start FastAPI server after successful run

  --llm-provider <provider>        copilot_cli|ollama_cli|claude|openai|grok
  --llm-model <model>
  --llm-api-key <key>
  --llm-base-url <url>
  --llm-timeout <seconds>          Optional override (defaults by provider; Ollama gets higher timeout)

  --jira-url <url>                 Required when source=jira
  --jira-issue <key>               Required when source=jira
  --jira-email <email>
  --jira-token <token>
  --jira-bearer <token>
  --jira-acceptance-fields <csv>
  --jira-insecure                  Disable Jira SSL verification

Examples:
  ./trigger.sh
  ./trigger.sh --source local_doc --input examples/local_story.md
  ./trigger.sh --source jira --jira-url https://your-org.atlassian.net --jira-issue SEC-123 --jira-email you@company.com --jira-token <token>
  ./trigger.sh
  ./trigger.sh --no-ui
EOF
}

log() {
  printf '[%s] %s\n' "$(date '+%H:%M:%S')" "$*"
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --tenant)
      TENANT="$2"; shift 2 ;;
    --source)
      SOURCE="$2"; shift 2 ;;
    --input)
      INPUT="$2"; shift 2 ;;
    --output-json)
      OUTPUT_JSON="$2"; shift 2 ;;
    --skip-install)
      SKIP_INSTALL="1"; shift ;;
    --skip-tests)
      SKIP_TESTS="1"; shift ;;
    --start-ui)
      START_UI="1"; START_API="0"; shift ;;
    --no-ui)
      START_UI="0"; shift ;;
    --start-api)
      START_API="1"; START_UI="0"; shift ;;

    --llm-provider)
      LLM_PROVIDER="$2"; shift 2 ;;
    --llm-model)
      LLM_MODEL="$2"; shift 2 ;;
    --llm-api-key)
      LLM_API_KEY="$2"; shift 2 ;;
    --llm-base-url)
      LLM_BASE_URL="$2"; shift 2 ;;
    --llm-timeout)
      LLM_TIMEOUT="$2"; shift 2 ;;

    --jira-url)
      JIRA_URL="$2"; shift 2 ;;
    --jira-issue)
      JIRA_ISSUE="$2"; shift 2 ;;
    --jira-email)
      JIRA_EMAIL="$2"; shift 2 ;;
    --jira-token)
      JIRA_TOKEN="$2"; shift 2 ;;
    --jira-bearer)
      JIRA_BEARER="$2"; shift 2 ;;
    --jira-acceptance-fields)
      JIRA_ACCEPTANCE_FIELDS="$2"; shift 2 ;;
    --jira-insecure)
      JIRA_INSECURE="1"; shift ;;

    -h|--help)
      print_help; exit 0 ;;
    *)
      echo "Unknown argument: $1"
      print_help
      exit 1 ;;
  esac
done

if [[ "$START_UI" == "1" && "$START_API" == "1" ]]; then
  echo "Choose only one of --start-ui or --start-api for this command."
  exit 1
fi

if [[ "$SOURCE" != "payload_json" && "$SOURCE" != "local_doc" && "$SOURCE" != "jira" ]]; then
  echo "Invalid --source: $SOURCE"
  exit 1
fi

if [[ -z "$INPUT" ]]; then
  if [[ "$SOURCE" == "payload_json" ]]; then
    INPUT="examples/jira_story_payload.json"
  elif [[ "$SOURCE" == "local_doc" ]]; then
    INPUT="examples/local_story.md"
  fi
fi

if [[ -z "$OUTPUT_JSON" ]]; then
  OUTPUT_JSON="/tmp/security_mesh_${TENANT}_$(date '+%Y%m%d_%H%M%S').json"
fi

if [[ ! -x ".venv/bin/python" ]]; then
  log "Creating virtual environment (.venv)"
  "$PYTHON_BIN" -m venv .venv
fi

# shellcheck source=/dev/null
source .venv/bin/activate

if [[ "$SKIP_INSTALL" != "1" ]]; then
  log "Installing dependencies"
  pip install -r requirements.txt
else
  log "Skipping dependency install (--skip-install)"
fi

if [[ "$SKIP_TESTS" != "1" ]]; then
  log "Running tests"
  LLM_PROVIDER= \
  LLM_API_KEY= \
  LLM_MODEL= \
  LLM_BASE_URL= \
  OPENAI_API_KEY= \
  GROK_API_KEY= \
  CLAUDE_API_KEY= \
  COPILOT_CLI_CMD= \
  OLLAMA_CLI_CMD= \
  python -m unittest discover -s tests
else
  log "Skipping tests (--skip-tests)"
fi

PIPELINE_CMD=(python run_pipeline.py --source "$SOURCE" --tenant "$TENANT" --output "$OUTPUT_JSON")

if [[ "$SOURCE" == "payload_json" || "$SOURCE" == "local_doc" ]]; then
  PIPELINE_CMD+=(--input "$INPUT")
fi

if [[ "$SOURCE" == "jira" ]]; then
  if [[ -z "$JIRA_URL" || -z "$JIRA_ISSUE" ]]; then
    echo "For source=jira, both --jira-url and --jira-issue are required."
    exit 1
  fi
  PIPELINE_CMD+=(--jira-url "$JIRA_URL" --jira-issue "$JIRA_ISSUE")
  if [[ -n "$JIRA_EMAIL" ]]; then PIPELINE_CMD+=(--jira-email "$JIRA_EMAIL"); fi
  if [[ -n "$JIRA_TOKEN" ]]; then PIPELINE_CMD+=(--jira-token "$JIRA_TOKEN"); fi
  if [[ -n "$JIRA_BEARER" ]]; then PIPELINE_CMD+=(--jira-bearer "$JIRA_BEARER"); fi
  if [[ -n "$JIRA_ACCEPTANCE_FIELDS" ]]; then PIPELINE_CMD+=(--jira-acceptance-fields "$JIRA_ACCEPTANCE_FIELDS"); fi
  if [[ "$JIRA_INSECURE" == "1" ]]; then PIPELINE_CMD+=(--jira-insecure); fi
fi

if [[ -n "$LLM_PROVIDER" ]]; then PIPELINE_CMD+=(--llm-provider "$LLM_PROVIDER"); fi
if [[ -n "$LLM_MODEL" ]]; then PIPELINE_CMD+=(--llm-model "$LLM_MODEL"); fi
if [[ -n "$LLM_API_KEY" ]]; then PIPELINE_CMD+=(--llm-api-key "$LLM_API_KEY"); fi
if [[ -n "$LLM_BASE_URL" ]]; then PIPELINE_CMD+=(--llm-base-url "$LLM_BASE_URL"); fi
if [[ -n "$LLM_TIMEOUT" ]]; then PIPELINE_CMD+=(--llm-timeout "$LLM_TIMEOUT"); fi

if [[ "$LLM_PROVIDER" == "copilot_cli" ]]; then
  log "Running Copilot CLI preflight check"
  if ! python - <<'PY'
from security_framework.llm import LlmClient, LlmConfig
cfg = LlmConfig(provider="copilot_cli", timeout_seconds=10)
client = LlmClient(cfg)
result = client.generate_json(
    system_prompt="Return strict JSON.",
    user_prompt='Return {"status":"ok"}',
    max_tokens=64,
)
if "_error" in result:
    raise SystemExit(f"COPILOT_PREFLIGHT_ERROR: {result['_error']}")
print("COPILOT_PREFLIGHT_OK")
PY
  then
    echo "Copilot preflight failed. Validate auth with:"
    echo "  gh auth status"
    echo "  copilot -p 'Return JSON: {\"status\":\"ok\"}'"
    echo "Or switch provider for this run (e.g. --llm-provider ollama_cli)."
    exit 1
  fi
fi

log "Running full orchestration"
"${PIPELINE_CMD[@]}"

RUN_ID="$(python - "$OUTPUT_JSON" <<'PY'
import json
import sys
with open(sys.argv[1], 'r', encoding='utf-8') as f:
    data = json.load(f)
print(data.get('run_id', ''))
PY
)"

if [[ -z "$RUN_ID" ]]; then
  echo "Run completed, but run_id could not be parsed from: $OUTPUT_JSON"
  exit 1
fi

REPORT_DIR="reports/${TENANT}/${RUN_ID}"

log "Completed successfully"
echo "Run JSON: $OUTPUT_JSON"
echo "Run ID: $RUN_ID"
echo "Strategy reports dir: $REPORT_DIR"
if [[ -d "$REPORT_DIR" ]]; then
  ls -la "$REPORT_DIR"
fi

if [[ "$START_API" == "1" ]]; then
  log "Starting API server on http://127.0.0.1:8000"
  exec uvicorn api_server:app --reload
fi

if [[ "$START_UI" == "1" ]]; then
  log "Starting Streamlit UI on http://127.0.0.1:8501"
  exec streamlit run app.py
fi
