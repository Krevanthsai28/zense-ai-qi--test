#!/bin/bash
# =============================================================================
# ZenseAI Knowledge Base - PostgreSQL Docker Setup
# =============================================================================
# This script sets up the PostgreSQL database with pgvector extension
# for the ZenseAI Knowledge Base service.
#
# Usage: ./docker-setup.sh [command]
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
IMAGE="pgvector/pgvector:pg16"
DB_USER="zenseai"
DB_PASSWORD="zenseai_secure_password"
DB_NAME="zenseai_knowledge"
DB_PORT="5432"
BACKUP_FILE="${SCRIPT_DIR}/db_backup.sql"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

log_info() { echo -e "${GREEN}[INFO]${NC} $1"; }
log_warn() { echo -e "${YELLOW}[WARN]${NC} $1"; }
log_error() { echo -e "${RED}[ERROR]${NC} $1"; }

# Check if Docker is running
check_docker() {
    if ! docker info > /dev/null 2>&1; then
        log_error "Docker is not running. Please start Docker Desktop first."
        exit 1
    fi
}

# Start or create container
cmd_start() {
    check_docker
    
    # Check if container already exists
    if docker ps -a --format '{{.Names}}' | grep -q "^${CONTAINER_NAME}$"; then
        if docker ps --format '{{.Names}}' | grep -q "^${CONTAINER_NAME}$"; then
            log_info "Container '${CONTAINER_NAME}' is already running"
        else
            log_info "Starting existing container '${CONTAINER_NAME}'..."
            docker start "${CONTAINER_NAME}"
        fi
    else
        log_info "Creating new container '${CONTAINER_NAME}'..."
        docker run -d \
            --name "${CONTAINER_NAME}" \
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
        status=$(docker inspect --format='{{.State.Health.Status}}' "${CONTAINER_NAME}" 2>/dev/null || echo "unknown")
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
    check_docker
    if docker ps --format '{{.Names}}' | grep -q "^${CONTAINER_NAME}$"; then
        log_info "Stopping container '${CONTAINER_NAME}'..."
        docker stop "${CONTAINER_NAME}"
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
    check_docker
    echo "=== Container Status ==="
    if docker ps -a --format '{{.Names}}' | grep -q "^${CONTAINER_NAME}$"; then
        docker ps -a --filter "name=${CONTAINER_NAME}" --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
        echo ""
        health=$(docker inspect --format='{{.State.Health.Status}}' "${CONTAINER_NAME}" 2>/dev/null || echo "unknown")
        echo "Health: ${health}"
    else
        log_warn "Container '${CONTAINER_NAME}' does not exist"
    fi
}

# Show logs
cmd_logs() {
    check_docker
    docker logs "${CONTAINER_NAME}" --tail 50
}

# Backup database
cmd_backup() {
    check_docker
    log_info "Creating backup to ${BACKUP_FILE}..."
    docker exec "${CONTAINER_NAME}" pg_dump -U "${DB_USER}" -d "${DB_NAME}" > "${BACKUP_FILE}"
    log_info "Backup created: ${BACKUP_FILE} ($(wc -l < "${BACKUP_FILE}") lines)"
}

# Restore database
cmd_restore() {
    check_docker
    if [ ! -f "${BACKUP_FILE}" ]; then
        log_error "Backup file not found: ${BACKUP_FILE}"
        exit 1
    fi
    log_info "Restoring from ${BACKUP_FILE}..."
    docker exec -i "${CONTAINER_NAME}" psql -U "${DB_USER}" -d "${DB_NAME}" < "${BACKUP_FILE}"
    log_info "Restore complete"
}

# Open psql shell
cmd_shell() {
    check_docker
    log_info "Opening psql shell..."
    docker exec -it "${CONTAINER_NAME}" psql -U "${DB_USER}" -d "${DB_NAME}"
}

# Remove container (dangerous!)
cmd_remove() {
    check_docker
    read -p "This will DELETE the container and ALL DATA. Are you sure? (yes/no): " confirm
    if [ "$confirm" = "yes" ]; then
        docker rm -f "${CONTAINER_NAME}" 2>/dev/null || true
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
