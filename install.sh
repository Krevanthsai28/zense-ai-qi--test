#!/usr/bin/env bash
set -e

ROOT="$(cd "$(dirname "$0")" && pwd)"
# Git Bash / MSYS report a POSIX path here (e.g. /c/Users/...). Native Windows
# node & python can't resolve that form, so convert to mixed style (C:/Users/...)
# which BOTH Git Bash and native tools accept. No-op on macOS/Linux.
if [[ "$OSTYPE" == "msys" || "$OSTYPE" == "cygwin" || "$OSTYPE" == "win32" ]]; then
  if command -v cygpath &>/dev/null; then
    ROOT="$(cygpath -m "$ROOT")"
  else
    ROOT="$(printf '%s' "$ROOT" | sed -E 's#^/([A-Za-z])/#\1:/#')"
  fi
fi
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
  # Prefer CPython 3.14 — agents are developed and CI-checked on 3.14; older
  # interpreters reject 3.12+ syntax already present in the codebase.
  SYS_PY="$(command -v python3.14 || command -v python3 || command -v python)"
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
install_tesseract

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
    # Treat a venv as broken if pip is missing (e.g. created against a
    # Python version that's since been removed) and recreate it.
    if [ -d ".venv" ] && [ ! -x ".venv/bin/pip" ]; then
      echo "  Found broken .venv (missing pip) — recreating"
      rm -rf .venv
    fi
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

# ── Core Node services ──────────────────────────────────────────────────────
install_node "backend"  "$ROOT/backend"
install_node "frontend" "$ROOT/frontend"

# ── Agents: auto-discovered from ecosystem.config.js ────────────────────────
# Every PM2 app (other than backend/frontend) is treated as an agent. Each
# entry tells us whether it's python (uvicorn) or node, and the cwd holds
# its requirements.txt / package.json. Adding a new agent only requires an
# ecosystem entry — no edits here.

echo ""
echo "▶ Discovering agents from ecosystem.config.js..."
DISCOVERED=$(node -e "
  const fs = require('fs');
  const path = require('path');
  const config = require('$ROOT/ecosystem.config.js');
  const ROOT = '$ROOT';

  function resolveCwd(rawCwd) {
    if (!rawCwd) return rawCwd;
    if (fs.existsSync(rawCwd)) return rawCwd;

    const prodPrefix = '/opt/zenseai';
    if (rawCwd.startsWith(prodPrefix)) {
      const suffix = rawCwd.slice(prodPrefix.length).replace(/^\\/+/, '');
      const localFromProd = path.join(ROOT, suffix);
      if (fs.existsSync(localFromProd)) return localFromProd;
    }

    const localRelative = path.join(ROOT, rawCwd);
    if (fs.existsSync(localRelative)) return localRelative;

    return rawCwd;
  }

  for (const app of config.apps) {
    if (app.name === 'backend' || app.name === 'frontend') continue;
    const isPython = app.interpreter === 'none' || (app.script || '').endsWith('uvicorn');
    const cwd = resolveCwd(app.cwd);
    // Emit forward slashes so Git Bash 'cd' accepts the cwd on Windows
    // (node builds app.cwd from __dirname, which uses backslashes there).
    console.log((isPython ? 'python' : 'node') + '|' + app.name + '|' + cwd.replace(/\\\\/g, '/'));
  }
")
if [[ -z "$DISCOVERED" ]]; then
  echo "✗ Could not discover any agents from ecosystem.config.js"
  exit 1
fi
while IFS='|' read -r kind name cwd; do
  [[ -z "$name" ]] && continue
  case "$kind" in
    python) install_python "$name" "$cwd" ;;
    node)   install_node   "$name" "$cwd" ;;
  esac
done <<< "$DISCOVERED"

