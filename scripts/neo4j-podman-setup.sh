#!/usr/bin/env bash
# =============================================================================
# ZenseAI.QI - Neo4j Podman Setup
# =============================================================================
# Usage: ./scripts/neo4j-podman-setup.sh [start|stop|restart|status|logs]
# =============================================================================

set -e

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND_ENV="$ROOT/backend/.env"

CONTAINER_NAME="zenseai-neo4j"
IMAGE="docker.io/neo4j:5-community"
BOLT_PORT="7687"
HTTP_PORT="7474"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

log_info() { echo -e "${GREEN}[INFO]${NC} $1"; }
log_warn() { echo -e "${YELLOW}[WARN]${NC} $1"; }
log_error() { echo -e "${RED}[ERROR]${NC} $1"; }

read_env_var() {
  local key="$1"
  local file="$2"
  if [ ! -f "$file" ]; then
    return 1
  fi
  python3 - "$file" "$key" <<'PY'
import pathlib, re, sys
path, key = sys.argv[1], sys.argv[2]
text = pathlib.Path(path).read_text(encoding='utf-8')
pattern = re.compile(rf'^{re.escape(key)}\s*=\s*(?:"([^"\n]*)"|\'([^\'\n]*)\'|([^#\n\s]+))', re.MULTILINE)
match = pattern.search(text)
if not match:
    sys.exit(1)
for group in match.groups():
    if group is not None:
        print(group.strip())
        sys.exit(0)
sys.exit(1)
PY
}

resolve_credentials() {
  NEO4J_USERNAME="neo4j"
  NEO4J_PASSWORD="neo4j_password"
  NEO4J_HEAP_INITIAL_SIZE="2G"
  NEO4J_HEAP_MAX_SIZE="2G"
  NEO4J_PAGECACHE_SIZE="512M"
  NEO4J_TX_TOTAL_MAX="8G"
  NEO4J_TX_LOG_RETENTION="1 files"

  if command -v python3 &>/dev/null && [ -f "$BACKEND_ENV" ]; then
    local maybe_user
    local maybe_password
    local maybe_heap_initial_size
    local maybe_heap_max_size
    local maybe_pagecache_size
    local maybe_tx_total_max
    local maybe_tx_log_retention
    maybe_user="$(read_env_var "NEO4J_USERNAME" "$BACKEND_ENV" 2>/dev/null || true)"
    maybe_password="$(read_env_var "NEO4J_PASSWORD" "$BACKEND_ENV" 2>/dev/null || true)"
    maybe_heap_initial_size="$(read_env_var "NEO4J_HEAP_INITIAL_SIZE" "$BACKEND_ENV" 2>/dev/null || true)"
    maybe_heap_max_size="$(read_env_var "NEO4J_HEAP_MAX_SIZE" "$BACKEND_ENV" 2>/dev/null || true)"
    maybe_pagecache_size="$(read_env_var "NEO4J_PAGECACHE_SIZE" "$BACKEND_ENV" 2>/dev/null || true)"
    maybe_tx_total_max="$(read_env_var "NEO4J_TX_TOTAL_MAX" "$BACKEND_ENV" 2>/dev/null || true)"
    maybe_tx_log_retention="$(read_env_var "NEO4J_TX_LOG_RETENTION" "$BACKEND_ENV" 2>/dev/null || true)"

    if [ -n "$maybe_user" ]; then
      NEO4J_USERNAME="$maybe_user"
    fi
    if [ -n "$maybe_password" ]; then
      NEO4J_PASSWORD="$maybe_password"
    fi
    if [ -n "$maybe_heap_initial_size" ]; then
      NEO4J_HEAP_INITIAL_SIZE="$maybe_heap_initial_size"
    fi
    if [ -n "$maybe_heap_max_size" ]; then
      NEO4J_HEAP_MAX_SIZE="$maybe_heap_max_size"
    fi
    if [ -n "$maybe_pagecache_size" ]; then
      NEO4J_PAGECACHE_SIZE="$maybe_pagecache_size"
    fi
    if [ -n "$maybe_tx_total_max" ]; then
      NEO4J_TX_TOTAL_MAX="$maybe_tx_total_max"
    fi
    if [ -n "$maybe_tx_log_retention" ]; then
      NEO4J_TX_LOG_RETENTION="$maybe_tx_log_retention"
    fi
  fi
}

check_podman() {
  if ! command -v podman &>/dev/null; then
    log_error "Podman is not installed."
    echo "  Install Podman Desktop: https://podman-desktop.io"
    exit 1
  fi

  if [[ "$OSTYPE" == darwin* ]]; then
    if ! podman machine info &>/dev/null 2>&1; then
      log_info "Starting Podman machine..."
      podman machine init 2>/dev/null || true
      podman machine start 2>/dev/null || true
    fi
  fi

  if ! podman info > /dev/null 2>&1; then
    log_error "Podman is installed but not running."
    echo "  Run: podman machine start"
    exit 1
  fi
}

