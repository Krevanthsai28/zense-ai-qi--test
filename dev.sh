#!/usr/bin/env bash

ROOT="$(cd "$(dirname "$0")" && pwd)"
AGENTS="$ROOT/agents"

# Windows: use plain commands — user ensures python/pip/uvicorn are on PATH.
# Mac/Linux: use venv-relative paths directly.
if [[ "$OSTYPE" == "msys" || "$OSTYPE" == "cygwin" || "$OSTYPE" == "win32" ]]; then
  PY="python"
  UVICORN="uvicorn"
else
  PY=".venv/bin/python3"
  UVICORN=".venv/bin/uvicorn"
fi

echo ""
echo "========================================"
echo "  ZenseAI.QI — Starting All Services"
echo "========================================"
echo ""
echo "  Frontend                  → http://localhost:3000"
echo "  DeepSpeci                 → http://localhost:8000"
echo "  CaseGeni                  → http://localhost:8001"
echo "  Auto-PlayPilot            → http://localhost:8002"
echo "  Other Agents              → http://localhost:8003"
echo "  Secure-Xi                 → http://localhost:8004"
echo "  Accessibility             → http://localhost:8005"
echo "  Game-Xi                   → http://localhost:8006"
echo "  Perf-Xi API               → http://localhost:8008"
echo "  Knowledge Base            → http://localhost:8009  (requires Docker)"
echo "  Defect Intelligence       → http://localhost:8011"
echo "  RIA Assistant             → http://localhost:8010"
echo ""
echo "  Press Ctrl+C to stop all services."
echo "========================================"
echo ""

# ── Cleanup: kill all child processes on Ctrl+C ───────────────────────────
cleanup() {
  echo ""
  echo "Stopping all services..."
  kill 0
  exit 0
}
trap cleanup SIGINT SIGTERM

# ── 1. Frontend (Next.js — port 3000) ─────────────────────────────────────
cd "$ROOT/frontend"
npm run dev 2>&1 | sed 's/^/[frontend]      /' &

# ── 2. DeepSpeci (Python FastAPI — port 8000) ─────────────────────────────
cd "$AGENTS/deepspeci"
$PY backend/main.py 2>&1 | sed 's/^/[deepspeci]     /' &

# ── 3. CaseGeni (Python FastAPI — port 8001) ──────────────────────────────
cd "$AGENTS/casegeni"
PYTHONUNBUFFERED=1 $UVICORN backend.main:app --host 0.0.0.0 --port 8001 --reload 2>&1 | sed 's/^/[casegeni]      /' &

# ── 4. Auto-PlayPilot (Node/Express — port 8002) ──────────────────────────
cd "$AGENTS/auto-playpilot/autopilot-ui"
PORT=8002 npm run dev 2>&1 | sed 's/^/[autoplaypilot] /' &

# ── 5. Other Agents (Next.js — port 8003) ─────────────────────────────────
cd "$AGENTS/other-agents"
npm run dev 2>&1 | sed 's/^/[other-agents]  /' &

# ── 6. Secure-Xi (Python FastAPI — port 8004) ─────────────────────────────
cd "$AGENTS/secure-xi"
$UVICORN api_server:app --host 0.0.0.0 --port 8004 --reload 2>&1 | sed 's/^/[secure-xi]     /' &

# ── 7. Accessibility Intelligence (Node/Express — port 8005) ──────────────
cd "$AGENTS/Accessibility"
npm start 2>&1 | sed 's/^/[accessibility] /' &

# ── 8. Game-Xi (Python FastAPI — port 8006) ───────────────────────────────
cd "$AGENTS/game-xi"
$UVICORN backend.main:app --host 0.0.0.0 --port 8006 --reload 2>&1 | sed 's/^/[game-xi]       /' &

# ── 9. Perf-Xi — Unified REST API (FastAPI — port 8008) ───────────────────
cd "$AGENTS/perf-xi"
$UVICORN api_server:app --host 0.0.0.0 --port 8008 --reload 2>&1 | sed 's/^/[perfxi-api]    /' &

# ── 10. Knowledge Base — RAG Service (FastAPI — port 8009) ─────────────────
# Requires Docker (PostgreSQL with pgvector). Skipped with a warning if Docker is absent.
if ! command -v docker &>/dev/null; then
  echo "[knowledge]     ⚠ Docker not found — Knowledge Base agent skipped."
  echo "[knowledge]       Install Docker and re-run to enable this service."
else
  if ! docker ps --format '{{.Names}}' | grep -q '^zenseai-knowledge-db$'; then
    echo "[knowledge]     Starting PostgreSQL container..."
    if docker ps -a --format '{{.Names}}' | grep -q '^zenseai-knowledge-db$'; then
      docker start zenseai-knowledge-db > /dev/null 2>&1
    else
      docker run -d --name zenseai-knowledge-db \
        -e POSTGRES_USER=zenseai \
        -e POSTGRES_PASSWORD=zenseai_secure_password \
        -e POSTGRES_DB=zenseai_knowledge \
        -p 5433:5432 \
        pgvector/pgvector:pg16 > /dev/null 2>&1
    fi
    echo "[knowledge]     Waiting for PostgreSQL to be ready..."
    sleep 3
  fi

  cd "$AGENTS/knowledge"
  $UVICORN main:app --host 0.0.0.0 --port 8009 --reload 2>&1 | sed 's/^/[knowledge]     /' &
fi

# ── 11. Perf-Xi — Script Automation ────────────────────────────────────────
# Served by the same api_server.py on port 8008 (endpoints /script-automation/*).
# Agent 2 (logic) and Agent 3 (bundle generation) are LLM-backed at runtime.

# ── 12. Defect Intelligence (Python FastAPI — port 8011) ───────────────────
cd "$AGENTS/defect-intelligence"
$UVICORN backend.main:app --host 0.0.0.0 --port 8011 --reload 2>&1 | sed 's/^/[defect-intel]   /' &

# ── 13. RIA — In-App AI Assistant (FastAPI — port 8010) ────────────────────
cd "$AGENTS/ria"
$UVICORN main:app --host 0.0.0.0 --port 8010 --reload 2>&1 | sed 's/^/[ria]           /' &

# Wait for all background processes
wait
