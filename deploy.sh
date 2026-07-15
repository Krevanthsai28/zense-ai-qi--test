#!/bin/bash
# ─────────────────────────────────────────────────────────────────────────────
# ZenseAI.QI — Smart Deployment Script
# ─────────────────────────────────────────────────────────────────────────────
# Pulls latest code, detects what changed, rebuilds only affected services,
# runs migrations if needed, and restarts only affected PM2 processes.
#
# Usage:
#   ./deploy.sh              # Auto-detect changes since last deploy
#   ./deploy.sh --all        # Force rebuild + restart everything
#   ./deploy.sh --service backend frontend deepspeci   # Specific services only
# ─────────────────────────────────────────────────────────────────────────────

set -euo pipefail

APP_DIR="/opt/zenseai"
BRANCH="main"
DEPLOY_LOG="$APP_DIR/.last-deploy.log"
LAST_COMMIT_FILE="$APP_DIR/.last-deployed-commit"
# Per-service deploy markers. Each file records the commit a service was last
# successfully (re)started at. Unlike the single global marker above (rewritten
# every run), these advance ONLY after a healthy restart — so a service that is
# ever missed keeps its stale marker and gets re-queued next run. Self-healing.
STATE_DIR="$APP_DIR/.deploy-state"

# Ensure PM2 uses the correct daemon. The long-running PM2 God Daemon on this
# VM was started with PM2_HOME=/data/pm2 (see `ps -ef | grep "PM2.*God Daemon"`).
# Pointing at /home/aztimsadm/.pm2 here spawns a second, empty daemon and the
# restart loop hangs trying to bind ports that the real daemon already owns.
export PM2_HOME="${PM2_HOME:-/data/pm2}"
export PATH="/usr/local/bin:/usr/bin:/usr/lib/node_modules/.bin:$PATH"

# Interpreter used to create agent venvs. Agents are developed and CI-checked
# on CPython 3.14 (see docs/CI.md); the VM has /usr/local/bin/python3.14 built
# from source (docs/DEPLOYMENT.md Prerequisites). Fall back to python3 only on
# boxes that haven't been upgraded yet.
PYTHON_BIN="${PYTHON_BIN:-$(command -v python3.14 || command -v python3)}"

# pip's default cache lives in ~/.cache — the VM's /home LV is only 960MB and
# a full home disk fails wheel builds with "No space left on device". Cache on
# the big /data volume instead.
export PIP_CACHE_DIR="${PIP_CACHE_DIR:-/data/.pip-cache}"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

log()  { echo -e "${GREEN}[DEPLOY]${NC} $*"; }
warn() { echo -e "${YELLOW}[WARN]${NC} $*"; }
err()  { echo -e "${RED}[ERROR]${NC} $*" >&2; }
step() { echo -e "\n${BLUE}━━━ $* ━━━${NC}"; }

# Membership test (used to avoid double-queuing a service). Safe under set -u
# even when the array is empty.
in_array() { local needle="$1"; shift; local e; for e in "$@"; do [[ "$e" == "$needle" ]] && return 0; done; return 1; }

# Bootstrap an agent's .env on first deploy. install.sh already does this at
# initial VM provisioning, but agents added to ecosystem.config.js after that
# would never get their .env created — leaving them to run with empty defaults
# (e.g. visual-detector silently skipped Postgres because DATABASE_URL was
# missing). Idempotent: only copies when .env.example exists and .env doesn't.
#
# For agents that need backend-derived secrets (DATABASE_URL, ENCRYPTION_KEY),
# the per-agent block below overlays them via scripts/sync-env-secrets.py.
ensure_agent_env() {
  local agent="$1"
  local agent_dir="$2"

  [[ -f "$agent_dir/.env" ]] && return 0
  [[ ! -f "$agent_dir/.env.example" ]] && return 0

  log "Bootstrapping $agent/.env from .env.example"
  cp "$agent_dir/.env.example" "$agent_dir/.env"

  # Agents that share secrets with the Common Backend
  case "$agent" in
    visual-detector)
      if [[ -f "$APP_DIR/backend/.env" && -x "$APP_DIR/scripts/sync-env-secrets.py" ]]; then
        python3 "$APP_DIR/scripts/sync-env-secrets.py" \
          "$agent_dir/.env" "$APP_DIR/backend/.env" \
          DATABASE_URL ENCRYPTION_KEY \
          || warn "  sync-env-secrets.py failed for $agent (.env left as .env.example copy)"
      fi
      ;;
  esac
}

