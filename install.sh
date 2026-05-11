#!/usr/bin/env bash
set -e

ROOT="$(cd "$(dirname "$0")" && pwd)"
AGENTS="$ROOT/agents"

# ── --tesseract-only flag: install only Tesseract and exit ──────────
TESSERACT_ONLY=false
for arg in "$@"; do
  if [[ "$arg" == "--tesseract-only" ]]; then
    TESSERACT_ONLY=true
  fi
done

# Windows: use plain commands — user ensures python/pip/uvicorn are on PATH.
# Mac/Linux: use venv-relative paths directly.
if [[ "$OSTYPE" == "msys" || "$OSTYPE" == "cygwin" || "$OSTYPE" == "win32" ]]; then
  IS_WINDOWS=true
  SYS_PY="python"
  PY="python"
  PIP="pip"
else
  IS_WINDOWS=false
  SYS_PY="$(command -v python3 || command -v python)"
  PY=".venv/bin/python3"
  PIP=".venv/bin/pip"
fi

echo ""
echo "========================================"
echo "  ZenseAI.QI — Install All Dependencies"
echo "========================================"
echo ""

# ── Prerequisite checks ─────────────────────────────────────────────────────
check_prereqs() {
  local missing=0

  # ── Python ──
  if $IS_WINDOWS; then
    # Windows: python must be on PATH (user-managed)
    if ! command -v python &>/dev/null; then
      echo "✗ python not found on PATH."
      echo "  Install Python 3.10+ from https://python.org and check"
      echo "  'Add Python to PATH' during installation."
      missing=1
    else
      echo "  ✓ python $(python --version 2>&1 | awk '{print $2}')"
    fi
  else
    if ! command -v python3 &>/dev/null && ! command -v python &>/dev/null; then
      echo "✗ python not found. Install Python 3.10+ first."
      missing=1
    elif command -v python3 &>/dev/null; then
      echo "  ✓ python3 $(python3 --version 2>&1 | awk '{print $2}')"
    else
      echo "  ✓ python $(python --version 2>&1 | awk '{print $2}')"
    fi
  fi

  # ── pip ── (Windows only — Mac/Linux uses venv pip after venv creation)
  if $IS_WINDOWS; then
    if ! command -v pip &>/dev/null; then
      echo "✗ pip not found on PATH."
      echo "  Ensure Python's Scripts directory is added to PATH."
      echo "  Typical location: C:\\Users\\<you>\\AppData\\Local\\Programs\\Python\\Python3xx\\Scripts"
      missing=1
    else
      echo "  ✓ pip $(pip --version 2>&1 | awk '{print $2}')"
    fi
  fi

  # ── uvicorn ── (Windows only — Mac/Linux uses venv uvicorn)
  if $IS_WINDOWS; then
    if ! command -v uvicorn &>/dev/null; then
      echo "✗ uvicorn not found on PATH."
      echo "  Run:  pip install uvicorn"
      echo "  Then ensure Python's Scripts directory is in PATH."
      missing=1
    else
      echo "  ✓ uvicorn $(uvicorn --version 2>&1 | awk '{print $2}')"
    fi
  fi

  # ── Node / npm ──
  if ! command -v node &>/dev/null; then
    echo "✗ node not found. Install Node.js 18+ first."
    missing=1
  else
    echo "  ✓ node $(node --version)"
  fi

  if ! command -v npm &>/dev/null; then
    echo "✗ npm not found. Install npm first."
    missing=1
  else
    echo "  ✓ npm $(npm --version)"
  fi

  # ── Podman (optional) ──
  if ! command -v podman &>/dev/null; then
    echo "⚠ podman not found (optional — required only for Knowledge Base agent)."
    echo "  Install with: brew install podman  (macOS)"
    echo "             or: https://podman.io/docs/installation"
  else
    echo "  ✓ podman $(podman --version)"
  fi

  if [[ $missing -eq 1 ]]; then
    echo ""
    echo "Please install the missing prerequisites and re-run."
    exit 1
  fi

  echo ""
}

