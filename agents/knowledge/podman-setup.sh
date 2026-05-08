#!/bin/bash
# =============================================================================
# ZenseAI Knowledge Base - PostgreSQL Podman Setup
# =============================================================================
# This script sets up the PostgreSQL database with pgvector extension
# for the ZenseAI Knowledge Base service using Podman.
#
# Usage: ./podman-setup.sh [command]
#   Commands:
#     start   - Start/create the database container
#     stop    - Stop the container
#     restart - Restart the container
#     backup  - Create a SQL backup
#     restore - Restore from SQL backup
#     status  - Show container status
#     logs    - Show container logs
#     shell   - Open psql shell
# =============================================================================

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Configuration
CONTAINER_NAME="zenseai-knowledge-db"
IMAGE="docker.io/pgvector/pgvector:pg16"
DB_USER="zenseai"
DB_PASSWORD="zenseai_secure_password"
DB_NAME="zenseai_knowledge"
DB_PORT="5433"
BACKUP_FILE="${SCRIPT_DIR}/db_backup.sql"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

log_info() { echo -e "${GREEN}[INFO]${NC} $1"; }
log_warn() { echo -e "${YELLOW}[WARN]${NC} $1"; }
log_error() { echo -e "${RED}[ERROR]${NC} $1"; }

# Check if Podman is running
check_podman() {
    if ! command -v podman &>/dev/null; then
        log_error "Podman is not installed. Please install Podman first."
        echo "  macOS:  brew install podman && podman machine init && podman machine start"
        echo "  Linux:  https://podman.io/docs/installation"
        exit 1
    fi
    # On macOS, ensure the Podman machine is running
    if [[ "$OSTYPE" == darwin* ]]; then
        if ! podman machine info &>/dev/null 2>&1; then
            log_info "Starting Podman machine..."
            podman machine init 2>/dev/null || true
            podman machine start 2>/dev/null || true
        fi
    fi
    if ! podman info > /dev/null 2>&1; then
        log_error "Podman is not running. Please start the Podman machine first."
        echo "  Run: podman machine start"
        exit 1
    fi
}

# Start or create container
cmd_start() {
    check_podman
    
    # Check if container already exists
    if podman ps -a --format '{{.Names}}' | grep -q "^${CONTAINER_NAME}$"; then
        if podman ps --format '{{.Names}}' | grep -q "^${CONTAINER_NAME}$"; then
            log_info "Container '${CONTAINER_NAME}' is already running"
        else
            log_info "Starting existing container '${CONTAINER_NAME}'..."
            podman start "${CONTAINER_NAME}"
        fi
    else
        log_info "Creating new container '${CONTAINER_NAME}'..."
        podman run -d \
            --name "${CONTAINER_NAME}" \
            --tls-verify=false \
            -e POSTGRES_USER="${DB_USER}" \
            -e POSTGRES_PASSWORD="${DB_PASSWORD}" \
            -e POSTGRES_DB="${DB_NAME}" \
            -p "${DB_PORT}:5432" \
            --health-cmd="pg_isready -U ${DB_USER} -d ${DB_NAME}" \
            --health-interval=10s \
            --health-timeout=5s \
            --health-retries=5 \
            "${IMAGE}"
        
        log_info "Waiting for database to be ready..."
        sleep 5
    fi
    
    # Wait for healthy status
    for i in {1..30}; do
        status=$(podman inspect --format='{{.State.Health.Status}}' "${CONTAINER_NAME}" 2>/dev/null || echo "unknown")
        if [ "$status" = "healthy" ]; then
            log_info "Database is ready!"
            echo ""
            echo "Connection details:"
            echo "  Host:     localhost"
            echo "  Port:     ${DB_PORT}"
            echo "  Database: ${DB_NAME}"
            echo "  User:     ${DB_USER}"
            echo "  Password: ${DB_PASSWORD}"
            echo ""
            echo "Connection URL:"
            echo "  postgresql://${DB_USER}:${DB_PASSWORD}@localhost:${DB_PORT}/${DB_NAME}"
            return 0
        fi
        sleep 1
    done
    
    log_warn "Container started but health check not passing yet. Check logs with: $0 logs"
}

# Stop container
cmd_stop() {
    check_podman
    if podman ps --format '{{.Names}}' | grep -q "^${CONTAINER_NAME}$"; then
        log_info "Stopping container '${CONTAINER_NAME}'..."
        podman stop "${CONTAINER_NAME}"
        log_info "Container stopped"
    else
        log_warn "Container '${CONTAINER_NAME}' is not running"
    fi
}

# Restart container
cmd_restart() {
    cmd_stop
    sleep 2
    cmd_start
}

# Show status
cmd_status() {
    check_podman
    echo "=== Container Status ==="
    if podman ps -a --format '{{.Names}}' | grep -q "^${CONTAINER_NAME}$"; then
        podman ps -a --filter "name=${CONTAINER_NAME}" --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
        echo ""
        health=$(podman inspect --format='{{.State.Health.Status}}' "${CONTAINER_NAME}" 2>/dev/null || echo "unknown")
        echo "Health: ${health}"
    else
        log_warn "Container '${CONTAINER_NAME}' does not exist"
    fi
}

# Show logs
cmd_logs() {
    check_podman
    podman logs "${CONTAINER_NAME}" --tail 50
}

# Backup database
cmd_backup() {
    check_podman
    log_info "Creating backup to ${BACKUP_FILE}..."
    podman exec "${CONTAINER_NAME}" pg_dump -U "${DB_USER}" -d "${DB_NAME}" > "${BACKUP_FILE}"
    log_info "Backup created: ${BACKUP_FILE} ($(wc -l < "${BACKUP_FILE}") lines)"
}

# Restore database
cmd_restore() {
    check_podman
    if [ ! -f "${BACKUP_FILE}" ]; then
        log_error "Backup file not found: ${BACKUP_FILE}"
        exit 1
    fi
    log_info "Restoring from ${BACKUP_FILE}..."
    podman exec -i "${CONTAINER_NAME}" psql -U "${DB_USER}" -d "${DB_NAME}" < "${BACKUP_FILE}"
    log_info "Restore complete"
}

# Open psql shell
cmd_shell() {
    check_podman
    log_info "Opening psql shell..."
    podman exec -it "${CONTAINER_NAME}" psql -U "${DB_USER}" -d "${DB_NAME}"
}

# Remove container (dangerous!)
cmd_remove() {
    check_podman
    read -p "This will DELETE the container and ALL DATA. Are you sure? (yes/no): " confirm
    if [ "$confirm" = "yes" ]; then
        podman rm -f "${CONTAINER_NAME}" 2>/dev/null || true
        log_info "Container removed"
    else
        log_info "Cancelled"
    fi
}

# Main
case "${1:-start}" in
    start)   cmd_start ;;
    stop)    cmd_stop ;;
    restart) cmd_restart ;;
    status)  cmd_status ;;
    logs)    cmd_logs ;;
    backup)  cmd_backup ;;
    restore) cmd_restore ;;
    shell)   cmd_shell ;;
    remove)  cmd_remove ;;
    *)
        echo "Usage: $0 {start|stop|restart|status|logs|backup|restore|shell|remove}"
        exit 1
        ;;
esac