# Track what we restart
declare -a RESTART_SERVICES=()
ERRORS=0

cd "$APP_DIR"

# ─── Parse arguments ─────────────────────────────────────────────────────────
FORCE_ALL=false
SPECIFIC_SERVICES=()

while [[ $# -gt 0 ]]; do
  case "$1" in
    --all) FORCE_ALL=true; shift ;;
    --service) shift; while [[ $# -gt 0 && ! "$1" =~ ^-- ]]; do SPECIFIC_SERVICES+=("$1"); shift; done ;;
    *) err "Unknown argument: $1"; exit 1 ;;
  esac
done

# ─── Pull latest code ───────────────────────────────────────────────────────
step "Pulling latest from origin/$BRANCH"

BEFORE_COMMIT=$(git rev-parse HEAD)
git pull origin "$BRANCH" --rebase 2>&1 | tail -5
AFTER_COMMIT=$(git rev-parse HEAD)

# If the pull updated this script itself, re-exec so the new version runs.
# Without this, bash continues reading from the (now-stale) file descriptor
# opened before the pull, and any logic added in the new commit is skipped.
# The env guard prevents an infinite loop on the re-exec'd run.
if [[ "$BEFORE_COMMIT" != "$AFTER_COMMIT" && -z "${ZENSEAI_DEPLOY_REEXEC:-}" ]]; then
  log "Updated: ${BEFORE_COMMIT:0:8} → ${AFTER_COMMIT:0:8} (re-execing with new deploy.sh)"
  export ZENSEAI_DEPLOY_REEXEC=1
  exec bash "$APP_DIR/deploy.sh" "$@"
fi

if [[ "$BEFORE_COMMIT" == "$AFTER_COMMIT" ]]; then
  log "Already at ${AFTER_COMMIT:0:8} — checking for missing agent envs / forced services..."
else
  log "Updated: ${BEFORE_COMMIT:0:8} → ${AFTER_COMMIT:0:8}"
fi

# ─── Detect changed paths ───────────────────────────────────────────────────
# Use last deployed commit if available, otherwise compare with the pull
COMPARE_FROM="${BEFORE_COMMIT}"
if [[ -f "$LAST_COMMIT_FILE" && "$FORCE_ALL" == false ]]; then
  COMPARE_FROM=$(cat "$LAST_COMMIT_FILE")
  log "Comparing against last deploy: ${COMPARE_FROM:0:8}"
fi

CHANGED_FILES=$(git diff --name-only "$COMPARE_FROM" "$AFTER_COMMIT" 2>/dev/null || echo "")

# Helper: check if any file in a directory changed
changed_in() {
  echo "$CHANGED_FILES" | grep -q "^$1" 2>/dev/null
}

# ─── Discover agents from ecosystem.config.js (single source of truth) ──────
# Adding a new agent only needs an ecosystem entry + requirements.txt /
# package.json. This script never has to be edited for new agents.
#
# Each agent is classified python (uvicorn) or node, with its absolute cwd
# (where .venv / node_modules live) and a repo-relative source root for
# change detection (e.g. agents/visual-detector even when cwd is .../backend).

declare -A AGENT_CWD AGENT_SRC_ROOT AGENT_KIND
ALL_PYTHON_AGENTS=()
ALL_NODE_AGENTS=()

while IFS='|' read -r kind name cwd src_root; do
  [[ -z "$name" ]] && continue
  AGENT_CWD["$name"]="$cwd"
  AGENT_SRC_ROOT["$name"]="$src_root"
  AGENT_KIND["$name"]="$kind"
  case "$kind" in
    python) ALL_PYTHON_AGENTS+=("$name") ;;
    node)   ALL_NODE_AGENTS+=("$name")   ;;
  esac