# ── Tesseract OCR installation ─────────────────────────────────────────────
# Required by Knowledge Base for extracting text from images inside PDFs.
install_tesseract() {
  echo ""
  echo "▶ Checking Tesseract OCR..."

  if command -v tesseract &>/dev/null; then
    echo "  ✓ tesseract $(tesseract --version 2>&1 | head -1)"
    return 0
  fi

  echo "  Tesseract not found — installing..."

  if [[ "$OSTYPE" == darwin* ]]; then
    # macOS
    if command -v brew &>/dev/null; then
      brew install tesseract
    else
      echo "  ✗ Homebrew not found. Install Homebrew first:"
      echo "    /bin/bash -c \"\$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)\""
      echo "  Then re-run: ./install.sh"
      return 1
    fi
  elif [[ "$OSTYPE" == linux* ]]; then
    # Linux (Debian/Ubuntu)
    if command -v apt-get &>/dev/null; then
      sudo apt-get update -qq && sudo apt-get install -y tesseract-ocr tesseract-ocr-eng
    elif command -v dnf &>/dev/null; then
      sudo dnf install -y tesseract tesseract-langpack-eng
    elif command -v pacman &>/dev/null; then
      sudo pacman -S --noconfirm tesseract tesseract-data-eng
    else
      echo "  ✗ Could not detect package manager. Install Tesseract manually:"
      echo "    https://tesseract-ocr.github.io/tessdoc/Installation.html"
      return 1
    fi
  elif [[ "$OSTYPE" == "msys" || "$OSTYPE" == "cygwin" || "$OSTYPE" == "win32" ]]; then
    # Windows
    if command -v winget &>/dev/null; then
      winget install --id UB-Mannheim.TesseractOCR --accept-source-agreements --accept-package-agreements
    else
      echo "  ✗ Auto-install not available on Windows without winget."
      echo "    Download from: https://github.com/UB-Mannheim/tesseract/wiki"
      echo "    After installing, add Tesseract to PATH and re-run."
      return 1
    fi
  fi

  # Verify installation
  if command -v tesseract &>/dev/null; then
    echo "  ✓ tesseract $(tesseract --version 2>&1 | head -1) — installed successfully"
  else
    echo "  ✗ Tesseract installation failed. Install manually and re-run."
    echo "    https://tesseract-ocr.github.io/tessdoc/Installation.html"
    return 1
  fi
}

echo "Checking prerequisites..."
check_prereqs

# ── Tesseract OCR ─────────────────────────────────────────────────────────
# Install before Python packages so pytesseract can bind to it.
# Tesseract is optional — failure here should not abort the install.
install_tesseract || echo "  ⚠ Tesseract skipped — install Homebrew (brew.sh) then re-run for PDF image support."

if $TESSERACT_ONLY; then
  echo ""
  echo "  ✓ Tesseract-only install complete."
  exit 0
fi

# ── Helper: Python package install ───────────────────────────────────────────
install_python() {
  local name="$1"
  local dir="$2"
  echo "▶ [$name] Installing Python dependencies..."
  cd "$dir"
  if $IS_WINDOWS; then
    # Windows: install into the global Python environment.
    # python/pip/uvicorn must already be on PATH (checked in check_prereqs).
    $PIP install --quiet -r requirements.txt
  else
    # Mac/Linux: create a per-agent venv and install into it.
    if [ ! -d ".venv" ]; then
      $SYS_PY -m venv .venv
      echo "  Created .venv"
    fi
    $PIP install --quiet --upgrade pip
    $PIP install --quiet -r requirements.txt
  fi
  echo "  ✓ [$name] Python packages installed"
  cd "$ROOT"
}

# ── Helper: npm install ────────────────────────────────────────────────────
install_node() {
  local name="$1"
  local dir="$2"
  echo "▶ [$name] Installing Node dependencies..."
  cd "$dir"
  npm install --silent
  echo "  ✓ [$name] Node packages installed"
  cd "$ROOT"
}

# 1. Frontend
install_node "frontend" "$ROOT/frontend"

# 2. DeepSpeci (Python)
install_python "deepspeci" "$AGENTS/deepspeci"

# 3. CaseGeni (Python)
install_python "casegeni" "$AGENTS/casegeni"

# 4. Auto-PlayPilot (Node/Express)
install_node "auto-playpilot" "$AGENTS/auto-playpilot/autopilot-ui"   

# 5. Other Agents (Next.js)
install_node "other-agents" "$AGENTS/other-agents"

# 6. Secure-Xi (Python)
install_python "secure-xi" "$AGENTS/secure-xi"

# 7. Accessibility Intelligence (Node/Express)
install_node "accessibility" "$AGENTS/Accessibility"

# 8. Game-Xi (Python)
install_python "game-xi" "$AGENTS/game-xi"

