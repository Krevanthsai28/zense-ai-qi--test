# Payments Rail QE Agent

**Port:** `8012` · **Sector:** `bfsi` · **Stack:** Python 3.11 + FastAPI + SSE

Generates rail-aware, region-aware, regulatory test **scenarios** (Given/When/Then)
from short payment-flow descriptions. Covers ACH, FedNow, SWIFT, BankservAfrica
EFT/RTC, and ISO 20022 messaging.

Pipeline position: `DeepSpeci → Payments Rail QE Agent → [CaseGeni]`.

## Local development

```bash
cd agents/payments-rail
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn backend.main:app --host 0.0.0.0 --port 8012 --reload
```

## Endpoints

- `POST /generate/stream` — SSE generation pipeline.
- `POST /generate/cancel?task_id=<uuid>` — cancel an in-flight run.
- `GET  /health` — liveness probe.
- `GET  /config` — supported rails, regions, compliance packs.

## Milestone status

- [x] **M1** — Skeleton + plumbing. Hard-coded sample envelope.
- [ ] M2 — Region rule packs + deterministic scenario fan-out.
- [ ] M3 — Conversation UI (frontend).
- [ ] M4 — LLM enrichment of Given/When/Then.
- [ ] M5 — Static RAG (ISO 20022, NACHA, FedNow, BankservAfrica, SARB).
- [ ] M6 — Attachment ingestion + gap analysis.
- [ ] M7 — Dynamic RAG (tenant product config).
