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
echo "  Common Backend (API)      → http://localhost:3001"
echo "  OWASP ZAP                 → http://localhost:8080  (Podman container)"
echo "  Backend Postgres          → localhost:5432 (Podman: zenseai-backend-db)"
echo "  Neo4j Graph DB            → bolt://localhost:7687 (Podman: zenseai-neo4j)"
echo "  DeepSpeci                 → http://localhost:8000"
echo "  CaseGeni                  → http://localhost:8001"
echo "  Auto-PlayPilot            → http://localhost:8002"
echo "  Other Agents              → http://localhost:8003"
echo "  Secure-Xi                 → http://localhost:8004"
echo "  Accessibility             → http://localhost:8005"
echo "  Game-Xi                   → http://localhost:8006"
echo "  Perf-Xi API               → http://localhost:8008"
echo "  Knowledge Base            → http://localhost:8009  (requires Podman)"
echo "  RIA Assistant             → http://localhost:8010"
echo "  Defect Intelligence       → http://localhost:8011"
echo "  DataGeni                  → http://localhost:8007"
echo "  Payments Rail QE          → http://localhost:8012"
echo "  Visual Detector           → http://localhost:8013"
echo "  DocuProof (PDF Validator) → http://localhost:8014"
echo "  Impact Analyzer           → http://localhost:8015"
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

# ── 0b. Neo4j Graph DB (Podman container: zenseai-neo4j) ─────────────────
if ! command -v podman &>/dev/null; then
  echo "[neo4j]        ⚠ Podman not found — Neo4j graph persistence may be unavailable."
  echo "[neo4j]          Install Podman and re-run to enable Neo4j startup."
else
  bash "$ROOT/scripts/neo4j-podman-setup.sh" start 2>&1 | sed 's/^/[neo4j]        /'
fi

# ── 0a. OWASP ZAP — disabled. Secure-Xi zap_scan capability will be unavailable.
#         To re-enable, restore the block from git history (commit before this change).

# ── 0. Common Backend (Node/Express + Prisma — port 3001) ─────────────────
# Tenant-scoped API gateway: auth, project/pipeline CRUD, agent execution
# proxy, encrypted LLM-config storage, KB proxy, RIA proxy. Frontend talks to
# this; this fans out to the Python/Node agent services below.
cd "$ROOT/backend"
PORT=3001 npm run dev < /dev/null 2>&1 | sed 's/^/[backend]       /' &

# ── 1. Frontend (Next.js — port 3000) ─────────────────────────────────────
cd "$ROOT/frontend"
npm run dev 2>&1 | sed 's/^/[frontend]      /' &

# ── 2. DeepSpeci (Python FastAPI — port 8000) ─────────────────────────────
cd "$AGENTS/deepspeci"
PYTHONUNBUFFERED=1 $PY backend/main.py 2>&1 | sed 's/^/[deepspeci]     /' &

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
PYTHONUNBUFFERED=1 $UVICORN api_server:app --host 0.0.0.0 --port 8004 --reload 2>&1 | sed 's/^/[secure-xi]     /' &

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
# Requires Podman (PostgreSQL with pgvector). Skipped with a warning if Podman is absent.
if ! command -v podman &>/dev/null; then
  echo "[knowledge]     ⚠ Podman not found — Knowledge Base agent skipped."
  echo "[knowledge]       Install Podman and re-run to enable this service."
else
  echo "[knowledge]     Ensuring PostgreSQL container is ready..."
  bash "$AGENTS/knowledge/podman-setup.sh" start 2>&1 | sed 's/^/[knowledge]     /'
  # Poll until PostgreSQL accepts connections (handles already-running containers too)
  for i in {1..30}; do
    if podman exec zenseai-knowledge-db pg_isready -U zenseai -d zenseai_knowledge -q 2>/dev/null; then
      break
    fi
    sleep 1
  done

  cd "$AGENTS/knowledge"
  $UVICORN main:app --host 0.0.0.0 --port 8009 --reload 2>&1 | sed 's/^/[knowledge]     /' &
fi

# ── 11. Perf-Xi — Script Automation ────────────────────────────────────────
# Served by the same api_server.py on port 8008 (endpoints /script-automation/*).
# Agent 2 (logic) and Agent 3 (bundle generation) are LLM-backed at runtime.

# ── 12. RIA — In-App AI Assistant (FastAPI — port 8010) ────────────────────
# The frontend calls the common backend at /api/ria/chat[/stream] which
# proxies here with tenant-resolved LLM credentials injected server-side.
cd "$AGENTS/ria"
$UVICORN main:app --host 0.0.0.0 --port 8010 --reload 2>&1 | sed 's/^/[ria]           /' &

# ── 13. Defect Intelligence (Python FastAPI — port 8011) ───────────────────
cd "$AGENTS/defect-intelligence"
$UVICORN backend.main:app --host 0.0.0.0 --port 8011 --reload 2>&1 | sed 's/^/[defect-intel]  /' &

# ── 14. DataGeni — Test Data Generator (FastAPI — port 8007) ────────────────
cd "$AGENTS/datageni"
PYTHONUNBUFFERED=1 $UVICORN backend.main:app --host 0.0.0.0 --port 8007 --reload 2>&1 | sed 's/^/[datageni]      /' &
# ── 15. Payments Rail QE (FastAPI — port 8012) ────────────────────────
cd "$AGENTS/payments-rail"
PYTHONUNBUFFERED=1 $UVICORN backend.main:app --host 0.0.0.0 --port 8012 --reload 2>&1 | sed 's/^/[payments-rail] /' &

# ── 16. Visual Detector (Python FastAPI — port 8013) ──────────────────
cd "$AGENTS/visual-detector/backend"
$UVICORN main:app --host 0.0.0.0 --port 8013 --reload 2>&1 | sed 's/^/[visual-detect] /' &

# ── 17. DocuProof / PDF Validator (Python FastAPI — port 8014) ────────
cd "$AGENTS/pdf-validator/backend"
$UVICORN main:app --host 0.0.0.0 --port 8014 --reload 2>&1 | sed 's/^/[pdf-validator] /' &

# ── 18. Impact Analyzer (Python FastAPI — port 8015) ──────────────────
cd "$AGENTS/impact-analyzer"
$UVICORN backend.main:app --host 0.0.0.0 --port 8015 --reload 2>&1 | sed 's/^/[impact-analyzer] /' &

# Wait for all background processes
wait