# 10. Perf-Xi (Python — unified venv for all three flows)
#    Single venv at agents/perf-xi/.venv covers:
#      - REST API server (api_server.py, port 8008)
#      - Greenfield workload pipeline (Layers 1–5)
#      - Brownfield traffic analysis (WMT engine)
#      - Script Automation (Agent 2 logic + Agent 3 bundle generation)
install_python "perf-xi" "$AGENTS/perf-xi"

# 11. Knowledge Base (Python — RAG service with pgvector)
#    Shared knowledge service for all agents with vector similarity search.
#    Requires PostgreSQL with pgvector extension (see podman-compose.yml).
install_python "knowledge" "$AGENTS/knowledge"

# 12. Defect Intelligence (Python FastAPI)
install_python "defect-intelligence" "$AGENTS/defect-intelligence"

# 13. ZenRia — New AI QA Companion Agent (Python FastAPI — port 8010)
install_python "zenria" "$AGENTS/ria"

# ── Playwright browser binaries ──────────────────────────────────────────────
echo ""
echo "▶ Installing Playwright browser binaries (chromium)..."
cd "$AGENTS/auto-playpilot/autopilot-ui"
npx playwright install chromium 2>&1 | tail -1
echo "  ✓ Playwright browsers installed (auto-playpilot)"
cd "$AGENTS/Accessibility"
npx playwright install chromium 2>&1 | tail -1
echo "  ✓ Playwright browsers installed (accessibility)"
cd "$ROOT"

# ── Environment file setup ───────────────────────────────────────────────────
echo ""
echo "▶ Setting up environment files..."

# Shared agents/.env
if [ ! -f "$AGENTS/.env" ]; then
  if [ -f "$AGENTS/.env.example" ]; then
    cp "$AGENTS/.env.example" "$AGENTS/.env"
    echo "  ⚠ Created agents/.env from agents/.env.example"
    echo "    Edit agents/.env and add your API keys before running dev.sh."
  fi
else
  echo "  ✓ agents/.env already exists"
fi

# Per-agent .env files
copy_env_example() {
  local dir="$1"
  local label="$2"
  if [ -f "$dir/.env.example" ] && [ ! -f "$dir/.env" ]; then
    cp "$dir/.env.example" "$dir/.env"
    echo "  ⚠ Created $label/.env from .env.example"
  elif [ -f "$dir/.env" ]; then
    echo "  ✓ $label/.env already exists"
  fi
}

copy_env_example "$AGENTS/Accessibility"                    "agents/Accessibility"
copy_env_example "$AGENTS/auto-playpilot/autopilot-ui"      "agents/auto-playpilot/autopilot-ui"
copy_env_example "$AGENTS/deepspeci"                        "agents/deepspeci"
copy_env_example "$AGENTS/secure-xi"                        "agents/secure-xi"

# ── Knowledge Base Podman data setup ──────────────────────────────────────────
echo ""
if ! command -v podman &>/dev/null; then
  echo "⚠ [knowledge] Podman not found — skipping Knowledge Base setup."
  echo "  Install Podman and re-run install.sh to enable the Knowledge Base agent."
else
  echo "▶ [knowledge] Starting PostgreSQL container..."
  bash "$AGENTS/knowledge/podman-setup.sh" start

  knowledge_db_initialized="$(
    podman exec zenseai-knowledge-db psql -U zenseai -d zenseai_knowledge -tAc \
      "SELECT EXISTS (
         SELECT 1
         FROM information_schema.tables
         WHERE table_schema = 'public'
       ) OR EXISTS (
         SELECT 1
         FROM pg_type t
         JOIN pg_namespace n ON n.oid = t.typnamespace
         WHERE n.nspname = 'public' AND t.typname = 'agent_source'
       );" | tr -d '[:space:]'
  )"

  if [[ "$knowledge_db_initialized" == "t" ]]; then
    echo "  ✓ [knowledge] Existing database objects detected; skipping restore"
  else
    echo "▶ [knowledge] Restoring knowledge backup..."
    bash "$AGENTS/knowledge/podman-setup.sh" restore
    echo "  ✓ [knowledge] Knowledge data restored"
  fi
fi

echo ""
echo "========================================"
echo "  ✓ All dependencies installed!"
echo ""
echo "  Next steps:"
echo "    1. Verify agents/.env has your API keys"
echo "    2. Run ./dev.sh to start all services"
echo "========================================"
echo ""
