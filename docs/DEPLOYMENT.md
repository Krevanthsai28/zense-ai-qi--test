# ZenseAI.QI - Azure VM Deployment Guide (RHEL)

Manual deployment steps for a Red Hat Enterprise Linux VM running under `/opt/zenseai`.

> Every command block in this guide is a single copy-paste-safe snippet.
> Multi-line blocks use `bash -c '...'` or heredocs so they work when pasted directly into an SSH terminal.

---

## Prerequisites (on the VM)

Ensure these are installed before proceeding:

| Tool | Version | Verify |
|------|---------|--------|
| Node.js | 18+ | `node -v` |
| npm | 9+ | `npm -v` |
| Python | 3.10+ | `python3 --version` |
| pip | latest | `pip3 --version` |
| PM2 | latest | `pm2 -v` (install: `npm install -g pm2`) |
| Nginx | any | `nginx -v` |
| Podman | any | `podman -v` |
| Git | any | `git --version` |
| Tesseract OCR | any | `tesseract --version` |

### Install prerequisites (RHEL/CentOS)

```bash
sudo dnf install -y nginx git tesseract podman
```

```bash
curl -fsSL https://rpm.nodesource.com/setup_20.x | sudo bash - && sudo dnf install -y nodejs
```

```bash
sudo npm install -g pm2
```

```bash
sudo dnf install -y python3.11 python3.11-pip python3.11-devel && sudo alternatives --set python3 /usr/bin/python3.11
```

---

## Step 1: Clone the Repository

```bash
sudo mkdir -p /opt/zenseai && sudo chown $(whoami):$(whoami) /opt/zenseai
```

```bash
cd /opt && git clone https://github.com/QE-CoE/zense-ai-qi-demo.git zenseai && cd /opt/zenseai && git checkout development
```

---

## Step 2: Set Up Databases

### 2a. Backend PostgreSQL (port 5432)

These are the database credentials used throughout the setup. If you change them here,
update `backend/.env` (Step 4a) and the Prisma connection string to match.

| Setting | Default Value |
|---------|---------------|
| DB User | `zenseai_backend` |
| DB Password | `zenseai_backend_password` |
| DB Name | `zense_ai_qi` |
| Port | `5432` |

```bash
podman run -d \
  --name zenseai-backend-db \
  -e POSTGRES_USER=zenseai_backend \
  -e POSTGRES_PASSWORD=zenseai_backend_password \
  -e POSTGRES_DB=zense_ai_qi \
  -p 5432:5432 \
  --restart=always \
  docker.io/postgres:16
```

Wait for it to accept connections:

```bash
until podman exec zenseai-backend-db pg_isready -U zenseai_backend -d zense_ai_qi -q 2>/dev/null; do sleep 1; done && echo "Backend Postgres ready"
```

### 2b. Knowledge Base PostgreSQL + pgvector (port 5433)

| Setting | Default Value |
|---------|---------------|
| DB User | `zenseai` |
| DB Password | `zenseai_secure_password` |
| DB Name | `zenseai_knowledge` |
| Port | `5433` |

```bash
podman run -d \
  --name zenseai-knowledge-db \
  -e POSTGRES_USER=zenseai \
  -e POSTGRES_PASSWORD=zenseai_secure_password \
  -e POSTGRES_DB=zenseai_knowledge \
  -p 5433:5432 \
  --restart=always \
  docker.io/pgvector/pgvector:pg16
```

Wait and restore backup:

```bash
until podman exec zenseai-knowledge-db pg_isready -U zenseai -d zenseai_knowledge -q 2>/dev/null; do sleep 1; done && echo "Knowledge Postgres ready"
```

```bash
test -f /opt/zenseai/agents/knowledge/db_backup.sql && podman exec -i zenseai-knowledge-db psql -U zenseai -d zenseai_knowledge < /opt/zenseai/agents/knowledge/db_backup.sql && echo "Knowledge data restored"
```

### 2c. Make Podman containers start on boot

```bash
mkdir -p ~/.config/systemd/user
```

```bash
podman generate systemd --new --name zenseai-backend-db > ~/.config/systemd/user/container-zenseai-backend-db.service
```

```bash
podman generate systemd --new --name zenseai-knowledge-db > ~/.config/systemd/user/container-zenseai-knowledge-db.service
```

```bash
systemctl --user daemon-reload && systemctl --user enable container-zenseai-backend-db container-zenseai-knowledge-db && sudo loginctl enable-linger $(whoami)
```