done < <(node -e "
  const path = require('path');
  const fs = require('fs');
  const config = require('$APP_DIR/ecosystem.config.js');
  // Resolve symlinks before computing the source root. On the prod VM, APP_DIR
  // (/opt/zenseai) is a symlink to the real checkout (/data/zenseai/...), but
  // ecosystem.config.js reports each app.cwd via the symlink-resolved real path.
  // Without realpath on both sides, path.relative() returns '../..' for every
  // agent, so changed_in() never matches and agent code changes are silently
  // skipped on auto-detect deploys.
  const real = (p) => { try { return fs.realpathSync(p); } catch (e) { return p; } };
  const base = real('$APP_DIR');
  // Core services have their own build pipelines further down — skip them.
  const CORE = new Set(['backend', 'frontend', 'other-agents']);
  for (const app of config.apps) {
    if (CORE.has(app.name)) continue;
    const isPython = app.interpreter === 'none' || (app.script || '').endsWith('uvicorn');
    const kind = isPython ? 'python' : 'node';
    const rel = path.relative(base, real(app.cwd));
    const srcRoot = rel.split('/').slice(0, 2).join('/');
    console.log([kind, app.name, app.cwd, srcRoot].join('|'));
  }
")

if [[ ${#ALL_PYTHON_AGENTS[@]} -eq 0 && ${#ALL_NODE_AGENTS[@]} -eq 0 ]]; then
  err "Failed to discover any agents from ecosystem.config.js"
  exit 1
fi

# ─── Determine what needs rebuilding ────────────────────────────────────────
REBUILD_BACKEND=false
REBUILD_FRONTEND=false
REBUILD_OTHER_AGENTS=false

declare -a PYTHON_AGENTS_CHANGED=()
declare -a NODE_AGENTS_CHANGED=()

if [[ "$FORCE_ALL" == true ]]; then
  REBUILD_BACKEND=true
  REBUILD_FRONTEND=true
  REBUILD_OTHER_AGENTS=true
  PYTHON_AGENTS_CHANGED=("${ALL_PYTHON_AGENTS[@]}")
  NODE_AGENTS_CHANGED=("${ALL_NODE_AGENTS[@]}")
elif [[ ${#SPECIFIC_SERVICES[@]} -gt 0 ]]; then
  for svc in "${SPECIFIC_SERVICES[@]}"; do
    case "$svc" in
      backend) REBUILD_BACKEND=true ;;
      frontend) REBUILD_FRONTEND=true ;;
      other-agents) REBUILD_OTHER_AGENTS=true ;;
      *)
        case "${AGENT_KIND[$svc]:-}" in
          python) PYTHON_AGENTS_CHANGED+=("$svc") ;;
          node)   NODE_AGENTS_CHANGED+=("$svc")   ;;
          *) err "Unknown service: $svc"; exit 1 ;;
        esac
        ;;
    esac
  done
else
  # Auto-detect from changed files
  if changed_in "backend/"; then REBUILD_BACKEND=true; fi
  if changed_in "frontend/"; then REBUILD_FRONTEND=true; fi
  if changed_in "agents/other-agents/"; then REBUILD_OTHER_AGENTS=true; fi

  for agent in "${ALL_PYTHON_AGENTS[@]}"; do
    if changed_in "${AGENT_SRC_ROOT[$agent]}/"; then
      PYTHON_AGENTS_CHANGED+=("$agent")
    fi
  done
  for agent in "${ALL_NODE_AGENTS[@]}"; do
    if changed_in "${AGENT_SRC_ROOT[$agent]}/"; then
      NODE_AGENTS_CHANGED+=("$agent")
    fi
  done

  # Shared agents/.env affects all agents
  if echo "$CHANGED_FILES" | grep -q "^agents/\.env" 2>/dev/null; then
    warn "agents/.env changed — restarting all agents"
    PYTHON_AGENTS_CHANGED=("${ALL_PYTHON_AGENTS[@]}")
    NODE_AGENTS_CHANGED=("${ALL_NODE_AGENTS[@]}")
  fi
