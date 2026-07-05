#!/usr/bin/env bash

echo ""
echo "========================================"
echo "  ZenseAI.QI — Killing All Services"
echo "========================================"
echo ""

killed=0

kill_port() {
  local port=$1
  local name=$2
  local pids
  pids=$(lsof -ti tcp:"$port" 2>/dev/null)
  if [ -n "$pids" ]; then
    echo "  Killing $name (port $port) — PID(s): $pids"
    echo "$pids" | xargs kill -9 2>/dev/null
    killed=$((killed + 1))
  else
    echo "  $name (port $port) — not running"
  fi
}

kill_port 3000 "Frontend (Next.js)"
kill_port 3001 "Common Backend (Node/Express)"
kill_port 8000 "DeepSpeci"
kill_port 8001 "CaseGeni"
kill_port 8002 "Auto-PlayPilot"
kill_port 8003 "Other Agents"
kill_port 8004 "Secure-Xi"
kill_port 8005 "Accessibility"
kill_port 8006 "Game-Xi"
kill_port 8008 "Perf-Xi"
kill_port 8009 "Knowledge Base"
kill_port 8010 "RIA Assistant"
kill_port 8011 "Defect Intelligence"
kill_port 8012 "Payments Rail QE"
kill_port 8013 "Visual Detector"
kill_port 8014 "DocuProof (PDF Validator)"
kill_port 8007 "DataGeni"

# Both PostgreSQL Podman containers are persistent infrastructure — leave
# them running. Stop manually with `podman stop <container>` if you need to.
#   - zenseai-backend-db   → Common Backend DB (port 5432)
#   - zenseai-knowledge-db → Knowledge Base DB (port 5433, pgvector)
#   - zenseai-neo4j        → Neo4j Graph DB (ports 7474/7687)
if command -v podman &> /dev/null; then
  for c in zenseai-backend-db zenseai-knowledge-db zenseai-neo4j; do
    if podman ps --format '{{.Names}}' | grep -q "^${c}$"; then
      echo "  Container '${c}' — left running (persistent)"
    else
      echo "  Container '${c}' — not running"
    fi
  done
fi

echo ""
echo "  Cleaning up any leftover dev.sh / uvicorn / node processes..."

# Kill any lingering uvicorn workers not caught by port scan
pkill -f "uvicorn" 2>/dev/null && echo "  Killed uvicorn processes" || true
# Kill any lingering node processes from npm run dev (Next.js / Express)
pkill -f "next-server" 2>/dev/null && echo "  Killed next-server processes" || true
# Kill any lingering tsx watcher from the common backend
pkill -f "tsx watch" 2>/dev/null && echo "  Killed tsx watch processes" || true

echo ""
if [ "$killed" -gt 0 ]; then
  echo "  Done. $killed service(s) stopped."
else
  echo "  Done. No services were running."
fi
echo "========================================"
echo ""