---

## Step 3: Install Dependencies

### 3a. Node services

Run each line one by one:

```bash
cd /opt/zenseai/backend && npm install
```

```bash
cd /opt/zenseai/frontend && npm install
```

```bash
cd /opt/zenseai/agents/auto-playpilot/autopilot-ui && npm install
```

```bash
cd /opt/zenseai/agents/other-agents && npm install
```

```bash
cd /opt/zenseai/agents/Accessibility && npm install
```

### 3b. Python agents (each gets its own venv)

Create a helper script and run it (avoids copy-paste issues with for loops):

```bash
cat > /tmp/install-python-agents.sh << 'SCRIPT'
#!/bin/bash
set -e
PYTHON=python3
AGENTS=/opt/zenseai/agents

for agent in deepspeci casegeni secure-xi game-xi datageni perf-xi knowledge ria defect-intelligence payments-rail; do
  echo ">>> Installing $agent"
  cd "$AGENTS/$agent"
  $PYTHON -m venv .venv
  .venv/bin/pip install --upgrade pip
  .venv/bin/pip install -r requirements.txt
  echo ">>> Done: $agent"
done
echo "All Python agents installed."
SCRIPT
bash /tmp/install-python-agents.sh
```

### 3c. Playwright browsers (for auto-playpilot and accessibility)

```bash
cd /opt/zenseai/agents/auto-playpilot/autopilot-ui && npx playwright install chromium --with-deps
```

```bash
cd /opt/zenseai/agents/Accessibility && npx playwright install chromium --with-deps
```

---

## Step 4: Environment Files

### 4a. Copy all .env.example files

Run this to copy every `.env.example` to `.env` in one go:

```bash
cat > /tmp/copy-env-files.sh << 'SCRIPT'
#!/bin/bash
set -e

copy_env() {
  local src="$1/.env.example"
  local dst="$1/.env"
  if [ -f "$src" ] && [ ! -f "$dst" ]; then
    cp "$src" "$dst"
    echo "  Created: $dst"
  elif [ -f "$dst" ]; then
    echo "  Exists:  $dst (skipped)"
  else
    echo "  No example: $1"
  fi
}

echo "=== Copying .env files ==="

# Backend
copy_env /opt/zenseai/backend

# Agents shared env
copy_env /opt/zenseai/agents

# Per-agent env files
copy_env /opt/zenseai/agents/deepspeci
copy_env /opt/zenseai/agents/secure-xi
copy_env /opt/zenseai/agents/Accessibility
copy_env /opt/zenseai/agents/auto-playpilot/autopilot-ui

echo ""
echo "=== Done. Now edit the files below ==="
SCRIPT
bash /tmp/copy-env-files.sh
```

For the frontend, there is no `.env.example` — create it manually (see Step 4c).

### 4b. Edit `backend/.env` — Database and Secrets

Open the file:

```bash
nano /opt/zenseai/backend/.env
```

Update these values (**lines that need changing are marked with `# <-- CHANGE`**):

```env
# ─── Database ─────────────────────────────────────────────
# Must match the user/password/dbname from Step 2a.
# If you changed them in the podman run command, update here too.
DATABASE_URL="postgresql://zenseai_backend:zenseai_backend_password@localhost:5432/zense_ai_qi?schema=public"

# ─── Server ───────────────────────────────────────────────
PORT=3001
NODE_ENV=production                                          # <-- CHANGE from "development"
CORS_ORIGIN="http://<VM_IP>"                                 # <-- CHANGE to your VM IP

# ─── Auth / JWT ───────────────────────────────────────────
# Generate each secret by running this command on the VM:
#   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
JWT_ACCESS_SECRET="<paste-generated-secret-1>"               # <-- CHANGE
JWT_REFRESH_SECRET="<paste-generated-secret-2>"              # <-- CHANGE
JWT_ACCESS_TTL="15m"
JWT_REFRESH_TTL="30d"

# IMPORTANT: Must be false in production
BYPASS_AUTH=false                                             # <-- CHANGE from "true"

# Generate with same command as JWT secrets above
ENCRYPTION_KEY="<paste-generated-secret-3>"                  # <-- CHANGE

# ─── Bootstrap user (first login) ────────────────────────
DEFAULT_TENANT_NAME="Default Tenant"
DEFAULT_TENANT_SLUG="default"
DEFAULT_ADMIN_EMAIL="admin@zenseai.local"
DEFAULT_ADMIN_NAME="Admin"
DEFAULT_ADMIN_PASSWORD="<choose-a-strong-password>"          # <-- CHANGE

# ─── Agent URLs (no changes needed — all on same VM) ─────
DEEPSPECI_URL="http://localhost:8000"
CASEGENI_URL="http://localhost:8001"
AUTO_PLAYPILOT_URL="http://localhost:8002"
OTHER_AGENTS_URL="http://localhost:8003"
SECURE_XI_URL="http://localhost:8004"
ACCESSIBILITY_URL="http://localhost:8005"
GAME_XI_URL="http://localhost:8006"
DATAGENI_URL="http://localhost:8007"
PERF_XI_URL="http://localhost:8008"
KNOWLEDGE_BASE_URL="http://localhost:8009"
RIA_URL="http://localhost:8010"
DEFECT_INTELLIGENCE_URL="http://localhost:8011"
PAYMENTS_RAIL_URL="http://localhost:8012"
```

