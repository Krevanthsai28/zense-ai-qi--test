# Run ZenseAI.QI Without Podman (Use System PostgreSQL)

This guide shows the simplest way to run this repo **without Podman** by installing PostgreSQL directly on your machine and starting the Knowledge Base service manually.

This is intended for developers who **do not have Podman installed**.

> **Heads-up:** the **Common Backend** (Node/Express at port 3001) needs
> its own PostgreSQL instance regardless of Podman — typically your system
> Postgres on port 5432, database name `zense_ai_qi`. The Common Backend's
> connection string lives in `backend/.env` (`DATABASE_URL=...`). The rest
> of this guide is about the *Knowledge Base* agent's separate Postgres,
> normally a Podman pgvector container at port 5433. You can either point
> both DBs at the same Postgres instance (different DB names) or run two
> separate instances.

## What changes when Podman is not available?

- `make install` still works for Python and Node dependencies.
- `make dev` still starts most services.
- The **Knowledge Base** service is the only part that normally depends on Podman, because it needs PostgreSQL + `pgvector`.
- Without Podman, you will:
  1. install PostgreSQL on the system,
  2. install `pgvector`,
  3. create the Knowledge Base database manually,
  4. start the Knowledge Base service manually.

## Recommended simple approach

Use this pattern:

- Use **system PostgreSQL** on port `5432`
- Override the repo defaults in `agents/.env`
- Run the Knowledge Base service manually in a second terminal
- Continue using `make dev` for the rest of the stack

---

## 1. Install PostgreSQL

### macOS (Homebrew)

```bash
brew install postgresql@16
brew services start postgresql@16
```

Check that PostgreSQL is running:

```bash
pg_isready
```

Expected output should look like:

```bash
/var/run/postgresql:5432 - accepting connections
```

### Linux (example)

Use your distro package manager to install PostgreSQL 16 and start the service.

Example for Ubuntu/Debian:

```bash
sudo apt update
sudo apt install postgresql postgresql-contrib
sudo systemctl enable postgresql
sudo systemctl start postgresql
```

---

## 2. Install pgvector

The Knowledge Base requires the `vector` extension.

### macOS (Homebrew)

```bash
brew install pgvector
```

If Homebrew installs the extension but PostgreSQL does not find it immediately, restart PostgreSQL:

```bash
brew services restart postgresql@16
```

### Linux

Install the `pgvector` package for your PostgreSQL version if your distro provides it.

If not, build it from source:

```bash
git clone https://github.com/pgvector/pgvector.git
cd pgvector
make
sudo make install
```

---

## 3. Create the DB user and database

Create the same DB user/database expected by this repo.

### Option A: using your current local Postgres superuser

```bash
psql postgres
```

Then run:

```sql
CREATE USER zenseai WITH PASSWORD 'zenseai_secure_password';
CREATE DATABASE zenseai_knowledge OWNER zenseai;
\c zenseai_knowledge
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
```

Exit `psql`:

```sql
\q
```

### If the user or database already exists

That is fine. Just make sure:

- database name is `zenseai_knowledge`
- user can connect to it
- the three extensions above are installed

---

## 4. Initialize the schema

This repo includes a DB init script at:

- [agents/knowledge/db/init.sql](agents/knowledge/db/init.sql)

Run it manually:

```bash
psql -U zenseai -d zenseai_knowledge -f agents/knowledge/db/init.sql
```

If your local PostgreSQL requires a host/port explicitly:

```bash
psql -h localhost -p 5432 -U zenseai -d zenseai_knowledge -f agents/knowledge/db/init.sql
```

---

## 5. Update `agents/.env`

Copy the env file first if needed:

```bash
cp agents/.env.example agents/.env
```

Then set the PostgreSQL values explicitly.

### Important note

The current Knowledge Base backend reads the `KNOWLEDGE_DB_*` variables directly.
Do **not** rely only on `KB_DATABASE_URL`.

Add or update these values in `agents/.env`:

```dotenv
KNOWLEDGE_DB_HOST=localhost
KNOWLEDGE_DB_PORT=5432
KNOWLEDGE_DB_NAME=zenseai_knowledge
KNOWLEDGE_DB_USER=zenseai
KNOWLEDGE_DB_PASSWORD=zenseai_secure_password
```

If your machine already uses another PostgreSQL port, set that port instead and keep the value consistent everywhere.

### LLM / embedding settings

Also make sure your desired provider is configured in `agents/.env`.
For example, if you want Azure as the KB fallback embedding provider:

```dotenv
KB_EMBEDDING_PROVIDER=azure
AZURE_OPENAI_ENDPOINT=https://<your-endpoint>
AZURE_OPENAI_API_KEY=<your-key>
KB_AZURE_EMBEDDING_ENDPOINT=${AZURE_OPENAI_ENDPOINT}
KB_AZURE_EMBEDDING_API_KEY=${AZURE_OPENAI_API_KEY}
```

---

## 6. Install repo dependencies

Run the normal installer:

```bash
make install
```

What happens without Podman:

- Python/Node dependencies are installed normally
- the installer skips Podman-based Knowledge Base DB setup
- this is expected

---

## 7. Start the Knowledge Base service manually

Because `dev.sh` skips the Knowledge Base service when Podman is not present, start it manually in a separate terminal.

### Terminal 1: Knowledge Base

```bash
cd agents/knowledge
.venv/bin/uvicorn main:app --host 0.0.0.0 --port 8009 --reload
```

Check health:

```bash
curl http://localhost:8009/health
```

---

## 8. Start the rest of the app

### Terminal 2: everything else

```bash
make dev
```

Notes:

- `make dev` will still print that Knowledge Base normally requires Podman
- that is okay because you already started the KB manually in Terminal 1
- the rest of the services can now connect to `http://localhost:8009`

---

## 9. Verify the setup

### Verify PostgreSQL

```bash
psql -h localhost -p 5432 -U zenseai -d zenseai_knowledge -c "SELECT 1;"
```

### Verify extensions

```bash
psql -h localhost -p 5432 -U zenseai -d zenseai_knowledge -c "\dx"
```

You should see at least:

- `vector`
- `pg_trgm`
- `uuid-ossp`

### Verify Knowledge Base API

```bash
curl http://localhost:8009/health
curl http://localhost:8009/api/projects/
```

### Verify frontend

```bash
curl -I http://localhost:3000
```

---

## 10. Daily workflow without Podman

After one-time setup, your normal workflow becomes:

### Terminal 1

```bash
brew services start postgresql@16
cd agents/knowledge
.venv/bin/uvicorn main:app --host 0.0.0.0 --port 8009 --reload
```

### Terminal 2

```bash
make dev
```

---

## Troubleshooting

## PostgreSQL connection refused

Check that PostgreSQL is running:

```bash
pg_isready -h localhost -p 5432
```

If not running on `5432`, update `KNOWLEDGE_DB_PORT` in `agents/.env`.

## `extension "vector" is not available`

That means `pgvector` is not installed into your PostgreSQL installation.
Install `pgvector`, restart PostgreSQL, then run:

```bash
psql -h localhost -p 5432 -U zenseai -d zenseai_knowledge -c "CREATE EXTENSION IF NOT EXISTS vector;"
```

## `make dev` says Knowledge Base needs Podman

That message comes from the current script logic.
It does **not** block you if the KB is already running manually on port `8009`.

## `KB_DATABASE_URL` is set but KB still connects to wrong host/port

Use these instead:

```dotenv
KNOWLEDGE_DB_HOST=localhost
KNOWLEDGE_DB_PORT=5432
KNOWLEDGE_DB_NAME=zenseai_knowledge
KNOWLEDGE_DB_USER=zenseai
KNOWLEDGE_DB_PASSWORD=zenseai_secure_password
```

## SSL / certificate issues with external APIs

If you are behind a corporate proxy or SSL inspection layer, you may also need the repo's existing SSL-related settings in `agents/.env` depending on which provider you use.

---

## Best-practice recommendation

For this repo:

- **Podman is still the most reproducible team setup**
- **System PostgreSQL is a valid local fallback** if Podman is unavailable
- The simplest no-Podman path is exactly what this guide describes: keep the app unchanged and run only PostgreSQL + the Knowledge Base manually

---

## Quick copy-paste summary

```bash
brew install postgresql@16 pgvector
brew services start postgresql@16
psql postgres
```

Then inside `psql`:

```sql
CREATE USER zenseai WITH PASSWORD 'zenseai_secure_password';
CREATE DATABASE zenseai_knowledge OWNER zenseai;
\c zenseai_knowledge
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
\q
```

Then:

```bash
psql -h localhost -p 5432 -U zenseai -d zenseai_knowledge -f agents/knowledge/db/init.sql
cp agents/.env.example agents/.env
```

Add to `agents/.env`:

```dotenv
KNOWLEDGE_DB_HOST=localhost
KNOWLEDGE_DB_PORT=5432
KNOWLEDGE_DB_NAME=zenseai_knowledge
KNOWLEDGE_DB_USER=zenseai
KNOWLEDGE_DB_PASSWORD=zenseai_secure_password
```

Then run:

```bash
make install
cd agents/knowledge && .venv/bin/uvicorn main:app --host 0.0.0.0 --port 8009 --reload
make dev
```