# ── Playwright browser binaries ──────────────────────────────────────────────
# Running `playwright install chromium` here downloads the browser once into
# the OS-level cache (~/.cache/ms-playwright on Mac/Linux).  All generated
# test projects use the same @playwright/test version as autopilot-ui, so
# they will find the binary already cached — no download at run time.
# echo ""
# echo "▶ Installing Playwright browser binaries (chromium)..."
# cd "$AGENTS/auto-playpilot/autopilot-ui"
# npx playwright install chromium
# echo "  ✓ Playwright browsers installed (auto-playpilot + generated projects cache)"
# cd "$AGENTS/Accessibility"
# npx playwright install chromium 2>&1 | tail -1
# echo "  ✓ Playwright browsers installed (accessibility)"
# cd "$AGENTS/visual-detector/playwright-runner"
# npm install --silent 2>&1 | tail -3
# npx playwright install chromium 2>&1 | tail -1
# echo "  ✓ Playwright browsers installed (visual-detector)"
# cd "$ROOT"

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

# ── Common Backend — Podman Postgres + .env + Prisma ─────────────────────────
# The Node backend uses its own PostgreSQL database (db `zense_ai_qi`,
# port 5432) — separate from the Knowledge Base pgvector container at
# port 5433. We spin up a `zenseai-backend-db` Podman container, write a
# matching `backend/.env`, then run `prisma migrate` and `prisma seed`.

BACKEND_DIR="$ROOT/backend"

# Container + DB config — change here if you want different credentials.
BACKEND_DB_CONTAINER="zenseai-backend-db"
BACKEND_DB_IMAGE="docker.io/postgres:16"
BACKEND_DB_USER="zenseai_backend"
BACKEND_DB_PASSWORD="zenseai_backend_password"
BACKEND_DB_NAME="zense_ai_qi"
BACKEND_DB_PORT="5432"

start_backend_postgres() {
  echo ""
  if ! command -v podman &>/dev/null; then
    echo "⚠ [backend-db] Podman not found — skipping backend Postgres setup."
    echo "  Install Podman, or run a system Postgres on $BACKEND_DB_PORT and edit backend/.env yourself."
    return 1
  fi

  # macOS: ensure the Podman machine is up before we try to talk to it.
  if [[ "$OSTYPE" == darwin* ]]; then
    if ! podman info &>/dev/null; then
      echo "▶ [backend-db] Starting Podman machine..."
      podman machine init 2>/dev/null || true
      podman machine start 2>/dev/null || true
    fi
  fi

  if ! podman info &>/dev/null; then
    echo "✗ [backend-db] Podman is installed but not running. Start it and re-run install.sh."
    return 1
  fi

  if podman ps --format '{{.Names}}' | grep -q "^${BACKEND_DB_CONTAINER}$"; then
    echo "  ✓ [backend-db] Container '${BACKEND_DB_CONTAINER}' already running"
  elif podman ps -a --format '{{.Names}}' | grep -q "^${BACKEND_DB_CONTAINER}$"; then
    echo "▶ [backend-db] Starting existing container '${BACKEND_DB_CONTAINER}'..."
    podman start "${BACKEND_DB_CONTAINER}" >/dev/null
  else
    echo "▶ [backend-db] Creating Podman container '${BACKEND_DB_CONTAINER}'..."
    podman run -d \
      --name "${BACKEND_DB_CONTAINER}" \
      --tls-verify=false \
      -e POSTGRES_USER="${BACKEND_DB_USER}" \
      -e POSTGRES_PASSWORD="${BACKEND_DB_PASSWORD}" \
      -e POSTGRES_DB="${BACKEND_DB_NAME}" \
      -p "${BACKEND_DB_PORT}:5432" \
      --health-cmd="pg_isready -U ${BACKEND_DB_USER} -d ${BACKEND_DB_NAME}" \
      --health-interval=10s \
      --health-timeout=5s \
      --health-retries=5 \
      "${BACKEND_DB_IMAGE}" >/dev/null
  fi

  # Wait for Postgres to accept connections
  echo "  Waiting for Postgres to accept connections..."
  for i in {1..30}; do
    if podman exec "${BACKEND_DB_CONTAINER}" pg_isready -U "${BACKEND_DB_USER}" -d "${BACKEND_DB_NAME}" -q 2>/dev/null; then
      echo "  ✓ [backend-db] Postgres ready on localhost:${BACKEND_DB_PORT} (db: ${BACKEND_DB_NAME})"
      return 0
    fi
    sleep 1
  done
  echo "  ✗ [backend-db] Postgres did not become ready within 30s"
  return 1
}