Quick way to generate all 3 secrets at once:

```bash
echo "JWT_ACCESS_SECRET:  $(node -e "console.log(require('crypto').randomBytes(32).toString('base64'))")"
echo "JWT_REFRESH_SECRET: $(node -e "console.log(require('crypto').randomBytes(32).toString('base64'))")"
echo "ENCRYPTION_KEY:     $(node -e "console.log(require('crypto').randomBytes(32).toString('base64'))")"
```

### 4c. Create `frontend/.env.local`

> **Critical:** `NEXT_PUBLIC_*` URLs are visible to the browser. Use the **public
> hostname** (the one users hit, e.g. `zenseai-qi.eastus.cloudapp.azure.com`),
> **never the private VM IP**. Chrome's *Private Network Access* policy blocks
> public origins from calling private-IP backends over plain HTTP, even with
> CORS headers set.
>
> The browser always talks to nginx on the frontend VM; nginx is responsible
> for routing `/api/` to the backend VM (private IP) internally.

Replace `<PUBLIC_HOST>` with your frontend's public hostname (e.g.
`zenseai-qi.eastus.cloudapp.azure.com`):

```bash
cat > /opt/zenseai/frontend/.env.local << 'EOF'
# Common Backend API — same-origin, proxied to the backend VM by nginx
NEXT_PUBLIC_API_BASE_URL=http://<PUBLIC_HOST>/api

# Agent service URLs — routed through Nginx /svc/<agent>/ proxy
NEXT_PUBLIC_DEEPSPECI_URL=http://<PUBLIC_HOST>/svc/deepspeci
NEXT_PUBLIC_CASEGENI_URL=http://<PUBLIC_HOST>/svc/casegeni
NEXT_PUBLIC_AUTOPLAYPILOT_URL=http://<PUBLIC_HOST>/svc/auto-playpilot
NEXT_PUBLIC_SECUREXI_URL=http://<PUBLIC_HOST>/svc/secure-xi
NEXT_PUBLIC_ACCESSIBILITY_API_URL=http://<PUBLIC_HOST>/svc/accessibility
NEXT_PUBLIC_GAMEXI_URL=http://<PUBLIC_HOST>/svc/game-xi
NEXT_PUBLIC_DATAGENI_URL=http://<PUBLIC_HOST>/svc/datageni
NEXT_PUBLIC_PERFXI_URL=http://<PUBLIC_HOST>/svc/perf-xi
NEXT_PUBLIC_DEFECT_INTELLIGENCE_URL=http://<PUBLIC_HOST>/svc/defect-intelligence
NEXT_PUBLIC_PAYMENTS_RAIL_URL=http://<PUBLIC_HOST>/svc/payments-rail
EOF
```

Then edit it to replace **all** `<PUBLIC_HOST>` placeholders:

```bash
nano /opt/zenseai/frontend/.env.local
```

> **Important:** `NEXT_PUBLIC_*` variables are baked into the frontend at build time.
> After editing this file you **must** rebuild the frontend (Step 5).
>
> If you see browser errors like *"blocked by CORS policy: The request client
> is not a secure context and the resource is in more-private address space
> `local`"*, it means the build still has a private IP baked in — re-check
> `.env.local`, rebuild (`cd /opt/zenseai/frontend && npm run build`), and
> restart the frontend (`pm2 restart frontend`).

### 4d. Edit `agents/.env` — LLM Keys and Knowledge Base