wait_until_ready() {
  local ok=0
  for _ in {1..45}; do
    if podman exec "$CONTAINER_NAME" cypher-shell -u "$NEO4J_USERNAME" -p "$NEO4J_PASSWORD" "RETURN 1;" >/dev/null 2>&1; then
      ok=1
      break
    fi
    sleep 1
  done

  if [ "$ok" -eq 1 ]; then
    log_info "Neo4j is ready on bolt://localhost:${BOLT_PORT}"
  else
    log_warn "Neo4j container is running, but auth/readiness check did not pass yet."
    log_warn "Check logs with: $0 logs"
  fi
}

cmd_start() {
  check_podman
  resolve_credentials

  if [ "$NEO4J_USERNAME" != "neo4j" ]; then
    log_warn "NEO4J_USERNAME from backend/.env is '$NEO4J_USERNAME'. Neo4j bootstrap user is typically 'neo4j'."
  fi

  if podman ps --format '{{.Names}}' | grep -q "^${CONTAINER_NAME}$"; then
    log_info "Container '${CONTAINER_NAME}' is already running"
    podman update --restart=unless-stopped "$CONTAINER_NAME" >/dev/null || true
    wait_until_ready
    return 0
  fi

  if podman ps -a --format '{{.Names}}' | grep -q "^${CONTAINER_NAME}$"; then
    log_info "Starting existing container '${CONTAINER_NAME}'..."
    podman start "$CONTAINER_NAME" >/dev/null
    podman update --restart=unless-stopped "$CONTAINER_NAME" >/dev/null || true
    wait_until_ready
    return 0
  fi

  log_info "Creating new Neo4j container '${CONTAINER_NAME}'..."
  podman run -d \
    --name "$CONTAINER_NAME" \
    --tls-verify=false \
    --restart unless-stopped \
    -e NEO4J_AUTH="${NEO4J_USERNAME}/${NEO4J_PASSWORD}" \
    -e NEO4J_server_memory_heap_initial__size="${NEO4J_HEAP_INITIAL_SIZE}" \
    -e NEO4J_server_memory_heap_max__size="${NEO4J_HEAP_MAX_SIZE}" \
    -e NEO4J_server_memory_pagecache_size="${NEO4J_PAGECACHE_SIZE}" \
    -e NEO4J_dbms_memory_transaction_total_max="${NEO4J_TX_TOTAL_MAX}" \
    -e NEO4J_db_tx__log_rotation_retention__policy="${NEO4J_TX_LOG_RETENTION}" \
    -p "${HTTP_PORT}:7474" \
    -p "${BOLT_PORT}:7687" \
    "$IMAGE" >/dev/null

  log_info "Configured Neo4j heap initial/max: ${NEO4J_HEAP_INITIAL_SIZE}/${NEO4J_HEAP_MAX_SIZE}"
  log_info "Configured Neo4j page cache: ${NEO4J_PAGECACHE_SIZE}"
  log_info "Configured Neo4j transaction memory cap: ${NEO4J_TX_TOTAL_MAX}"
  log_info "Configured Neo4j tx log retention: ${NEO4J_TX_LOG_RETENTION}"

  wait_until_ready
}

cmd_stop() {
  check_podman
  if podman ps --format '{{.Names}}' | grep -q "^${CONTAINER_NAME}$"; then
    log_info "Stopping container '${CONTAINER_NAME}'..."
    podman stop "$CONTAINER_NAME" >/dev/null
    log_info "Container stopped"
  else
    log_warn "Container '${CONTAINER_NAME}' is not running"
  fi
}

cmd_status() {
  check_podman
  if podman ps -a --format '{{.Names}}' | grep -q "^${CONTAINER_NAME}$"; then
    podman ps -a --filter "name=${CONTAINER_NAME}" --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
  else
    log_warn "Container '${CONTAINER_NAME}' does not exist"
  fi
}

cmd_logs() {
  check_podman
  podman logs "$CONTAINER_NAME" --tail 80
}

cmd_restart() {
  cmd_stop
  sleep 1
  cmd_start
}

case "${1:-start}" in
  start)   cmd_start ;;
  stop)    cmd_stop ;;
  restart) cmd_restart ;;
  status)  cmd_status ;;
  logs)    cmd_logs ;;
  *)
    echo "Usage: $0 {start|stop|restart|status|logs}"
    exit 1
    ;;
esac