fi

# ─── Bootstrap: agents missing their env are auto-installed ─────────────────
# Picks up agents just added to ecosystem.config.js without any script edits.
for agent in "${ALL_PYTHON_AGENTS[@]}"; do
  if [[ ! -d "${AGENT_CWD[$agent]}/.venv" ]]; then
    log "Bootstrapping new Python agent: $agent (no .venv found)"
    PYTHON_AGENTS_CHANGED+=("$agent")
  fi
done
for agent in "${ALL_NODE_AGENTS[@]}"; do
  if [[ ! -d "${AGENT_CWD[$agent]}/node_modules" ]]; then
    log "Bootstrapping new Node agent: $agent (no node_modules found)"
    NODE_AGENTS_CHANGED+=("$agent")
  fi
done

# ─── Self-heal: re-queue any service running stale code ─────────────────────
# Defense in depth. The diff detection above keys off a single global marker
# (.last-deployed-commit) that is rewritten every run — so if a service is ever
# missed (bad diff base, a detection bug, a half-finished/interrupted deploy),
# it stays stale forever and no error is raised. To make deploys self-correcting
# we also track, per service, the commit it was last successfully restarted at,
# and re-queue any whose source tree changed since. A miss in one run is fixed
# by the next. Only runs in auto-detect mode; --all/--service are explicit.

# Repo-relative source root for any service (core services + discovered agents).
service_src_root() {
  case "$1" in
    backend)      echo "backend" ;;
    frontend)     echo "frontend" ;;
    other-agents) echo "agents/other-agents" ;;
    *)            echo "${AGENT_SRC_ROOT[$1]:-}" ;;
  esac
}

# Per-service baseline: its own marker if present, else the global last-deploy
# marker (so the first run after this upgrade matches today's behaviour).
service_baseline() {
  if [[ -f "$STATE_DIR/$1.commit" ]]; then cat "$STATE_DIR/$1.commit"; else echo "$COMPARE_FROM"; fi
}

# True (0) if the service's source changed between its baseline and HEAD.
service_is_stale() {
  local src base
  src=$(service_src_root "$1")
  [[ -z "$src" ]] && return 1
  base=$(service_baseline "$1")
  [[ -z "$base" ]] && return 0   # no baseline → treat as stale (safe default)
  # git diff --quiet exits non-zero when there ARE changes (or base is invalid);
  # used as an if-condition so set -e doesn't abort on the non-zero exit.
  if git diff --quiet "$base" "$AFTER_COMMIT" -- "$src" 2>/dev/null; then return 1; else return 0; fi
}