```bash
nano /opt/zenseai/agents/.env
```

Key sections to update:

```env
# ─── LLM Provider ─────────────────────────────────────────
# Set to "google" or "azure_foundry" depending on your provider
LLM_PROVIDER=google                                          # <-- CHANGE if using Azure

# ─── Google Gemini (if LLM_PROVIDER=google) ───────────────
GOOGLE_API_KEY=<your-google-api-key>                         # <-- CHANGE
GOOGLE_MODEL=gemini-2.5-flash

# ─── Azure AI Foundry (if LLM_PROVIDER=azure_foundry) ─────
AZURE_OPENAI_ENDPOINT=https://<resource>.services.ai.azure.com  # <-- CHANGE
AZURE_OPENAI_API_KEY=<your-azure-api-key>                       # <-- CHANGE
AZURE_OPENAI_MODEL=Llama-3.3-70B-Instruct

# ─── Knowledge Base DB ────────────────────────────────────
# Must match the user/password/dbname from Step 2b.
KB_DATABASE_URL=postgresql+asyncpg://zenseai:zenseai_secure_password@localhost:5433/zenseai_knowledge

# ─── Jira (optional) ──────────────────────────────────────
JIRA_SERVER=https://your-domain.atlassian.net                # <-- CHANGE
JIRA_EMAIL=<your-email>                                      # <-- CHANGE
JIRA_API_TOKEN=<your-jira-token>                             # <-- CHANGE
```

### 4e. Edit per-agent env files (if copied)

**`agents/auto-playpilot/autopilot-ui/.env`** — set production mode:

```bash
sed -i 's/NODE_ENV=development/NODE_ENV=production/' /opt/zenseai/agents/auto-playpilot/autopilot-ui/.env
```

**`agents/Accessibility/.env`** — set production mode:

```bash
sed -i 's/NODE_ENV=development/NODE_ENV=production/' /opt/zenseai/agents/Accessibility/.env
```

**`agents/deepspeci/.env`** — this is a duplicate of `agents/.env`. The shared `agents/.env` is loaded by all Python agents automatically. No extra edits needed unless DeepSpeci needs overrides.

**`agents/secure-xi/.env`** — LLM keys are passed per-request from the backend. No changes needed unless you want static fallback keys.

---

## Step 5: Build Production Artifacts

Three components need a build step. Run each one:

```bash
cd /opt/zenseai/backend && npm run build
```

```bash
cd /opt/zenseai/frontend && npm run build
```

```bash
cd /opt/zenseai/agents/other-agents && npm run build
```

---

## Step 6: Run Prisma Migrations and Seed

```bash
cd /opt/zenseai/backend && npx prisma generate
```

```bash
cd /opt/zenseai/backend && npx prisma migrate deploy
```

```bash
cd /opt/zenseai/backend && npm run prisma:seed
```

---

## Step 7: Configure Nginx

### 7a. Create the CORS snippet

The frontend's public hostname differs from the agent service URLs only by path, but
browsers still treat cross-origin preflights strictly. Create a reusable snippet that
handles CORS for the API and every `/svc/<agent>/` proxy.

> Replace `http://zenseai-qi.eastus.cloudapp.azure.com` with your actual frontend
> origin if different (must match the `CORS_ORIGIN` value in `backend/.env`).

```bash
sudo mkdir -p /etc/nginx/snippets && sudo tee /etc/nginx/snippets/cors.conf > /dev/null << 'CORS'
# ── CORS handling (shared across /api/ and /svc/<agent>/ locations) ──
if ($request_method = 'OPTIONS') {
    add_header 'Access-Control-Allow-Origin'      'http://zenseai-qi.eastus.cloudapp.azure.com' always;
    add_header 'Access-Control-Allow-Methods'     'GET, POST, OPTIONS, PUT, DELETE, PATCH' always;
    add_header 'Access-Control-Allow-Headers'     'Authorization,Content-Type,Accept,X-Requested-With' always;
    add_header 'Access-Control-Allow-Credentials' 'true' always;
    add_header 'Access-Control-Max-Age'           '86400' always;
    add_header 'Content-Length'                   '0';
    add_header 'Content-Type'                     'text/plain; charset=utf-8';
    return 204;
}
add_header 'Access-Control-Allow-Origin'      'http://zenseai-qi.eastus.cloudapp.azure.com' always;
add_header 'Access-Control-Allow-Credentials' 'true' always;
CORS
```

