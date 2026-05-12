# ZenseAI.QI - Azure VM Deployment Guide (RHEL)

Manual deployment steps for a Red Hat Enterprise Linux VM running under `/opt/zenseai`.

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
# System packages
sudo dnf install -y nginx git tesseract podman

# Node.js 20 (via NodeSource)
curl -fsSL https://rpm.nodesource.com/setup_20.x | sudo bash -
sudo dnf install -y nodejs

# PM2
sudo npm install -g pm2

# Python 3.11 (RHEL 9+)
sudo dnf install -y python3.11 python3.11-pip python3.11-devel
sudo alternatives --set python3 /usr/bin/python3.11
```

---

## Step 1: Clone the Repository

```bash
sudo mkdir -p /opt/zenseai
sudo chown $(whoami):$(whoami) /opt/zenseai
cd /opt
git clone https://github.com/QE-CoE/zense-ai-qi-demo.git zenseai
cd /opt/zenseai
git checkout development
```

---

## Step 2: Set Up Databases

### 2a. Backend PostgreSQL (port 5432)

```bash
podman run -d \
  --name zenseai-backend-db \
  -e POSTGRES_USER=zenseai_backend \
  -e POSTGRES_PASSWORD=zenseai_backend_password \
  -e POSTGRES_DB=zense_ai_qi \
  -p 5432:5432 \
  --restart=always \
  docker.io/postgres:16

# Wait for it to be ready
until podman exec zenseai-backend-db pg_isready -U zenseai_backend -d zense_ai_qi -q 2>/dev/null; do
  sleep 1
done
echo "Backend Postgres ready"
```

### 2b. Knowledge Base PostgreSQL + pgvector (port 5433)

```bash
podman run -d \
  --name zenseai-knowledge-db \
  -e POSTGRES_USER=zenseai \
  -e POSTGRES_PASSWORD=zenseai_secure_password \
  -e POSTGRES_DB=zenseai_knowledge \
  -p 5433:5432 \
  --restart=always \
  docker.io/pgvector/pgvector:pg16

# Wait for it to be ready
until podman exec zenseai-knowledge-db pg_isready -U zenseai -d zenseai_knowledge -q 2>/dev/null; do
  sleep 1
done
echo "Knowledge Postgres ready"

# Restore knowledge backup (if db_backup.sql exists)
if [ -f /opt/zenseai/agents/knowledge/db_backup.sql ]; then
  podman exec -i zenseai-knowledge-db psql -U zenseai -d zenseai_knowledge \
    < /opt/zenseai/agents/knowledge/db_backup.sql
  echo "Knowledge data restored"
fi
```

### Make Podman containers start on boot

```bash
podman generate systemd --new --name zenseai-backend-db > ~/.config/systemd/user/container-zenseai-backend-db.service
podman generate systemd --new --name zenseai-knowledge-db > ~/.config/systemd/user/container-zenseai-knowledge-db.service
systemctl --user daemon-reload
systemctl --user enable container-zenseai-backend-db container-zenseai-knowledge-db
sudo loginctl enable-linger $(whoami)
```

---

## Step 3: Install Dependencies

### 3a. Node services

```bash
cd /opt/zenseai/backend     && npm install
cd /opt/zenseai/frontend    && npm install
cd /opt/zenseai/agents/auto-playpilot/autopilot-ui && npm install
cd /opt/zenseai/agents/other-agents                && npm install
cd /opt/zenseai/agents/Accessibility               && npm install
```

### 3b. Python agents (each gets its own venv)

```bash
PYTHON=python3

for agent in deepspeci casegeni secure-xi game-xi datageni perf-xi knowledge ria defect-intelligence payments-rail; do
  echo ">>> Installing $agent"
  cd /opt/zenseai/agents/$agent
  $PYTHON -m venv .venv
  .venv/bin/pip install --upgrade pip
  .venv/bin/pip install -r requirements.txt
done
```

### 3c. Playwright browsers (for auto-playpilot and accessibility)

```bash
cd /opt/zenseai/agents/auto-playpilot/autopilot-ui && npx playwright install chromium --with-deps
cd /opt/zenseai/agents/Accessibility               && npx playwright install chromium --with-deps
```

---

## Step 4: Environment Files

### 4a. Backend (`backend/.env`)

```bash
cd /opt/zenseai/backend
cp .env.example .env
```

Edit `backend/.env` with production values:

```env
DATABASE_URL="postgresql://zenseai_backend:zenseai_backend_password@localhost:5432/zense_ai_qi?schema=public"
PORT=3001
NODE_ENV=production
CORS_ORIGIN="http://<VM_IP>"

# Generate real secrets:
#   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
JWT_ACCESS_SECRET="<generate>"
JWT_REFRESH_SECRET="<generate>"
JWT_ACCESS_TTL="15m"
JWT_REFRESH_TTL="30d"

