# ZenseAI.QI - Azure VM Deployment Guide (RHEL)

End-to-end deployment for a Red Hat Enterprise Linux VM, plus the GitHub Actions self-hosted runner that automates redeploys on every push to `main`.

> Every command block in this guide is a single copy-paste-safe snippet.
> Multi-line blocks use `bash -c '...'` or heredocs so they work when pasted directly into an SSH terminal.

> ## ⚠ Pre-merge build gate
>
> A push to `main` auto-deploys to the VM. If the build breaks on the runner, prod goes down. **Before merging `development` → `main`, run local production builds and confirm zero errors:**
>
> ```bash
> cd frontend && npm run build      # Next.js
> cd backend  && npm run build      # tsc
> # plus any agents/* touched by the merge
> ```
>
> **A passing local build is not enough.** The runner uses `npm ci` (strict lockfile); local `node_modules` may carry extraneous packages that aren't declared. Check with `npm ls --depth=0 2>&1 | grep extraneous` — if any extraneous package is imported from `src/`, `npm install --save` it before merging. For full parity with the runner: `rm -rf node_modules && npm ci && npm run build`.
>
> Fix any failure on `development` before the merge. Never rely on the runner to surface a broken build.

---

## This VM at a glance

The current production VM (`ze-az-qilabs1`, `10.3.9.4`) is set up like this. New VMs should mirror it.

| Aspect | Value |
|--------|-------|
| App directory | `/opt/zenseai` → symlink to `/data/zenseai/zense-ai-qi-demo` (the repo lives on the big `/data` volume; `/opt/zenseai` is the stable mount point referenced by every script) |
| Repo branch deployed | `main` |
| Node.js | `v22.x` (NodeSource RPM, **not** the RHEL `nodejs:20` module — see Prerequisites) |
| Python (agents) | `3.14.6` at `/usr/local/bin/python3.14`, built from python.org source (`make altinstall` — RHEL 9 AppStream tops out at 3.12). All agent venvs are created from it; `deploy.sh`/`install.sh` prefer `python3.14` automatically. System `/usr/bin/python3` stays at 3.9 — **never** repoint it via `alternatives`, dnf depends on it |
| PM2 daemon home | `/data/pm2` (override `PM2_HOME`; the default `~/.pm2` will spawn a second daemon and break port binds) |
| GitHub Actions runner | `/data/actions-runner` (also linked at `/opt/actions-runner`), systemd service `actions.runner.QE-CoE-zense-ai-qi-demo.<hostname>.service` |
| Auto-deploy trigger | Push to `main` → `.github/workflows/deploy.yml` → runner executes `deploy.sh` |

---

## Prerequisites (on the VM)

Ensure these are installed before proceeding:

| Tool | Version | Verify |
|------|---------|--------|
| Node.js | **22+** (required by backend's `undici@^8.3.0` — Node 20 crashes with `webidl.util.markAsUncloneable is not a function`) | `node -v` |
| npm | 10+ | `npm -v` |
| Python | **3.14** (agents are developed and CI-checked on 3.14 and use 3.12+ syntax — older interpreters fail with `SyntaxError` at import time) | `python3.14 --version` |
| pip | latest | `python3.14 -m pip --version` |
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

Python 3.14 is not in RHEL 9 AppStream (which tops out at 3.12), so build it
from the official python.org source. **Do not** repoint `python3` with
`alternatives` — `dnf` depends on the system 3.9; `make altinstall` installs
`python3.14` side-by-side without touching it.

```bash
sudo dnf install -y gcc make openssl-devel bzip2-devel libffi-devel zlib-devel xz-devel sqlite-devel readline-devel ncurses-devel
```

```bash
mkdir -p /data/python-build && cd /data/python-build && \
  curl -fsSL -o Python-3.14.6.tgz https://www.python.org/ftp/python/3.14.6/Python-3.14.6.tgz && \
  tar xzf Python-3.14.6.tgz && cd Python-3.14.6 && \
  ./configure --enable-optimizations && make -j"$(nproc)"
```

```bash
cd /data/python-build/Python-3.14.6 && sudo make altinstall && python3.14 --version
```

> `deploy.sh` and `install.sh` pick up `/usr/local/bin/python3.14`
> automatically (they fall back to `python3` only if 3.14 is absent).
> After upgrading the interpreter on an existing VM, rebuild every agent venv:
> for each agent dir, move `.venv` aside, then `bash deploy.sh --all` (its
> bootstrap recreates missing venvs with the new interpreter) — or swap venvs
> one agent at a time to keep a rollback path.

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

The simplest way is to run `install.sh` (which discovers every Python agent from `ecosystem.config.js` automatically — including new ones added after this guide was written):

```bash
cd /opt/zenseai && bash install.sh
```

If you need to bootstrap only the Python venvs (skipping all the Node and Tesseract work `install.sh` also does), this discovers them the same way the deploy script does:

```bash
cd /opt/zenseai && node -e "
  const cfg = require('./ecosystem.config.js');
  for (const a of cfg.apps) {
    if (a.name === 'backend' || a.name === 'frontend' || a.name === 'other-agents') continue;
    const isPy = a.interpreter === 'none' || (a.script||'').endsWith('uvicorn');
    if (isPy) console.log(a.cwd);
  }
" | while read -r dir; do
  echo ">>> $dir"
  cd "$dir"
  "$(command -v python3.14 || command -v python3)" -m venv .venv
  .venv/bin/pip install --upgrade pip --quiet
  .venv/bin/pip install -r requirements.txt --quiet
  cd /opt/zenseai
done
```

> The agents currently registered are: `deepspeci`, `casegeni`, `secure-xi`, `game-xi`, `datageni`, `perf-xi`, `knowledge`, `ria`, `defect-intelligence`, `payments-rail`, `visual-detector` (under `agents/visual-detector/backend/`), `pdf-validator` (under `agents/pdf-validator/backend/`). Anything you add to `ecosystem.config.js` gets picked up automatically — see **Adding a New Agent** below.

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
# IMPORTANT: every agent the backend proxies needs its *_URL here. The backend
# both resolves the upstream from this var AND builds its SSRF allowlist from
# every *_URL value — a missing entry makes that agent fail with a generic
# "Proxy error" (e.g. DocuProof/pdf-validator). When you add a new agent, add
# its URL to this list on the VM's existing backend/.env too — deploy.sh never
# rewrites an existing backend/.env, so new keys do not propagate automatically.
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
VISUAL_DETECTOR_URL="http://localhost:8013"
PDF_VALIDATOR_URL="http://localhost:8014"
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

## Step 7: Configure Nginx (HTTPS + reverse proxy)

> The current production VM serves HTTPS on port 443 with a self-signed certificate,
> and 301-redirects all port 80 traffic to HTTPS. The cert details and renewal/
> replacement procedure are documented in **Step 10: SSL/TLS Certificate**.
> Generate the certificate first if you don't have one yet — nginx will fail to
> start if `/etc/nginx/ssl/selfsigned.{crt,key}` are missing.

### 7a. Create the CORS snippet

The frontend's public hostname differs from the agent service URLs only by path, but
browsers still treat cross-origin preflights strictly. Create a reusable snippet that
handles CORS for the API and every `/svc/<agent>/` proxy.

> Replace `https://app.zenseai-qi.com` with your actual frontend origin (must match
> the `CORS_ORIGIN` value in `backend/.env`). On the production VM today this is
> `https://app.zenseai-qi.com`.

```bash
sudo mkdir -p /etc/nginx/snippets && sudo tee /etc/nginx/snippets/cors.conf > /dev/null << 'CORS'
# ── CORS handling (shared across /api/ and /svc/<agent>/ locations) ──
if ($request_method = 'OPTIONS') {
    add_header 'Access-Control-Allow-Origin'      'https://app.zenseai-qi.com' always;
    add_header 'Access-Control-Allow-Methods'     'GET, POST, OPTIONS, PUT, DELETE, PATCH' always;
    add_header 'Access-Control-Allow-Headers'     'Authorization,Content-Type,Accept,X-Requested-With' always;
    add_header 'Access-Control-Allow-Credentials' 'true' always;
    add_header 'Access-Control-Max-Age'           '86400' always;
    add_header 'Content-Length'                   '0';
    add_header 'Content-Type'                     'text/plain; charset=utf-8';
    return 204;
}
add_header 'Access-Control-Allow-Origin'      'https://app.zenseai-qi.com' always;
add_header 'Access-Control-Allow-Credentials' 'true' always;
CORS
```

### 7b. Write the main site config (HTTPS)

This is the production VM's actual config: HTTP→HTTPS redirect + a TLS server block
serving the frontend, backend API, and every agent's `/svc/<name>/` proxy.

```bash
sudo tee /etc/nginx/conf.d/zenseai.conf > /dev/null << 'NGINX'
upstream frontend    { server 127.0.0.1:3000; }
upstream backend_api { server 127.0.0.1:3001; }

# Redirect HTTP to HTTPS
server {
    listen 80 default_server;
    server_name app.zenseai-qi.com zenseai-qi.eastus.cloudapp.azure.com 10.3.9.4 _;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl default_server;
    server_name app.zenseai-qi.com zenseai-qi.eastus.cloudapp.azure.com 10.3.9.4 _;

    ssl_certificate     /etc/nginx/ssl/selfsigned.crt;
    ssl_certificate_key /etc/nginx/ssl/selfsigned.key;
    ssl_protocols       TLSv1.2 TLSv1.3;

    client_max_body_size 100M;

    # Long-running agent calls (auto-playpilot, accessibility-intelligence
    # crawl mode) can take up to 20 min server-side — keep in sync with
    # backend/src/integrations/ai/agent-routing.ts timeoutMs overrides.
    proxy_read_timeout    1200s;
    proxy_send_timeout    1200s;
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
        # Backend co-located on the same VM — proxy to local upstream.
        # If you ever split backend onto a separate VM, change to its private IP.
        proxy_pass http://backend_api/api/;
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

    location /svc/visual-detector/ {
        include snippets/cors.conf;
        proxy_pass http://127.0.0.1:8013/;
        proxy_http_version 1.1;
        proxy_set_header Connection '';
        proxy_buffering off;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }

    location /svc/pdf-validator/ {
        include snippets/cors.conf;
        proxy_pass http://127.0.0.1:8014/;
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
sudo firewall-cmd --permanent --add-service=http --add-service=https && sudo firewall-cmd --reload
```

If using Azure NSG, also allow **inbound TCP ports 80 and 443** in the VM's Network Security Group via Azure Portal. Port 80 is only used for the HTTPS redirect — all real traffic happens on 443.

---

## Step 9: Start All Services with PM2

> **Important:** PM2 on this VM runs with `PM2_HOME=/data/pm2` (not the default `~/.pm2`).
> Every PM2 invocation — manual, in scripts, or from the GitHub Actions runner — must
> set this environment variable, otherwise it spawns a second daemon and the new daemon
> can't bind ports the original daemon already owns. `deploy.sh` and the workflow both
> export `PM2_HOME=/data/pm2` automatically.

For interactive use, export it once per shell:

```bash
echo 'export PM2_HOME=/data/pm2' >> ~/.bashrc && export PM2_HOME=/data/pm2
```

Start everything:

```bash
cd /opt/zenseai && PM2_HOME=/data/pm2 pm2 start ecosystem.config.js
```

Verify all services are online:

```bash
PM2_HOME=/data/pm2 pm2 status
```

Check logs if anything shows errored:

```bash
PM2_HOME=/data/pm2 pm2 logs --lines 50
```

### Make PM2 survive reboots

```bash
PM2_HOME=/data/pm2 pm2 save
```

```bash
PM2_HOME=/data/pm2 pm2 startup
```

> The `pm2 startup` command prints a `sudo env ...` command. **Copy and run that command** to enable auto-start on boot. Make sure the printed command includes `PM2_HOME=/data/pm2` — if it doesn't, edit the printed command to inject it before running.

---

## Step 10: SSL/TLS Certificate

The production VM serves HTTPS on port 443 using a self-signed certificate. Browsers
will show a "Not secure" warning until you swap in a CA-issued certificate (see
**Production-grade certificate** below).

### What's currently installed on `ze-az-qilabs1`

| Field | Value |
|-------|-------|
| Type | Self-signed (RSA) |
| Cert path | `/etc/nginx/ssl/selfsigned.crt` |
| Key path | `/etc/nginx/ssl/selfsigned.key` |
| Subject / Issuer | `C=IN, ST=Maharashtra, O=ZenseAI, CN=app.zenseai-qi.com` (same — self-signed) |
| Valid from | 2026-06-03 |
| Valid until | **2031-06-02** (5-year validity) |
| Subject Alternative Names | `app.zenseai-qi.com`, `ordersearch.zenseai-qi.com`, `zenseai-qi.com`, `zenseai-qi.eastus.cloudapp.azure.com`, `localhost`, `10.3.9.4`, `127.0.0.1` |
| TLS protocols | TLSv1.2, TLSv1.3 |

Inspect the live cert at any time:

```bash
sudo openssl x509 -in /etc/nginx/ssl/selfsigned.crt -noout -subject -issuer -dates -ext subjectAltName
```

### Generate a self-signed cert on a fresh VM

```bash
sudo mkdir -p /etc/nginx/ssl && sudo openssl req -x509 -nodes -days 1825 \
  -newkey rsa:2048 \
  -keyout /etc/nginx/ssl/selfsigned.key \
  -out    /etc/nginx/ssl/selfsigned.crt \
  -subj "/C=IN/ST=Maharashtra/O=ZenseAI/CN=app.zenseai-qi.com" \
  -addext "subjectAltName=DNS:app.zenseai-qi.com,DNS:zenseai-qi.eastus.cloudapp.azure.com,DNS:localhost,IP:127.0.0.1"
```

Then `sudo nginx -t && sudo systemctl reload nginx`.

### Production-grade certificate (recommended for public access)

Self-signed certs trigger browser warnings and break some clients (Chrome strict CORS,
fetch from Service Workers, mobile WebViews). For real production:

- **Let's Encrypt via certbot** (free, 90-day auto-renew):

  ```bash
  sudo dnf install -y certbot python3-certbot-nginx
  sudo certbot --nginx -d app.zenseai-qi.com -d zenseai-qi.eastus.cloudapp.azure.com
  ```

  Certbot will rewrite the `zenseai.conf` server block to point at
  `/etc/letsencrypt/live/<domain>/{fullchain,privkey}.pem` and install a
  systemd timer (`certbot.timer`) that renews automatically.

- **Corporate / Zensar-issued CA cert**: place the certificate chain at
  `/etc/nginx/ssl/zenseai.crt` and the private key at `/etc/nginx/ssl/zenseai.key`
  (0600, owned by root), then update `ssl_certificate*` lines in
  `/etc/nginx/conf.d/zenseai.conf` and reload nginx.

> Whichever path you take, also update the `CORS_ORIGIN` in `backend/.env` and the
> `Access-Control-Allow-Origin` value in `snippets/cors.conf` to match the new
> hostname/scheme. Mismatched origins manifest as preflight failures in the browser
> console.

---

## Step 11: GitHub Actions Self-Hosted Runner

Deploys are triggered by `push` to `main` (or manual `workflow_dispatch`) via
`.github/workflows/deploy.yml`. The workflow runs on a self-hosted runner registered
on the VM — there is no GitHub-managed runner involved.

### Runner layout on `ze-az-qilabs1`

| Aspect | Value |
|--------|-------|
| Install location | `/data/actions-runner` (also linked at `/opt/actions-runner`) |
| Runner version | `2.334.0` |
| Agent name | `ze-az-qilabs1` (= the hostname) |
| Registered repository | `https://github.com/QE-CoE/zense-ai-qi-demo` |
| Systemd service | `actions.runner.QE-CoE-zense-ai-qi-demo.ze-az-qilabs1.service` |
| Runs as user | `aztimsadm` |
| Workflow checkout dir | `/data/actions-runner/_work/zense-ai-qi-demo/` (used internally; the deploy script operates on `/opt/zenseai`, **not** here) |

### Install + register a runner on a new VM

1. Get a registration token: GitHub repo → *Settings* → *Actions* → *Runners* →
   *New self-hosted runner*. Copy the token from the displayed `./config.sh ... --token ...` line.

2. Download and unpack:

   ```bash
   sudo mkdir -p /data/actions-runner && sudo chown $(whoami):$(whoami) /data/actions-runner
   ```

   ```bash
   cd /data/actions-runner && \
     curl -fsSL -o actions-runner.tar.gz https://github.com/actions/runner/releases/download/v2.334.0/actions-runner-linux-x64-2.334.0.tar.gz && \
     tar xzf actions-runner.tar.gz
   ```

3. Configure (replace `<TOKEN>` with the registration token):

   ```bash
   cd /data/actions-runner && ./config.sh \
     --url https://github.com/QE-CoE/zense-ai-qi-demo \
     --token <TOKEN> \
     --name "$(hostname)" \
     --labels self-hosted,Linux \
     --unattended
   ```

4. Install + start the systemd service:

   ```bash
   cd /data/actions-runner && sudo ./svc.sh install $(whoami) && sudo ./svc.sh start
   ```

5. Verify:

   ```bash
   sudo systemctl status actions.runner.QE-CoE-zense-ai-qi-demo.$(hostname).service --no-pager -l
   ```

   You should see `Active: active (running)` and a log line `Listening for Jobs`.

### Runner environment requirements

The runner's `bash` shell inherits its environment from systemd, **not** from your
interactive `~/.bashrc`. The workflow file (`.github/workflows/deploy.yml`) compensates
by exporting everything it needs at the top of the `run:` block:

```yaml
export PATH="/usr/local/bin:/usr/bin:/usr/lib/node_modules/.bin:$HOME/.local/bin:$PATH"
export PM2_HOME="/data/pm2"
```

Things the runner must be able to reach without sudo:

- `node`, `npm` (NodeSource RPM puts them in `/usr/bin/`)
- `pm2` (installed globally — `/usr/local/bin/pm2`)
- `python3` (for Python agent venv creation)
- Git push/pull (the repo at `/opt/zenseai` is owned by the runner user)
- Read/write access to `PM2_HOME` (`/data/pm2`)

### Workflow file (`.github/workflows/deploy.yml`)

```yaml
on:
  push:
    branches: [main]
  workflow_dispatch:
    inputs:
      deploy_target:
        description: 'Services to deploy (blank = auto-detect)'
        required: false
      force_all:
        description: 'Force rebuild all services'
        required: false
        type: boolean
        default: false

concurrency:
  group: deploy-production
  cancel-in-progress: false
```

Key behaviours:

- `concurrency: deploy-production` serialises deploys — a new push waits for the
  current deploy to finish rather than racing it.
- `workflow_dispatch` lets you trigger a deploy manually from the GitHub UI,
  optionally with `--all` (force rebuild everything) or `--service <name>` (target
  one service).
- The `run:` step pipes `deploy.sh` output through `tee` to `/tmp/deploy-output.log`
  and captures the **deploy script's** exit code via `${PIPESTATUS[0]}` — without
  this, `tee` would always return 0 and silent build failures would mark the
  deploy green. If the script exits non-zero, the workflow surfaces a GitHub
  `::error::` annotation and exits with that code.

### Manually trigger a deploy

From the GitHub UI: *Actions* tab → *Deploy to Azure VM* → *Run workflow*.

From `gh` CLI:

```bash
gh workflow run deploy.yml -R QE-CoE/zense-ai-qi-demo
```

To force a full rebuild:

```bash
gh workflow run deploy.yml -R QE-CoE/zense-ai-qi-demo -f force_all=true
```

To target one service (e.g. just rebuild perf-xi):

```bash
gh workflow run deploy.yml -R QE-CoE/zense-ai-qi-demo -f deploy_target=perf-xi
```

---

## Step 12: Automated Deployment (`deploy.sh`)

`deploy.sh` is the smart deploy entry point invoked by the GitHub Actions runner.
It pulls latest code, detects what changed since the last successful deploy, and
rebuilds/restarts only the affected services.

### High-level flow

1. **Pull** `origin/main`.
2. **Self-update guard**: if the pull changed `deploy.sh` itself, the script
   `exec`s itself with the new contents (otherwise bash would keep reading the
   stale file descriptor and skip the new logic).
3. **Discover agents** from `ecosystem.config.js` — the PM2 config is the single
   source of truth for which agents exist, whether each is Python (uvicorn) or
   Node, and where its `cwd` (with `.venv` / `node_modules`) lives.
4. **Determine work** from the file diff: `backend/` change → rebuild backend,
   `frontend/` change → rebuild frontend, `agents/<x>/` change → restart agent
   x, `agents/.env` change → restart all agents.
5. **Bootstrap missing envs**: any agent listed in `ecosystem.config.js` whose
   `.venv` (Python) or `node_modules` (Node) doesn't exist gets added to the
   work list and is auto-installed before restart. This is how a freshly-added
   agent comes online without any script edits.
6. **Build** backend (`tsc`), frontend (`next build`), other-agents (`next build`)
   when their dirs changed.
7. **Install / update** Node deps (`npm ci`) when `package.json` / lock changed,
   Python deps (`pip install -r requirements.txt`) when `requirements.txt` changed,
   or unconditionally for newly-bootstrapped agents.
8. **Restart** affected PM2 processes. If a service isn't yet registered with PM2,
   falls back to `pm2 start ecosystem.config.js --only <name>`.
9. **Health-check** each restarted service via `pm2 jlist` parsing.
10. **Save** the deployed commit SHA to `.last-deployed-commit` for the next run's
    diff base.

### Useful invocations

| Goal | Command |
|------|---------|
| Run the same flow the workflow runs | `bash deploy.sh` |
| Force rebuild + restart everything | `bash deploy.sh --all` |
| Target specific services | `bash deploy.sh --service pdf-validator perf-xi` |
| Just bootstrap a newly-added agent | `bash deploy.sh --service <new-name>` (bootstrap path handles missing venv) |

All paths inherit `PM2_HOME` and `PATH` from the calling shell. If you run it
outside the workflow, prepend `PM2_HOME=/data/pm2`.

---

## Adding a New Agent

With auto-discovery in place, adding a new agent is a 3-step process — **no
changes to `deploy.sh` or `install.sh` required**.

### 1. Drop the code under `agents/<name>/`

For a Python agent (FastAPI/uvicorn):

```
agents/<name>/
├── requirements.txt
├── main.py            # or backend/main.py if you prefer the visual-detector/pdf-validator pattern
└── ...
```

For a Node agent:

```
agents/<name>/
├── package.json
├── server.js          # or whatever your entry point is
└── ...
```

### 2. Add an entry to `ecosystem.config.js`

Python (uvicorn) — pick an unused port from the [Service Port Map](#service-port-map):

```js
{
  name: '<name>',
  cwd: `${AGENTS}/<name>`,          // or `${AGENTS}/<name>/backend` if you used a subdir
  script: `${AGENTS}/<name>/.venv/bin/uvicorn`,
  args: 'main:app --host 0.0.0.0 --port 80XX --workers 2',
  interpreter: 'none',              // ← required to skip Node interpreter
  env: { PYTHONUNBUFFERED: '1' },
},
```

Node:

```js
{
  name: '<name>',
  cwd: `${AGENTS}/<name>`,
  script: 'server.js',
  env: { NODE_ENV: 'production', PORT: 80XX },
},
```

The classifier in `deploy.sh` treats anything with `interpreter: 'none'` or a
script path ending in `uvicorn` as a Python agent. Everything else is Node.

### 3. (Optional) Add an nginx `/svc/<name>/` route

Only needed if the **browser** will call the agent directly (health checks,
file downloads, SSE streams). If the backend proxies everything for this agent
(the default pattern — see `backend/src/modules/agent/agent.routes.ts`), skip
this step.

Append to `/etc/nginx/conf.d/zenseai.conf` inside the 443 server block:

```nginx
location /svc/<name>/ {
    include snippets/cors.conf;
    proxy_pass http://127.0.0.1:80XX/;
    proxy_http_version 1.1;
    proxy_set_header Connection '';
    proxy_buffering off;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}
```

Then `sudo nginx -t && sudo systemctl reload nginx`.

### 4. Push to `main`

The runner triggers, `deploy.sh` discovers the new agent, sees no `.venv` /
`node_modules`, creates it, installs deps, and starts the service via
`pm2 start --only <name>`. The new entry appears in `pm2 status`.

### What can go wrong

- **`set -euo pipefail` fails on missing `agent.cwd`** in ecosystem config →
  always set the `cwd` field explicitly.
- **Port conflict** → check the port map and the live state with `ss -tlnp`.
- **`requirements.txt` doesn't pin versions** → fine for dev, but the deploy
  will pull whatever is current on PyPI and may break. Pin versions for
  reproducibility.
- **Module imports fail on uvicorn start** → make sure your `args` string
  references the right module (`main:app` vs `backend.main:app` vs
  `api_server:app` — pick the path relative to `cwd`).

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
| Nginx (HTTP→HTTPS redirect) | 80 | Reverse proxy |
| Nginx (HTTPS) | 443 | SSL terminator + reverse proxy |
| Frontend | 3000 | Next.js |
| Backend API | 3001 | Express |
| Backend DB | 5432 | PostgreSQL (podman: `zenseai-backend-db`) |
| Knowledge DB | 5433 | PostgreSQL + pgvector (podman: `zenseai-knowledge-db`) |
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
| Visual Detector | 8013 | Python FastAPI (lives under `agents/visual-detector/backend/`) |
| PDF Validator | 8014 | Python FastAPI (lives under `agents/pdf-validator/backend/`) |

---

## Common Operations

> All `pm2` commands assume `PM2_HOME=/data/pm2` is exported in your shell.
> If you skipped the `~/.bashrc` step, prepend `PM2_HOME=/data/pm2` to each command.

### Deploy the latest code

**Recommended:** merge to `main` and let the runner handle it.

```bash
git checkout main && git merge development && git push origin main
```

The runner will pick it up within seconds, run `deploy.sh`, build/restart only
what changed, and report success or failure in the GitHub Actions UI.

**Manual fallback** (when you need to bypass the workflow — e.g. test a change
on the VM before pushing, or recover from a workflow outage):

```bash
ssh aztimsadm@10.3.9.4
cd /opt/zenseai && PM2_HOME=/data/pm2 bash deploy.sh
```

Add `--all` to force a full rebuild, or `--service <name1> <name2>` to target
specific services.

### Restart a single service

```bash
pm2 restart frontend
```

### View logs

```bash
pm2 logs backend --lines 100
```

### Check what the runner is doing

```bash
sudo systemctl status actions.runner.QE-CoE-zense-ai-qi-demo.$(hostname).service --no-pager -l
```

The last few lines show `Running job: Deploy to Production` /
`Job ... completed with result: <Succeeded|Failed>`.

For full deploy output:

```bash
cat /tmp/deploy-output.log
```

### Force rebuild without a code change

Either trigger via `gh workflow run` (see Step 11) or SSH in and run:

```bash
cd /opt/zenseai && PM2_HOME=/data/pm2 bash deploy.sh --all
```

### Inspect the SSL certificate

```bash
sudo openssl x509 -in /etc/nginx/ssl/selfsigned.crt -noout -subject -issuer -dates -ext subjectAltName
```

---

## Troubleshooting

### Quick reference

| Symptom | Likely cause / fix |
|---------|--------------------|
| `pm2 status` shows `errored` with high restart count | `pm2 logs <name> --lines 50` to see the actual error |
| Frontend 502 | Check `pm2 logs frontend`, likely a build that never ran or a Node-version mismatch |
| Backend can't connect to DB | Verify `podman ps` shows postgres running, check `backend/.env` `DATABASE_URL` |
| Agent returns 500 | Check `pm2 logs <agent>`, usually missing `.env` keys or venv not set up |
| Knowledge service fails | Ensure podman container `zenseai-knowledge-db` is running on port 5433 |
| Nginx 502 Bad Gateway | Service not started yet; run `pm2 restart all` and wait 10s |
| Browser can't reach VM | Check Azure NSG allows ports 80 + 443 inbound + `firewall-cmd` on VM |
| Browser shows "Not secure" / "Your connection is not private" | Expected with the self-signed cert. See Step 10 to swap in a CA cert |
| Python agent: `No module named ...` | `cd <agent-cwd> && .venv/bin/pip install -r requirements.txt`, then `pm2 restart <name>` |
| Python agent: `SyntaxError` at import (e.g. `f-string expression part cannot include a backslash`) | The agent's venv was built with an old interpreter (pre-3.12) — check `.venv/bin/python --version`. Rebuild the venv with `python3.14`: move `.venv` aside, run `bash deploy.sh --service <name>` |
| SELinux blocking Nginx | `sudo setsebool -P httpd_can_network_connect 1` |
| DB credentials mismatch | Ensure `podman run -e POSTGRES_USER/PASSWORD` matches `DATABASE_URL` in `.env` |
| Secrets placeholder error | Run the `node -e "console.log(...)"` command to generate, paste into `.env` |

### Deployment-pipeline gotchas (lessons from past incidents)

These are real failure modes that have hit this VM. Each one has a one-line check and a fix.

| Symptom | What's happening | Fix |
|---------|------------------|-----|
| **Workflow says "Succeeded" but services weren't restarted** | Older versions of the workflow did `bash deploy.sh \| tee log` without `${PIPESTATUS[0]}` — `tee`'s zero exit masked a deploy.sh failure. | Confirm the workflow's `run:` block uses `DEPLOY_RC=${PIPESTATUS[0]}` then `exit $DEPLOY_RC`. The current `.github/workflows/deploy.yml` does this. |
| **Backend crash-loops with `webidl.util.markAsUncloneable is not a function`** | `undici@^8.3.0` (a backend dep) requires Node `>=22.19.0`; the VM was on Node 20. | Upgrade to Node 22 from NodeSource (see Prerequisites). On RHEL 9, first `sudo dnf module reset nodejs -y && sudo dnf remove -y nodejs nodejs-docs nodejs-full-i18n npm`, then `curl -fsSL https://rpm.nodesource.com/setup_22.x \| sudo bash - && sudo dnf install -y nodejs`. Reinstall PM2 globally (`sudo npm install -g pm2`) and `npm ci` every Node project. |
| **PM2 lists a service as `errored` with `Script not found: .../.venv/bin/uvicorn`** | The agent is in `ecosystem.config.js` but its venv was never created (typically because it was added after the initial `install.sh` run). | `cd /opt/zenseai && PM2_HOME=/data/pm2 bash deploy.sh --service <name>` — the bootstrap path creates the venv and restarts. |
| **`pm2 status` shows two daemons / mysterious port-in-use errors** | A `pm2` command was run without `PM2_HOME=/data/pm2`, spawning a second daemon. | `pm2 kill` everywhere, `export PM2_HOME=/data/pm2`, then `pm2 resurrect` (uses the saved `dump.pm2` in `/data/pm2/`). |
| **First deploy after pushing a `deploy.sh` change skips the new logic** | Bash reads `deploy.sh` from an open file descriptor; `git pull` replaces the file on disk, but the running shell keeps reading the old version. | The current `deploy.sh` `exec`s itself after a pull-that-updated-the-script (guarded by env var to avoid loops). If you wrote a patch and it didn't take effect, run `deploy.sh` again — the second run uses the new file. |
| **Deploy says `No service-affecting changes detected` but a service is broken** | The work detector only triggers on source-tree diffs. Older deploy.sh exited early before checking for missing venvs. | Latest `deploy.sh` runs the bootstrap loop unconditionally — it picks up missing `.venv` / `node_modules` even when nothing under `agents/` changed. If you're on an old version, force it: `bash deploy.sh --service <name>` or `--all`. |
| **Workflow build fails with `TS error in agent.routes.ts` or similar** | The frontend/backend production build (`tsc` / `next build`) is stricter than dev mode and catches type errors that `npm run dev` ignored. | Run the production build locally before pushing: `cd backend && npm run build` and `cd frontend && npm run build`. The deploy log truncates output to the last 5 lines — for the full error scroll up in the GitHub Actions run, or check `/tmp/deploy-output.log` on the VM. |
| **CORS preflight failures after changing the hostname / scheme** | `CORS_ORIGIN` in `backend/.env` and `Access-Control-Allow-Origin` in `/etc/nginx/snippets/cors.conf` must match the **exact** origin (`https://app.zenseai-qi.com` vs `http://...` vs IP). | Update both, restart backend (`pm2 restart backend`), reload nginx (`sudo systemctl reload nginx`). |
| **Runner stops picking up jobs** | Service died or got disabled. | `sudo systemctl status actions.runner.QE-CoE-zense-ai-qi-demo.$(hostname).service`; if dead, `sudo systemctl restart` it. If the runner token expired, re-run `./config.sh --token <new>` from `/data/actions-runner`. |
| **`pdf-validator` (or any other newly-added agent) doesn't appear in `pm2 status`** | First-deploy bootstrap didn't run because the runner used the pre-update `deploy.sh`. | SSH in and run `bash deploy.sh --service <name>`. Once it's up, subsequent deploys handle the agent normally. |

### Inspecting a failed deploy

```bash
ssh aztimsadm@10.3.9.4
cat /tmp/deploy-output.log               # full output of the most recent deploy
sudo systemctl status actions.runner.*   # runner job result line
PM2_HOME=/data/pm2 pm2 logs <name> --err --lines 100   # specific service errors
```

For deeper history, the runner keeps per-job diagnostics under
`/data/actions-runner/_diag/Worker_<timestamp>.log`.