### 7b. Write the main site config

```bash
sudo tee /etc/nginx/conf.d/zenseai.conf > /dev/null << 'NGINX'
upstream frontend    { server 127.0.0.1:3000; }
upstream backend_api { server 127.0.0.1:3001; }

server {
    listen 80;
    server_name _;

    client_max_body_size 100M;

    proxy_read_timeout    300s;
    proxy_send_timeout    300s;
    proxy_connect_timeout 60s;

    # SSE support (used by agent streaming endpoints)
    proxy_buffering off;

    location / {
        proxy_pass http://frontend;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location /api/ {
        include snippets/cors.conf;
        # Backend runs on a separate VM (10.3.9.4). If you co-locate the
        # backend on the same VM, use `proxy_pass http://backend_api;` instead.
        proxy_pass http://10.3.9.4/api/;
        proxy_http_version 1.1;
        proxy_set_header Connection '';
        proxy_buffering off;
        proxy_cache off;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # ─── Agent service proxies ────────────────────────────────
    # The frontend makes direct HTTP calls to some agent endpoints
    # (health checks, config, cancel, KB operations, file downloads).
    # These Nginx locations proxy browser requests to internal agent
    # ports so only port 80 needs to be exposed.

    location /svc/deepspeci/ {
        include snippets/cors.conf;
        proxy_pass http://127.0.0.1:8000/;
        proxy_http_version 1.1;
        proxy_set_header Connection '';
        proxy_buffering off;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }

    location /svc/casegeni/ {
        include snippets/cors.conf;
        proxy_pass http://127.0.0.1:8001/;
        proxy_http_version 1.1;
        proxy_set_header Connection '';
        proxy_buffering off;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }

    location /svc/auto-playpilot/ {
        include snippets/cors.conf;
        proxy_pass http://127.0.0.1:8002/;
        proxy_http_version 1.1;
        proxy_set_header Connection '';
        proxy_buffering off;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }

    location /svc/secure-xi/ {
        include snippets/cors.conf;
        proxy_pass http://127.0.0.1:8004/;
        proxy_http_version 1.1;
        proxy_set_header Connection '';
        proxy_buffering off;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }

    location /svc/accessibility/ {
        include snippets/cors.conf;
        proxy_pass http://127.0.0.1:8005/;
        proxy_http_version 1.1;
        proxy_set_header Connection '';
        proxy_buffering off;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }

    location /svc/game-xi/ {
        include snippets/cors.conf;
        proxy_pass http://127.0.0.1:8006/;
        proxy_http_version 1.1;
        proxy_set_header Connection '';
        proxy_buffering off;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }

    location /svc/datageni/ {
        include snippets/cors.conf;
        proxy_pass http://127.0.0.1:8007/;
        proxy_http_version 1.1;
        proxy_set_header Connection '';
        proxy_buffering off;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }

    location /svc/perf-xi/ {
        include snippets/cors.conf;
        proxy_pass http://127.0.0.1:8008/;
        proxy_http_version 1.1;
        proxy_set_header Connection '';
        proxy_buffering off;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }

    location /svc/defect-intelligence/ {
        include snippets/cors.conf;
        proxy_pass http://127.0.0.1:8011/;
        proxy_http_version 1.1;
        proxy_set_header Connection '';
        proxy_buffering off;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }

    location /svc/payments-rail/ {
        include snippets/cors.conf;
        proxy_pass http://127.0.0.1:8012/;
        proxy_http_version 1.1;
        proxy_set_header Connection '';
        proxy_buffering off;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }

    location /_next/static/ {
        proxy_pass http://frontend;
        expires 1y;
        add_header Cache-Control "public, immutable";
    }
}
NGINX
```

```bash
sudo rm -f /etc/nginx/conf.d/default.conf
```

Allow Nginx to connect to upstream services (RHEL SELinux):

```bash
sudo setsebool -P httpd_can_network_connect 1
```

Test and start:

```bash
sudo nginx -t && sudo systemctl enable nginx && sudo systemctl restart nginx
```

---

## Step 8: Open Firewall

```bash
sudo firewall-cmd --permanent --add-service=http && sudo firewall-cmd --reload
```

If using Azure NSG, also allow **inbound TCP port 80** in the VM's Network Security Group via Azure Portal.

---

## Step 9: Start All Services with PM2

```bash
cd /opt/zenseai && pm2 start ecosystem.config.js
```

Verify all services are online:

```bash
pm2 status
```

Check logs if anything shows errored:

```bash
pm2 logs --lines 50
```

### Make PM2 survive reboots

```bash
pm2 save
```

```bash
pm2 startup
```

> The `pm2 startup` command prints a `sudo env ...` command. **Copy and run that command** to enable auto-start on boot.

---

## Verification Checklist

After startup, verify each service:

```bash
curl -s http://localhost:3001/api/health | head -c 200
```

```bash
curl -s -o /dev/null -w "Frontend: %{http_code}\n" http://localhost:3000
```

Check all agent ports:

```bash
cat > /tmp/check-ports.sh << 'SCRIPT'
#!/bin/bash
echo "=== Checking all services ==="
for entry in "3000:frontend" "3001:backend" "8000:deepspeci" "8001:casegeni" "8002:auto-playpilot" "8003:other-agents" "8004:secure-xi" "8005:accessibility" "8006:game-xi" "8007:datageni" "8008:perf-xi" "8009:knowledge" "8010:ria" "8011:defect-intel" "8012:payments-rail"; do
  port="${entry%%:*}"
  name="${entry##*:}"
  code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 3 http://localhost:$port/ 2>/dev/null)
  if [ "$code" = "000" ]; then
    echo "  FAIL  $name (:$port) - not responding"
  else
    echo "  OK    $name (:$port) - HTTP $code"
  fi