# IMPORTANT: Set to false for production
BYPASS_AUTH=false

# Generate:  node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
ENCRYPTION_KEY="<generate>"

DEFAULT_TENANT_NAME="Default Tenant"
DEFAULT_TENANT_SLUG="default"
DEFAULT_ADMIN_EMAIL="admin@zenseai.local"
DEFAULT_ADMIN_NAME="Admin"
DEFAULT_ADMIN_PASSWORD="<strong-password>"

# Agent URLs (all localhost since they run on the same VM)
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

### 4b. Frontend (`frontend/.env.local`)

```bash
cat > /opt/zenseai/frontend/.env.local <<'EOF'
NEXT_PUBLIC_API_BASE_URL=http://<VM_IP>/api
NEXT_PUBLIC_KB_URL=http://localhost:8009
EOF
```

> Replace `<VM_IP>` with the actual VM IP address.

### 4c. Agents (`agents/.env`)

```bash
cd /opt/zenseai/agents
cp .env.example .env
```

Edit `agents/.env` and fill in your LLM API keys (Google/Azure/OpenAI), Jira credentials, and Knowledge Base settings.

---

## Step 5: Build Production Artifacts

```bash
# Backend (TypeScript -> JavaScript)
cd /opt/zenseai/backend
npm run build

# Frontend (Next.js static optimization)
cd /opt/zenseai/frontend
npm run build

# Other-Agents (Next.js)
cd /opt/zenseai/agents/other-agents
npm run build
```

---

## Step 6: Run Prisma Migrations and Seed

```bash
cd /opt/zenseai/backend

# Generate Prisma client
npx prisma generate

# Apply database migrations
npx prisma migrate deploy

# Seed agents master data + bootstrap admin user
npm run prisma:seed
```

---

## Step 7: Configure Nginx

```bash
sudo tee /etc/nginx/conf.d/zenseai.conf > /dev/null <<'NGINX'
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
        proxy_pass http://backend_api;
        proxy_http_version 1.1;
        proxy_set_header Connection '';
        proxy_buffering off;
        proxy_cache off;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location /_next/static/ {
        proxy_pass http://frontend;
        expires 1y;
        add_header Cache-Control "public, immutable";
    }
}
NGINX

# Remove default nginx page if it conflicts
sudo rm -f /etc/nginx/conf.d/default.conf

# Test and start
sudo nginx -t
sudo systemctl enable nginx
sudo systemctl restart nginx
```

---

## Step 8: Open Firewall

```bash
sudo firewall-cmd --permanent --add-service=http
sudo firewall-cmd --reload
```

If using Azure NSG, also allow **inbound TCP port 80** in the VM's Network Security Group via Azure Portal.

---

## Step 9: Start All Services with PM2

```bash
cd /opt/zenseai
pm2 start ecosystem.config.js

# Verify all services are online
pm2 status

# Check logs if anything shows errored
pm2 logs --lines 50
```

### Make PM2 survive reboots

```bash
pm2 save
pm2 startup
# Run the command it outputs (starts with sudo env ...)
```

---

## Verification Checklist

After startup, verify each service:

```bash
# Core services
curl -s http://localhost:3001/api/health | head -c 200    # Backend
curl -s -o /dev/null -w "%{http_code}" http://localhost:3000  # Frontend

# Python agents
for port in 8000 8001 8004 8006 8007 8008 8009 8010 8011 8012; do
  code=$(curl -s -o /dev/null -w "%{http_code}" http://localhost:$port/ 2>/dev/null)
  echo "Port $port: $code"
done

# Node agents
for port in 8002 8003 8005; do
  code=$(curl -s -o /dev/null -w "%{http_code}" http://localhost:$port/ 2>/dev/null)
  echo "Port $port: $code"
done

# Nginx (from VM itself)
curl -s -o /dev/null -w "%{http_code}" http://localhost/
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

```bash
# View all service statuses
pm2 status

# Restart a single service
pm2 restart frontend
pm2 restart backend

# View logs for a service
pm2 logs backend --lines 100

# Restart everything
pm2 restart all

# Pull latest code and redeploy
cd /opt/zenseai
git pull origin development

# Rebuild what changed
cd /opt/zenseai/backend  && npm run build
cd /opt/zenseai/frontend && npm run build
cd /opt/zenseai/agents/other-agents && npm run build

# Apply new migrations if any
cd /opt/zenseai/backend && npx prisma migrate deploy

# Restart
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
| Python agent: `No module named ...` | Re-run `cd agents/<name> && .venv/bin/pip install -r requirements.txt` |
| SELinux blocking Nginx | `sudo setsebool -P httpd_can_network_connect 1` |
