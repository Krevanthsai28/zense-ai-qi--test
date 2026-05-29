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

# Ensure PM2 uses the correct daemon. The long-running PM2 God Daemon on this
# VM was started with PM2_HOME=/data/pm2 (see `ps -ef | grep "PM2.*God Daemon"`).
# Pointing at /home/aztimsadm/.pm2 here spawns a second, empty daemon and the
# restart loop hangs trying to bind ports that the real daemon already owns.
export PM2_HOME="${PM2_HOME:-/data/pm2}"
export PATH="/usr/local/bin:/usr/bin:/usr/lib/node_modules/.bin:$PATH"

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

if [[ "$BEFORE_COMMIT" == "$AFTER_COMMIT" && "$FORCE_ALL" == false && ${#SPECIFIC_SERVICES[@]} -eq 0 ]]; then
  log "Already up-to-date (${BEFORE_COMMIT:0:8}). Nothing to deploy."
  exit 0
fi

log "Updated: ${BEFORE_COMMIT:0:8} → ${AFTER_COMMIT:0:8}"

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

# ─── Determine what needs rebuilding ────────────────────────────────────────
REBUILD_BACKEND=false
REBUILD_FRONTEND=false
REBUILD_OTHER_AGENTS=false

# Python agents that need restart (no build step, just restart on code change)
declare -a PYTHON_AGENTS_CHANGED=()

# Node agents needing restart
declare -a NODE_AGENTS_CHANGED=()

if [[ "$FORCE_ALL" == true ]]; then
  REBUILD_BACKEND=true
  REBUILD_FRONTEND=true
  REBUILD_OTHER_AGENTS=true
  PYTHON_AGENTS_CHANGED=(deepspeci casegeni secure-xi game-xi datageni perf-xi knowledge ria defect-intelligence payments-rail visual-detector)
  NODE_AGENTS_CHANGED=(auto-playpilot accessibility)
elif [[ ${#SPECIFIC_SERVICES[@]} -gt 0 ]]; then
  for svc in "${SPECIFIC_SERVICES[@]}"; do
    case "$svc" in
      backend) REBUILD_BACKEND=true ;;
      frontend) REBUILD_FRONTEND=true ;;
      other-agents) REBUILD_OTHER_AGENTS=true ;;
      auto-playpilot|accessibility) NODE_AGENTS_CHANGED+=("$svc") ;;
      *) PYTHON_AGENTS_CHANGED+=("$svc") ;;
    esac
  done
else
  # Auto-detect from changed files
  if changed_in "backend/"; then
    REBUILD_BACKEND=true
  fi
  if changed_in "frontend/"; then
    REBUILD_FRONTEND=true
  fi
  if changed_in "agents/other-agents/"; then
    REBUILD_OTHER_AGENTS=true
  fi
  if changed_in "agents/auto-playpilot/"; then
    NODE_AGENTS_CHANGED+=(auto-playpilot)
  fi
  if changed_in "agents/Accessibility/"; then
    NODE_AGENTS_CHANGED+=(accessibility)
  fi

  # Check each Python agent
  for agent in deepspeci casegeni secure-xi game-xi datageni perf-xi knowledge ria defect-intelligence payments-rail visual-detector; do
    if changed_in "agents/$agent/"; then
      PYTHON_AGENTS_CHANGED+=("$agent")
    fi
  done

  # Shared agents/.env or shared code affects all agents
  if echo "$CHANGED_FILES" | grep -q "^agents/\.env" 2>/dev/null; then
    warn "agents/.env changed — restarting all agents"
    PYTHON_AGENTS_CHANGED=(deepspeci casegeni secure-xi game-xi datageni perf-xi knowledge ria defect-intelligence payments-rail visual-detector)
    NODE_AGENTS_CHANGED=(auto-playpilot accessibility)
  fi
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

  log "Building..."
  npm run build 2>&1 | tail -5

  # Run Prisma migrations if schema changed
  if changed_in "backend/prisma/" || [[ "$FORCE_ALL" == true ]]; then
    log "Running Prisma generate + migrate..."
    npx prisma generate 2>&1 | tail -2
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

  case "$agent" in
    auto-playpilot) agent_dir="$APP_DIR/agents/auto-playpilot/autopilot-ui" ;;
    accessibility)  agent_dir="$APP_DIR/agents/Accessibility" ;;
    *) agent_dir="$APP_DIR/agents/$agent" ;;
  esac

  cd "$agent_dir"

  if [[ -f "package.json" ]]; then
    # Reinstall if package.json changed
    pkg_path="${agent_dir#$APP_DIR/}/package"
    if echo "$CHANGED_FILES" | grep -q "$pkg_path" 2>/dev/null || [[ "$FORCE_ALL" == true ]]; then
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

  agent_dir="$APP_DIR/agents/$agent"
  cd "$agent_dir"

  # Reinstall if requirements.txt changed
  req_path="agents/$agent/requirements.txt"
  if echo "$CHANGED_FILES" | grep -q "$req_path" 2>/dev/null || [[ "$FORCE_ALL" == true ]]; then
    if [[ -f "requirements.txt" && -d ".venv" ]]; then
      log "Installing Python deps for $agent..."
      .venv/bin/pip install -r requirements.txt --quiet 2>&1 | tail -3
    fi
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
    # Try restart first; if process not found, start it from ecosystem config
    if ! pm2 restart "$svc" --update-env 2>&1 | grep -qi "online\|restarted"; then
      warn "$svc not found in PM2, starting from ecosystem.config.js..."
      pm2 start "$APP_DIR/ecosystem.config.js" --only "$svc" --update-env 2>&1 | tail -3
    fi
  done

  # Wait a moment for services to stabilize
  sleep 3

  # Quick health check
  step "Health Check"
  for svc in "${UNIQUE_SERVICES[@]}"; do
    status=$(pm2 jlist 2>/dev/null | python3 -c "
import sys, json
try:
    apps = json.load(sys.stdin)
    for app in apps:
        if app['name'] == '$svc':
            print(app['pm2_env']['status'])
            break
    else:
        print('not_found')
except:
    print('unknown')
" 2>/dev/null || echo "unknown")

    if [[ "$status" == "online" ]]; then
      log "  ✓ $svc — online"
    else
      err "  ✗ $svc — $status"
      ((ERRORS++))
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