done
echo ""
echo "=== Nginx (public) ==="
curl -s -o /dev/null -w "  HTTP %{http_code}\n" http://localhost/
SCRIPT
bash /tmp/check-ports.sh
```

Then open `http://<VM_IP>` in a browser from your office network.

---

## Service Port Map

| Service | Port | Type |
|---------|------|------|
| Nginx (public) | 80 | Reverse proxy |
| Frontend | 3000 | Next.js |
| Backend API | 3001 | Express |
| Backend DB | 5432 | PostgreSQL |
| Knowledge DB | 5433 | PostgreSQL + pgvector |
| DeepSpeci | 8000 | Python FastAPI |
| CaseGeni | 8001 | Python FastAPI |
| Auto-PlayPilot | 8002 | Node Express |
| Other Agents | 8003 | Next.js |
| Secure-Xi | 8004 | Python FastAPI |
| Accessibility | 8005 | Node Express |
| Game-Xi | 8006 | Python FastAPI |
| DataGeni | 8007 | Python FastAPI |
| Perf-Xi | 8008 | Python FastAPI |
| Knowledge Base | 8009 | Python FastAPI |
| RIA | 8010 | Python FastAPI |
| Defect Intelligence | 8011 | Python FastAPI |
| Payments Rail | 8012 | Python FastAPI |

---

## Common Operations

### Restart a single service

```bash
pm2 restart frontend
```

### View logs

```bash
pm2 logs backend --lines 100
```

### Pull latest code and redeploy

```bash
cd /opt/zenseai && git pull origin development
```

```bash
cd /opt/zenseai/backend && npm run build
```

```bash
cd /opt/zenseai/frontend && npm run build
```

```bash
cd /opt/zenseai/agents/other-agents && npm run build
```

```bash
cd /opt/zenseai/backend && npx prisma migrate deploy
```

```bash
pm2 restart all
```

---

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| `pm2 status` shows errored | `pm2 logs <name> --lines 50` to see the error |
| Frontend 502 | Check `pm2 logs frontend`, likely build not run |
| Backend can't connect to DB | Verify `podman ps` shows postgres running, check `backend/.env` DATABASE_URL |
| Agent returns 500 | Check `pm2 logs <agent>`, usually missing `.env` keys or venv not set up |
| Knowledge service fails | Ensure podman container `zenseai-knowledge-db` is running on port 5433 |
| Nginx 502 Bad Gateway | Service not started yet; run `pm2 restart all` and wait 10s |
| Browser can't reach VM | Check Azure NSG allows port 80 inbound + `firewall-cmd` on VM |
| Python agent: `No module named ...` | `cd agents/<name> && .venv/bin/pip install -r requirements.txt` |
| SELinux blocking Nginx | `sudo setsebool -P httpd_can_network_connect 1` |
| DB credentials mismatch | Ensure `podman run -e POSTGRES_USER/PASSWORD` matches `DATABASE_URL` in `.env` |
| Secrets placeholder error | Run the `node -e "console.log(...)"` command to generate, paste into `.env` |