generate_secret_b64() {
  # 32 random bytes → base64. Prefer node (already a hard prereq); fall back to openssl.
  if command -v node &>/dev/null; then
    node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
  elif command -v openssl &>/dev/null; then
    openssl rand -base64 32
  else
    # Last-resort fallback — not cryptographically strong but better than the
    # placeholder value. Prereq check guarantees node, so this branch is rare.
    echo "$(date +%s%N)$(hostname)$RANDOM" | shasum -a 256 | head -c 44
  fi
}

generate_password() {
  # 16 alphanumeric chars from a confusable-stripped set. The seed script
  # refuses "admin" in production; this gives a strong default that survives
  # shell interpolation cleanly.
  if command -v node &>/dev/null; then
    node -e "
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
      const buf = require('crypto').randomBytes(16);
      process.stdout.write(Array.from(buf).map(b => chars[b % chars.length]).join('') + '\n');
    "
  elif command -v openssl &>/dev/null; then
    openssl rand -base64 12 | tr -d '+/='
  else
    echo "Admin$(date +%s)"
  fi
}

# Captured by write_backend_env() so the final summary can print it.
ADMIN_PASSWORD=""

write_backend_env() {
  local env_file="$BACKEND_DIR/.env"
  local example="$BACKEND_DIR/.env.example"

  if [ -f "$env_file" ]; then
    echo "  ✓ [backend] backend/.env already exists — leaving it alone (delete it first to regenerate)"
    # Read the existing admin password so the final summary can show it.
    PY_BIN="$SYS_PY"  # never python3 — Windows Store alias stub, see note below
    ADMIN_PASSWORD=$("$PY_BIN" -c "
import re, sys
text = open(sys.argv[1]).read()
m = re.search(r'^DEFAULT_ADMIN_PASSWORD=[\"\\x27]?([^\"\\x27\\n]+)[\"\\x27]?', text, re.MULTILINE)
if m: print(m.group(1))
" "$env_file" 2>/dev/null || true)
    return 0
  fi

  if [ ! -f "$example" ]; then
    echo "  ✗ [backend] backend/.env.example missing — cannot scaffold backend/.env"
    return 1
  fi

  echo "▶ [backend] Generating backend/.env from .env.example..."
  cp "$example" "$env_file"

  local db_url="postgresql://${BACKEND_DB_USER}:${BACKEND_DB_PASSWORD}@localhost:${BACKEND_DB_PORT}/${BACKEND_DB_NAME}?schema=public"
  local enc_key
  enc_key=$(generate_secret_b64)
  local jwt_access
  jwt_access=$(generate_secret_b64)
  local jwt_refresh
  jwt_refresh=$(generate_secret_b64)
  local admin_pass
  admin_pass=$(generate_password)

  # Surface to the parent shell so the final summary can show it.
  ADMIN_PASSWORD="$admin_pass"

  # Use python to do the substitution — it handles arbitrary base64 / URL chars
  # without us having to escape sed delimiters. python3 is in `check_prereqs`.
  # Use $SYS_PY (top of script). On Windows this is `python`; on Windows,
  # `python3` is a Microsoft Store alias stub that only prints an error, and
  # `command -v python3` still "finds" it — so never prefer python3 here.
  PY_BIN="$SYS_PY"

  "$PY_BIN" - "$env_file" "$db_url" "$enc_key" "$jwt_access" "$jwt_refresh" "$admin_pass" <<'PY'
import sys, re, pathlib
env_file, db_url, enc_key, jwt_a, jwt_r, admin_pass = sys.argv[1:]
path = pathlib.Path(env_file)
text = path.read_text()

def replace_kv(text, key, value):
    pattern = re.compile(rf'^{re.escape(key)}\s*=.*$', re.MULTILINE)
    if pattern.search(text):
        return pattern.sub(f'{key}="{value}"', text, count=1)
    return text + f'\n{key}="{value}"\n'

text = replace_kv(text, 'DATABASE_URL',           db_url)
text = replace_kv(text, 'ENCRYPTION_KEY',         enc_key)
text = replace_kv(text, 'JWT_ACCESS_SECRET',      jwt_a)
text = replace_kv(text, 'JWT_REFRESH_SECRET',     jwt_r)
text = replace_kv(text, 'DEFAULT_ADMIN_PASSWORD', admin_pass)
path.write_text(text)
PY
  echo "  ✓ [backend] backend/.env written with Postgres creds, generated secrets, and admin password"
}

run_prisma_setup() {
  cd "$BACKEND_DIR"
  local prisma_log
  prisma_log="$(mktemp)"

  run_with_tail() {
    local lines="$1"
    shift
    : >"$prisma_log"
    "$@" >"$prisma_log" 2>&1
    local status=$?
    tail -n "$lines" "$prisma_log" | sed 's/^/    /'
    return $status
  }

  recover_failed_migration() {
    local migration_name="$1"
    if [ -z "$migration_name" ]; then
      return 1
    fi

    echo "  ⚠ [backend] Detected failed migration state (P3009) for '$migration_name'"
    echo "  ▶ [backend] Marking migration as rolled back..."
    if ! run_with_tail 8 npx prisma migrate resolve --rolled-back "$migration_name"; then
      echo "  ✗ [backend] prisma migrate resolve --rolled-back failed"
      return 1
    fi

    echo "  ▶ [backend] Retrying Prisma deploy..."
    if ! run_with_tail 10 npx prisma migrate deploy; then
      echo "  ✗ [backend] prisma migrate deploy failed after recovery"
      return 1
    fi

    return 0
  }

  echo ""
  echo "▶ [backend] Generating Prisma client..."
  if ! ( set -o pipefail; npm run prisma:generate --silent 2>&1 | tail -3 | sed 's/^/    /' ); then
    echo "  ✗ [backend] prisma:generate failed"
    rm -f "$prisma_log"
    cd "$ROOT"
    return 1
  fi

  # Check if the migrations dir already has a baseline; if so, deploy instead of dev.
  local has_migrations=0
  [ -d "$BACKEND_DIR/prisma/migrations" ] && \
    [ -n "$(ls -A "$BACKEND_DIR/prisma/migrations" 2>/dev/null | grep -v '^migration_lock' || true)" ] && \
    has_migrations=1

  echo "▶ [backend] Applying Prisma migrations..."
  if [ "$has_migrations" = "1" ]; then
    if ! ( set -o pipefail; npx prisma migrate deploy 2>&1 | tail -10 | sed 's/^/    /' ); then
      echo "  ✗ [backend] prisma migrate deploy failed"
      cd "$ROOT"
      return 1
    fi
  else
    if ! ( set -o pipefail; npx prisma migrate dev --name init --skip-seed 2>&1 | tail -10 | sed 's/^/    /' ); then
      echo "  ✗ [backend] prisma migrate dev failed"
      rm -f "$prisma_log"
      cd "$ROOT"
      return 1
    fi
  fi

  echo "▶ [backend] Seeding agents master + bootstrap admin..."
  if ( set -o pipefail; npm run prisma:seed --silent 2>&1 | tail -10 | sed 's/^/    /' ); then
    echo "  ✓ [backend] Database migrated & seeded"
  else
    echo "  ⚠ [backend] prisma:seed reported issues — re-run after fixing"
  fi

  rm -f "$prisma_log"
  cd "$ROOT"
}

if start_backend_postgres; then
  write_backend_env
  run_prisma_setup
else
  echo "  ⚠ [backend] Skipping .env scaffold and Prisma setup — bring up Postgres on :${BACKEND_DB_PORT} and re-run."
fi

# ── Visual Detector .env (mirrors DATABASE_URL + ENCRYPTION_KEY from backend) ─
write_visual_detector_env() {
  local vd_env="$AGENTS/visual-detector/backend/.env"
  local vd_example="$AGENTS/visual-detector/backend/.env.example"
  local backend_env="$BACKEND_DIR/.env"

  if [ -f "$vd_env" ]; then
    echo "  ✓ [visual-detector] .env already exists"
    return 0
  fi

  if [ ! -f "$vd_example" ]; then
    echo "  ⚠ [visual-detector] .env.example missing — skipping"
    return 0
  fi

  if [ ! -f "$backend_env" ]; then
    echo "  ⚠ [visual-detector] backend/.env not found — cannot derive DATABASE_URL / ENCRYPTION_KEY"
    cp "$vd_example" "$vd_env"
    echo "  ⚠ [visual-detector] Copied .env.example as-is — edit manually"
    return 0
  fi

  echo "▶ [visual-detector] Generating .env from backend/.env values..."
  cp "$vd_example" "$vd_env"

  # Use $SYS_PY (top of script). On Windows this is `python`; on Windows,
  # `python3` is a Microsoft Store alias stub that only prints an error, and
  # `command -v python3` still "finds" it — so never prefer python3 here.
  PY_BIN="$SYS_PY"

  "$PY_BIN" "$ROOT/scripts/sync-env-secrets.py" "$vd_env" "$backend_env" DATABASE_URL ENCRYPTION_KEY
  echo "  ✓ [visual-detector] .env written (DATABASE_URL + ENCRYPTION_KEY from backend/.env)"
}

write_visual_detector_env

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

# ── Neo4j Podman graph database setup ─────────────────────────────────────────
echo ""
if ! command -v podman &>/dev/null; then
  echo "⚠ [neo4j] Podman not found — skipping Neo4j setup."
  echo "  Install Podman and re-run install.sh to enable graph persistence."
else
  echo "▶ [neo4j] Starting Neo4j container..."
  bash "$ROOT/scripts/neo4j-podman-setup.sh" start
fi

echo ""
echo "========================================"
echo "  ✓ All dependencies installed!"
echo ""

# ── Start OWASP ZAP daemon ───────────────────────────────────────────────────
if command -v podman &>/dev/null || command -v docker &>/dev/null; then
  _ZAP_RT="$(command -v podman 2>/dev/null || command -v docker 2>/dev/null)"
  echo "▶ Starting OWASP ZAP daemon..."
  if "$_ZAP_RT" ps --filter name=zap-daemon --format '{{.Names}}' 2>/dev/null | grep -q zap-daemon; then
    echo "  ✓ OWASP ZAP daemon already running → http://localhost:8080"
  else
    "$_ZAP_RT" rm -f zap-daemon 2>/dev/null || true
    "$_ZAP_RT" run -d --name zap-daemon -p 8080:8080 \
      ghcr.io/zaproxy/zaproxy:stable \
      zap.sh -daemon -host 0.0.0.0 -port 8080 \
      -config api.disablekey=true \
      -config 'api.addrs.addr(0).name=.*' \
      -config 'api.addrs.addr(0).enabled=true' \
      >/dev/null 2>&1 && \
      echo "  ✓ OWASP ZAP daemon started → http://localhost:8080" || \
      echo "  ⚠ OWASP ZAP failed to start (run: make zap-start)"
  fi
else
  echo "  ⚠ No container runtime found — OWASP ZAP skipped."
  echo "    Install Podman Desktop (https://podman-desktop.io) then run: make zap-start"
fi

echo ""
echo "  Next steps:"
echo "    1. Verify agents/.env has your API keys"
echo "    2. Run ./dev.sh to start all services"
echo ""
if [[ -n "$ADMIN_PASSWORD" ]]; then
  echo "  Admin login:"
  echo "    Email:    admin@local.dev"
  echo "    Password: $ADMIN_PASSWORD"
  echo ""
  echo "  Save this password — it is set in backend/.env (DEFAULT_ADMIN_PASSWORD)."
fi
echo "========================================"
echo ""