if [[ "$FORCE_ALL" == false && ${#SPECIFIC_SERVICES[@]} -eq 0 ]]; then
  if [[ "$REBUILD_BACKEND" == false ]] && service_is_stale backend; then
    warn "Self-heal: backend source changed since its last successful deploy — queueing"; REBUILD_BACKEND=true
  fi
  if [[ "$REBUILD_FRONTEND" == false ]] && service_is_stale frontend; then
    warn "Self-heal: frontend source changed since its last successful deploy — queueing"; REBUILD_FRONTEND=true
  fi
  if [[ "$REBUILD_OTHER_AGENTS" == false ]] && service_is_stale other-agents; then
    warn "Self-heal: other-agents source changed since its last successful deploy — queueing"; REBUILD_OTHER_AGENTS=true
  fi
  for agent in "${ALL_PYTHON_AGENTS[@]}"; do
    if ! in_array "$agent" "${PYTHON_AGENTS_CHANGED[@]:-}" && service_is_stale "$agent"; then
      warn "Self-heal: $agent source changed since its last successful deploy — queueing"; PYTHON_AGENTS_CHANGED+=("$agent")
    fi
  done
  for agent in "${ALL_NODE_AGENTS[@]}"; do
    if ! in_array "$agent" "${NODE_AGENTS_CHANGED[@]:-}" && service_is_stale "$agent"; then
      warn "Self-heal: $agent source changed since its last successful deploy — queueing"; NODE_AGENTS_CHANGED+=("$agent")
    fi
  done
fi

# ─── Summary of what will be deployed ───────────────────────────────────────
step "Deployment Plan"
[[ "$REBUILD_BACKEND" == true ]] && log "  • Backend: rebuild + migrate + restart"
[[ "$REBUILD_FRONTEND" == true ]] && log "  • Frontend: rebuild + restart"
[[ "$REBUILD_OTHER_AGENTS" == true ]] && log "  • Other-Agents: rebuild + restart"
[[ ${#NODE_AGENTS_CHANGED[@]} -gt 0 ]] && log "  • Node agents: ${NODE_AGENTS_CHANGED[*]}"
[[ ${#PYTHON_AGENTS_CHANGED[@]} -gt 0 ]] && log "  • Python agents: ${PYTHON_AGENTS_CHANGED[*]}"

if [[ "$REBUILD_BACKEND" == false && "$REBUILD_FRONTEND" == false && "$REBUILD_OTHER_AGENTS" == false && ${#NODE_AGENTS_CHANGED[@]} -eq 0 && ${#PYTHON_AGENTS_CHANGED[@]} -eq 0 ]]; then
  log "No service-affecting changes detected. Saving commit marker."
  echo "$AFTER_COMMIT" > "$LAST_COMMIT_FILE"
  exit 0
fi

# ─── Backend ────────────────────────────────────────────────────────────────
if [[ "$REBUILD_BACKEND" == true ]]; then
  step "Building Backend"

  cd "$APP_DIR/backend"

  # Install deps if package.json or lock changed
  if changed_in "backend/package" || [[ "$FORCE_ALL" == true ]]; then
    log "Installing backend dependencies..."
    npm ci 2>&1 | tail -3
  fi

  # Always generate the Prisma client before tsc. The generated client lives
  # under src/generated/prisma (gitignored), and tsc needs its types — without
  # this, any schema change since the last deploy fails the build before the
  # migrate step further down even gets a chance to run.
  log "Generating Prisma client..."
  npx prisma generate 2>&1 | tail -2

  log "Building..."
  npm run build 2>&1 | tail -5

  # Run Prisma migrations if schema changed
  if changed_in "backend/prisma/" || [[ "$FORCE_ALL" == true ]]; then
    log "Running Prisma migrate deploy..."
    npx prisma migrate deploy 2>&1 | tail -3
  fi

  RESTART_SERVICES+=(backend)
  cd "$APP_DIR"
fi

# ─── Frontend ───────────────────────────────────────────────────────────────
if [[ "$REBUILD_FRONTEND" == true ]]; then
  step "Building Frontend"

  cd "$APP_DIR/frontend"

  if changed_in "frontend/package" || [[ "$FORCE_ALL" == true ]]; then
    log "Installing frontend dependencies..."
    npm ci 2>&1 | tail -3
  fi

  log "Building (this takes a minute)..."
  npm run build 2>&1 | tail -5

  RESTART_SERVICES+=(frontend)
  cd "$APP_DIR"
fi

# ─── Other-Agents (Next.js) ────────────────────────────────────────────────
if [[ "$REBUILD_OTHER_AGENTS" == true ]]; then
  step "Building Other-Agents"

  cd "$APP_DIR/agents/other-agents"

  if changed_in "agents/other-agents/package" || [[ "$FORCE_ALL" == true ]]; then
    log "Installing other-agents dependencies..."
    npm ci 2>&1 | tail -3
  fi

  log "Building..."
  npm run build 2>&1 | tail -5

  RESTART_SERVICES+=(other-agents)
  cd "$APP_DIR"
fi

# ─── Node Agents (no build, just npm install if needed) ─────────────────────
for agent in "${NODE_AGENTS_CHANGED[@]}"; do
  step "Updating Node agent: $agent"

  agent_dir="${AGENT_CWD[$agent]}"
  cd "$agent_dir"

  ensure_agent_env "$agent" "$agent_dir"

  if [[ -f "package.json" ]]; then
    pkg_relative="${agent_dir#$APP_DIR/}/package"
    if [[ ! -d "node_modules" ]]; then
      log "Installing dependencies for $agent (first run)..."
      npm ci 2>&1 | tail -3
    elif echo "$CHANGED_FILES" | grep -q "$pkg_relative" 2>/dev/null || [[ "$FORCE_ALL" == true ]]; then
      log "Installing dependencies for $agent..."
      npm ci 2>&1 | tail -3
    fi
  fi

  RESTART_SERVICES+=("$agent")
  cd "$APP_DIR"
done

# ─── Python Agents (no build, pip install if requirements.txt changed) ──────
for agent in "${PYTHON_AGENTS_CHANGED[@]}"; do
  step "Updating Python agent: $agent"

  agent_dir="${AGENT_CWD[$agent]}"
  cd "$agent_dir"

  ensure_agent_env "$agent" "$agent_dir"

  if [[ ! -d ".venv" ]]; then
    log "Creating venv for $agent (interpreter: $PYTHON_BIN)..."
    "$PYTHON_BIN" -m venv .venv
    .venv/bin/pip install --upgrade pip --quiet
    if [[ -f "requirements.txt" ]]; then
      .venv/bin/pip install -r requirements.txt --quiet 2>&1 | tail -3
    fi
  else
    req_relative="${agent_dir#$APP_DIR/}/requirements.txt"
    if echo "$CHANGED_FILES" | grep -q "^${req_relative}\$" 2>/dev/null || [[ "$FORCE_ALL" == true ]]; then
      if [[ -f "requirements.txt" ]]; then
        log "Installing Python deps for $agent..."
        .venv/bin/pip install -r requirements.txt --quiet 2>&1 | tail -3
      fi
    fi
  fi

  # If the agent uses playwright (e.g. perf-xi for HAR capture), make sure the
  # browser is installed. `playwright install` is idempotent — a no-op when
  # the binary is already cached at ~/.cache/ms-playwright.
  if [[ -f "requirements.txt" ]] && grep -q "^playwright" requirements.txt 2>/dev/null \
     && [[ -x ".venv/bin/playwright" ]]; then
    log "Ensuring playwright chromium for $agent..."
    .venv/bin/playwright install chromium 2>&1 | tail -2 || warn "playwright install failed (non-fatal)"
  fi

  RESTART_SERVICES+=("$agent")
  cd "$APP_DIR"
done

# ─── Restart affected PM2 services ─────────────────────────────────────────
if [[ ${#RESTART_SERVICES[@]} -gt 0 ]]; then
  step "Restarting services"

  # Deduplicate
  readarray -t UNIQUE_SERVICES < <(printf '%s\n' "${RESTART_SERVICES[@]}" | sort -u)

  # First try to connect to existing PM2 daemon. If pm2 list fails,
  # the daemon isn't reachable (common when run from a service user).
  if ! pm2 pid > /dev/null 2>&1 || [[ -z "$(pm2 pid)" ]]; then
    warn "PM2 daemon not reachable, resurrecting from ecosystem config..."
    pm2 resurrect 2>&1 | tail -3 || true
  fi

  for svc in "${UNIQUE_SERVICES[@]}"; do
    log "Restarting: $svc"
    # NOTE: deliberately NOT using --update-env. Under the GitHub Actions runner,
    # --update-env copies the job's environment — including the runner's per-job
    # orphan-tracking variable — into the restarted process. The runner's post-job
    # "Cleaning up orphan processes" step then kills every process carrying that
    # variable, i.e. exactly the services we just restarted; PM2's daemon respawns
    # them, but that causes a needless downtime blip and a false-positive health
    # check. Each app loads its own .env at boot (backend/.env via `dotenv/config`,
    # agents/.env via `load_dotenv`) and static vars come from ecosystem's env:
    # block, so config still propagates without --update-env.
    if ! pm2 restart "$svc" 2>&1 | grep -qi "online\|restarted"; then
      warn "$svc not found in PM2, starting from ecosystem.config.js..."
      pm2 start "$APP_DIR/ecosystem.config.js" --only "$svc" 2>&1 | tail -3
    fi
  done

  # Health check — confirm each service is online AND settled (not crash-looping).
  # A single immediate 'online' sample is a false positive: a service can report
  # online for a few seconds before crashing on a bad build/config. We snapshot
  # each service's restart counter, wait once, then re-check — 'online' with an
  # unchanged restart count across the window means it is genuinely up; a climbing
  # count means it is crash-looping and the deploy must fail.
  step "Health Check"
  mkdir -p "$STATE_DIR"

  # Print a pm2_env field for a service, or a sentinel (not_found / unknown).
  pm2_env_field() {
    pm2 jlist 2>/dev/null | python3 -c "
import sys, json
svc, field = '$1', '$2'
try:
    for app in json.load(sys.stdin):
        if app['name'] == svc:
            print(app['pm2_env'].get(field, 'na'))
            break
    else:
        print('not_found')
except Exception:
    print('unknown')
" 2>/dev/null || echo "unknown"
  }

  sleep 5  # let just-restarted processes clear their min-uptime window
  declare -A RESTARTS_BEFORE
  for svc in "${UNIQUE_SERVICES[@]}"; do
    RESTARTS_BEFORE["$svc"]=$(pm2_env_field "$svc" restart_time)
  done
  sleep 3
  for svc in "${UNIQUE_SERVICES[@]}"; do
    status=$(pm2_env_field "$svc" status)
    restarts_after=$(pm2_env_field "$svc" restart_time)

    if [[ "$status" == "online" && "${RESTARTS_BEFORE[$svc]}" == "$restarts_after" ]]; then
      log "  ✓ $svc — online (stable)"
      # Advance this service's marker only now that it's confirmed healthy, so a
      # failed/missed restart leaves a stale marker that re-triggers next run.
      echo "$AFTER_COMMIT" > "$STATE_DIR/$svc.commit"
    elif [[ "$status" == "online" ]]; then
      err "  ✗ $svc — online but restart count climbing (${RESTARTS_BEFORE[$svc]}→$restarts_after), likely crash-looping"
      ((ERRORS++)) || true
    else
      err "  ✗ $svc — $status"
      ((ERRORS++)) || true
    fi
  done
fi

# ─── Save deployment marker ────────────────────────────────────────────────
echo "$AFTER_COMMIT" > "$LAST_COMMIT_FILE"

# ─── Summary ───────────────────────────────────────────────────────────────
step "Deployment Complete"
log "Commit: ${AFTER_COMMIT:0:8}"
log "Services updated: ${UNIQUE_SERVICES[*]:-none}"
log "Timestamp: $(date '+%Y-%m-%d %H:%M:%S')"

if [[ $ERRORS -gt 0 ]]; then
  err "$ERRORS service(s) had issues. Check: pm2 logs --lines 50"
  exit 1
fi

# Append to deploy log
echo "$(date '+%Y-%m-%d %H:%M:%S') | ${BEFORE_COMMIT:0:8}→${AFTER_COMMIT:0:8} | services: ${UNIQUE_SERVICES[*]:-none}" >> "$DEPLOY_LOG"

log "Done! 🚀"
